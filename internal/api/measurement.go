package api

import (
	"context"
	"database/sql"
	"fmt"
	"math"

	"itemized/internal/domain"
)

var measurementPatchKeys = []string{
	"volume_value", "volume_unit",
	"weight_value", "weight_unit",
	"length_value", "length_unit",
	"count_value", "count_unit",
}

func measurementFromSQL(
	vv sql.NullFloat64, vu sql.NullString,
	wv sql.NullFloat64, wu sql.NullString,
	lv sql.NullFloat64, lu sql.NullString,
	cv sql.NullFloat64, cu sql.NullString,
) domain.Measurement {
	return domain.Measurement{
		VolumeValue: nullFloatPtr(vv),
		VolumeUnit:  nullStrPtr(vu),
		WeightValue: nullFloatPtr(wv),
		WeightUnit:  nullStrPtr(wu),
		LengthValue: nullFloatPtr(lv),
		LengthUnit:  nullStrPtr(lu),
		CountValue:  nullFloatPtr(cv),
		CountUnit:   nullStrPtr(cu),
	}
}

// measurementArgs returns the 8 nullable column values in the standard order
// volume_value, volume_unit, weight_value, weight_unit, length_value,
// length_unit, count_value, count_unit.
func measurementArgs(m domain.Measurement) []any {
	return []any{
		m.VolumeValue, m.VolumeUnit,
		m.WeightValue, m.WeightUnit,
		m.LengthValue, m.LengthUnit,
		m.CountValue, m.CountUnit,
	}
}

func hasMeasurementPatchKeys(m map[string]any) bool {
	for _, key := range measurementPatchKeys {
		if _, ok := m[key]; ok {
			return true
		}
	}
	return false
}

func patchOptionalMeasurementFloat(m map[string]any, key string, current *float64) (*float64, error) {
	v, ok := m[key]
	if !ok {
		return current, nil
	}
	if v == nil {
		return nil, nil
	}
	f, ok := v.(float64)
	if !ok || math.IsNaN(f) || math.IsInf(f, 0) {
		return nil, fmt.Errorf("invalid %s", key)
	}
	return &f, nil
}

func patchOptionalMeasurementString(m map[string]any, key string, current *string) (*string, error) {
	v, ok := m[key]
	if !ok {
		return current, nil
	}
	if v == nil {
		return nil, nil
	}
	s, ok := v.(string)
	if !ok {
		return nil, fmt.Errorf("invalid %s", key)
	}
	if s == "" {
		return nil, nil
	}
	return &s, nil
}

// applyMeasurementPatch applies any measurement keys present in m onto current
// and validates the resulting measurement.
func applyMeasurementPatch(m map[string]any, current domain.Measurement) (domain.Measurement, bool, error) {
	if !hasMeasurementPatchKeys(m) {
		return current, false, nil
	}
	next := current
	var err error
	if next.VolumeValue, err = patchOptionalMeasurementFloat(m, "volume_value", current.VolumeValue); err != nil {
		return next, true, err
	}
	if next.VolumeUnit, err = patchOptionalMeasurementString(m, "volume_unit", current.VolumeUnit); err != nil {
		return next, true, err
	}
	if next.WeightValue, err = patchOptionalMeasurementFloat(m, "weight_value", current.WeightValue); err != nil {
		return next, true, err
	}
	if next.WeightUnit, err = patchOptionalMeasurementString(m, "weight_unit", current.WeightUnit); err != nil {
		return next, true, err
	}
	if next.LengthValue, err = patchOptionalMeasurementFloat(m, "length_value", current.LengthValue); err != nil {
		return next, true, err
	}
	if next.LengthUnit, err = patchOptionalMeasurementString(m, "length_unit", current.LengthUnit); err != nil {
		return next, true, err
	}
	if next.CountValue, err = patchOptionalMeasurementFloat(m, "count_value", current.CountValue); err != nil {
		return next, true, err
	}
	if next.CountUnit, err = patchOptionalMeasurementString(m, "count_unit", current.CountUnit); err != nil {
		return next, true, err
	}
	if err := domain.ValidateMeasurement(next); err != nil {
		return next, true, err
	}
	return next, true, nil
}

// firstPositiveMeasurementValueAndUnit returns the positive dimension of m, if any.
func firstPositiveMeasurementValueAndUnit(m domain.Measurement) (*float64, *string) {
	return domain.EffectiveMeasurementValueAndUnit(m, domain.Measurement{}, domain.Measurement{})
}

// hasUnitOnlyMeasurement reports whether m sets at least one unit with all values nil.
func hasUnitOnlyMeasurement(m domain.Measurement) bool {
	if m.VolumeValue != nil || m.WeightValue != nil || m.LengthValue != nil || m.CountValue != nil {
		return false
	}
	return (m.VolumeUnit != nil && *m.VolumeUnit != "") ||
		(m.WeightUnit != nil && *m.WeightUnit != "") ||
		(m.LengthUnit != nil && *m.LengthUnit != "") ||
		(m.CountUnit != nil && *m.CountUnit != "")
}

// preserveUnitClearValue returns a measurement carrying the prior positive
// dimension's unit with its value cleared to nil.
func preserveUnitClearValue(prior domain.Measurement) domain.Measurement {
	out := domain.Measurement{}
	if prior.VolumeValue != nil && *prior.VolumeValue > 0 && prior.VolumeUnit != nil && *prior.VolumeUnit != "" {
		out.VolumeUnit = prior.VolumeUnit
	}
	if prior.WeightValue != nil && *prior.WeightValue > 0 && prior.WeightUnit != nil && *prior.WeightUnit != "" {
		out.WeightUnit = prior.WeightUnit
	}
	if prior.LengthValue != nil && *prior.LengthValue > 0 && prior.LengthUnit != nil && *prior.LengthUnit != "" {
		out.LengthUnit = prior.LengthUnit
	}
	if prior.CountValue != nil && *prior.CountValue > 0 && prior.CountUnit != nil && *prior.CountUnit != "" {
		out.CountUnit = prior.CountUnit
	}
	return out
}

// itemMeasurementUpdateSQL sets all eight measurement columns and updated_at.
const itemMeasurementSelectCols = `i.volume_value, i.volume_unit, i.weight_value, i.weight_unit, i.length_value, i.length_unit, i.count_value, i.count_unit`

const productMeasurementSelectCols = `p.volume_value, p.volume_unit, p.weight_value, p.weight_unit, p.length_value, p.length_unit, p.count_value, p.count_unit`

const itemHasNoMeasurementSQL = `(volume_value IS NULL AND volume_unit IS NULL AND weight_value IS NULL AND weight_unit IS NULL AND length_value IS NULL AND length_unit IS NULL AND count_value IS NULL AND count_unit IS NULL)`

const variantHasMeasurementSQL = `EXISTS (
	SELECT 1 FROM variants v WHERE v.id = items.variant_id AND (
		(v.volume_value IS NOT NULL AND v.volume_value > 0 AND v.volume_unit IS NOT NULL AND v.volume_unit != '') OR
		(v.weight_value IS NOT NULL AND v.weight_value > 0 AND v.weight_unit IS NOT NULL AND v.weight_unit != '') OR
		(v.length_value IS NOT NULL AND v.length_value > 0 AND v.length_unit IS NOT NULL AND v.length_unit != '') OR
		(v.count_value IS NOT NULL AND v.count_value > 0 AND v.count_unit IS NOT NULL AND v.count_unit != '')
	)
)`

func backfillProductMeasurementTx(ctx context.Context, tx *sql.Tx, productID int64, prior domain.Measurement, now string) error {
	var valueCol, unitCol string
	var value *float64
	var unit *string
	switch {
	case prior.VolumeValue != nil && *prior.VolumeValue > 0 && prior.VolumeUnit != nil && *prior.VolumeUnit != "":
		valueCol, unitCol, value, unit = "volume_value", "volume_unit", prior.VolumeValue, prior.VolumeUnit
	case prior.WeightValue != nil && *prior.WeightValue > 0 && prior.WeightUnit != nil && *prior.WeightUnit != "":
		valueCol, unitCol, value, unit = "weight_value", "weight_unit", prior.WeightValue, prior.WeightUnit
	case prior.LengthValue != nil && *prior.LengthValue > 0 && prior.LengthUnit != nil && *prior.LengthUnit != "":
		valueCol, unitCol, value, unit = "length_value", "length_unit", prior.LengthValue, prior.LengthUnit
	case prior.CountValue != nil && *prior.CountValue > 0 && prior.CountUnit != nil && *prior.CountUnit != "":
		valueCol, unitCol, value, unit = "count_value", "count_unit", prior.CountValue, prior.CountUnit
	default:
		return nil
	}
	query := fmt.Sprintf(`
		UPDATE items
		SET %s = ?, %s = ?, updated_at = ?
		WHERE product_id = ? AND %s AND (variant_id IS NULL OR NOT %s)
	`, valueCol, unitCol, itemHasNoMeasurementSQL, variantHasMeasurementSQL)
	_, err := tx.ExecContext(ctx, query, value, unit, now, productID)
	return err
}
