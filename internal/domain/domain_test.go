package domain

import (
	"math"
	"testing"
	"time"
)

func intPtr(v int) *int           { return &v }
func floatPtr(v float64) *float64 { return &v }
func strPtr(v string) *string     { return &v }

func TestValidateProductMeasurement(t *testing.T) {
	unitOnly := Measurement{WeightUnit: strPtr("lb")}
	if err := ValidateMeasurement(unitOnly); err == nil {
		t.Fatalf("expected unit-only measurement to be rejected for standard measurements")
	}
	if err := ValidateProductMeasurement(unitOnly, false); err == nil {
		t.Fatalf("expected unit-only product measurement to be rejected when use_item_measurements is false")
	}
	if err := ValidateProductMeasurement(unitOnly, true); err != nil {
		t.Fatalf("expected unit-only product measurement to be accepted when use_item_measurements is true: %v", err)
	}
	if err := ValidateProductMeasurement(Measurement{WeightValue: floatPtr(1), WeightUnit: strPtr("lb")}, true); err != nil {
		t.Fatalf("expected valued product measurement to remain valid: %v", err)
	}
	if err := ValidateProductMeasurement(Measurement{WeightValue: floatPtr(0), WeightUnit: strPtr("lb")}, true); err == nil {
		t.Fatalf("expected non-positive product measurement to be rejected")
	}
	if err := ValidateProductMeasurement(Measurement{WeightValue: floatPtr(1)}, true); err == nil {
		t.Fatalf("expected value without unit to be rejected")
	}
	if err := ValidateProductMeasurement(Measurement{WeightUnit: strPtr("bushels")}, true); err == nil {
		t.Fatalf("expected invalid unit to be rejected")
	}
	if err := ValidateProductMeasurement(Measurement{
		WeightUnit: strPtr("lb"),
		VolumeUnit: strPtr("gal"),
	}, true); err == nil {
		t.Fatalf("expected multiple unit-only dimensions to be rejected")
	}
}

func TestValidateMeasurement(t *testing.T) {
	cases := []struct {
		name    string
		m       Measurement
		wantErr bool
	}{
		{"empty", Measurement{}, false},
		{"valid volume", Measurement{VolumeValue: floatPtr(16), VolumeUnit: strPtr("fl_oz")}, false},
		{"valid weight", Measurement{WeightValue: floatPtr(500), WeightUnit: strPtr("g")}, false},
		{"valid length", Measurement{LengthValue: floatPtr(10), LengthUnit: strPtr("m")}, false},
		{"valid count", Measurement{CountValue: floatPtr(12), CountUnit: strPtr("ct")}, false},
		{"multiple types", Measurement{
			VolumeValue: floatPtr(1), VolumeUnit: strPtr("l"),
			WeightValue: floatPtr(1), WeightUnit: strPtr("kg"),
		}, true},
		{"count and weight", Measurement{
			CountValue: floatPtr(12), CountUnit: strPtr("ct"),
			WeightValue: floatPtr(1), WeightUnit: strPtr("kg"),
		}, true},
		{"missing unit", Measurement{VolumeValue: floatPtr(12)}, true},
		{"missing count unit", Measurement{CountValue: floatPtr(12)}, true},
		{"invalid unit", Measurement{WeightValue: floatPtr(12), WeightUnit: strPtr("bushels")}, true},
		{"invalid count unit", Measurement{CountValue: floatPtr(12), CountUnit: strPtr("dozen")}, true},
		{"zero value", Measurement{WeightValue: floatPtr(0), WeightUnit: strPtr("lb")}, true},
		{"negative value", Measurement{WeightValue: floatPtr(-1.5), WeightUnit: strPtr("lb")}, true},
		{"unit only", Measurement{WeightUnit: strPtr("lb")}, true},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := ValidateMeasurement(tc.m)
			if (err != nil) != tc.wantErr {
				t.Fatalf("ValidateMeasurement() err=%v wantErr=%v", err, tc.wantErr)
			}
		})
	}
}

func TestShoppingListNeededQuantity(t *testing.T) {
	cases := []struct {
		name       string
		inStock    int
		minValue   *int
		manual     bool
		override   *int
		wantNeeded int
		wantFloor  int
	}{
		{"not on list", 5, intPtr(3), false, nil, 0, 0},
		{"manual only", 5, nil, true, nil, 1, 0},
		{"manual only with override", 5, nil, true, intPtr(4), 4, 0},
		{"low stock no override", 1, intPtr(3), false, nil, 2, 2},
		{"low stock manual no override", 1, intPtr(3), true, nil, 2, 2},
		{"low stock with override above floor", 1, intPtr(3), false, intPtr(4), 4, 2},
		{"low stock override below floor", 1, intPtr(3), false, intPtr(1), 2, 2},
		{"manual with override below one", 5, intPtr(3), true, intPtr(0), 1, 0},
		{"override below dropped stock", 0, intPtr(3), false, intPtr(2), 3, 3},
		{"override above dropped stock", 0, intPtr(3), false, intPtr(4), 4, 3},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := ShoppingListNeededQuantity(tc.inStock, tc.minValue, tc.manual, tc.override); got != tc.wantNeeded {
				t.Fatalf("ShoppingListNeededQuantity() = %d, want %d", got, tc.wantNeeded)
			}
			if got := ShoppingListMinimumNeededQuantity(tc.inStock, tc.minValue); got != tc.wantFloor {
				t.Fatalf("ShoppingListMinimumNeededQuantity() = %d, want %d", got, tc.wantFloor)
			}
		})
	}
}

func TestShoppingListNeededQuantityDoesNotMutateOverride(t *testing.T) {
	override := 4
	_ = ShoppingListNeededQuantity(0, intPtr(3), false, &override)
	if override != 4 {
		t.Fatalf("override mutated to %d, want 4", override)
	}
}

func TestDueDateCalculations(t *testing.T) {
	base := time.Date(2026, 6, 1, 0, 0, 0, 0, time.UTC)

	// Average takes precedence when enabled and positive.
	due := CalculatePurchaseDueDate(base, intPtr(14), true, []int{10, 12, 8})
	if due == nil || due.Format(DateLayout) != "2026-06-11" {
		t.Fatalf("expected 2026-06-11, got %v", due)
	}

	// Falls back to default when no offsets.
	due = CalculatePurchaseDueDate(base, intPtr(14), true, nil)
	if due == nil || due.Format(DateLayout) != "2026-06-15" {
		t.Fatalf("expected 2026-06-15, got %v", due)
	}

	// Opening shortens due date when earlier.
	existing := time.Date(2026, 6, 20, 0, 0, 0, 0, time.UTC)
	opened := CalculateOpenDueDate(base, &existing, intPtr(5))
	if opened == nil || opened.Format(DateLayout) != "2026-06-06" {
		t.Fatalf("expected 2026-06-06, got %v", opened)
	}

	// Opening keeps existing due date if existing is already earlier.
	earlier := time.Date(2026, 6, 3, 0, 0, 0, 0, time.UTC)
	opened = CalculateOpenDueDate(base, &earlier, intPtr(5))
	if opened == nil || opened.Format(DateLayout) != "2026-06-03" {
		t.Fatalf("expected 2026-06-03, got %v", opened)
	}

	// Freezing and thawing.
	frozen := CalculateTransferDueDate(base, &earlier, false, true, intPtr(90), intPtr(3))
	if frozen == nil || frozen.Format(DateLayout) != "2026-08-30" {
		t.Fatalf("expected 2026-08-30 on freeze, got %v", frozen)
	}
	thawed := CalculateTransferDueDate(base, frozen, true, false, intPtr(90), intPtr(3))
	if thawed == nil || thawed.Format(DateLayout) != "2026-06-04" {
		t.Fatalf("expected 2026-06-04 on thaw, got %v", thawed)
	}
}

func TestShoppingListAndDuePredicates(t *testing.T) {
	today := time.Date(2026, 6, 10, 0, 0, 0, 0, time.UTC)

	if !IsOnShoppingList(1, intPtr(2), false, nil) {
		t.Fatalf("expected low stock product on shopping list")
	}
	if amt := LowStockAmount(1, intPtr(2)); amt == nil || *amt != 1 {
		t.Fatalf("expected shortage 1, got %v", amt)
	}
	if !IsOnShoppingList(5, intPtr(2), true, nil) {
		t.Fatalf("expected manually added product on shopping list")
	}
	if !IsOnShoppingList(5, intPtr(2), false, intPtr(4)) {
		t.Fatalf("expected product with target quantity on shopping list")
	}
	if IsOnShoppingList(2, intPtr(2), false, nil) {
		t.Fatalf("did not expect sufficient stock product on shopping list")
	}

	yesterday := time.Date(2026, 6, 9, 0, 0, 0, 0, time.UTC)
	if !IsOverdue(&yesterday, today) {
		t.Fatalf("expected yesterday to be overdue")
	}
	inFiveDays := time.Date(2026, 6, 15, 0, 0, 0, 0, time.UTC)
	if !IsDueSoon(&inFiveDays, today, 7) {
		t.Fatalf("expected +5 days to be due soon")
	}
}

func int64Ptr(v int64) *int64 { return &v }

func TestCalculateStagedDueDates(t *testing.T) {
	base := time.Date(2026, 6, 1, 0, 0, 0, 0, time.UTC)
	entered10 := base.AddDate(0, 0, 10)

	// Going to freezer overrides manually entered 10-day due date with 365-day freeze date.
	eff, nonFreeze := CalculateStagedDueDates(base, &entered10, intPtr(14), false, nil, true, intPtr(365))
	if eff == nil || eff.Format(DateLayout) != "2027-06-01" {
		t.Fatalf("expected freeze override 2027-06-01, got %v", eff)
	}
	if nonFreeze == nil || nonFreeze.Format(DateLayout) != "2026-06-11" {
		t.Fatalf("expected non-freezer baseline 2026-06-11, got %v", nonFreeze)
	}

	// Going to freezer false keeps entered due date.
	eff, nonFreeze = CalculateStagedDueDates(base, &entered10, intPtr(14), false, nil, false, intPtr(365))
	if eff == nil || eff.Format(DateLayout) != "2026-06-11" {
		t.Fatalf("expected entered due date 2026-06-11, got %v", eff)
	}
	if nonFreeze == nil || nonFreeze.Format(DateLayout) != "2026-06-11" {
		t.Fatalf("expected non-freezer baseline 2026-06-11, got %v", nonFreeze)
	}

	// Going to freezer true without freezeDays falls back to default/average due date.
	eff, _ = CalculateStagedDueDates(base, nil, intPtr(14), false, nil, true, nil)
	if eff == nil || eff.Format(DateLayout) != "2026-06-15" {
		t.Fatalf("expected default due date 2026-06-15 when freezeDays is nil, got %v", eff)
	}
}

func TestResolveStoreLayoutCategories(t *testing.T) {
	nodes := []LayoutCategoryNode{
		{ID: 1, Name: "Dairy", HierarchyName: "Dairy"},
		{ID: 2, ParentID: int64Ptr(1), Name: "Cheese", HierarchyName: "Dairy > Cheese"},
		{ID: 3, Name: "Produce", HierarchyName: "Produce"},
		{ID: 4, ParentID: int64Ptr(3), Name: "Fruit", HierarchyName: "Produce > Fruit"},
		{ID: 5, Name: "Bakery", HierarchyName: "Bakery"},
		{ID: 6, Name: "New Category", HierarchyName: "New Category"},
	}
	rules := []StoreLayoutRule{
		{CategoryID: 1, SortOrder: 0, Excluded: true},  // Dairy excluded -> Cheese also excluded
		{CategoryID: 5, SortOrder: 1, Excluded: false}, // Bakery first
		{CategoryID: 3, SortOrder: 2, Excluded: false}, // Produce second -> Fruit inherits 2
	}

	resolved := ResolveStoreLayoutCategories(nodes, rules)

	if !resolved[1].Excluded || !resolved[2].Excluded {
		t.Fatalf("expected Dairy and descendant Cheese to be excluded: %+v %+v", resolved[1], resolved[2])
	}
	if resolved[3].Excluded || resolved[4].Excluded {
		t.Fatalf("did not expect Produce or Fruit to be excluded")
	}
	if !resolved[4].HasOrder || resolved[4].SortOrder != 2 || !resolved[4].InheritedFrom {
		t.Fatalf("expected Fruit to inherit Produce sort order 2, got %+v", resolved[4])
	}
	if resolved[6].HasOrder {
		t.Fatalf("expected New Category to be unordered, got %+v", resolved[6])
	}
	// Ordering: Bakery (1) < Produce (2) < Fruit (2, inherited) < New Category (unordered)
	if CompareResolvedLayoutCategories(resolved[5], resolved[3]) >= 0 {
		t.Fatalf("expected Bakery before Produce")
	}
	if CompareResolvedLayoutCategories(resolved[3], resolved[4]) >= 0 {
		t.Fatalf("expected Produce before inherited child Fruit")
	}
	if CompareResolvedLayoutCategories(resolved[4], resolved[6]) >= 0 {
		t.Fatalf("expected ordered Fruit before unordered New Category")
	}
}

func TestNormalizeCurrencyCodeAndMinorUnits(t *testing.T) {
	code, err := NormalizeCurrencyCode("  eur ")
	if err != nil || code != "EUR" {
		t.Fatalf("expected EUR, got %q (err=%v)", code, err)
	}
	if _, err := NormalizeCurrencyCode("XYZ"); err == nil {
		t.Fatalf("expected error for unsupported currency XYZ")
	}
	if got := CurrencyMinorUnits("JPY"); got != 0 {
		t.Fatalf("expected 0 minor units for JPY, got %d", got)
	}
	if got := CurrencyMinorUnits("USD"); got != 2 {
		t.Fatalf("expected 2 minor units for USD, got %d", got)
	}
	for _, tc := range []struct{ raw, want string }{
		{" pln ", "PLN"},
		{"czk", "CZK"},
		{"CNY", "CNY"},
		{"twd", "TWD"},
		{"try", "TRY"},
	} {
		got, err := NormalizeCurrencyCode(tc.raw)
		if err != nil || got != tc.want {
			t.Fatalf("NormalizeCurrencyCode(%q) = %q (err=%v), want %q", tc.raw, got, err, tc.want)
		}
		if exp := CurrencyMinorUnits(got); exp != 2 {
			t.Fatalf("CurrencyMinorUnits(%q) = %d, want 2", got, exp)
		}
	}
}

func TestPreferredUnitPriceUnit(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		// Scaled tiny units
		{"mg", "100g"},
		{"g", "100g"},
		{"100g", "100g"},
		{"ml", "100ml"},
		{"100ml", "100ml"},
		{"tsp", "fl_oz"},
		{"tbsp", "fl_oz"},
		{"mm", "m"},
		{"cm", "m"},
		{"in", "ft"},
		// Preserved human-scale units
		{"oz", "oz"},
		{"lb", "lb"},
		{"kg", "kg"},
		{"t", "t"},
		{"short_ton", "short_ton"},
		{"fl_oz", "fl_oz"},
		{"cup", "cup"},
		{"pt", "pt"},
		{"qt", "qt"},
		{"gal", "gal"},
		{"l", "l"},
		{"ft", "ft"},
		{"yd", "yd"},
		{"mi", "mi"},
		{"m", "m"},
		{"km", "km"},
		{"ct", "ct"},
		// Unknown
		{"", ""},
		{"bushels", ""},
	}
	for _, tc := range cases {
		if got := PreferredUnitPriceUnit(tc.in); got != tc.want {
			t.Fatalf("PreferredUnitPriceUnit(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestCalculateUnitPrice(t *testing.T) {
	// 16 oz at $4.00 => $0.25 / oz (25 cents)
	up16 := CalculateUnitPrice(int64Ptr(400), Measurement{}, Measurement{WeightValue: floatPtr(16), WeightUnit: strPtr("oz")}, Measurement{})
	if up16 == nil || up16.Unit != "oz" || math.Abs(up16.Cents-25) > 1e-6 {
		t.Fatalf("expected 25 cents/oz, got %+v", up16)
	}

	// Without product default, 2 lb at $6.40 => $3.20 / lb (320 cents/lb)
	up2lbNoDefault := CalculateUnitPrice(int64Ptr(640), Measurement{}, Measurement{WeightValue: floatPtr(2), WeightUnit: strPtr("lb")}, Measurement{})
	if up2lbNoDefault == nil || up2lbNoDefault.Unit != "lb" || math.Abs(up2lbNoDefault.Cents-320) > 1e-6 {
		t.Fatalf("expected 320 cents/lb, got %+v", up2lbNoDefault)
	}

	// With 16 oz product default, 2 lb (= 32 oz) at $6.40 => $0.20 / oz (20 cents/oz)
	up2lbOzDefault := CalculateUnitPrice(
		int64Ptr(640), Measurement{},
		Measurement{WeightValue: floatPtr(2), WeightUnit: strPtr("lb")},
		Measurement{WeightValue: floatPtr(16), WeightUnit: strPtr("oz")},
	)
	if up2lbOzDefault == nil || up2lbOzDefault.Unit != "oz" || math.Abs(up2lbOzDefault.Cents-20) > 1e-6 {
		t.Fatalf("expected 20 cents/oz under oz default, got %+v", up2lbOzDefault)
	}

	// Beef, Ground style: 1 lb default with 1 lb ($7.49) and 3 lb ($17.99) variants.
	beefProd := Measurement{WeightValue: floatPtr(1), WeightUnit: strPtr("lb")}
	upBeef1 := CalculateUnitPrice(int64Ptr(749), Measurement{}, Measurement{WeightValue: floatPtr(1), WeightUnit: strPtr("lb")}, beefProd)
	if upBeef1 == nil || upBeef1.Unit != "lb" || math.Abs(upBeef1.Cents-749) > 1e-6 {
		t.Fatalf("expected 749 cents/lb, got %+v", upBeef1)
	}
	upBeef3 := CalculateUnitPrice(int64Ptr(1799), Measurement{}, Measurement{WeightValue: floatPtr(3), WeightUnit: strPtr("lb")}, beefProd)
	if upBeef3 == nil || upBeef3.Unit != "lb" || math.Abs(upBeef3.Cents-(1799.0/3.0)) > 1e-6 {
		t.Fatalf("expected 599.6667 cents/lb, got %+v", upBeef3)
	}

	// Pasta style: 16 oz default anchors 500 g variant to oz (~22.6796 cents/oz).
	upPastaMetric := CalculateUnitPrice(
		int64Ptr(400), Measurement{},
		Measurement{WeightValue: floatPtr(500), WeightUnit: strPtr("g")},
		Measurement{WeightValue: floatPtr(16), WeightUnit: strPtr("oz")},
	)
	wantOzCents := 400.0 / (500.0 / gramsPerOunce)
	if upPastaMetric == nil || upPastaMetric.Unit != "oz" || math.Abs(upPastaMetric.Cents-wantOzCents) > 1e-6 {
		t.Fatalf("expected %v cents/oz, got %+v", wantOzCents, upPastaMetric)
	}

	// Variant measurement value overrides product measurement value, normalized to product default unit (gal).
	prodMeas := Measurement{VolumeValue: floatPtr(1), VolumeUnit: strPtr("gal")}
	varMeas := Measurement{VolumeValue: floatPtr(64), VolumeUnit: strPtr("fl_oz")}
	upVar := CalculateUnitPrice(int64Ptr(250), Measurement{}, varMeas, prodMeas)
	if upVar == nil || upVar.Unit != "gal" || math.Abs(upVar.Cents-500) > 1e-6 {
		t.Fatalf("expected variant 64 fl_oz under 1 gal default => 500 cents/gal, got %+v", upVar)
	}

	// Falls back to product measurement when variant has none.
	upProd := CalculateUnitPrice(int64Ptr(419), Measurement{}, Measurement{}, prodMeas)
	if upProd == nil || upProd.Unit != "gal" || math.Abs(upProd.Cents-419) > 1e-6 {
		t.Fatalf("expected fallback 1 gal => 419 cents/gal, got %+v", upProd)
	}

	// Tiny units scale to readable denominators (g -> 100g, ml -> 100ml, cm -> m, in -> ft, tsp -> fl_oz).
	upMetricWt := CalculateUnitPrice(int64Ptr(300), Measurement{}, Measurement{WeightValue: floatPtr(500), WeightUnit: strPtr("g")}, Measurement{})
	if upMetricWt == nil || upMetricWt.Unit != "100g" || math.Abs(upMetricWt.Cents-60) > 1e-6 {
		t.Fatalf("expected 60 cents/100g, got %+v", upMetricWt)
	}
	upOil := CalculateUnitPrice(int64Ptr(1200), Measurement{}, Measurement{}, Measurement{VolumeValue: floatPtr(750), VolumeUnit: strPtr("ml")})
	if upOil == nil || upOil.Unit != "100ml" || math.Abs(upOil.Cents-160) > 1e-6 {
		t.Fatalf("expected 160 cents/100ml, got %+v", upOil)
	}
	upLen := CalculateUnitPrice(int64Ptr(500), Measurement{}, Measurement{LengthValue: floatPtr(200), LengthUnit: strPtr("cm")}, Measurement{})
	if upLen == nil || upLen.Unit != "m" || math.Abs(upLen.Cents-250) > 1e-6 {
		t.Fatalf("expected 250 cents/m, got %+v", upLen)
	}
	upInch := CalculateUnitPrice(int64Ptr(400), Measurement{}, Measurement{LengthValue: floatPtr(24), LengthUnit: strPtr("in")}, Measurement{})
	if upInch == nil || upInch.Unit != "ft" || math.Abs(upInch.Cents-200) > 1e-6 {
		t.Fatalf("expected 200 cents/ft, got %+v", upInch)
	}
	upTsp := CalculateUnitPrice(int64Ptr(200), Measurement{}, Measurement{VolumeValue: floatPtr(6), VolumeUnit: strPtr("tsp")}, Measurement{})
	if upTsp == nil || upTsp.Unit != "fl_oz" || math.Abs(upTsp.Cents-200) > 1e-6 {
		t.Fatalf("expected 200 cents/fl_oz, got %+v", upTsp)
	}

	// Human-scale metric/imperial units (kg, l, qt, yd) stay in their own unit.
	upKg := CalculateUnitPrice(int64Ptr(900), Measurement{}, Measurement{}, Measurement{WeightValue: floatPtr(1.5), WeightUnit: strPtr("kg")})
	if upKg == nil || upKg.Unit != "kg" || math.Abs(upKg.Cents-600) > 1e-6 {
		t.Fatalf("expected 600 cents/kg, got %+v", upKg)
	}
	upLiter := CalculateUnitPrice(int64Ptr(400), Measurement{}, Measurement{}, Measurement{VolumeValue: floatPtr(2), VolumeUnit: strPtr("l")})
	if upLiter == nil || upLiter.Unit != "l" || math.Abs(upLiter.Cents-200) > 1e-6 {
		t.Fatalf("expected 200 cents/l, got %+v", upLiter)
	}

	// Cross-dimension variant uses its own mapped unit rather than product default.
	upCross := CalculateUnitPrice(int64Ptr(360), Measurement{}, Measurement{CountValue: floatPtr(12), CountUnit: strPtr("ct")}, beefProd)
	if upCross == nil || upCross.Unit != "ct" || math.Abs(upCross.Cents-30) > 1e-6 {
		t.Fatalf("expected 30 cents/ct for cross-dimension variant, got %+v", upCross)
	}

	// Count measurements normalize to price per ct: 12 ct at 360 cents => 30 cents/ct.
	upCount := CalculateUnitPrice(int64Ptr(360), Measurement{}, Measurement{CountValue: floatPtr(12), CountUnit: strPtr("ct")}, Measurement{})
	if upCount == nil || upCount.Unit != "ct" || math.Abs(upCount.Cents-30) > 1e-6 {
		t.Fatalf("expected 30 cents/ct, got %+v", upCount)
	}

	// Nil price or missing/zero measurement returns nil.
	if got := CalculateUnitPrice(nil, Measurement{}, varMeas, prodMeas); got != nil {
		t.Fatalf("expected nil for nil price, got %+v", got)
	}
	if got := CalculateUnitPrice(int64Ptr(500), Measurement{}, Measurement{}, Measurement{}); got != nil {
		t.Fatalf("expected nil for missing measurement, got %+v", got)
	}
	if got := CalculateUnitPrice(int64Ptr(500), Measurement{}, Measurement{WeightValue: floatPtr(0), WeightUnit: strPtr("oz")}, Measurement{}); got != nil {
		t.Fatalf("expected nil for zero measurement, got %+v", got)
	}
}

func TestConvertUnitPrice(t *testing.T) {
	// 16 oz at $4.00 => 25 cents/oz => ~88.1849 cents/100g, and 400 cents/lb.
	upOz := CalculateUnitPrice(int64Ptr(400), Measurement{}, Measurement{WeightValue: floatPtr(16), WeightUnit: strPtr("oz")}, Measurement{})
	to100g, ok := ConvertUnitPrice(upOz, "100g")
	if !ok || to100g == nil || to100g.Unit != "100g" || math.Abs(to100g.Cents-88.18490487) > 1e-4 {
		t.Fatalf("expected ~88.1849 cents/100g, got %+v (ok=%v)", to100g, ok)
	}
	backOz, ok := ConvertUnitPrice(to100g, "oz")
	if !ok || backOz == nil || backOz.Unit != "oz" || math.Abs(backOz.Cents-25.0) > 1e-6 {
		t.Fatalf("expected round-trip 25 cents/oz, got %+v (ok=%v)", backOz, ok)
	}
	toLb, ok := ConvertUnitPrice(upOz, "lb")
	if !ok || toLb == nil || toLb.Unit != "lb" || math.Abs(toLb.Cents-400.0) > 1e-6 {
		t.Fatalf("expected 400 cents/lb, got %+v (ok=%v)", toLb, ok)
	}
	toKg, ok := ConvertUnitPrice(toLb, "kg")
	if !ok || toKg == nil || toKg.Unit != "kg" || math.Abs(toKg.Cents-881.8490487) > 1e-3 {
		t.Fatalf("expected ~881.849 cents/kg, got %+v (ok=%v)", toKg, ok)
	}
	kgTo100g, ok := ConvertUnitPrice(&UnitPrice{Cents: 600, Unit: "kg"}, "100g")
	if !ok || kgTo100g == nil || kgTo100g.Unit != "100g" || math.Abs(kgTo100g.Cents-60.0) > 1e-6 {
		t.Fatalf("expected 60 cents/100g from 600 cents/kg, got %+v (ok=%v)", kgTo100g, ok)
	}

	// Volume: 100 cents / fl_oz => ~338.1402 cents / 100ml and 12800 cents / gal.
	to100ml, ok := ConvertUnitPrice(&UnitPrice{Cents: 100, Unit: "fl_oz"}, "100ml")
	if !ok || to100ml == nil || to100ml.Unit != "100ml" || math.Abs(to100ml.Cents-338.140227) > 1e-4 {
		t.Fatalf("expected ~338.1402 cents/100ml, got %+v (ok=%v)", to100ml, ok)
	}
	backFlOz, ok := ConvertUnitPrice(to100ml, "fl_oz")
	if !ok || backFlOz == nil || backFlOz.Unit != "fl_oz" || math.Abs(backFlOz.Cents-100.0) > 1e-6 {
		t.Fatalf("expected round-trip 100 cents/fl_oz, got %+v (ok=%v)", backFlOz, ok)
	}
	toGal, ok := ConvertUnitPrice(&UnitPrice{Cents: 10, Unit: "fl_oz"}, "gal")
	if !ok || toGal == nil || toGal.Unit != "gal" || math.Abs(toGal.Cents-1280.0) > 1e-6 {
		t.Fatalf("expected 1280 cents/gal, got %+v (ok=%v)", toGal, ok)
	}
	lTo100ml, ok := ConvertUnitPrice(&UnitPrice{Cents: 400, Unit: "l"}, "100ml")
	if !ok || lTo100ml == nil || lTo100ml.Unit != "100ml" || math.Abs(lTo100ml.Cents-40.0) > 1e-6 {
		t.Fatalf("expected 40 cents/100ml from 400 cents/l, got %+v (ok=%v)", lTo100ml, ok)
	}

	// Length: 30.48 cents / ft => 100 cents / m, 91.44 cents / yd, and round-trip.
	toM, ok := ConvertUnitPrice(&UnitPrice{Cents: 30.48, Unit: "ft"}, "m")
	if !ok || toM == nil || toM.Unit != "m" || math.Abs(toM.Cents-100.0) > 1e-6 {
		t.Fatalf("expected 100 cents/m, got %+v (ok=%v)", toM, ok)
	}
	backFt, ok := ConvertUnitPrice(toM, "ft")
	if !ok || backFt == nil || backFt.Unit != "ft" || math.Abs(backFt.Cents-30.48) > 1e-6 {
		t.Fatalf("expected round-trip 30.48 cents/ft, got %+v (ok=%v)", backFt, ok)
	}
	toYd, ok := ConvertUnitPrice(&UnitPrice{Cents: 100, Unit: "ft"}, "yd")
	if !ok || toYd == nil || toYd.Unit != "yd" || math.Abs(toYd.Cents-300.0) > 1e-6 {
		t.Fatalf("expected 300 cents/yd, got %+v (ok=%v)", toYd, ok)
	}

	// Count identity.
	ctSame, ok := ConvertUnitPrice(&UnitPrice{Cents: 30, Unit: "ct"}, "ct")
	if !ok || ctSame == nil || ctSame.Unit != "ct" || ctSame.Cents != 30 {
		t.Fatalf("expected 30 cents/ct identity, got %+v (ok=%v)", ctSame, ok)
	}

	// Reject nil, unknown, and cross-dimension pairs.
	for _, tc := range []struct {
		up     *UnitPrice
		target string
	}{
		{nil, "100g"},
		{&UnitPrice{Cents: 25, Unit: "oz"}, ""},
		{&UnitPrice{Cents: 25, Unit: "unknown"}, "100g"},
		{&UnitPrice{Cents: 25, Unit: "oz"}, "fl_oz"},
		{&UnitPrice{Cents: 25, Unit: "lb"}, "gal"},
		{&UnitPrice{Cents: 25, Unit: "kg"}, "l"},
		{&UnitPrice{Cents: 25, Unit: "lb"}, "ct"},
		{&UnitPrice{Cents: 25, Unit: "100ml"}, "m"},
	} {
		if got, ok := ConvertUnitPrice(tc.up, tc.target); ok || got != nil {
			t.Fatalf("expected cross/invalid conversion (%+v -> %q) to fail, got %+v", tc.up, tc.target, got)
		}
	}
}

func TestEffectiveMeasurementValueAndUnit(t *testing.T) {
	prodMeas := Measurement{WeightValue: floatPtr(500), WeightUnit: strPtr("g")}
	varMeas := Measurement{WeightValue: floatPtr(400), WeightUnit: strPtr("g")}

	v, u := EffectiveMeasurementValueAndUnit(Measurement{}, varMeas, prodMeas)
	if v == nil || u == nil || *v != 400 || *u != "g" {
		t.Fatalf("expected variant 400 g, got %v %v", v, u)
	}

	v2, u2 := EffectiveMeasurementValueAndUnit(Measurement{}, Measurement{}, prodMeas)
	if v2 == nil || u2 == nil || *v2 != 500 || *u2 != "g" {
		t.Fatalf("expected product fallback 500 g, got %v %v", v2, u2)
	}

	v3, u3 := EffectiveMeasurementValueAndUnit(Measurement{}, Measurement{}, Measurement{})
	if v3 != nil || u3 != nil {
		t.Fatalf("expected nil for empty measurement, got %v %v", v3, u3)
	}

	itemMeas := Measurement{WeightValue: floatPtr(1.25), WeightUnit: strPtr("lb")}
	v4, u4 := EffectiveMeasurementValueAndUnit(itemMeas, varMeas, prodMeas)
	if v4 == nil || u4 == nil || *v4 != 1.25 || *u4 != "lb" {
		t.Fatalf("expected item 1.25 lb to override variant/product, got %v %v", v4, u4)
	}
}

func TestCalculateUnitPriceWithItemMeasurementAndUnitOnlyDefault(t *testing.T) {
	unitOnlyDefault := Measurement{WeightUnit: strPtr("lb")}
	itemLb := Measurement{WeightValue: floatPtr(1.44), WeightUnit: strPtr("lb")}
	up := CalculateUnitPrice(int64Ptr(287), itemLb, Measurement{}, unitOnlyDefault)
	if up == nil || up.Unit != "lb" || math.Abs(up.Cents-(287.0/1.44)) > 1e-6 {
		t.Fatalf("expected ~199.3 cents/lb, got %+v", up)
	}

	itemGrams := Measurement{WeightValue: floatPtr(680), WeightUnit: strPtr("g")}
	upGrams := CalculateUnitPrice(int64Ptr(299), itemGrams, Measurement{}, unitOnlyDefault)
	wantLb := 299.0 / (680.0 / (gramsPerOunce * 16))
	if upGrams == nil || upGrams.Unit != "lb" || math.Abs(upGrams.Cents-wantLb) > 1e-6 {
		t.Fatalf("expected %v cents/lb anchored to unit-only default, got %+v", wantLb, upGrams)
	}

	// Unit-only product default with no item/variant value yields no unit price.
	if got := CalculateUnitPrice(int64Ptr(299), Measurement{}, Measurement{}, unitOnlyDefault); got != nil {
		t.Fatalf("expected nil for unit-only product default with no value, got %+v", got)
	}

	// Item measurement overrides variant measurement.
	varMeas := Measurement{WeightValue: floatPtr(1), WeightUnit: strPtr("lb")}
	upOverride := CalculateUnitPrice(int64Ptr(250), itemMeasFloat(1.25), varMeas, unitOnlyDefault)
	if upOverride == nil || upOverride.Unit != "lb" || math.Abs(upOverride.Cents-200) > 1e-6 {
		t.Fatalf("expected item 1.25 lb at 250 cents to be 200 cents/lb, got %+v", upOverride)
	}
}

func itemMeasFloat(v float64) Measurement {
	return Measurement{WeightValue: floatPtr(v), WeightUnit: strPtr("lb")}
}
