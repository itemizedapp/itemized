package domain

import (
	"fmt"
	"strings"
)

// DefaultCurrencyCode is the default ISO-4217 currency code for a household.
const DefaultCurrencyCode = "USD"

// SupportedCurrencies maps supported uppercase ISO-4217 currency codes to their
// minor-unit exponent (number of decimal places).
var SupportedCurrencies = map[string]int{
	"USD": 2,
	"EUR": 2,
	"GBP": 2,
	"CAD": 2,
	"AUD": 2,
	"NZD": 2,
	"CHF": 2,
	"SEK": 2,
	"NOK": 2,
	"DKK": 2,
	"MXN": 2,
	"BRL": 2,
	"INR": 2,
	"SGD": 2,
	"HKD": 2,
	"PLN": 2,
	"CZK": 2,
	"CNY": 2,
	"TWD": 2,
	"TRY": 2,
	"JPY": 0,
	"KRW": 0,
}

// NormalizeCurrencyCode trims, uppercases, and validates an ISO-4217 currency code.
func NormalizeCurrencyCode(raw string) (string, error) {
	code := strings.ToUpper(strings.TrimSpace(raw))
	if _, ok := SupportedCurrencies[code]; !ok {
		return "", fmt.Errorf("unsupported currency_code %q", raw)
	}
	return code, nil
}

// CurrencyMinorUnits returns the number of minor-unit decimal places for code,
// defaulting to 2 for unknown codes.
func CurrencyMinorUnits(code string) int {
	if exp, ok := SupportedCurrencies[strings.ToUpper(strings.TrimSpace(code))]; ok {
		return exp
	}
	return 2
}

// UnitPrice represents a normalized price per canonical measurement unit.
type UnitPrice struct {
	Cents float64 `json:"unit_price_cents"`
	Unit  string  `json:"unit_price_unit"`
}

const (
	gramsPerOunce   = 28.349523125
	mlPerFluidOunce = 29.5735295625
	metersPerFoot   = 0.3048
)

type unitSpec struct {
	dimension  string
	baseFactor float64
}

// unitSpecs maps every supported measurement unit (and scaled comparison unit)
// to its dimension and multiplier into that dimension's base unit
// (grams for weight, milliliters for volume, meters for length, each for count).
var unitSpecs = map[string]unitSpec{
	// Weight (base: grams)
	"mg":        {dimension: "weight", baseFactor: 0.001},
	"g":         {dimension: "weight", baseFactor: 1},
	"100g":      {dimension: "weight", baseFactor: 100},
	"kg":        {dimension: "weight", baseFactor: 1000},
	"t":         {dimension: "weight", baseFactor: 1_000_000},
	"oz":        {dimension: "weight", baseFactor: gramsPerOunce},
	"lb":        {dimension: "weight", baseFactor: gramsPerOunce * 16},
	"short_ton": {dimension: "weight", baseFactor: gramsPerOunce * 32000},

	// Volume (base: milliliters)
	"ml":    {dimension: "volume", baseFactor: 1},
	"100ml": {dimension: "volume", baseFactor: 100},
	"l":     {dimension: "volume", baseFactor: 1000},
	"fl_oz": {dimension: "volume", baseFactor: mlPerFluidOunce},
	"tsp":   {dimension: "volume", baseFactor: mlPerFluidOunce / 6},
	"tbsp":  {dimension: "volume", baseFactor: mlPerFluidOunce / 2},
	"cup":   {dimension: "volume", baseFactor: mlPerFluidOunce * 8},
	"pt":    {dimension: "volume", baseFactor: mlPerFluidOunce * 16},
	"qt":    {dimension: "volume", baseFactor: mlPerFluidOunce * 32},
	"gal":   {dimension: "volume", baseFactor: mlPerFluidOunce * 128},

	// Length (base: meters)
	"mm": {dimension: "length", baseFactor: 0.001},
	"cm": {dimension: "length", baseFactor: 0.01},
	"m":  {dimension: "length", baseFactor: 1},
	"km": {dimension: "length", baseFactor: 1000},
	"in": {dimension: "length", baseFactor: metersPerFoot / 12},
	"ft": {dimension: "length", baseFactor: metersPerFoot},
	"yd": {dimension: "length", baseFactor: metersPerFoot * 3},
	"mi": {dimension: "length", baseFactor: metersPerFoot * 5280},

	// Count (base: each)
	"ct": {dimension: "count", baseFactor: 1},
}

var scaledUnitTargets = map[string]string{
	"mg":    "100g",
	"g":     "100g",
	"100g":  "100g",
	"ml":    "100ml",
	"100ml": "100ml",
	"tsp":   "fl_oz",
	"tbsp":  "fl_oz",
	"mm":    "m",
	"cm":    "m",
	"in":    "ft",
}

func unitInfo(unit string) (dim string, factor float64, ok bool) {
	spec, found := unitSpecs[unit]
	if !found {
		return "", 0, false
	}
	return spec.dimension, spec.baseFactor, true
}

// PreferredUnitPriceUnit maps a measurement unit to its readable unit-price
// denominator, scaling tiny units (mg/g -> 100g, ml -> 100ml, tsp/tbsp -> fl_oz,
// mm/cm -> m, in -> ft) while preserving human-scale units as-is.
// Returns "" for unknown units.
func PreferredUnitPriceUnit(unit string) string {
	if mapped, ok := scaledUnitTargets[unit]; ok {
		return mapped
	}
	if _, ok := unitSpecs[unit]; ok {
		return unit
	}
	return ""
}

// UnitDimension returns the measurement dimension ("weight", "volume", "length",
// or "count") for a measurement or unit-price unit, or "" if unknown.
func UnitDimension(unit string) string {
	dim, _, ok := unitInfo(unit)
	if !ok {
		return ""
	}
	return dim
}

// ConvertUnitPrice converts a normalized UnitPrice to targetUnit when both share
// the same measurement dimension.
// Returns (nil, false) for nil inputs or cross-dimension/unknown units.
func ConvertUnitPrice(up *UnitPrice, targetUnit string) (*UnitPrice, bool) {
	if up == nil || targetUnit == "" {
		return nil, false
	}
	srcDim, srcFactor, srcOk := unitInfo(up.Unit)
	dstDim, dstFactor, dstOk := unitInfo(targetUnit)
	if !srcOk || !dstOk || srcDim != dstDim || srcFactor <= 0 {
		return nil, false
	}
	if up.Unit == targetUnit {
		return &UnitPrice{Cents: up.Cents, Unit: targetUnit}, true
	}
	return &UnitPrice{Cents: up.Cents * (dstFactor / srcFactor), Unit: targetUnit}, true
}

// EffectiveMeasurementValueAndUnit returns the positive measurement value and unit
// resolved as item -> variant -> product.
func EffectiveMeasurementValueAndUnit(itemMeas, variantMeas, productMeas Measurement) (*float64, *string) {
	m := EffectiveMeasurement(itemMeas, variantMeas, productMeas)
	if m.WeightValue != nil && *m.WeightValue > 0 && m.WeightUnit != nil && *m.WeightUnit != "" {
		v := *m.WeightValue
		u := *m.WeightUnit
		return &v, &u
	}
	if m.VolumeValue != nil && *m.VolumeValue > 0 && m.VolumeUnit != nil && *m.VolumeUnit != "" {
		v := *m.VolumeValue
		u := *m.VolumeUnit
		return &v, &u
	}
	if m.LengthValue != nil && *m.LengthValue > 0 && m.LengthUnit != nil && *m.LengthUnit != "" {
		v := *m.LengthValue
		u := *m.LengthUnit
		return &v, &u
	}
	if m.CountValue != nil && *m.CountValue > 0 && m.CountUnit != nil && *m.CountUnit != "" {
		v := *m.CountValue
		u := *m.CountUnit
		return &v, &u
	}
	return nil, nil
}

// MeasurementToBaseUnits converts m's effective positive measurement into its
// dimension's canonical base unit (grams, milliliters, meters, or each).
// Returns ok=false when no positive supported measurement is set.
func MeasurementToBaseUnits(m Measurement) (dim string, baseValue float64, ok bool) {
	val, unit := EffectiveMeasurementValueAndUnit(m, Measurement{}, Measurement{})
	if val == nil || unit == nil || *val <= 0 || *unit == "" {
		return "", 0, false
	}
	dim, factor, found := unitInfo(*unit)
	if !found || factor <= 0 {
		return "", 0, false
	}
	return dim, *val * factor, true
}

// EffectiveMeasurement returns itemMeas when it specifies a positive
// measurement, otherwise falling back to variantMeas and then productMeas.
func EffectiveMeasurement(itemMeas, variantMeas, productMeas Measurement) Measurement {
	if hasPositiveMeasurement(itemMeas) {
		return itemMeas
	}
	if hasPositiveMeasurement(variantMeas) {
		return variantMeas
	}
	return productMeas
}

// measurementUnit returns the first non-empty unit configured on a measurement,
// even when its value is nil (a unit-only product default).
func measurementUnit(m Measurement) string {
	if m.VolumeUnit != nil && *m.VolumeUnit != "" {
		return *m.VolumeUnit
	}
	if m.WeightUnit != nil && *m.WeightUnit != "" {
		return *m.WeightUnit
	}
	if m.LengthUnit != nil && *m.LengthUnit != "" {
		return *m.LengthUnit
	}
	if m.CountUnit != nil && *m.CountUnit != "" {
		return *m.CountUnit
	}
	return ""
}

func hasPositiveMeasurement(m Measurement) bool {
	if m.VolumeValue != nil && *m.VolumeValue > 0 && m.VolumeUnit != nil && *m.VolumeUnit != "" {
		return true
	}
	if m.WeightValue != nil && *m.WeightValue > 0 && m.WeightUnit != nil && *m.WeightUnit != "" {
		return true
	}
	if m.LengthValue != nil && *m.LengthValue > 0 && m.LengthUnit != nil && *m.LengthUnit != "" {
		return true
	}
	if m.CountValue != nil && *m.CountValue > 0 && m.CountUnit != nil && *m.CountUnit != "" {
		return true
	}
	return false
}

// CalculateUnitPrice computes a normalized unit price from an item's minor-unit
// price and item/variant/product measurements. When the product defines a
// measurement unit in the same dimension (including a unit-only default with a
// nil value), it normalizes to the product default's mapped unit (preserving
// human-scale units while scaling tiny units); otherwise it normalizes to the
// entry's own mapped unit.
// Returns nil when priceCents is nil or no positive measurement is available.
func CalculateUnitPrice(priceCents *int64, itemMeas, variantMeas, productMeas Measurement) *UnitPrice {
	if priceCents == nil {
		return nil
	}
	effVal, effUnit := EffectiveMeasurementValueAndUnit(itemMeas, variantMeas, productMeas)
	if effVal == nil || effUnit == nil || *effVal <= 0 {
		return nil
	}
	effDim, effFactor, ok := unitInfo(*effUnit)
	if !ok {
		return nil
	}

	targetUnit := PreferredUnitPriceUnit(*effUnit)
	if prodUnit := measurementUnit(productMeas); prodUnit != "" {
		prodTarget := PreferredUnitPriceUnit(prodUnit)
		if prodTarget != "" && UnitDimension(prodTarget) == effDim {
			targetUnit = prodTarget
		}
	}

	_, targetFactor, ok := unitInfo(targetUnit)
	if !ok || targetFactor <= 0 {
		return nil
	}
	denom := *effVal
	if *effUnit != targetUnit {
		denom = *effVal * (effFactor / targetFactor)
	}
	if denom <= 0 {
		return nil
	}
	return &UnitPrice{
		Cents: float64(*priceCents) / denom,
		Unit:  targetUnit,
	}
}
