package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"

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
		}
	}
	prodMeas := domain.Measurement{
		VolumeValue: p.VolumeValue,
		VolumeUnit:  p.VolumeUnit,
		WeightValue: p.WeightValue,
		WeightUnit:  p.WeightUnit,
		LengthValue: p.LengthValue,
		LengthUnit:  p.LengthUnit,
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
