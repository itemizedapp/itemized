package domain

import (
	"math"
	"sort"
	"time"
)

// MaxConsumptionHistorySamples caps how many recent eligible "used" items
// contribute to a product's baseline consumption rate.
const MaxConsumptionHistorySamples = 10

// DepletionForecast represents the projected remaining percentage and depletion
// date for an opened tracked item or the soonest-depleting summary of a product.
type DepletionForecast struct {
	EstimatedRemainingPercent int     `json:"estimated_remaining_percent"`
	EstimatedDepletionDate    *string `json:"estimated_depletion_date"`
	DaysUntilDepletion        *int    `json:"days_until_depletion"`
}

// ConsumptionSample captures a past consumed item with consumed_reason='used'
// and valid opened_on_date <= consumed_on_date.
type ConsumptionSample struct {
	OpenedOn    time.Time
	ConsumedOn  time.Time
	Measurement Measurement
}

// OpenedItemInput captures the inputs needed to project an opened tracked item.
type OpenedItemInput struct {
	ItemID             int64
	OpenedOn           time.Time
	RemainingPercent   *int
	RemainingUpdatedAt *time.Time
	Measurement        Measurement
}

func daysBetween(from, to time.Time) int {
	f := dateOnly(from)
	t := dateOnly(to)
	return int(math.Round(t.Sub(f).Hours() / 24.0))
}

func medianFloat64(vals []float64) float64 {
	if len(vals) == 0 {
		return 0
	}
	cp := make([]float64, len(vals))
	copy(cp, vals)
	sort.Float64s(cp)
	mid := len(cp) / 2
	if len(cp)%2 == 1 {
		return cp[mid]
	}
	return (cp[mid-1] + cp[mid]) / 2.0
}

func clampInt(v, minVal, maxVal int) int {
	if v < minVal {
		return minVal
	}
	if v > maxVal {
		return maxVal
	}
	return v
}

// CalculateItemDepletionForecast computes the estimated remaining percentage
// and depletion date for an opened tracked item using a median historical
// baseline (cross-size normalized within the same measurement dimension when
// available, otherwise %/day) blended with the item's observed consumption rate
// via Option A (weight = (100 - remaining_percent) / 100). When no history
// exists, cold-start forecasting uses the observed rate once remaining_percent
// < 100 and at least 1 day has elapsed since opening.
func CalculateItemDepletionForecast(item OpenedItemInput, samples []ConsumptionSample, today time.Time) DepletionForecast {
	opened := dateOnly(item.OpenedOn)

	// Filter eligible historical samples (consumed_on >= opened_on), capped at 10.
	filtered := make([]ConsumptionSample, 0, len(samples))
	for _, s := range samples {
		so := dateOnly(s.OpenedOn)
		sc := dateOnly(s.ConsumedOn)
		if sc.Before(so) {
			continue
		}
		filtered = append(filtered, s)
		if len(filtered) >= MaxConsumptionHistorySamples {
			break
		}
	}

	baselinePctPerDay := 0.0
	hasBaseline := false
	if len(filtered) > 0 {
		if itemDim, itemBase, ok := MeasurementToBaseUnits(item.Measurement); ok && itemBase > 0 {
			normRates := make([]float64, 0, len(filtered))
			for _, s := range filtered {
				sDim, sBase, sOk := MeasurementToBaseUnits(s.Measurement)
				if !sOk || sDim != itemDim || sBase <= 0 {
					continue
				}
				days := daysBetween(s.OpenedOn, s.ConsumedOn)
				if days < 1 {
					days = 1
				}
				normRates = append(normRates, sBase/float64(days))
			}
			if len(normRates) > 0 {
				baselinePctPerDay = (medianFloat64(normRates) / itemBase) * 100.0
				hasBaseline = baselinePctPerDay > 0
			}
		}
		if !hasBaseline {
			pctRates := make([]float64, 0, len(filtered))
			for _, s := range filtered {
				days := daysBetween(s.OpenedOn, s.ConsumedOn)
				if days < 1 {
					days = 1
				}
				pctRates = append(pctRates, 100.0/float64(days))
			}
			if len(pctRates) > 0 {
				baselinePctPerDay = medianFloat64(pctRates)
				hasBaseline = baselinePctPerDay > 0
			}
		}
	}

	// Anchor point: (remaining_updated_at ?? opened_on, remaining_percent ?? 100).
	anchorDate := opened
	anchorPct := 100
	if item.RemainingPercent != nil {
		anchorPct = clampInt(*item.RemainingPercent, 1, 100)
		if item.RemainingUpdatedAt != nil {
			anchorDate = dateOnly(*item.RemainingUpdatedAt)
		}
	}

	// Observed rate from opening to anchor when remaining_percent < 100 and >= 1 day elapsed.
	observedPctPerDay := 0.0
	hasObserved := false
	if item.RemainingPercent != nil && anchorPct < 100 {
		elapsed := daysBetween(opened, anchorDate)
		if elapsed >= 1 {
			observedPctPerDay = float64(100-anchorPct) / float64(elapsed)
			hasObserved = observedPctPerDay > 0
		}
	}

	rate := 0.0
	switch {
	case hasBaseline && hasObserved:
		w := float64(100-anchorPct) / 100.0
		rate = w*observedPctPerDay + (1.0-w)*baselinePctPerDay
	case hasObserved:
		rate = observedPctPerDay
	case hasBaseline:
		rate = baselinePctPerDay
	}

	if rate <= 0 {
		return DepletionForecast{
			EstimatedRemainingPercent: anchorPct,
		}
	}

	daysSinceAnchor := daysBetween(anchorDate, today)
	if daysSinceAnchor < 0 {
		daysSinceAnchor = 0
	}
	estPct := clampInt(int(math.Round(float64(anchorPct)-rate*float64(daysSinceAnchor))), 0, 100)
	daysFromAnchorToEmpty := int(math.Round(float64(anchorPct) / rate))
	depletionDate := anchorDate.AddDate(0, 0, daysFromAnchorToEmpty)
	dateStr := depletionDate.Format(DateLayout)
	daysUntil := daysBetween(today, depletionDate)
	return DepletionForecast{
		EstimatedRemainingPercent: estPct,
		EstimatedDepletionDate:    &dateStr,
		DaysUntilDepletion:        &daysUntil,
	}
}

// SoonestDepletionForecast picks the opened item with the earliest non-nil
// EstimatedDepletionDate (tie-breaking by lowest EstimatedRemainingPercent,
// then lowest item ID). Returns nil when no opened item has a forecast date.
func SoonestDepletionForecast(forecasts map[int64]*DepletionForecast, itemIDs []int64) *DepletionForecast {
	var best *DepletionForecast
	var bestID int64
	for _, id := range itemIDs {
		f := forecasts[id]
		if f == nil || f.EstimatedDepletionDate == nil {
			continue
		}
		if best == nil {
			cp := *f
			best = &cp
			bestID = id
			continue
		}
		if *f.EstimatedDepletionDate < *best.EstimatedDepletionDate ||
			(*f.EstimatedDepletionDate == *best.EstimatedDepletionDate &&
				(f.EstimatedRemainingPercent < best.EstimatedRemainingPercent ||
					(f.EstimatedRemainingPercent == best.EstimatedRemainingPercent && id < bestID))) {
			cp := *f
			best = &cp
			bestID = id
		}
	}
	return best
}

// ProjectedStockAtHorizon counts unopened units plus any opened units whose
// EstimatedDepletionDate is nil or strictly after today + leadDays.
func ProjectedStockAtHorizon(openedForecasts []*DepletionForecast, unopenedCount int, today time.Time, leadDays int) int {
	horizon := dateOnly(today).AddDate(0, 0, leadDays)
	projected := unopenedCount
	for _, f := range openedForecasts {
		if f == nil || f.EstimatedDepletionDate == nil || *f.EstimatedDepletionDate == "" {
			projected++
			continue
		}
		d, err := ParseDate(*f.EstimatedDepletionDate)
		if err != nil || d == nil || dateOnly(*d).After(horizon) {
			projected++
		}
	}
	return projected
}

// ProjectedShortage returns both the physical low-stock shortage and the
// projected replenishment shortage at today + replenishLeadDays. When partial
// stock tracking or replenish_lead_days or minimum_value >= 1 is not active,
// projectedShortage equals physicalShortage.
func ProjectedShortage(
	inStock int,
	minimumValue *int,
	trackPartialStock bool,
	replenishLeadDays *int,
	unopenedCount int,
	openedForecasts []*DepletionForecast,
	today time.Time,
) (physicalShortage int, projectedShortage int) {
	physicalShortage = ShoppingListShortage(inStock, minimumValue)
	projectedShortage = physicalShortage
	if trackPartialStock && replenishLeadDays != nil && *replenishLeadDays > 0 && minimumValue != nil && *minimumValue >= 1 {
		projStock := ProjectedStockAtHorizon(openedForecasts, unopenedCount, today, *replenishLeadDays)
		if *minimumValue > projStock {
			projectedShortage = *minimumValue - projStock
		}
	}
	return physicalShortage, projectedShortage
}
