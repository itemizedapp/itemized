package domain

import (
	"math"
	"testing"
	"time"
)

func mustDate(t *testing.T, s string) time.Time {
	t.Helper()
	d, err := time.Parse(DateLayout, s)
	if err != nil {
		t.Fatalf("parse date %q: %v", s, err)
	}
	return d
}

func TestMeasurementToBaseUnits(t *testing.T) {
	dim, base, ok := MeasurementToBaseUnits(Measurement{WeightValue: floatPtr(2), WeightUnit: strPtr("lb")})
	if !ok || dim != "weight" || math.Abs(base-907.18474) > 0.01 {
		t.Fatalf("2 lb -> dim=%q base=%v ok=%v", dim, base, ok)
	}
	dim, base, ok = MeasurementToBaseUnits(Measurement{VolumeValue: floatPtr(1.5), VolumeUnit: strPtr("l")})
	if !ok || dim != "volume" || math.Abs(base-1500) > 0.01 {
		t.Fatalf("1.5 l -> dim=%q base=%v ok=%v", dim, base, ok)
	}
	dim, base, ok = MeasurementToBaseUnits(Measurement{LengthValue: floatPtr(10), LengthUnit: strPtr("cm")})
	if !ok || dim != "length" || math.Abs(base-0.1) > 0.0001 {
		t.Fatalf("10 cm -> dim=%q base=%v ok=%v", dim, base, ok)
	}
	dim, base, ok = MeasurementToBaseUnits(Measurement{CountValue: floatPtr(12), CountUnit: strPtr("ct")})
	if !ok || dim != "count" || base != 12 {
		t.Fatalf("12 ct -> dim=%q base=%v ok=%v", dim, base, ok)
	}
	if _, _, ok := MeasurementToBaseUnits(Measurement{WeightUnit: strPtr("lb")}); ok {
		t.Fatalf("expected unit-only measurement to return ok=false")
	}
}

func TestCalculateItemDepletionForecast_HandsFreeAndCrossSize(t *testing.T) {
	today := mustDate(t, "2026-12-26")

	// Past 5 lb bag finished in 35 days (1 lb/week); opened 10 days ago.
	samples := []ConsumptionSample{
		{
			OpenedOn:    mustDate(t, "2026-10-01"),
			ConsumedOn:  mustDate(t, "2026-11-05"),
			Measurement: Measurement{WeightValue: floatPtr(5), WeightUnit: strPtr("lb")},
		},
	}
	f := CalculateItemDepletionForecast(OpenedItemInput{
		ItemID:      1,
		OpenedOn:    mustDate(t, "2026-12-16"),
		Measurement: Measurement{WeightValue: floatPtr(5), WeightUnit: strPtr("lb")},
	}, samples, today)

	if f.EstimatedRemainingPercent != 71 {
		t.Fatalf("hands-free est pct = %d, want 71", f.EstimatedRemainingPercent)
	}
	if f.DaysUntilDepletion == nil || *f.DaysUntilDepletion != 25 {
		t.Fatalf("hands-free days = %v, want 25", f.DaysUntilDepletion)
	}
	if f.EstimatedDepletionDate == nil || *f.EstimatedDepletionDate != "2027-01-20" {
		t.Fatalf("hands-free date = %v, want 2027-01-20", f.EstimatedDepletionDate)
	}

	// Cross-size normalization: 2 lb finished in 14 days -> 5 lb lasts 35 days.
	// Opened 7 days ago -> 80% remaining, 28 days left.
	crossSamples := []ConsumptionSample{
		{
			OpenedOn:    mustDate(t, "2026-11-01"),
			ConsumedOn:  mustDate(t, "2026-11-15"),
			Measurement: Measurement{WeightValue: floatPtr(2), WeightUnit: strPtr("lb")},
		},
		// Invalid sample (consumed < opened) must be ignored.
		{
			OpenedOn:    mustDate(t, "2026-11-20"),
			ConsumedOn:  mustDate(t, "2026-11-10"),
			Measurement: Measurement{WeightValue: floatPtr(5), WeightUnit: strPtr("lb")},
		},
	}
	fc := CalculateItemDepletionForecast(OpenedItemInput{
		ItemID:      2,
		OpenedOn:    mustDate(t, "2026-12-19"),
		Measurement: Measurement{WeightValue: floatPtr(5), WeightUnit: strPtr("lb")},
	}, crossSamples, today)

	if fc.EstimatedRemainingPercent != 80 {
		t.Fatalf("cross-size est pct = %d, want 80", fc.EstimatedRemainingPercent)
	}
	if fc.DaysUntilDepletion == nil || *fc.DaysUntilDepletion != 28 {
		t.Fatalf("cross-size days = %v, want 28", fc.DaysUntilDepletion)
	}

	// Cross-dimension fallback (item has volume, history has weight) falls back to %/day.
	fallback := CalculateItemDepletionForecast(OpenedItemInput{
		ItemID:      3,
		OpenedOn:    mustDate(t, "2026-12-19"),
		Measurement: Measurement{VolumeValue: floatPtr(1), VolumeUnit: strPtr("l")},
	}, []ConsumptionSample{
		{
			OpenedOn:    mustDate(t, "2026-11-01"),
			ConsumedOn:  mustDate(t, "2026-11-15"), // 14d
			Measurement: Measurement{WeightValue: floatPtr(2), WeightUnit: strPtr("lb")},
		},
	}, today)
	if fallback.EstimatedRemainingPercent != 50 || fallback.DaysUntilDepletion == nil || *fallback.DaysUntilDepletion != 7 {
		t.Fatalf("cross-dimension fallback = %+v, want 50%% and 7d", fallback)
	}

	// Same-day consumption clamps duration to 1 day.
	sameDay := CalculateItemDepletionForecast(OpenedItemInput{
		ItemID:   4,
		OpenedOn: mustDate(t, "2026-12-26"),
	}, []ConsumptionSample{
		{OpenedOn: mustDate(t, "2026-12-01"), ConsumedOn: mustDate(t, "2026-12-01")},
	}, today)
	if sameDay.DaysUntilDepletion == nil || *sameDay.DaysUntilDepletion != 1 {
		t.Fatalf("same-day clamped duration = %v, want 1", sameDay.DaysUntilDepletion)
	}

	// Median resists outlier (10, 10, 100 -> median 10d -> 10%/day).
	median := CalculateItemDepletionForecast(OpenedItemInput{
		ItemID:   5,
		OpenedOn: mustDate(t, "2026-12-21"), // 5d ago
	}, []ConsumptionSample{
		{OpenedOn: mustDate(t, "2026-01-01"), ConsumedOn: mustDate(t, "2026-01-11")},
		{OpenedOn: mustDate(t, "2026-02-01"), ConsumedOn: mustDate(t, "2026-02-11")},
		{OpenedOn: mustDate(t, "2026-03-01"), ConsumedOn: mustDate(t, "2026-06-09")},
	}, today)
	if median.EstimatedRemainingPercent != 50 || median.DaysUntilDepletion == nil || *median.DaysUntilDepletion != 5 {
		t.Fatalf("median outlier forecast = %+v, want 50%% and 5d", median)
	}
}

func TestCalculateItemDepletionForecast_OptionABlendAndColdStart(t *testing.T) {
	today := mustDate(t, "2026-12-26")

	// Baseline 35d (~2.857%/day). Opened 10d ago, updated today to 50% (observed = 5.0%/day, w = 0.50).
	// Blended = 0.50 * 5.0 + 0.50 * 2.857142857 = 3.928571428%/day -> 50 / rate = 12.73 -> 13 days.
	samples := []ConsumptionSample{
		{OpenedOn: mustDate(t, "2026-10-01"), ConsumedOn: mustDate(t, "2026-11-05")},
	}
	upd := mustDate(t, "2026-12-26")
	blended := CalculateItemDepletionForecast(OpenedItemInput{
		ItemID:             1,
		OpenedOn:           mustDate(t, "2026-12-16"),
		RemainingPercent:   intPtr(50),
		RemainingUpdatedAt: &upd,
	}, samples, today)

	if blended.EstimatedRemainingPercent != 50 {
		t.Fatalf("blended est pct = %d, want 50", blended.EstimatedRemainingPercent)
	}
	if blended.DaysUntilDepletion == nil || *blended.DaysUntilDepletion != 13 {
		t.Fatalf("blended days = %v, want 13", blended.DaysUntilDepletion)
	}

	// Cold start: 0 history, opened 10d ago, updated today to 50% -> observed 5%/day -> 10d left.
	cold := CalculateItemDepletionForecast(OpenedItemInput{
		ItemID:             2,
		OpenedOn:           mustDate(t, "2026-12-16"),
		RemainingPercent:   intPtr(50),
		RemainingUpdatedAt: &upd,
	}, nil, today)
	if cold.EstimatedRemainingPercent != 50 || cold.DaysUntilDepletion == nil || *cold.DaysUntilDepletion != 10 {
		t.Fatalf("cold-start = %+v, want 50%% and 10d", cold)
	}

	// Cold start Day 0 update: no depletion date yet.
	coldDay0 := CalculateItemDepletionForecast(OpenedItemInput{
		ItemID:             3,
		OpenedOn:           mustDate(t, "2026-12-26"),
		RemainingPercent:   intPtr(75),
		RemainingUpdatedAt: &upd,
	}, nil, today)
	if coldDay0.EstimatedRemainingPercent != 75 || coldDay0.EstimatedDepletionDate != nil || coldDay0.DaysUntilDepletion != nil {
		t.Fatalf("cold-start Day 0 = %+v, want 75%% and nil date", coldDay0)
	}

	// 100% update with baseline uses baseline anchored at today.
	reset100 := CalculateItemDepletionForecast(OpenedItemInput{
		ItemID:             4,
		OpenedOn:           mustDate(t, "2026-12-16"),
		RemainingPercent:   intPtr(100),
		RemainingUpdatedAt: &upd,
	}, samples, today)
	if reset100.EstimatedRemainingPercent != 100 || reset100.DaysUntilDepletion == nil || *reset100.DaysUntilDepletion != 35 {
		t.Fatalf("100%% anchor = %+v, want 100%% and 35d", reset100)
	}

	// Past depletion clamps estimated_remaining_percent to 0 with negative days.
	past := CalculateItemDepletionForecast(OpenedItemInput{
		ItemID:   5,
		OpenedOn: mustDate(t, "2026-12-01"), // 25d ago
	}, []ConsumptionSample{
		{OpenedOn: mustDate(t, "2026-10-01"), ConsumedOn: mustDate(t, "2026-10-21")}, // 20d
	}, today)
	if past.EstimatedRemainingPercent != 0 || past.DaysUntilDepletion == nil || *past.DaysUntilDepletion != -5 {
		t.Fatalf("past depletion = %+v, want 0%% and -5d", past)
	}
}

func TestProjectedStockAndShortage(t *testing.T) {
	today := mustDate(t, "2026-12-26")
	d5 := strPtr("2026-12-31")  // +5d (within 7d)
	d12 := strPtr("2027-01-07") // +12d (outside 7d)
	f5 := &DepletionForecast{EstimatedRemainingPercent: 20, EstimatedDepletionDate: d5, DaysUntilDepletion: intPtr(5)}
	f12 := &DepletionForecast{EstimatedRemainingPercent: 60, EstimatedDepletionDate: d12, DaysUntilDepletion: intPtr(12)}
	fNil := &DepletionForecast{EstimatedRemainingPercent: 100}

	// 1 opened depleting in 5d, 0 backups, min=1, lead=7 -> physical 0, projected 1.
	phys, proj := ProjectedShortage(1, intPtr(1), true, intPtr(7), 0, []*DepletionForecast{f5}, today)
	if phys != 0 || proj != 1 {
		t.Fatalf("no backup min=1: phys=%d proj=%d, want 0, 1", phys, proj)
	}

	// 1 opened depleting in 5d, 1 unopened backup, min=1, lead=7 -> physical 0, projected 0.
	phys, proj = ProjectedShortage(2, intPtr(1), true, intPtr(7), 1, []*DepletionForecast{f5}, today)
	if phys != 0 || proj != 0 {
		t.Fatalf("with backup min=1: phys=%d proj=%d, want 0, 0", phys, proj)
	}

	// 1 opened depleting in 5d, 1 unopened backup, min=2, lead=7 -> physical 0, projected 1.
	phys, proj = ProjectedShortage(2, intPtr(2), true, intPtr(7), 1, []*DepletionForecast{f5}, today)
	if phys != 0 || proj != 1 {
		t.Fatalf("with backup min=2: phys=%d proj=%d, want 0, 1", phys, proj)
	}

	// Reversible: updated upward to +12d -> projected 0.
	phys, proj = ProjectedShortage(1, intPtr(1), true, intPtr(7), 0, []*DepletionForecast{f12}, today)
	if phys != 0 || proj != 0 {
		t.Fatalf("outside lead window: phys=%d proj=%d, want 0, 0", phys, proj)
	}

	// Item with nil forecast date still counts as stocked.
	if got := ProjectedStockAtHorizon([]*DepletionForecast{f5, f12, fNil}, 1, today, 7); got != 3 {
		t.Fatalf("projected stock = %d, want 3", got)
	}

	// Untracked product ignores forecast.
	phys, proj = ProjectedShortage(1, intPtr(1), false, intPtr(7), 0, []*DepletionForecast{f5}, today)
	if phys != 0 || proj != 0 {
		t.Fatalf("untracked: phys=%d proj=%d, want 0, 0", phys, proj)
	}

	// SoonestDepletionForecast tie-breaking.
	soonest := SoonestDepletionForecast(map[int64]*DepletionForecast{
		1: f12,
		2: f5,
		3: fNil,
	}, []int64{1, 2, 3})
	if soonest == nil || soonest.EstimatedDepletionDate == nil || *soonest.EstimatedDepletionDate != "2026-12-31" {
		t.Fatalf("soonest = %+v, want 2026-12-31", soonest)
	}
}
