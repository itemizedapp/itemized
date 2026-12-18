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

// UnitDimension returns the measurement dimension ("weight", "volume", "length",
// or "count") for a canonical unit-price unit, or "" if unknown.
func UnitDimension(unit string) string {
	switch unit {
	case "oz", "100g":
		return "weight"
	case "fl_oz", "100ml":
		return "volume"
	case "ft", "m":
		return "length"
	case "ct":
		return "count"
	default:
		return ""
	}
}

// ConvertUnitPrice converts a normalized UnitPrice to targetUnit when both share
// the same measurement dimension (e.g. oz <-> 100g, fl_oz <-> 100ml, ft <-> m).
// Returns (nil, false) for nil inputs or cross-dimension/unknown units.
func ConvertUnitPrice(up *UnitPrice, targetUnit string) (*UnitPrice, bool) {
	if up == nil || targetUnit == "" {
		return nil, false
	}
	srcDim := UnitDimension(up.Unit)
	dstDim := UnitDimension(targetUnit)
	if srcDim == "" || srcDim != dstDim {
		return nil, false
	}
	if up.Unit == targetUnit {
		return &UnitPrice{Cents: up.Cents, Unit: targetUnit}, true
	}

	var converted float64
	switch up.Unit + "->" + targetUnit {
	case "oz->100g":
		converted = up.Cents * (100.0 / gramsPerOunce)
	case "100g->oz":
		converted = up.Cents * (gramsPerOunce / 100.0)
	case "fl_oz->100ml":
		converted = up.Cents * (100.0 / mlPerFluidOunce)
	case "100ml->fl_oz":
		converted = up.Cents * (mlPerFluidOunce / 100.0)
	case "ft->m":
		converted = up.Cents / metersPerFoot
	case "m->ft":
		converted = up.Cents * metersPerFoot
	default:
		return nil, false
	}
	return &UnitPrice{Cents: converted, Unit: targetUnit}, true
}

// EffectiveMeasurementValueAndUnit returns the positive measurement value and unit
// resolved from variantMeas first, falling back to productMeas.
func EffectiveMeasurementValueAndUnit(variantMeas, productMeas Measurement) (*float64, *string) {
	m := EffectiveMeasurement(variantMeas, productMeas)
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

// EffectiveMeasurement returns variantMeas when it specifies a positive
// measurement, otherwise falling back to productMeas.
func EffectiveMeasurement(variantMeas, productMeas Measurement) Measurement {
	if hasPositiveMeasurement(variantMeas) {
		return variantMeas
	}
	return productMeas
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

// CalculateUnitPrice computes a normalized unit price in canonical comparison
// units from an item's minor-unit price and variant/product measurements.
// Returns nil when priceCents is nil or no positive measurement is available.
func CalculateUnitPrice(priceCents *int64, variantMeas, productMeas Measurement) *UnitPrice {
	if priceCents == nil {
		return nil
	}
	m := EffectiveMeasurement(variantMeas, productMeas)

	if m.WeightValue != nil && *m.WeightValue > 0 && m.WeightUnit != nil {
		if denom, unit := normalizeWeight(*m.WeightValue, *m.WeightUnit); denom > 0 {
			return &UnitPrice{
				Cents: float64(*priceCents) / denom,
				Unit:  unit,
			}
		}
	}
	if m.VolumeValue != nil && *m.VolumeValue > 0 && m.VolumeUnit != nil {
		if denom, unit := normalizeVolume(*m.VolumeValue, *m.VolumeUnit); denom > 0 {
			return &UnitPrice{
				Cents: float64(*priceCents) / denom,
				Unit:  unit,
			}
		}
	}
	if m.LengthValue != nil && *m.LengthValue > 0 && m.LengthUnit != nil {
		if denom, unit := normalizeLength(*m.LengthValue, *m.LengthUnit); denom > 0 {
			return &UnitPrice{
				Cents: float64(*priceCents) / denom,
				Unit:  unit,
			}
		}
	}
	if m.CountValue != nil && *m.CountValue > 0 && m.CountUnit != nil {
		if denom, unit := normalizeCount(*m.CountValue, *m.CountUnit); denom > 0 {
			return &UnitPrice{
				Cents: float64(*priceCents) / denom,
				Unit:  unit,
			}
		}
	}
	return nil
}

func normalizeWeight(val float64, unit string) (float64, string) {
	switch unit {
	case "oz":
		return val, "oz"
	case "lb":
		return val * 16, "oz"
	case "short_ton":
		return val * 32000, "oz"
	case "mg":
		return val / 100000, "100g"
	case "g":
		return val / 100, "100g"
	case "kg":
		return val * 10, "100g"
	case "t":
		return val * 10000, "100g"
	default:
		return 0, ""
	}
}

func normalizeVolume(val float64, unit string) (float64, string) {
	switch unit {
	case "fl_oz":
		return val, "fl_oz"
	case "tsp":
		return val / 6, "fl_oz"
	case "tbsp":
		return val * 0.5, "fl_oz"
	case "cup":
		return val * 8, "fl_oz"
	case "pt":
		return val * 16, "fl_oz"
	case "qt":
		return val * 32, "fl_oz"
	case "gal":
		return val * 128, "fl_oz"
	case "ml":
		return val / 100, "100ml"
	case "l":
		return val * 10, "100ml"
	default:
		return 0, ""
	}
}

func normalizeLength(val float64, unit string) (float64, string) {
	switch unit {
	case "in":
		return val / 12, "ft"
	case "ft":
		return val, "ft"
	case "yd":
		return val * 3, "ft"
	case "mi":
		return val * 5280, "ft"
	case "mm":
		return val / 1000, "m"
	case "cm":
		return val / 100, "m"
	case "m":
		return val, "m"
	case "km":
		return val * 1000, "m"
	default:
		return 0, ""
	}
}

func normalizeCount(val float64, unit string) (float64, string) {
	switch unit {
	case "ct":
		return val, "ct"
	default:
		return 0, ""
	}
}
