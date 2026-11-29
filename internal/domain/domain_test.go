package domain

import (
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
		{"multiple types", Measurement{
			VolumeValue: floatPtr(1), VolumeUnit: strPtr("l"),
			WeightValue: floatPtr(1), WeightUnit: strPtr("kg"),
		}, true},
		{"missing unit", Measurement{VolumeValue: floatPtr(12)}, true},
		{"invalid unit", Measurement{WeightValue: floatPtr(12), WeightUnit: strPtr("bushels")}, true},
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

	if !IsOnShoppingList(1, intPtr(2), false) {
		t.Fatalf("expected low stock product on shopping list")
	}
	if amt := LowStockAmount(1, intPtr(2)); amt == nil || *amt != 1 {
		t.Fatalf("expected shortage 1, got %v", amt)
	}
	if !IsOnShoppingList(5, intPtr(2), true) {
		t.Fatalf("expected manually added product on shopping list")
	}
	if IsOnShoppingList(2, intPtr(2), false) {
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
