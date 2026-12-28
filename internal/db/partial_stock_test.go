package db

import (
	"context"
	"testing"
	"time"
)

func TestLoadPartialStockForecasts(t *testing.T) {
	conn, err := Open(":memory:")
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer conn.Close()

	now := NowUTC()
	today, _ := time.Parse("2006-01-02", "2026-12-26")

	res, err := conn.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Staples', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert category: %v", err)
	}
	catID, _ := res.LastInsertId()
	res, err = conn.Exec(`INSERT INTO locations (name, is_freezer, created_at, updated_at) VALUES ('Pantry', 0, ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert location: %v", err)
	}
	locID, _ := res.LastInsertId()

	// When no products are opted in, returns empty map cleanly.
	res, err = conn.Exec(`
		INSERT INTO products (name, category_id, default_location_id, track_partial_stock, created_at, updated_at)
		VALUES ('Untracked', ?, ?, 0, ?, ?)
	`, catID, locID, now, now)
	if err != nil {
		t.Fatalf("insert untracked product: %v", err)
	}
	empty, err := LoadPartialStockForecasts(context.Background(), conn, nil, today)
	if err != nil {
		t.Fatalf("LoadPartialStockForecasts empty: %v", err)
	}
	if len(empty) != 0 {
		t.Fatalf("expected 0 tracked forecasts, got %d", len(empty))
	}

	// Tracked flour product: default 5 lb, min=1, lead=7.
	res, err = conn.Exec(`
		INSERT INTO products (
			name, category_id, default_location_id, minimum_value,
			track_partial_stock, replenish_lead_days, weight_value, weight_unit,
			created_at, updated_at
		) VALUES ('Flour', ?, ?, 1, 1, 7, 5, 'lb', ?, ?)
	`, catID, locID, now, now)
	if err != nil {
		t.Fatalf("insert flour: %v", err)
	}
	flourID, _ := res.LastInsertId()

	// 2 lb variant consumed in 14d (used) -> 5 lb lasts 35d.
	res, err = conn.Exec(`
		INSERT INTO variants (product_id, name, weight_value, weight_unit, created_at, updated_at)
		VALUES (?, '2 lb bag', 2, 'lb', ?, ?)
	`, flourID, now, now)
	if err != nil {
		t.Fatalf("insert variant: %v", err)
	}
	varID, _ := res.LastInsertId()

	// Eligible 'used' 2 lb bag (14d).
	if _, err := conn.Exec(`
		INSERT INTO items (product_id, variant_id, location_id, opened_on_date, consumed_on_date, consumed_reason, created_at, updated_at)
		VALUES (?, ?, ?, '2026-10-01', '2026-10-15', 'used', ?, ?)
	`, flourID, varID, locID, now, now); err != nil {
		t.Fatalf("insert used item: %v", err)
	}
	// Spoiled 5 lb bag (2d) must be excluded.
	if _, err := conn.Exec(`
		INSERT INTO items (product_id, location_id, opened_on_date, consumed_on_date, consumed_reason, created_at, updated_at)
		VALUES (?, ?, '2026-11-01', '2026-11-03', 'spoiled', ?, ?)
	`, flourID, locID, now, now); err != nil {
		t.Fatalf("insert spoiled item: %v", err)
	}
	// Missing 5 lb bag (1d) must be excluded.
	if _, err := conn.Exec(`
		INSERT INTO items (product_id, location_id, opened_on_date, consumed_on_date, consumed_reason, created_at, updated_at)
		VALUES (?, ?, '2026-11-05', '2026-11-06', 'missing', ?, ?)
	`, flourID, locID, now, now); err != nil {
		t.Fatalf("insert missing item: %v", err)
	}

	// Currently opened 5 lb bag opened 30 days ago (5 days left -> within 7d lead window).
	res, err = conn.Exec(`
		INSERT INTO items (product_id, location_id, opened_on_date, created_at, updated_at)
		VALUES (?, ?, '2026-11-26', ?, ?)
	`, flourID, locID, now, now)
	if err != nil {
		t.Fatalf("insert active item: %v", err)
	}
	activeID, _ := res.LastInsertId()

	forecasts, err := LoadPartialStockForecasts(context.Background(), conn, nil, today)
	if err != nil {
		t.Fatalf("LoadPartialStockForecasts: %v", err)
	}
	pf, ok := forecasts[flourID]
	if !ok {
		t.Fatalf("expected flour forecast in map")
	}
	if pf.ProductForecast == nil || pf.ProductForecast.DaysUntilDepletion == nil {
		t.Fatalf("expected non-nil depletion forecast, got %+v", pf.ProductForecast)
	}
	if *pf.ProductForecast.DaysUntilDepletion != 5 {
		t.Fatalf("days_until_depletion = %d, want 5", *pf.ProductForecast.DaysUntilDepletion)
	}
	if pf.ItemForecasts[activeID] == nil {
		t.Fatalf("expected per-item forecast for active item %d", activeID)
	}
	if pf.PhysicalShortage != 0 || pf.ProjectedShortage != 1 {
		t.Fatalf("shortages = (%d, %d), want (0, 1)", pf.PhysicalShortage, pf.ProjectedShortage)
	}
	if pf.EffectiveStockCount == nil || *pf.EffectiveStockCount != 0.14 {
		t.Fatalf("effective_stock_count = %v, want 0.14 (5d/35d)", pf.EffectiveStockCount)
	}

	// Add 1 unopened backup and update opened item to 50% -> effective_stock_count = 1.5.
	if _, err := conn.Exec(`
		INSERT INTO items (product_id, location_id, created_at, updated_at)
		VALUES (?, ?, ?, ?)
	`, flourID, locID, now, now); err != nil {
		t.Fatalf("insert backup: %v", err)
	}
	if _, err := conn.Exec(`
		UPDATE items SET remaining_percent = 50, remaining_updated_at = '2026-12-26' WHERE id = ?
	`, activeID); err != nil {
		t.Fatalf("update remaining_percent: %v", err)
	}
	forecasts, err = LoadPartialStockForecasts(context.Background(), conn, []int64{flourID}, today)
	if err != nil {
		t.Fatalf("LoadPartialStockForecasts updated: %v", err)
	}
	if got := forecasts[flourID].EffectiveStockCount; got == nil || *got != 1.5 {
		t.Fatalf("effective_stock_count = %v, want 1.5", got)
	}
}
