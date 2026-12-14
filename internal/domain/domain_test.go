package domain

import (
	"math"
	"testing"
	"time"
)

func intPtr(v int) *int           { return &v }
func floatPtr(v float64) *float64 { return &v }
func strPtr(v string) *string     { return &v }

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
}

func TestCalculateUnitPrice(t *testing.T) {
	// 16 oz at $4.00 => $0.25 / oz (25 cents)
	up16 := CalculateUnitPrice(int64Ptr(400), Measurement{WeightValue: floatPtr(16), WeightUnit: strPtr("oz")}, Measurement{})
	if up16 == nil || up16.Unit != "oz" || math.Abs(up16.Cents-25) > 1e-6 {
		t.Fatalf("expected 25 cents/oz, got %+v", up16)
	}

	// 2 lb (= 32 oz) at $6.40 => $0.20 / oz (20 cents)
	up2lb := CalculateUnitPrice(int64Ptr(640), Measurement{WeightValue: floatPtr(2), WeightUnit: strPtr("lb")}, Measurement{})
	if up2lb == nil || up2lb.Unit != "oz" || math.Abs(up2lb.Cents-20) > 1e-6 {
		t.Fatalf("expected 20 cents/oz, got %+v", up2lb)
	}

	// Variant measurement overrides product measurement.
	prodMeas := Measurement{VolumeValue: floatPtr(1), VolumeUnit: strPtr("gal")}
	varMeas := Measurement{VolumeValue: floatPtr(64), VolumeUnit: strPtr("fl_oz")}
	upVar := CalculateUnitPrice(int64Ptr(640), varMeas, prodMeas)
	if upVar == nil || upVar.Unit != "fl_oz" || math.Abs(upVar.Cents-10) > 1e-6 {
		t.Fatalf("expected variant 64 fl_oz => 10 cents/fl_oz, got %+v", upVar)
	}

	// Falls back to product measurement when variant has none.
	upProd := CalculateUnitPrice(int64Ptr(1280), Measurement{}, prodMeas)
	if upProd == nil || upProd.Unit != "fl_oz" || math.Abs(upProd.Cents-10) > 1e-6 {
		t.Fatalf("expected fallback 1 gal => 10 cents/fl_oz, got %+v", upProd)
	}

	// Metric weight (500 g at 300 cents => 60 cents / 100g) & length (2 m at 500 cents => 250 cents / m).
	upMetricWt := CalculateUnitPrice(int64Ptr(300), Measurement{WeightValue: floatPtr(500), WeightUnit: strPtr("g")}, Measurement{})
	if upMetricWt == nil || upMetricWt.Unit != "100g" || math.Abs(upMetricWt.Cents-60) > 1e-6 {
		t.Fatalf("expected 60 cents/100g, got %+v", upMetricWt)
	}
	upLen := CalculateUnitPrice(int64Ptr(500), Measurement{LengthValue: floatPtr(200), LengthUnit: strPtr("cm")}, Measurement{})
	if upLen == nil || upLen.Unit != "m" || math.Abs(upLen.Cents-250) > 1e-6 {
		t.Fatalf("expected 250 cents/m, got %+v", upLen)
	}

	// Count measurements normalize to price per ct: 12 ct at 360 cents => 30 cents/ct.
	upCount := CalculateUnitPrice(int64Ptr(360), Measurement{CountValue: floatPtr(12), CountUnit: strPtr("ct")}, Measurement{})
	if upCount == nil || upCount.Unit != "ct" || math.Abs(upCount.Cents-30) > 1e-6 {
		t.Fatalf("expected 30 cents/ct, got %+v", upCount)
	}

	// Nil price or missing/zero measurement returns nil.
	if got := CalculateUnitPrice(nil, varMeas, prodMeas); got != nil {
		t.Fatalf("expected nil for nil price, got %+v", got)
	}
	if got := CalculateUnitPrice(int64Ptr(500), Measurement{}, Measurement{}); got != nil {
		t.Fatalf("expected nil for missing measurement, got %+v", got)
	}
	if got := CalculateUnitPrice(int64Ptr(500), Measurement{WeightValue: floatPtr(0), WeightUnit: strPtr("oz")}, Measurement{}); got != nil {
		t.Fatalf("expected nil for zero measurement, got %+v", got)
	}
}
