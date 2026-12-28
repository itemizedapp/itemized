package domain

import (
	"errors"
	"math"
	"time"
)

const DateLayout = "2006-01-02"

var (
	ValidVolumeUnits = map[string]bool{
		"ml": true, "l": true, "tsp": true, "tbsp": true, "fl_oz": true,
		"cup": true, "pt": true, "qt": true, "gal": true,
	}
	ValidWeightUnits = map[string]bool{
		"mg": true, "g": true, "kg": true, "oz": true, "lb": true,
		"t": true, "short_ton": true,
	}
	ValidLengthUnits = map[string]bool{
		"mm": true, "cm": true, "m": true, "km": true,
		"in": true, "ft": true, "yd": true, "mi": true,
	}
	ValidCountUnits = map[string]bool{
		"ct": true,
	}
)

type Measurement struct {
	VolumeValue *float64 `json:"volume_value"`
	VolumeUnit  *string  `json:"volume_unit"`
	WeightValue *float64 `json:"weight_value"`
	WeightUnit  *string  `json:"weight_unit"`
	LengthValue *float64 `json:"length_value"`
	LengthUnit  *string  `json:"length_unit"`
	CountValue  *float64 `json:"count_value"`
	CountUnit   *string  `json:"count_unit"`
}

type measurementDimension struct {
	name  string
	value *float64
	unit  *string
	valid map[string]bool
}

func measurementDimensions(m Measurement) []measurementDimension {
	return []measurementDimension{
		{name: "volume", value: m.VolumeValue, unit: m.VolumeUnit, valid: ValidVolumeUnits},
		{name: "weight", value: m.WeightValue, unit: m.WeightUnit, valid: ValidWeightUnits},
		{name: "length", value: m.LengthValue, unit: m.LengthUnit, valid: ValidLengthUnits},
		{name: "count", value: m.CountValue, unit: m.CountUnit, valid: ValidCountUnits},
	}
}

// ValidateMeasurement ensures at most one of volume, weight, length, or count is set,
// and that any provided value is positive and paired with a valid matching unit.
func ValidateMeasurement(m Measurement) error {
	return validateMeasurement(m, false)
}

// ValidateProductMeasurement validates a product's measurement. When
// useItemMeasurements is true, a unit-only default (value == nil with a valid
// unit) is permitted for a single dimension. Values must still be positive when
// present, and unknown units or multiple dimensions are rejected.
func ValidateProductMeasurement(m Measurement, useItemMeasurements bool) error {
	return validateMeasurement(m, useItemMeasurements)
}

func validateMeasurement(m Measurement, allowUnitOnly bool) error {
	count := 0
	for _, dim := range measurementDimensions(m) {
		valSet := dim.value != nil
		unitSet := dim.unit != nil && *dim.unit != ""
		if !valSet && !unitSet {
			continue
		}
		if !unitSet || (!valSet && !allowUnitOnly) {
			return errors.New("measurement value and unit must both be provided")
		}
		if valSet && *dim.value <= 0 {
			return errors.New("measurement value must be positive")
		}
		if !dim.valid[*dim.unit] {
			return errors.New("invalid " + dim.name + " unit")
		}
		count++
	}
	if count > 1 {
		return errors.New("only one measurement type (volume, weight, length, or count) may be set")
	}
	return nil
}

// CalculateRollingAverageDueDays computes the rounded mean day offset from recent purchases.
// Returns nil when no offsets exist or the rounded average is not positive.
func CalculateRollingAverageDueDays(recentOffsets []int) *int {
	if len(recentOffsets) == 0 {
		return nil
	}
	sum := 0
	for _, d := range recentOffsets {
		sum += d
	}
	avg := int(math.Round(float64(sum) / float64(len(recentOffsets))))
	if avg <= 0 {
		return nil
	}
	return &avg
}

// CalculatePurchaseDueDate computes the due date for a newly purchased item.
// When useAverage is true and recentOffsets has positive average days, that average is used;
// otherwise defaultDueDays is used. Returns nil when no positive day offset applies.
func CalculatePurchaseDueDate(purchasedOn time.Time, defaultDueDays *int, useAverage bool, recentOffsets []int) *time.Time {
	days := 0
	if useAverage {
		if avg := CalculateRollingAverageDueDays(recentOffsets); avg != nil {
			days = *avg
		}
	}
	if days <= 0 && defaultDueDays != nil && *defaultDueDays > 0 {
		days = *defaultDueDays
	}
	if days <= 0 {
		return nil
	}
	due := purchasedOn.AddDate(0, 0, days)
	return &due
}

// CalculateOpenDueDate returns the updated due date when an item is opened.
// If defaultDueDaysOnOpen is positive, it computes openedOn + days and picks
// the earlier of that date and existingDue (or the computed date if existingDue is nil).
func CalculateOpenDueDate(openedOn time.Time, existingDue *time.Time, defaultDueDaysOnOpen *int) *time.Time {
	if defaultDueDaysOnOpen == nil || *defaultDueDaysOnOpen <= 0 {
		return existingDue
	}
	candidate := openedOn.AddDate(0, 0, *defaultDueDaysOnOpen)
	if existingDue == nil || candidate.Before(*existingDue) {
		return &candidate
	}
	return existingDue
}

// CalculateTransferDueDate returns the updated due date when an item moves between
// freezer and non-freezer locations.
func CalculateTransferDueDate(transferOn time.Time, existingDue *time.Time, fromFreezer, toFreezer bool, freezeDays, thawDays *int) *time.Time {
	if !fromFreezer && toFreezer && freezeDays != nil && *freezeDays > 0 {
		d := transferOn.AddDate(0, 0, *freezeDays)
		return &d
	}
	if fromFreezer && !toFreezer && thawDays != nil && *thawDays > 0 {
		d := transferOn.AddDate(0, 0, *thawDays)
		return &d
	}
	return existingDue
}

func IsLowStock(inStock int, minimumValue *int) bool {
	if minimumValue == nil {
		return false
	}
	return inStock < *minimumValue
}

func LowStockAmount(inStock int, minimumValue *int) *int {
	if !IsLowStock(inStock, minimumValue) {
		return nil
	}
	diff := *minimumValue - inStock
	return &diff
}

func IsOnShoppingList(inStock int, minimumValue *int, manuallyAdded bool, quantity *int) bool {
	return IsOnShoppingListWithShortage(ShoppingListShortage(inStock, minimumValue), manuallyAdded, quantity)
}

// IsOnShoppingListWithShortage reports whether a product belongs on the
// shopping list given its effective replenishment shortage (physical low-stock
// shortage, or projected shortage when partial-stock auto-replenish applies).
func IsOnShoppingListWithShortage(shortage int, manuallyAdded bool, quantity *int) bool {
	// A stored target quantity is itself shopping-list intent: it keeps the
	// product listed even after stock recovers so the override cannot become
	// orphaned on an item that has disappeared from the list.
	return manuallyAdded || quantity != nil || shortage > 0
}

// ShoppingListShortage returns the low-stock replenishment floor,
// max(0, minimumValue - inStock). A nil minimumValue yields 0.
func ShoppingListShortage(inStock int, minimumValue *int) int {
	if minimumValue == nil || inStock >= *minimumValue {
		return 0
	}
	return *minimumValue - inStock
}

// ShoppingListMinimumNeededQuantity returns the smallest needed_quantity a
// shopping-list item may be stepped down to: its low-stock shortage.
func ShoppingListMinimumNeededQuantity(inStock int, minimumValue *int) int {
	return ShoppingListShortage(inStock, minimumValue)
}

// ShoppingListNeededQuantity computes the effective needed quantity for an item
// on the shopping list:
//
//	needed = max(shortage, shoppingListQuantity ?? (manuallyAdded ? 1 : 0))
//
// where shortage = max(0, minimumValue - inStock). The persisted override is
// floored by live stock so a concurrent stock drop still raises the target.
func ShoppingListNeededQuantity(inStock int, minimumValue *int, manuallyAdded bool, shoppingListQuantity *int) int {
	return ShoppingListNeededQuantityForShortage(ShoppingListShortage(inStock, minimumValue), manuallyAdded, shoppingListQuantity)
}

// ShoppingListNeededQuantityForShortage computes the effective needed quantity
// from a precomputed effective replenishment shortage (physical or projected).
func ShoppingListNeededQuantityForShortage(shortage int, manuallyAdded bool, shoppingListQuantity *int) int {
	needed := shortage
	if needed < 0 {
		needed = 0
	}
	floor := 0
	if manuallyAdded {
		floor = 1
	}
	if shoppingListQuantity != nil && *shoppingListQuantity > floor {
		floor = *shoppingListQuantity
	}
	if floor > needed {
		needed = floor
	}
	return needed
}

func IsDueSoon(nextDue *time.Time, today time.Time, withinDays int) bool {
	if nextDue == nil {
		return false
	}
	t := dateOnly(today)
	d := dateOnly(*nextDue)
	end := t.AddDate(0, 0, withinDays)
	return !d.Before(t) && !d.After(end)
}

func IsOverdue(nextDue *time.Time, today time.Time) bool {
	if nextDue == nil {
		return false
	}
	return dateOnly(*nextDue).Before(dateOnly(today))
}

func dateOnly(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
}

func ParseDate(s string) (*time.Time, error) {
	if s == "" {
		return nil, nil
	}
	t, err := time.Parse(DateLayout, s)
	if err != nil {
		return nil, err
	}
	return &t, nil
}

func FormatDate(t *time.Time) *string {
	if t == nil {
		return nil
	}
	s := t.Format(DateLayout)
	return &s
}
