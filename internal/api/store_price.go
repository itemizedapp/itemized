package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"

	"itemized/internal/domain"
)

type PriceHistorySummaryItem struct {
	PriceCents      int64    `json:"price_cents"`
	StoreID         *int64   `json:"store_id"`
	StoreName       string   `json:"store_name,omitempty"`
	PurchasedOnDate string   `json:"purchased_on_date"`
	VariantID       *int64   `json:"variant_id"`
	VariantName     string   `json:"variant_name,omitempty"`
	UnitPriceCents  *float64 `json:"unit_price_cents"`
	UnitPriceUnit   *string  `json:"unit_price_unit"`
}

type PriceHistoryEntry struct {
	PurchasedOnDate string   `json:"purchased_on_date"`
	StoreID         *int64   `json:"store_id"`
	StoreName       string   `json:"store_name,omitempty"`
	VariantID       *int64   `json:"variant_id"`
	VariantName     string   `json:"variant_name,omitempty"`
	Quantity        int      `json:"quantity"`
	PriceCents      *int64   `json:"price_cents"`
	UnitPriceCents  *float64 `json:"unit_price_cents"`
	UnitPriceUnit   *string  `json:"unit_price_unit"`
}

type PriceHistory struct {
	LastPurchase *PriceHistorySummaryItem `json:"last_purchase"`
	LowestPrice  *PriceHistorySummaryItem `json:"lowest_price"`
	Entries      []PriceHistoryEntry      `json:"entries"`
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
		var vVolVal, vWtVal, vLenVal, vCntVal, pVolVal, pWtVal, pLenVal, pCntVal sql.NullFloat64
		var vVolUnit, vWtUnit, vLenUnit, vCntUnit, pVolUnit, pWtUnit, pLenUnit, pCntUnit sql.NullString
		if err := rows.Scan(
			&productID, &effDate, &storeID, &storeName, &priceCents,
			&vVolVal, &vVolUnit, &vWtVal, &vWtUnit, &vLenVal, &vLenUnit,
			&vCntVal, &vCntUnit,
			&pVolVal, &pVolUnit, &pWtVal, &pWtUnit, &pLenVal, &pLenUnit,
			&pCntVal, &pCntUnit,
		); err != nil {
			return err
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
		if up := domain.CalculateUnitPrice(&priceCents, varMeas, prodMeas); up != nil {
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
		reference.unitPriceUnit != nil && candidate.unitPriceUnit != nil &&
		*reference.unitPriceUnit == *candidate.unitPriceUnit {
		return "unit_price", shoppingPriceSavings(*reference.unitPriceCents, *candidate.unitPriceCents), true
	}
	if reference.unitPriceCents == nil && candidate.unitPriceCents == nil {
		return "package_price", shoppingPriceSavings(float64(reference.priceCents), float64(candidate.priceCents)), true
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
		       i.price_cents
		FROM items i
		LEFT JOIN store_layouts sl ON sl.id = i.store_id
		LEFT JOIN variants v ON v.id = i.variant_id
		WHERE i.product_id = ? AND (i.price_cents IS NOT NULL OR i.store_id IS NOT NULL)
		ORDER BY eff_date DESC, i.id DESC
	`, p.ID)
	if err != nil {
		return PriceHistory{Entries: []PriceHistoryEntry{}}, err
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
	}

	entries := []PriceHistoryEntry{}
	groupIdx := make(map[groupKey]int)
	var lastPurchase *PriceHistorySummaryItem
	var lowestPrice *PriceHistorySummaryItem

	for rows.Next() {
		var effDate, storeName, varName string
		var storeID, varID, priceCents sql.NullInt64
		if err := rows.Scan(&effDate, &storeID, &storeName, &varID, &varName, &priceCents); err != nil {
			return PriceHistory{Entries: []PriceHistoryEntry{}}, err
		}

		sidPtr := nullInt64Ptr(storeID)
		vidPtr := nullInt64Ptr(varID)
		pricePtr := nullInt64Ptr(priceCents)

		var varMeas domain.Measurement
		if vidPtr != nil {
			varMeas = varMeasMap[*vidPtr]
		}
		up := domain.CalculateUnitPrice(pricePtr, varMeas, prodMeas)
		var upCents *float64
		var upUnit *string
		if up != nil {
			c := up.Cents
			u := up.Unit
			upCents = &c
			upUnit = &u
		}

		if pricePtr != nil {
			summaryItem := &PriceHistorySummaryItem{
				PriceCents:      *pricePtr,
				StoreID:         sidPtr,
				StoreName:       storeName,
				PurchasedOnDate: effDate,
				VariantID:       vidPtr,
				VariantName:     varName,
				UnitPriceCents:  upCents,
				UnitPriceUnit:   upUnit,
			}
			if lastPurchase == nil {
				lastPurchase = summaryItem
			}
			if lowestPrice == nil || *pricePtr < lowestPrice.PriceCents {
				lowestPrice = summaryItem
			}
		}

		key := groupKey{
			date:       effDate,
			hasStore:   storeID.Valid,
			storeID:    storeID.Int64,
			hasVariant: varID.Valid,
			variantID:  varID.Int64,
			hasPrice:   priceCents.Valid,
			priceCents: priceCents.Int64,
		}
		if idx, exists := groupIdx[key]; exists {
			entries[idx].Quantity++
		} else if len(entries) < maxPriceHistoryEntries {
			groupIdx[key] = len(entries)
			entries = append(entries, PriceHistoryEntry{
				PurchasedOnDate: effDate,
				StoreID:         sidPtr,
				StoreName:       storeName,
				VariantID:       vidPtr,
				VariantName:     varName,
				Quantity:        1,
				PriceCents:      pricePtr,
				UnitPriceCents:  upCents,
				UnitPriceUnit:   upUnit,
			})
		}
	}
	if err := rows.Err(); err != nil {
		return PriceHistory{Entries: []PriceHistoryEntry{}}, err
	}

	return PriceHistory{
		LastPurchase: lastPurchase,
		LowestPrice:  lowestPrice,
		Entries:      entries,
	}, nil
}
