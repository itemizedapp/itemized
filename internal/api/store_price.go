package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strings"
	"time"

	"itemized/internal/domain"
)

type PriceHistorySummaryItem struct {
	PriceCents               int64    `json:"price_cents"`
	StoreID                  *int64   `json:"store_id"`
	StoreName                string   `json:"store_name,omitempty"`
	PurchasedOnDate          string   `json:"purchased_on_date"`
	VariantID                *int64   `json:"variant_id"`
	VariantName              string   `json:"variant_name,omitempty"`
	UnitPriceCents           *float64 `json:"unit_price_cents"`
	UnitPriceUnit            *string  `json:"unit_price_unit"`
	MeasurementValue         *float64 `json:"measurement_value,omitempty"`
	MeasurementUnit          *string  `json:"measurement_unit,omitempty"`
	ComparableUnitPriceCents *float64 `json:"comparable_unit_price_cents,omitempty"`
	ComparableUnitPriceUnit  *string  `json:"comparable_unit_price_unit,omitempty"`
}

type PriceHistoryEntry struct {
	PurchasedOnDate          string   `json:"purchased_on_date"`
	StoreID                  *int64   `json:"store_id"`
	StoreName                string   `json:"store_name,omitempty"`
	VariantID                *int64   `json:"variant_id"`
	VariantName              string   `json:"variant_name,omitempty"`
	Quantity                 int      `json:"quantity"`
	PriceCents               *int64   `json:"price_cents"`
	UnitPriceCents           *float64 `json:"unit_price_cents"`
	UnitPriceUnit            *string  `json:"unit_price_unit"`
	MeasurementValue         *float64 `json:"measurement_value,omitempty"`
	MeasurementUnit          *string  `json:"measurement_unit,omitempty"`
	ComparableUnitPriceCents *float64 `json:"comparable_unit_price_cents,omitempty"`
	ComparableUnitPriceUnit  *string  `json:"comparable_unit_price_unit,omitempty"`
}

type PriceHistory struct {
	LastPurchase *PriceHistorySummaryItem `json:"last_purchase"`
	LowestPrice  *PriceHistorySummaryItem `json:"lowest_price"`
	Entries      []PriceHistoryEntry      `json:"entries"`
}

type PriceHistoryTrend struct {
	Basis         string  `json:"basis"`
	Unit          *string `json:"unit"`
	Direction     string  `json:"direction"`
	PercentChange float64 `json:"percent_change"`
	PriorAvg      float64 `json:"prior_avg"`
	Latest        float64 `json:"latest"`
	PriorCount    int     `json:"prior_count"`
}

type PriceHistoryStoreSummary struct {
	StoreID           int64                   `json:"store_id"`
	StoreName         string                  `json:"store_name"`
	Latest            PriceHistorySummaryItem `json:"latest"`
	Lowest            PriceHistorySummaryItem `json:"lowest"`
	LastPurchasedDate string                  `json:"last_purchased_date"`
	EntryCount        int                     `json:"entry_count"`
}

type ProductPriceHistoryResponse struct {
	Range              string                     `json:"range"`
	HasAnyEntries      bool                       `json:"has_any_entries"`
	TotalPricedEntries int                        `json:"total_priced_entries"`
	ComparisonBasis    string                     `json:"comparison_basis"`
	ComparisonUnit     *string                    `json:"comparison_unit"`
	UnitTrendStatus    string                     `json:"unit_trend_status"`
	LastPurchase       *PriceHistorySummaryItem   `json:"last_purchase"`
	LowestPrice        *PriceHistorySummaryItem   `json:"lowest_price"`
	Trend              *PriceHistoryTrend         `json:"trend"`
	Deal               *string                    `json:"deal"`
	StoreSummaries     []PriceHistoryStoreSummary `json:"store_summaries"`
	Entries            []PriceHistoryEntry        `json:"entries"`
}

const maxPriceHistoryEntries = 50

// ShoppingCheaperStore describes a recent cross-store price advantage.
type ShoppingCheaperStore struct {
	StoreID         *int64   `json:"store_id"`
	StoreName       string   `json:"store_name"`
	PriceCents      int64    `json:"price_cents"`
	PurchasedOnDate string   `json:"purchased_on_date"`
	UnitPriceCents  *float64 `json:"unit_price_cents"`
	UnitPriceUnit   *string  `json:"unit_price_unit"`
	ComparedBy      string   `json:"compared_by"`
	SavingsPercent  float64  `json:"savings_percent"`
}

// ShoppingPriceHint is the lightweight historical price context attached to
// shopping list and cart products.
type ShoppingPriceHint struct {
	LastPriceCents        int64                 `json:"last_price_cents"`
	LastStoreID           *int64                `json:"last_store_id"`
	LastStoreName         string                `json:"last_store_name,omitempty"`
	LastPurchasedOnDate   string                `json:"last_purchased_on_date"`
	FromSelectedStore     bool                  `json:"from_selected_store"`
	LowestPriceCents      int64                 `json:"lowest_price_cents"`
	LowestStoreID         *int64                `json:"lowest_store_id"`
	LowestStoreName       string                `json:"lowest_store_name,omitempty"`
	LowestPurchasedOnDate string                `json:"lowest_purchased_on_date"`
	CheaperStore          *ShoppingCheaperStore `json:"cheaper_store"`
}

type shoppingPricePoint struct {
	storeID         *int64
	storeName       string
	priceCents      int64
	purchasedOnDate string
	unitPriceCents  *float64
	unitPriceUnit   *string
}

type shoppingPriceAccumulator struct {
	last        *shoppingPricePoint
	lowest      *shoppingPricePoint
	storeLatest map[int64]*shoppingPricePoint
}

const shoppingPriceHintChunkSize = 400

// buildShoppingPriceHints computes price context for the supplied products in a
// single batched pass (chunked to stay well under SQLite's parameter limit).
func (s *Server) buildShoppingPriceHints(ctx context.Context, productIDs map[int64]struct{}, selectedStoreID *int64) (map[int64]*ShoppingPriceHint, error) {
	hints := make(map[int64]*ShoppingPriceHint, len(productIDs))
	if len(productIDs) == 0 {
		return hints, nil
	}

	ids := make([]int64, 0, len(productIDs))
	for id := range productIDs {
		ids = append(ids, id)
	}
	sort.Slice(ids, func(i, j int) bool { return ids[i] < ids[j] })

	accumulators := make(map[int64]*shoppingPriceAccumulator, len(ids))
	for start := 0; start < len(ids); start += shoppingPriceHintChunkSize {
		end := start + shoppingPriceHintChunkSize
		if end > len(ids) {
			end = len(ids)
		}
		if err := s.loadShoppingPriceHintRows(ctx, ids[start:end], accumulators); err != nil {
			return nil, err
		}
	}

	for id, acc := range accumulators {
		if hint := acc.buildHint(selectedStoreID); hint != nil {
			hints[id] = hint
		}
	}
	return hints, nil
}

func (s *Server) loadShoppingPriceHintRows(ctx context.Context, productIDs []int64, accumulators map[int64]*shoppingPriceAccumulator) error {
	placeholders := strings.TrimSuffix(strings.Repeat("?,", len(productIDs)), ",")
	args := make([]any, len(productIDs))
	for i, id := range productIDs {
		args[i] = id
	}

	rows, err := s.DB.QueryContext(ctx, fmt.Sprintf(`
		SELECT i.product_id,
		       COALESCE(NULLIF(i.purchased_on_date, ''), substr(i.created_at, 1, 10)) AS eff_date,
		       i.store_id, COALESCE(sl.name, ''), i.price_cents,
		       i.volume_value, i.volume_unit, i.weight_value, i.weight_unit, i.length_value, i.length_unit,
		       i.count_value, i.count_unit,
		       v.volume_value, v.volume_unit, v.weight_value, v.weight_unit, v.length_value, v.length_unit,
		       v.count_value, v.count_unit,
		       p.volume_value, p.volume_unit, p.weight_value, p.weight_unit, p.length_value, p.length_unit,
		       p.count_value, p.count_unit
		FROM items i
		JOIN products p ON p.id = i.product_id
		LEFT JOIN store_layouts sl ON sl.id = i.store_id
		LEFT JOIN variants v ON v.id = i.variant_id
		WHERE i.product_id IN (%s) AND i.price_cents IS NOT NULL
		ORDER BY eff_date DESC, i.id DESC
	`, placeholders), args...)
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var productID, priceCents int64
		var effDate, storeName string
		var storeID sql.NullInt64
		var iVolVal, iWtVal, iLenVal, iCntVal, vVolVal, vWtVal, vLenVal, vCntVal, pVolVal, pWtVal, pLenVal, pCntVal sql.NullFloat64
		var iVolUnit, iWtUnit, iLenUnit, iCntUnit, vVolUnit, vWtUnit, vLenUnit, vCntUnit, pVolUnit, pWtUnit, pLenUnit, pCntUnit sql.NullString
		if err := rows.Scan(
			&productID, &effDate, &storeID, &storeName, &priceCents,
			&iVolVal, &iVolUnit, &iWtVal, &iWtUnit, &iLenVal, &iLenUnit,
			&iCntVal, &iCntUnit,
			&vVolVal, &vVolUnit, &vWtVal, &vWtUnit, &vLenVal, &vLenUnit,
			&vCntVal, &vCntUnit,
			&pVolVal, &pVolUnit, &pWtVal, &pWtUnit, &pLenVal, &pLenUnit,
			&pCntVal, &pCntUnit,
		); err != nil {
			return err
		}

		itemMeas := domain.Measurement{
			VolumeValue: nullFloat64Ptr(iVolVal),
			VolumeUnit:  nullStringPtr(iVolUnit),
			WeightValue: nullFloat64Ptr(iWtVal),
			WeightUnit:  nullStringPtr(iWtUnit),
			LengthValue: nullFloat64Ptr(iLenVal),
			LengthUnit:  nullStringPtr(iLenUnit),
			CountValue:  nullFloat64Ptr(iCntVal),
			CountUnit:   nullStringPtr(iCntUnit),
		}
		varMeas := domain.Measurement{
			VolumeValue: nullFloat64Ptr(vVolVal),
			VolumeUnit:  nullStringPtr(vVolUnit),
			WeightValue: nullFloat64Ptr(vWtVal),
			WeightUnit:  nullStringPtr(vWtUnit),
			LengthValue: nullFloat64Ptr(vLenVal),
			LengthUnit:  nullStringPtr(vLenUnit),
			CountValue:  nullFloat64Ptr(vCntVal),
			CountUnit:   nullStringPtr(vCntUnit),
		}
		prodMeas := domain.Measurement{
			VolumeValue: nullFloat64Ptr(pVolVal),
			VolumeUnit:  nullStringPtr(pVolUnit),
			WeightValue: nullFloat64Ptr(pWtVal),
			WeightUnit:  nullStringPtr(pWtUnit),
			LengthValue: nullFloat64Ptr(pLenVal),
			LengthUnit:  nullStringPtr(pLenUnit),
			CountValue:  nullFloat64Ptr(pCntVal),
			CountUnit:   nullStringPtr(pCntUnit),
		}

		var unitCents *float64
		var unitName *string
		if up := domain.CalculateUnitPrice(&priceCents, itemMeas, varMeas, prodMeas); up != nil {
			c := up.Cents
			u := up.Unit
			unitCents = &c
			unitName = &u
		}

		point := &shoppingPricePoint{
			storeID:         nullInt64Ptr(storeID),
			storeName:       storeName,
			priceCents:      priceCents,
			purchasedOnDate: effDate,
			unitPriceCents:  unitCents,
			unitPriceUnit:   unitName,
		}

		acc := accumulators[productID]
		if acc == nil {
			acc = &shoppingPriceAccumulator{storeLatest: make(map[int64]*shoppingPricePoint)}
			accumulators[productID] = acc
		}
		if acc.last == nil {
			acc.last = point
		}
		if acc.lowest == nil || point.priceCents < acc.lowest.priceCents {
			acc.lowest = point
		}
		if point.storeID != nil {
			if _, ok := acc.storeLatest[*point.storeID]; !ok {
				acc.storeLatest[*point.storeID] = point
			}
		}
	}
	return rows.Err()
}

func (a *shoppingPriceAccumulator) buildHint(selectedStoreID *int64) *ShoppingPriceHint {
	if a.last == nil {
		return nil
	}

	reference := a.last
	fromSelectedStore := false
	if selectedStoreID != nil {
		if latest, ok := a.storeLatest[*selectedStoreID]; ok {
			reference = latest
			fromSelectedStore = true
		}
	}

	hint := &ShoppingPriceHint{
		LastPriceCents:        reference.priceCents,
		LastStoreID:           reference.storeID,
		LastStoreName:         reference.storeName,
		LastPurchasedOnDate:   reference.purchasedOnDate,
		FromSelectedStore:     fromSelectedStore,
		LowestPriceCents:      a.lowest.priceCents,
		LowestStoreID:         a.lowest.storeID,
		LowestStoreName:       a.lowest.storeName,
		LowestPurchasedOnDate: a.lowest.purchasedOnDate,
	}
	if selectedStoreID == nil {
		return hint
	}

	var best *shoppingPricePoint
	var bestComparedBy string
	bestSavings := 0.0
	for storeID, candidate := range a.storeLatest {
		if reference.storeID != nil && storeID == *reference.storeID {
			continue
		}
		comparedBy, savings, ok := compareShoppingPricePoints(reference, candidate)
		if !ok || savings < 0.10 {
			continue
		}
		if savings > bestSavings+1e-9 {
			best = candidate
			bestComparedBy = comparedBy
			bestSavings = savings
		}
	}
	if best != nil {
		hint.CheaperStore = &ShoppingCheaperStore{
			StoreID:         best.storeID,
			StoreName:       best.storeName,
			PriceCents:      best.priceCents,
			PurchasedOnDate: best.purchasedOnDate,
			UnitPriceCents:  best.unitPriceCents,
			UnitPriceUnit:   best.unitPriceUnit,
			ComparedBy:      bestComparedBy,
			SavingsPercent:  math.Round(bestSavings*1000) / 10,
		}
	}
	return hint
}

func compareShoppingPricePoints(reference, candidate *shoppingPricePoint) (string, float64, bool) {
	if reference.unitPriceCents != nil && candidate.unitPriceCents != nil &&
		reference.unitPriceUnit != nil && candidate.unitPriceUnit != nil {
		if *reference.unitPriceUnit == *candidate.unitPriceUnit {
			return "unit_price", shoppingPriceSavings(*reference.unitPriceCents, *candidate.unitPriceCents), true
		}
		if converted, ok := domain.ConvertUnitPrice(&domain.UnitPrice{
			Cents: *candidate.unitPriceCents,
			Unit:  *candidate.unitPriceUnit,
		}, *reference.unitPriceUnit); ok {
			return "unit_price", shoppingPriceSavings(*reference.unitPriceCents, converted.Cents), true
		}
		return "", 0, false
	}
	if reference.unitPriceCents == nil && candidate.unitPriceCents == nil {
		return "item_price", shoppingPriceSavings(float64(reference.priceCents), float64(candidate.priceCents)), true
	}
	return "", 0, false
}

func shoppingPriceSavings(reference, candidate float64) float64 {
	if reference <= 0 {
		return 0
	}
	return (reference - candidate) / reference
}

func nullFloat64Ptr(n sql.NullFloat64) *float64 {
	if !n.Valid {
		return nil
	}
	v := n.Float64
	return &v
}

func nullStringPtr(n sql.NullString) *string {
	if !n.Valid {
		return nil
	}
	v := n.String
	return &v
}

func storeExists(ctx context.Context, exec sqlExecer, storeID int64) (bool, error) {
	if storeID <= 0 {
		return false, nil
	}
	var count int
	if err := exec.QueryRowContext(ctx, `SELECT COUNT(1) FROM store_layouts WHERE id = ?`, storeID).Scan(&count); err != nil {
		return false, err
	}
	return count > 0, nil
}

func validateOptionalStoreAndPrice(ctx context.Context, exec sqlExecer, storeID *int64, priceCents *int64) error {
	if storeID != nil {
		if *storeID <= 0 {
			return errors.New("invalid store_id")
		}
		ok, err := storeExists(ctx, exec, *storeID)
		if err != nil {
			return fmt.Errorf("validate store_id: %w", err)
		}
		if !ok {
			return errors.New("store_id not found")
		}
	}
	if priceCents != nil && *priceCents < 0 {
		return errors.New("price cannot be negative")
	}
	return nil
}

func patchOptionalStoreID(ctx context.Context, exec sqlExecer, m map[string]any, key string, current *int64) (*int64, error) {
	v, ok := m[key]
	if !ok {
		return current, nil
	}
	if v == nil {
		return nil, nil
	}
	f, ok := v.(float64)
	if !ok || math.IsNaN(f) || math.IsInf(f, 0) || f != math.Trunc(f) || f <= 0 {
		return nil, errors.New("invalid store_id")
	}
	id := int64(f)
	exists, err := storeExists(ctx, exec, id)
	if err != nil {
		return nil, fmt.Errorf("validate store_id: %w", err)
	}
	if !exists {
		return nil, errors.New("store_id not found")
	}
	return &id, nil
}

func patchOptionalPriceCents(m map[string]any, key string, current *int64) (*int64, error) {
	v, ok := m[key]
	if !ok {
		return current, nil
	}
	if v == nil {
		return nil, nil
	}
	f, ok := v.(float64)
	if !ok || math.IsNaN(f) || math.IsInf(f, 0) || f != math.Trunc(f) || f < 0 {
		return nil, errors.New("price cannot be negative or non-integer")
	}
	cents := int64(f)
	return &cents, nil
}

func (s *Server) buildProductPriceHistory(ctx context.Context, p *Product, variants []Variant) (PriceHistory, error) {
	res, err := s.computeProductPriceHistory(ctx, p, variants, "all", maxPriceHistoryEntries)
	if err != nil {
		return PriceHistory{Entries: []PriceHistoryEntry{}}, err
	}
	return PriceHistory{
		LastPurchase: res.LastPurchase,
		LowestPrice:  res.LowestPrice,
		Entries:      res.Entries,
	}, nil
}

var errInvalidPriceHistoryRange = errors.New("range must be one of 3m, 1y, or all")

func parsePriceHistoryRange(raw string) (string, string, error) {
	r := strings.ToLower(strings.TrimSpace(raw))
	if r == "" || r == "all" {
		return "all", "", nil
	}
	now := time.Now().UTC()
	switch r {
	case "3m":
		return "3m", now.AddDate(0, -3, 0).Format(domain.DateLayout), nil
	case "1y":
		return "1y", now.AddDate(-1, 0, 0).Format(domain.DateLayout), nil
	default:
		return "", "", errInvalidPriceHistoryRange
	}
}

func summaryItemFromEntry(e PriceHistoryEntry) *PriceHistorySummaryItem {
	if e.PriceCents == nil {
		return nil
	}
	return &PriceHistorySummaryItem{
		PriceCents:               *e.PriceCents,
		StoreID:                  e.StoreID,
		StoreName:                e.StoreName,
		PurchasedOnDate:          e.PurchasedOnDate,
		VariantID:                e.VariantID,
		VariantName:              e.VariantName,
		UnitPriceCents:           e.UnitPriceCents,
		UnitPriceUnit:            e.UnitPriceUnit,
		MeasurementValue:         e.MeasurementValue,
		MeasurementUnit:          e.MeasurementUnit,
		ComparableUnitPriceCents: e.ComparableUnitPriceCents,
		ComparableUnitPriceUnit:  e.ComparableUnitPriceUnit,
	}
}

func (s *Server) computeProductPriceHistory(ctx context.Context, p *Product, variants []Variant, rangeParam string, limitEntries int) (ProductPriceHistoryResponse, error) {
	normRange, cutoffDate, err := parsePriceHistoryRange(rangeParam)
	if err != nil {
		return ProductPriceHistoryResponse{}, err
	}

	varMeasMap := make(map[int64]domain.Measurement, len(variants))
	for _, v := range variants {
		varMeasMap[v.ID] = domain.Measurement{
			VolumeValue: v.VolumeValue,
			VolumeUnit:  v.VolumeUnit,
			WeightValue: v.WeightValue,
			WeightUnit:  v.WeightUnit,
			LengthValue: v.LengthValue,
			LengthUnit:  v.LengthUnit,
			CountValue:  v.CountValue,
			CountUnit:   v.CountUnit,
		}
	}
	prodMeas := domain.Measurement{
		VolumeValue: p.VolumeValue,
		VolumeUnit:  p.VolumeUnit,
		WeightValue: p.WeightValue,
		WeightUnit:  p.WeightUnit,
		LengthValue: p.LengthValue,
		LengthUnit:  p.LengthUnit,
		CountValue:  p.CountValue,
		CountUnit:   p.CountUnit,
	}

	rows, err := s.DB.QueryContext(ctx, `
		SELECT COALESCE(NULLIF(i.purchased_on_date, ''), substr(i.created_at, 1, 10)) AS eff_date,
		       i.store_id, COALESCE(sl.name, ''),
		       i.variant_id, COALESCE(v.name, ''),
		       i.price_cents,
		       i.volume_value, i.volume_unit, i.weight_value, i.weight_unit,
		       i.length_value, i.length_unit, i.count_value, i.count_unit
		FROM items i
		LEFT JOIN store_layouts sl ON sl.id = i.store_id
		LEFT JOIN variants v ON v.id = i.variant_id
		WHERE i.product_id = ? AND (i.price_cents IS NOT NULL OR i.store_id IS NOT NULL)
		ORDER BY eff_date DESC, i.id DESC
	`, p.ID)
	if err != nil {
		return ProductPriceHistoryResponse{}, err
	}
	defer rows.Close()

	type groupKey struct {
		date       string
		hasStore   bool
		storeID    int64
		hasVariant bool
		variantID  int64
		hasPrice   bool
		priceCents int64
		hasMeas    bool
		measValue  float64
		measUnit   string
	}

	allGrouped := []PriceHistoryEntry{}
	groupIdx := make(map[groupKey]int)

	for rows.Next() {
		var effDate, storeName, varName string
		var storeID, varID, priceCents sql.NullInt64
		var iVolV, iWtV, iLenV, iCntV sql.NullFloat64
		var iVolU, iWtU, iLenU, iCntU sql.NullString
		if err := rows.Scan(&effDate, &storeID, &storeName, &varID, &varName, &priceCents,
			&iVolV, &iVolU, &iWtV, &iWtU, &iLenV, &iLenU, &iCntV, &iCntU); err != nil {
			return ProductPriceHistoryResponse{}, err
		}

		sidPtr := nullInt64Ptr(storeID)
		vidPtr := nullInt64Ptr(varID)
		pricePtr := nullInt64Ptr(priceCents)

		itemMeas := measurementFromSQL(iVolV, iVolU, iWtV, iWtU, iLenV, iLenU, iCntV, iCntU)
		var varMeas domain.Measurement
		if vidPtr != nil {
			varMeas = varMeasMap[*vidPtr]
		}
		up := domain.CalculateUnitPrice(pricePtr, itemMeas, varMeas, prodMeas)
		var upCents *float64
		var upUnit *string
		if up != nil {
			c := up.Cents
			u := up.Unit
			upCents = &c
			upUnit = &u
		}
		measVal, measUnit := domain.EffectiveMeasurementValueAndUnit(itemMeas, varMeas, prodMeas)

		key := groupKey{
			date:       effDate,
			hasStore:   storeID.Valid,
			storeID:    storeID.Int64,
			hasVariant: varID.Valid,
			variantID:  varID.Int64,
			hasPrice:   priceCents.Valid,
			priceCents: priceCents.Int64,
		}
		if measVal != nil && measUnit != nil {
			key.hasMeas = true
			key.measValue = *measVal
			key.measUnit = *measUnit
		}
		if idx, exists := groupIdx[key]; exists {
			allGrouped[idx].Quantity++
		} else {
			groupIdx[key] = len(allGrouped)
			allGrouped = append(allGrouped, PriceHistoryEntry{
				PurchasedOnDate:  effDate,
				StoreID:          sidPtr,
				StoreName:        storeName,
				VariantID:        vidPtr,
				VariantName:      varName,
				Quantity:         1,
				PriceCents:       pricePtr,
				UnitPriceCents:   upCents,
				UnitPriceUnit:    upUnit,
				MeasurementValue: measVal,
				MeasurementUnit:  measUnit,
			})
		}
	}
	if err := rows.Err(); err != nil {
		return ProductPriceHistoryResponse{}, err
	}

	hasAnyEntries := len(allGrouped) > 0
	totalPricedEntries := 0
	filteredEntries := make([]PriceHistoryEntry, 0, len(allGrouped))
	for _, entry := range allGrouped {
		if entry.PriceCents != nil {
			totalPricedEntries++
		}
		if cutoffDate == "" || entry.PurchasedOnDate >= cutoffDate {
			filteredEntries = append(filteredEntries, entry)
		}
	}

	pricedIdxs := make([]int, 0, len(filteredEntries))
	for i := range filteredEntries {
		if filteredEntries[i].PriceCents != nil {
			pricedIdxs = append(pricedIdxs, i)
		}
	}

	resp := ProductPriceHistoryResponse{
		Range:              normRange,
		HasAnyEntries:      hasAnyEntries,
		TotalPricedEntries: totalPricedEntries,
		ComparisonBasis:    "item_price",
		UnitTrendStatus:    "insufficient_history",
		StoreSummaries:     []PriceHistoryStoreSummary{},
		Entries:            filteredEntries,
	}

	if len(pricedIdxs) == 1 {
		idx := pricedIdxs[0]
		e := &filteredEntries[idx]
		if e.UnitPriceCents != nil && e.UnitPriceUnit != nil {
			u := *e.UnitPriceUnit
			c := *e.UnitPriceCents
			e.ComparableUnitPriceCents = &c
			e.ComparableUnitPriceUnit = &u
			resp.ComparisonBasis = "unit_price"
			resp.ComparisonUnit = &u
		}
		resp.LastPurchase = summaryItemFromEntry(*e)
		resp.LowestPrice = summaryItemFromEntry(*e)
	} else if len(pricedIdxs) >= 2 {
		latestIdx := pricedIdxs[0]
		latest := filteredEntries[latestIdx]

		hasComparablePrior := false
		var targetUnit string
		if latest.UnitPriceCents != nil && latest.UnitPriceUnit != nil {
			targetUnit = *latest.UnitPriceUnit
			for _, idx := range pricedIdxs[1:] {
				cand := filteredEntries[idx]
				if cand.UnitPriceCents != nil && cand.UnitPriceUnit != nil {
					if _, ok := domain.ConvertUnitPrice(&domain.UnitPrice{
						Cents: *cand.UnitPriceCents,
						Unit:  *cand.UnitPriceUnit,
					}, targetUnit); ok {
						hasComparablePrior = true
						break
					}
				}
			}
		}

		type poolPoint struct {
			idx int
			val float64
		}
		var compPool []poolPoint

		if hasComparablePrior {
			resp.ComparisonBasis = "unit_price"
			resp.ComparisonUnit = &targetUnit
			resp.UnitTrendStatus = "available"
			for _, idx := range pricedIdxs {
				e := &filteredEntries[idx]
				if e.UnitPriceCents != nil && e.UnitPriceUnit != nil {
					if conv, ok := domain.ConvertUnitPrice(&domain.UnitPrice{
						Cents: *e.UnitPriceCents,
						Unit:  *e.UnitPriceUnit,
					}, targetUnit); ok {
						c := conv.Cents
						u := conv.Unit
						e.ComparableUnitPriceCents = &c
						e.ComparableUnitPriceUnit = &u
						compPool = append(compPool, poolPoint{idx: idx, val: c})
					}
				}
			}
		} else {
			resp.ComparisonBasis = "item_price"
			hasAnyMeasurement := false
			for _, idx := range pricedIdxs {
				if filteredEntries[idx].UnitPriceCents != nil {
					hasAnyMeasurement = true
				}
				compPool = append(compPool, poolPoint{
					idx: idx,
					val: float64(*filteredEntries[idx].PriceCents),
				})
			}
			if hasAnyMeasurement {
				resp.UnitTrendStatus = "partial_or_incomparable"
			} else {
				resp.UnitTrendStatus = "no_measurements"
			}
		}

		resp.LastPurchase = summaryItemFromEntry(filteredEntries[latestIdx])

		minPt := compPool[0]
		for _, pt := range compPool[1:] {
			if pt.val < minPt.val {
				minPt = pt
			}
		}
		resp.LowestPrice = summaryItemFromEntry(filteredEntries[minPt.idx])

		priorCount := len(compPool) - 1
		sum := 0.0
		for _, pt := range compPool[1:] {
			sum += pt.val
		}
		priorAvg := sum / float64(priorCount)
		latestVal := compPool[0].val
		pct := 0.0
		if priorAvg > 0 {
			pct = math.Round(((latestVal-priorAvg)/priorAvg)*1000) / 10
		}
		dir := "steady"
		if priorAvg > 0 && pct > 0.5 {
			dir = "up"
		} else if priorAvg > 0 && pct < -0.5 {
			dir = "down"
		}
		resp.Trend = &PriceHistoryTrend{
			Basis:         resp.ComparisonBasis,
			Unit:          resp.ComparisonUnit,
			Direction:     dir,
			PercentChange: pct,
			PriorAvg:      priorAvg,
			Latest:        latestVal,
			PriorCount:    priorCount,
		}

		if len(compPool) >= 2 && minPt.val > 0 {
			if latestVal <= minPt.val*1.0001 {
				d := "lowest"
				resp.Deal = &d
			} else if latestVal <= minPt.val*1.05 {
				d := "near_lowest"
				resp.Deal = &d
			}
		}
	}

	// Build per-store summaries from priced entries in the selected range.
	byStore := make(map[int64][]int)
	var storeOrder []int64
	for _, idx := range pricedIdxs {
		e := filteredEntries[idx]
		if e.StoreID == nil {
			continue
		}
		sid := *e.StoreID
		if _, exists := byStore[sid]; !exists {
			storeOrder = append(storeOrder, sid)
		}
		byStore[sid] = append(byStore[sid], idx)
	}

	type storeSortItem struct {
		summary     PriceHistoryStoreSummary
		hasCompUnit bool
		sortVal     float64
	}
	storeItems := make([]storeSortItem, 0, len(storeOrder))
	for _, sid := range storeOrder {
		idxs := byStore[sid]
		latestEntry := filteredEntries[idxs[0]]
		lowestIdx := idxs[0]
		hasCompUnit := false
		sortVal := float64(*latestEntry.PriceCents)

		if resp.ComparisonBasis == "unit_price" {
			var compUnitIdxs []int
			for _, idx := range idxs {
				if filteredEntries[idx].ComparableUnitPriceCents != nil {
					compUnitIdxs = append(compUnitIdxs, idx)
				}
			}
			if len(compUnitIdxs) > 0 {
				hasCompUnit = true
				lowestIdx = compUnitIdxs[0]
				minVal := *filteredEntries[lowestIdx].ComparableUnitPriceCents
				for _, idx := range compUnitIdxs[1:] {
					v := *filteredEntries[idx].ComparableUnitPriceCents
					if v < minVal {
						minVal = v
						lowestIdx = idx
					}
				}
				sortVal = minVal
			} else {
				minPrice := *filteredEntries[lowestIdx].PriceCents
				for _, idx := range idxs[1:] {
					if *filteredEntries[idx].PriceCents < minPrice {
						minPrice = *filteredEntries[idx].PriceCents
						lowestIdx = idx
					}
				}
				sortVal = float64(minPrice)
			}
		} else {
			minPrice := *filteredEntries[lowestIdx].PriceCents
			for _, idx := range idxs[1:] {
				if *filteredEntries[idx].PriceCents < minPrice {
					minPrice = *filteredEntries[idx].PriceCents
					lowestIdx = idx
				}
			}
			sortVal = float64(minPrice)
		}

		storeItems = append(storeItems, storeSortItem{
			summary: PriceHistoryStoreSummary{
				StoreID:           sid,
				StoreName:         latestEntry.StoreName,
				Latest:            *summaryItemFromEntry(latestEntry),
				Lowest:            *summaryItemFromEntry(filteredEntries[lowestIdx]),
				LastPurchasedDate: latestEntry.PurchasedOnDate,
				EntryCount:        len(idxs),
			},
			hasCompUnit: hasCompUnit,
			sortVal:     sortVal,
		})
	}

	sort.Slice(storeItems, func(i, j int) bool {
		if resp.ComparisonBasis == "unit_price" && storeItems[i].hasCompUnit != storeItems[j].hasCompUnit {
			return storeItems[i].hasCompUnit
		}
		if math.Abs(storeItems[i].sortVal-storeItems[j].sortVal) > 1e-9 {
			return storeItems[i].sortVal < storeItems[j].sortVal
		}
		if storeItems[i].summary.LastPurchasedDate != storeItems[j].summary.LastPurchasedDate {
			return storeItems[i].summary.LastPurchasedDate > storeItems[j].summary.LastPurchasedDate
		}
		return strings.ToLower(storeItems[i].summary.StoreName) < strings.ToLower(storeItems[j].summary.StoreName)
	})

	for _, item := range storeItems {
		resp.StoreSummaries = append(resp.StoreSummaries, item.summary)
	}

	if limitEntries > 0 && len(filteredEntries) > limitEntries {
		resp.Entries = filteredEntries[:limitEntries]
	} else {
		resp.Entries = filteredEntries
	}

	return resp, nil
}

func (s *Server) handleGetProductPriceHistory(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	rangeParam := r.URL.Query().Get("range")
	if _, _, err := parsePriceHistoryRange(rangeParam); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	p, err := s.getProductByID(r.Context(), id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "product not found")
		return
	}
	if err != nil {
		writeInternalError(w, "price history product lookup error", err)
		return
	}
	variants, err := s.listVariantsWithBarcodes(r.Context(), id)
	if err != nil {
		writeInternalError(w, "price history variants lookup error", err)
		return
	}
	resp, err := s.computeProductPriceHistory(r.Context(), p, variants, rangeParam, 0)
	if err != nil {
		if errors.Is(err, errInvalidPriceHistoryRange) {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
		writeInternalError(w, "price history computation error", err)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}
