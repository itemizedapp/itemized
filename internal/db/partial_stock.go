package db

import (
	"context"
	"database/sql"
	"math"
	"strings"
	"time"

	"itemized/internal/domain"
)

// Querier is satisfied by both *sql.DB and *sql.Tx.
type Querier interface {
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
}

// ProductPartialForecast summarizes partial-stock forecasting and projected
// replenishment shortages for a single product with track_partial_stock = 1.
type ProductPartialForecast struct {
	ProductForecast     *domain.DepletionForecast
	ItemForecasts       map[int64]*domain.DepletionForecast
	UnopenedCount       int
	OpenedForecasts     []*domain.DepletionForecast
	EffectiveStockCount *float64
	PhysicalShortage    int
	ProjectedShortage   int
}

type trackedProductMeta struct {
	id          int64
	minVal      *int
	leadDays    *int
	measurement domain.Measurement
}

func nullIntPtr(v sql.NullInt64) *int {
	if !v.Valid {
		return nil
	}
	x := int(v.Int64)
	return &x
}

func nullFloatPtr(v sql.NullFloat64) *float64 {
	if !v.Valid {
		return nil
	}
	x := v.Float64
	return &x
}

func nullStrPtr(v sql.NullString) *string {
	if !v.Valid || v.String == "" {
		return nil
	}
	x := v.String
	return &x
}

func scanMeasurement(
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

func int64Placeholders(ids []int64) (string, []any) {
	parts := make([]string, len(ids))
	args := make([]any, len(ids))
	for i, id := range ids {
		parts[i] = "?"
		args[i] = id
	}
	return strings.Join(parts, ","), args
}

// LoadPartialStockForecasts batch-loads historical consumption samples and
// active unconsumed items only for products with track_partial_stock = 1.
// When productIDs is nil/empty, all opted-in products are loaded; otherwise it
// filters to the supplied productIDs. If no opted-in products match, it returns
// an empty map without issuing history or item queries.
func LoadPartialStockForecasts(ctx context.Context, q Querier, productIDs []int64, today time.Time) (map[int64]*ProductPartialForecast, error) {
	result := make(map[int64]*ProductPartialForecast)

	prodQuery := `
		SELECT p.id, p.minimum_value, p.replenish_lead_days,
		       p.volume_value, p.volume_unit, p.weight_value, p.weight_unit,
		       p.length_value, p.length_unit, p.count_value, p.count_unit
		FROM products p
		WHERE p.track_partial_stock = 1
	`
	var prodArgs []any
	if len(productIDs) > 0 {
		ph, args := int64Placeholders(productIDs)
		prodQuery += ` AND p.id IN (` + ph + `)`
		prodArgs = args
	}

	pRows, err := q.QueryContext(ctx, prodQuery, prodArgs...)
	if err != nil {
		return nil, err
	}
	tracked := make(map[int64]trackedProductMeta)
	trackedIDs := make([]int64, 0)
	for pRows.Next() {
		var meta trackedProductMeta
		var minVal, leadDays sql.NullInt64
		var vv, wv, lv, cv sql.NullFloat64
		var vu, wu, lu, cu sql.NullString
		if err := pRows.Scan(
			&meta.id, &minVal, &leadDays,
			&vv, &vu, &wv, &wu, &lv, &lu, &cv, &cu,
		); err != nil {
			pRows.Close()
			return nil, err
		}
		meta.minVal = nullIntPtr(minVal)
		meta.leadDays = nullIntPtr(leadDays)
		meta.measurement = scanMeasurement(vv, vu, wv, wu, lv, lu, cv, cu)
		tracked[meta.id] = meta
		trackedIDs = append(trackedIDs, meta.id)
	}
	if err := pRows.Err(); err != nil {
		pRows.Close()
		return nil, err
	}
	pRows.Close()

	if len(trackedIDs) == 0 {
		return result, nil
	}

	ph, idArgs := int64Placeholders(trackedIDs)

	// Query up to 10 most recent eligible 'used' items per tracked product.
	histQuery := `
		WITH ranked AS (
			SELECT i.product_id, i.opened_on_date, i.consumed_on_date,
			       i.volume_value, i.volume_unit, i.weight_value, i.weight_unit,
			       i.length_value, i.length_unit, i.count_value, i.count_unit,
			       v.volume_value AS v_vv, v.volume_unit AS v_vu,
			       v.weight_value AS v_wv, v.weight_unit AS v_wu,
			       v.length_value AS v_lv, v.length_unit AS v_lu,
			       v.count_value AS v_cv, v.count_unit AS v_cu,
			       ROW_NUMBER() OVER (PARTITION BY i.product_id ORDER BY i.consumed_on_date DESC, i.id DESC) AS rn
			FROM items i
			LEFT JOIN variants v ON v.id = i.variant_id
			WHERE i.product_id IN (` + ph + `)
			  AND i.consumed_on_date IS NOT NULL
			  AND i.consumed_reason = 'used'
			  AND i.opened_on_date IS NOT NULL
			  AND i.opened_on_date != ''
			  AND i.consumed_on_date >= i.opened_on_date
		)
		SELECT product_id, opened_on_date, consumed_on_date,
		       volume_value, volume_unit, weight_value, weight_unit,
		       length_value, length_unit, count_value, count_unit,
		       v_vv, v_vu, v_wv, v_wu, v_lv, v_lu, v_cv, v_cu
		FROM ranked
		WHERE rn <= ?
		ORDER BY product_id ASC, rn ASC
	`
	histArgs := append(append([]any{}, idArgs...), domain.MaxConsumptionHistorySamples)
	hRows, err := q.QueryContext(ctx, histQuery, histArgs...)
	if err != nil {
		return nil, err
	}
	samplesByProduct := make(map[int64][]domain.ConsumptionSample, len(trackedIDs))
	for hRows.Next() {
		var pid int64
		var openStr, consStr string
		var ivv, iwv, ilv, icv, vvv, vwv, vlv, vcv sql.NullFloat64
		var ivu, iwu, ilu, icu, vvu, vwu, vlu, vcu sql.NullString
		if err := hRows.Scan(
			&pid, &openStr, &consStr,
			&ivv, &ivu, &iwv, &iwu, &ilv, &ilu, &icv, &icu,
			&vvv, &vvu, &vwv, &vwu, &vlv, &vlu, &vcv, &vcu,
		); err != nil {
			hRows.Close()
			return nil, err
		}
		openedOn, err1 := domain.ParseDate(openStr)
		consumedOn, err2 := domain.ParseDate(consStr)
		if err1 != nil || err2 != nil || openedOn == nil || consumedOn == nil {
			continue
		}
		meta := tracked[pid]
		itemMeas := scanMeasurement(ivv, ivu, iwv, iwu, ilv, ilu, icv, icu)
		varMeas := scanMeasurement(vvv, vvu, vwv, vwu, vlv, vlu, vcv, vcu)
		samplesByProduct[pid] = append(samplesByProduct[pid], domain.ConsumptionSample{
			OpenedOn:    *openedOn,
			ConsumedOn:  *consumedOn,
			Measurement: domain.EffectiveMeasurement(itemMeas, varMeas, meta.measurement),
		})
	}
	if err := hRows.Err(); err != nil {
		hRows.Close()
		return nil, err
	}
	hRows.Close()

	// Initialize result entries for every tracked product (even with 0 stock).
	inStockCount := make(map[int64]int, len(trackedIDs))
	openedOrder := make(map[int64][]int64, len(trackedIDs))
	for _, id := range trackedIDs {
		result[id] = &ProductPartialForecast{
			ItemForecasts: make(map[int64]*domain.DepletionForecast),
		}
	}

	// Query all unconsumed items for tracked products.
	itemQuery := `
		SELECT i.id, i.product_id, i.opened_on_date, i.remaining_percent, i.remaining_updated_at,
		       i.volume_value, i.volume_unit, i.weight_value, i.weight_unit,
		       i.length_value, i.length_unit, i.count_value, i.count_unit,
		       v.volume_value, v.volume_unit, v.weight_value, v.weight_unit,
		       v.length_value, v.length_unit, v.count_value, v.count_unit
		FROM items i
		LEFT JOIN variants v ON v.id = i.variant_id
		WHERE i.product_id IN (` + ph + `) AND i.consumed_on_date IS NULL
		ORDER BY i.product_id ASC, i.id ASC
	`
	iRows, err := q.QueryContext(ctx, itemQuery, idArgs...)
	if err != nil {
		return nil, err
	}
	for iRows.Next() {
		var itemID, pid int64
		var openedStr, remUpdStr sql.NullString
		var remPct sql.NullInt64
		var ivv, iwv, ilv, icv, vvv, vwv, vlv, vcv sql.NullFloat64
		var ivu, iwu, ilu, icu, vvu, vwu, vlu, vcu sql.NullString
		if err := iRows.Scan(
			&itemID, &pid, &openedStr, &remPct, &remUpdStr,
			&ivv, &ivu, &iwv, &iwu, &ilv, &ilu, &icv, &icu,
			&vvv, &vvu, &vwv, &vwu, &vlv, &vlu, &vcv, &vcu,
		); err != nil {
			iRows.Close()
			return nil, err
		}
		pf := result[pid]
		inStockCount[pid]++

		if !openedStr.Valid || openedStr.String == "" {
			pf.UnopenedCount++
			continue
		}
		openedOn, err := domain.ParseDate(openedStr.String)
		if err != nil || openedOn == nil {
			pf.UnopenedCount++
			continue
		}
		var remUpdatedAt *time.Time
		if remUpdStr.Valid && remUpdStr.String != "" {
			remUpdatedAt, _ = domain.ParseDate(remUpdStr.String)
		}
		meta := tracked[pid]
		itemMeas := scanMeasurement(ivv, ivu, iwv, iwu, ilv, ilu, icv, icu)
		varMeas := scanMeasurement(vvv, vvu, vwv, vwu, vlv, vlu, vcv, vcu)
		fc := domain.CalculateItemDepletionForecast(domain.OpenedItemInput{
			ItemID:             itemID,
			OpenedOn:           *openedOn,
			RemainingPercent:   nullIntPtr(remPct),
			RemainingUpdatedAt: remUpdatedAt,
			Measurement:        domain.EffectiveMeasurement(itemMeas, varMeas, meta.measurement),
		}, samplesByProduct[pid], today)
		fcCopy := fc
		pf.ItemForecasts[itemID] = &fcCopy
		pf.OpenedForecasts = append(pf.OpenedForecasts, &fcCopy)
		openedOrder[pid] = append(openedOrder[pid], itemID)
	}
	if err := iRows.Err(); err != nil {
		iRows.Close()
		return nil, err
	}
	iRows.Close()

	for _, id := range trackedIDs {
		meta := tracked[id]
		pf := result[id]
		pf.ProductForecast = domain.SoonestDepletionForecast(pf.ItemForecasts, openedOrder[id])
		if inStockCount[id] > 0 {
			sum := float64(pf.UnopenedCount)
			for _, f := range pf.OpenedForecasts {
				if f == nil {
					sum += 1.0
				} else {
					sum += float64(f.EstimatedRemainingPercent) / 100.0
				}
			}
			rounded := math.Round(sum*100) / 100
			pf.EffectiveStockCount = &rounded
		}
		pf.PhysicalShortage, pf.ProjectedShortage = domain.ProjectedShortage(
			inStockCount[id],
			meta.minVal,
			true,
			meta.leadDays,
			pf.UnopenedCount,
			pf.OpenedForecasts,
			today,
		)
	}
	return result, nil
}
