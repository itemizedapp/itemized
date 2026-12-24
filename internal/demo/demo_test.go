package demo

import (
	"context"
	"database/sql"
	"reflect"
	"sync"
	"testing"
	"time"

	"itemized/internal/db"
	"itemized/internal/domain"
)

func TestSeedPopulatesExpectedStatesAndFTS(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	baseNow := time.Date(2026, 11, 25, 17, 20, 0, 0, time.UTC)
	mgr, err := NewManagerWithClock(conn, time.Hour, func() time.Time { return baseNow })
	if err != nil {
		t.Fatalf("new manager: %v", err)
	}

	wantNext := time.Date(2026, 11, 25, 18, 0, 0, 0, time.UTC)
	if got := mgr.NextResetAt(); !got.Equal(wantNext) {
		t.Fatalf("NextResetAt = %v, want %v", got, wantNext)
	}

	// Verify demo admin and member users exist.
	var adminCount, memberCount int
	if err := conn.QueryRow(`SELECT COUNT(1) FROM users WHERE email = ? AND role = 'admin'`, DemoAdminEmail).Scan(&adminCount); err != nil || adminCount != 1 {
		t.Fatalf("expected 1 demo admin user, got %d (err=%v)", adminCount, err)
	}
	if err := conn.QueryRow(`SELECT COUNT(1) FROM users WHERE email = 'chris@itemizedapp.com' AND role = 'member'`).Scan(&memberCount); err != nil || memberCount != 1 {
		t.Fatalf("expected 1 demo member user chris@itemizedapp.com, got %d (err=%v)", memberCount, err)
	}

	// Verify hierarchical locations including freezers.
	var freezerCount, nestedLocCount int
	if err := conn.QueryRow(`SELECT COUNT(1) FROM locations WHERE is_freezer = 1`).Scan(&freezerCount); err != nil || freezerCount < 1 {
		t.Fatalf("expected >=1 freezer location, got %d (err=%v)", freezerCount, err)
	}
	if err := conn.QueryRow(`SELECT COUNT(1) FROM locations WHERE parent_id IS NOT NULL`).Scan(&nestedLocCount); err != nil || nestedLocCount < 3 {
		t.Fatalf("expected nested locations, got %d (err=%v)", nestedLocCount, err)
	}

	// Verify hierarchical categories and seeded default locations.
	var nestedCatCount, defaultLocCatCount int
	if err := conn.QueryRow(`SELECT COUNT(1) FROM categories WHERE parent_id IS NOT NULL`).Scan(&nestedCatCount); err != nil || nestedCatCount < 3 {
		t.Fatalf("expected nested categories, got %d (err=%v)", nestedCatCount, err)
	}
	if err := conn.QueryRow(`
		SELECT COUNT(1)
		FROM categories c
		JOIN locations l ON l.id = c.default_location_id
	`).Scan(&defaultLocCatCount); err != nil || defaultLocCatCount < 4 {
		t.Fatalf("expected >=4 categories with valid default_location_id, got %d (err=%v)", defaultLocCatCount, err)
	}

	// Verify item states relative to 2026-11-25.
	todayStr := "2026-11-25"
	soonStr := "2026-11-30"
	var overdueCount, dueSoonCount, openedCount, consumedCount int
	_ = conn.QueryRow(`SELECT COUNT(1) FROM items WHERE consumed_on_date IS NULL AND due_on_date < ?`, todayStr).Scan(&overdueCount)
	_ = conn.QueryRow(`SELECT COUNT(1) FROM items WHERE consumed_on_date IS NULL AND due_on_date >= ? AND due_on_date <= ?`, todayStr, soonStr).Scan(&dueSoonCount)
	_ = conn.QueryRow(`SELECT COUNT(1) FROM items WHERE consumed_on_date IS NULL AND opened_on_date IS NOT NULL`).Scan(&openedCount)
	_ = conn.QueryRow(`SELECT COUNT(1) FROM items WHERE consumed_on_date IS NOT NULL`).Scan(&consumedCount)

	if overdueCount < 1 {
		t.Fatalf("expected >=1 overdue item, got %d", overdueCount)
	}
	if dueSoonCount < 1 {
		t.Fatalf("expected >=1 due-soon item, got %d", dueSoonCount)
	}
	if openedCount < 1 {
		t.Fatalf("expected >=1 opened item, got %d", openedCount)
	}
	if consumedCount < 3 {
		t.Fatalf("expected >=3 consumed items for rolling average, got %d", consumedCount)
	}

	// Verify shopping list coverage (both low-stock and manual) + barcodes + sample printer.
	var manualShopCount, lowStockEligibleCount, barcodeCount, printerCount int
	_ = conn.QueryRow(`SELECT COUNT(1) FROM products WHERE manually_added_to_shopping_list = 1`).Scan(&manualShopCount)
	_ = conn.QueryRow(`
		SELECT COUNT(1) FROM products p
		WHERE p.minimum_value IS NOT NULL
		  AND (SELECT COUNT(1) FROM items i WHERE i.product_id = p.id AND i.consumed_on_date IS NULL) < p.minimum_value
	`).Scan(&lowStockEligibleCount)
	_ = conn.QueryRow(`SELECT COUNT(1) FROM barcodes`).Scan(&barcodeCount)
	_ = conn.QueryRow(`SELECT COUNT(1) FROM printers WHERE name = 'Kitchen Zebra ZSB'`).Scan(&printerCount)

	if manualShopCount < 1 || lowStockEligibleCount < 1 {
		t.Fatalf("expected manual (%d) and low-stock (%d) shopping list items", manualShopCount, lowStockEligibleCount)
	}
	if barcodeCount < 3 {
		t.Fatalf("expected >=3 seeded barcodes, got %d", barcodeCount)
	}
	if printerCount < 1 {
		t.Fatalf("expected >=1 sample printer, got %d", printerCount)
	}

	// Verify seeded product names follow the standardized LLM naming convention.
	rows, err := conn.Query(`SELECT name FROM products ORDER BY name ASC`)
	if err != nil {
		t.Fatalf("query seeded products: %v", err)
	}
	defer rows.Close()
	var gotProducts []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			t.Fatalf("scan product name: %v", err)
		}
		gotProducts = append(gotProducts, name)
	}
	if err := rows.Err(); err != nil {
		t.Fatalf("iterate seeded products: %v", err)
	}
	wantProducts := []string{
		"Beans, Black",
		"Beef, Ground",
		"Berries, Mixed",
		"Coffee, Whole Bean",
		"Leftovers",
		"Milk, Whole",
		"Oil, Olive, Extra Virgin",
		"Paper Towels",
		"Pasta, Whole Grain",
		"Salsa, Fresh",
		"Soap, Dish",
		"Spinach, Baby",
		"Stock, Chicken",
		"Water, Sparkling",
		"Yogurt, Greek",
	}
	if !reflect.DeepEqual(gotProducts, wantProducts) {
		t.Fatalf("seeded product names = %v, want %v", gotProducts, wantProducts)
	}

	// Verify FTS5 trigram search matches seeded products.
	for _, query := range []string{`"pasta"`, `"olive"`, `"beans"`} {
		var ftsHits int
		if err := conn.QueryRow(`SELECT COUNT(1) FROM products_fts WHERE products_fts MATCH ?`, query).Scan(&ftsHits); err != nil || ftsHits < 1 {
			t.Fatalf("expected FTS5 hit for %s, got %d (err=%v)", query, ftsHits, err)
		}
	}

	// Verify the Leftovers custom item naming example.
	var (
		leftoversUseItemNames int
		leftoversCategory     string
		leftoversLocation     string
		leftoversDueDays      int
		leftoversFreezeDays   int
		leftoversPrintMode    string
	)
	if err := conn.QueryRow(`
		SELECT p.use_item_names, c.name, l.name, p.default_due_days, p.default_due_days_on_freeze, p.label_print_mode
		FROM products p
		JOIN categories c ON c.id = p.category_id
		JOIN locations l ON l.id = p.default_location_id
		WHERE p.name = 'Leftovers'
	`).Scan(&leftoversUseItemNames, &leftoversCategory, &leftoversLocation, &leftoversDueDays, &leftoversFreezeDays, &leftoversPrintMode); err != nil {
		t.Fatalf("query Leftovers product: %v", err)
	}
	if leftoversUseItemNames != 1 || leftoversCategory != "Food" || leftoversLocation != "Refrigerator" ||
		leftoversDueDays != 4 || leftoversFreezeDays != 90 || leftoversPrintMode != "per_item" {
		t.Fatalf("unexpected Leftovers product: useItemNames=%d category=%q location=%q dueDays=%d freezeDays=%d printMode=%q",
			leftoversUseItemNames, leftoversCategory, leftoversLocation, leftoversDueDays, leftoversFreezeDays, leftoversPrintMode)
	}

	type namedItem struct {
		name                     string
		location                 string
		purchased, due, consumed sql.NullString
	}
	itemRows, err := conn.Query(`
		SELECT i.name, l.name, i.purchased_on_date, i.due_on_date, i.consumed_on_date
		FROM items i
		JOIN products p ON p.id = i.product_id
		JOIN locations l ON l.id = i.location_id
		WHERE p.name = 'Leftovers'
	`)
	if err != nil {
		t.Fatalf("query Leftovers items: %v", err)
	}
	gotNamedItems := make(map[string]namedItem)
	for itemRows.Next() {
		var ni namedItem
		if err := itemRows.Scan(&ni.name, &ni.location, &ni.purchased, &ni.due, &ni.consumed); err != nil {
			itemRows.Close()
			t.Fatalf("scan Leftovers item: %v", err)
		}
		gotNamedItems[ni.name] = ni
	}
	if err := itemRows.Err(); err != nil {
		itemRows.Close()
		t.Fatalf("iterate Leftovers items: %v", err)
	}
	itemRows.Close()
	if len(gotNamedItems) != 3 {
		t.Fatalf("expected 3 named Leftovers items, got %d: %+v", len(gotNamedItems), gotNamedItems)
	}
	wantNamedItems := map[string]namedItem{
		"Chicken Tortilla Soup":     {location: "Refrigerator", purchased: sql.NullString{String: "2026-11-23", Valid: true}, due: sql.NullString{String: "2026-11-27", Valid: true}},
		"Beef Chili":                {location: "Freezer", purchased: sql.NullString{String: "2026-11-15", Valid: true}, due: sql.NullString{String: "2027-02-13", Valid: true}},
		"Roasted Vegetable Lasagna": {location: "Refrigerator", purchased: sql.NullString{String: "2026-11-17", Valid: true}, due: sql.NullString{String: "2026-11-21", Valid: true}, consumed: sql.NullString{String: "2026-11-20", Valid: true}},
	}
	for name, want := range wantNamedItems {
		got, ok := gotNamedItems[name]
		if !ok {
			t.Fatalf("missing named Leftovers item %q", name)
		}
		if got.location != want.location || got.purchased.String != want.purchased.String || got.purchased.Valid != want.purchased.Valid ||
			got.due.String != want.due.String || got.due.Valid != want.due.Valid ||
			got.consumed.String != want.consumed.String || got.consumed.Valid != want.consumed.Valid {
			t.Fatalf("named item %q = %+v, want %+v", name, got, want)
		}
	}

	// Every unnamed seeded item must store NULL, never an empty string.
	var emptyNameCount int
	if err := conn.QueryRow(`SELECT COUNT(1) FROM items WHERE name = ''`).Scan(&emptyNameCount); err != nil {
		t.Fatalf("count empty item names: %v", err)
	}
	if emptyNameCount != 0 {
		t.Fatalf("expected no empty-string items.name rows, got %d", emptyNameCount)
	}

	// Active item-name search matches Leftovers while consumed names do not.
	matchActiveLeftovers := func(query string) bool {
		clean := domain.NormalizeSearchQuery(query)
		keywords := domain.SearchKeywords(clean)
		if domain.MatchProductSearch("Leftovers", clean, keywords).Matched {
			return true
		}
		nameRows, err := conn.Query(`
			SELECT i.name
			FROM items i
			JOIN products p ON p.id = i.product_id
			WHERE p.name = 'Leftovers' AND i.consumed_on_date IS NULL AND i.name IS NOT NULL AND TRIM(i.name) != ''
		`)
		if err != nil {
			t.Fatalf("query active Leftovers item names: %v", err)
		}
		defer nameRows.Close()
		for nameRows.Next() {
			var n string
			if err := nameRows.Scan(&n); err != nil {
				t.Fatalf("scan active Leftovers item name: %v", err)
			}
			if domain.MatchProductSearch(n, clean, keywords).Matched {
				return true
			}
		}
		if err := nameRows.Err(); err != nil {
			t.Fatalf("iterate active Leftovers item names: %v", err)
		}
		return false
	}
	if !matchActiveLeftovers("Tortilla Soup") {
		t.Fatalf("expected active item-name search %q to match Leftovers", "Tortilla Soup")
	}
	if matchActiveLeftovers("Lasagna") {
		t.Fatalf("expected consumed item-name search %q not to match Leftovers", "Lasagna")
	}

	// Verify sample Stores and priced items are seeded and custom shopping sessions/stores are wiped on Reset.
	var seededLayouts, pricedItemsCount int
	if err := conn.QueryRow(`SELECT COUNT(1) FROM store_layouts WHERE name IN ('Neighborhood Market', 'Valley Bulk Club', 'Corner Co-op')`).Scan(&seededLayouts); err != nil || seededLayouts != 3 {
		t.Fatalf("expected 3 seeded stores, got %d (err=%v)", seededLayouts, err)
	}
	if err := conn.QueryRow(`SELECT COUNT(1) FROM items WHERE price_cents IS NOT NULL AND store_id IS NOT NULL`).Scan(&pricedItemsCount); err != nil || pricedItemsCount < 100 {
		t.Fatalf("expected >=100 seeded priced items, got %d (err=%v)", pricedItemsCount, err)
	}

	nowStr := time.Now().UTC().Format(time.RFC3339)
	if _, err := conn.Exec(`INSERT INTO store_layouts (name, created_at, updated_at) VALUES ('Custom Demo Store', ?, ?)`, nowStr, nowStr); err != nil {
		t.Fatalf("insert custom store layout: %v", err)
	}
	var anyProductID, anyLocID int64
	_ = conn.QueryRow(`SELECT id, default_location_id FROM products LIMIT 1`).Scan(&anyProductID, &anyLocID)
	if _, err := conn.Exec(`INSERT INTO shopping_cart_items (product_id, quantity, details_confirmed, created_at, updated_at) VALUES (?, 2, 1, ?, ?)`, anyProductID, nowStr, nowStr); err != nil {
		t.Fatalf("insert custom cart item: %v", err)
	}
	if _, err := conn.Exec(`INSERT INTO shopping_dismissals (product_id, created_at) VALUES (?, ?)`, anyProductID, nowStr); err != nil {
		t.Fatalf("insert custom dismissal: %v", err)
	}
	res, err := conn.Exec(`INSERT INTO items (product_id, location_id, purchased_on_date, created_at, updated_at) VALUES (?, ?, '2026-11-30', ?, ?)`, anyProductID, anyLocID, nowStr, nowStr)
	if err != nil {
		t.Fatalf("insert item for put-away: %v", err)
	}
	putAwayItemID, _ := res.LastInsertId()
	if _, err := conn.Exec(`INSERT INTO shopping_put_away_items (item_id, going_to_freezer, created_at) VALUES (?, 0, ?)`, putAwayItemID, nowStr); err != nil {
		t.Fatalf("insert put-away item: %v", err)
	}

	if err := mgr.Reset(context.Background()); err != nil {
		t.Fatalf("Reset failed: %v", err)
	}

	var customLayoutCount, dismissals, cartItems, putAwayItems int
	_ = conn.QueryRow(`SELECT COUNT(1) FROM store_layouts WHERE name = 'Custom Demo Store'`).Scan(&customLayoutCount)
	_ = conn.QueryRow(`SELECT COUNT(1) FROM shopping_dismissals`).Scan(&dismissals)
	_ = conn.QueryRow(`SELECT COUNT(1) FROM shopping_cart_items`).Scan(&cartItems)
	_ = conn.QueryRow(`SELECT COUNT(1) FROM shopping_put_away_items`).Scan(&putAwayItems)
	_ = conn.QueryRow(`SELECT COUNT(1) FROM store_layouts WHERE name IN ('Neighborhood Market', 'Valley Bulk Club', 'Corner Co-op')`).Scan(&seededLayouts)
	if customLayoutCount != 0 || dismissals != 0 || cartItems != 0 || putAwayItems != 0 || seededLayouts != 3 {
		t.Fatalf("expected demo reset to wipe shopping data and restore sample stores; customLayouts=%d dismissals=%d cart=%d putAway=%d seeded=%d",
			customLayoutCount, dismissals, cartItems, putAwayItems, seededLayouts)
	}

	// Reset restores Leftovers and its named items.
	var resetUseItemNames, resetNamedItems int
	if err := conn.QueryRow(`SELECT use_item_names FROM products WHERE name = 'Leftovers'`).Scan(&resetUseItemNames); err != nil {
		t.Fatalf("query Leftovers after reset: %v", err)
	}
	if err := conn.QueryRow(`SELECT COUNT(1) FROM items WHERE product_id = (SELECT id FROM products WHERE name = 'Leftovers')`).Scan(&resetNamedItems); err != nil {
		t.Fatalf("query Leftovers items after reset: %v", err)
	}
	if resetUseItemNames != 1 || resetNamedItems != 3 {
		t.Fatalf("expected Leftovers with use_item_names=1 and 3 items after reset, got useItemNames=%d items=%d", resetUseItemNames, resetNamedItems)
	}
}

func TestManagerLazyResetAndConcurrency(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	var clockMu sync.Mutex
	cur := time.Date(2026, 11, 25, 17, 45, 0, 0, time.UTC)
	nowFn := func() time.Time {
		clockMu.Lock()
		defer clockMu.Unlock()
		return cur
	}

	mgr, err := NewManagerWithClock(conn, time.Hour, nowFn)
	if err != nil {
		t.Fatalf("new manager: %v", err)
	}
	if mgr.resetCount != 1 {
		t.Fatalf("expected initial resetCount=1, got %d", mgr.resetCount)
	}

	// Mutate database before reset boundary.
	if _, err := conn.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Temporary Demo Cat', '2026-11-25T17:46:00Z', '2026-11-25T17:46:00Z')`); err != nil {
		t.Fatalf("insert temp category: %v", err)
	}

	// Still before 18:00 -> EnsureFresh should be a no-op.
	if err := mgr.EnsureFresh(context.Background()); err != nil {
		t.Fatalf("EnsureFresh before boundary: %v", err)
	}
	var tempCount int
	_ = conn.QueryRow(`SELECT COUNT(1) FROM categories WHERE name = 'Temporary Demo Cat'`).Scan(&tempCount)
	if tempCount != 1 || mgr.resetCount != 1 {
		t.Fatalf("expected mutation preserved before boundary (tempCount=%d, resetCount=%d)", tempCount, mgr.resetCount)
	}

	// Advance clock to 18:00:05 UTC and hit EnsureFresh concurrently.
	clockMu.Lock()
	cur = time.Date(2026, 11, 25, 18, 0, 5, 0, time.UTC)
	clockMu.Unlock()

	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := mgr.EnsureFresh(context.Background()); err != nil {
				t.Errorf("concurrent EnsureFresh failed: %v", err)
			}
		}()
	}
	wg.Wait()

	if mgr.resetCount != 2 {
		t.Fatalf("expected exactly one reset across concurrent calls (resetCount=2), got %d", mgr.resetCount)
	}
	_ = conn.QueryRow(`SELECT COUNT(1) FROM categories WHERE name = 'Temporary Demo Cat'`).Scan(&tempCount)
	if tempCount != 0 {
		t.Fatalf("expected temporary category wiped after reset, got %d", tempCount)
	}
	wantNext := time.Date(2026, 11, 25, 19, 0, 0, 0, time.UTC)
	if got := mgr.NextResetAt(); !got.Equal(wantNext) {
		t.Fatalf("NextResetAt after rollover = %v, want %v", got, wantNext)
	}

	// Named Leftovers dates follow the current UTC date of each reset.
	var soupDates string
	if err := conn.QueryRow(`SELECT purchased_on_date || '|' || due_on_date FROM items WHERE name = 'Chicken Tortilla Soup'`).Scan(&soupDates); err != nil {
		t.Fatalf("query seeded Leftovers soup dates: %v", err)
	}
	if soupDates != "2026-11-23|2026-11-27" {
		t.Fatalf("seeded Leftovers soup dates = %q, want %q", soupDates, "2026-11-23|2026-11-27")
	}

	// Advance the clock to a later UTC date and reset again.
	clockMu.Lock()
	cur = time.Date(2026, 11, 26, 19, 0, 0, 0, time.UTC)
	clockMu.Unlock()
	if err := mgr.EnsureFresh(context.Background()); err != nil {
		t.Fatalf("EnsureFresh after date rollover: %v", err)
	}
	if err := conn.QueryRow(`SELECT purchased_on_date || '|' || due_on_date FROM items WHERE name = 'Chicken Tortilla Soup'`).Scan(&soupDates); err != nil {
		t.Fatalf("query Leftovers soup dates after date rollover: %v", err)
	}
	if soupDates != "2026-11-24|2026-11-28" {
		t.Fatalf("recomputed Leftovers soup dates = %q, want %q", soupDates, "2026-11-24|2026-11-28")
	}
}

func TestSeedPriceHistoryAndVariants(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	baseNow := time.Date(2026, 11, 25, 17, 20, 0, 0, time.UTC)
	if _, err := NewManagerWithClock(conn, time.Hour, func() time.Time { return baseNow }); err != nil {
		t.Fatalf("new manager: %v", err)
	}

	// 1. Zero invalid "fl oz" units with space; every product/variant passes domain.ValidateMeasurement.
	var badUnitCount int
	if err := conn.QueryRow(`
		SELECT (SELECT COUNT(1) FROM products WHERE volume_unit = 'fl oz' OR weight_unit = 'fl oz' OR length_unit = 'fl oz' OR count_unit = 'fl oz') +
		       (SELECT COUNT(1) FROM variants WHERE volume_unit = 'fl oz' OR weight_unit = 'fl oz' OR length_unit = 'fl oz' OR count_unit = 'fl oz')
	`).Scan(&badUnitCount); err != nil {
		t.Fatalf("check bad units: %v", err)
	}
	if badUnitCount != 0 {
		t.Fatalf("expected 0 invalid 'fl oz' units, got %d", badUnitCount)
	}

	scanMeas := func(volV, wtV, lenV, cntV sql.NullFloat64, volU, wtU, lenU, cntU sql.NullString) domain.Measurement {
		var m domain.Measurement
		if volV.Valid {
			v := volV.Float64
			m.VolumeValue = &v
		}
		if volU.Valid {
			u := volU.String
			m.VolumeUnit = &u
		}
		if wtV.Valid {
			v := wtV.Float64
			m.WeightValue = &v
		}
		if wtU.Valid {
			u := wtU.String
			m.WeightUnit = &u
		}
		if lenV.Valid {
			v := lenV.Float64
			m.LengthValue = &v
		}
		if lenU.Valid {
			u := lenU.String
			m.LengthUnit = &u
		}
		if cntV.Valid {
			v := cntV.Float64
			m.CountValue = &v
		}
		if cntU.Valid {
			u := cntU.String
			m.CountUnit = &u
		}
		return m
	}

	prodMeas := make(map[int64]domain.Measurement)
	prodNames := make(map[int64]string)
	pRows, err := conn.Query(`SELECT id, name, volume_value, volume_unit, weight_value, weight_unit, length_value, length_unit, count_value, count_unit FROM products`)
	if err != nil {
		t.Fatalf("query products: %v", err)
	}
	for pRows.Next() {
		var id int64
		var name string
		var vv, wv, lv, cv sql.NullFloat64
		var vu, wu, lu, cu sql.NullString
		if err := pRows.Scan(&id, &name, &vv, &vu, &wv, &wu, &lv, &lu, &cv, &cu); err != nil {
			pRows.Close()
			t.Fatalf("scan product: %v", err)
		}
		m := scanMeas(vv, wv, lv, cv, vu, wu, lu, cu)
		if err := domain.ValidateMeasurement(m); err != nil {
			pRows.Close()
			t.Fatalf("invalid product measurement for %q: %v", name, err)
		}
		prodMeas[id] = m
		prodNames[id] = name
	}
	if err := pRows.Err(); err != nil {
		pRows.Close()
		t.Fatalf("iterate products: %v", err)
	}
	pRows.Close()

	varMeas := make(map[int64]domain.Measurement)
	varCountsByProduct := make(map[string]int)
	vRows, err := conn.Query(`SELECT v.id, p.name, v.volume_value, v.volume_unit, v.weight_value, v.weight_unit, v.length_value, v.length_unit, v.count_value, v.count_unit FROM variants v JOIN products p ON p.id = v.product_id`)
	if err != nil {
		t.Fatalf("query variants: %v", err)
	}
	for vRows.Next() {
		var id int64
		var pname string
		var vv, wv, lv, cv sql.NullFloat64
		var vu, wu, lu, cu sql.NullString
		if err := vRows.Scan(&id, &pname, &vv, &vu, &wv, &wu, &lv, &lu, &cv, &cu); err != nil {
			vRows.Close()
			t.Fatalf("scan variant: %v", err)
		}
		m := scanMeas(vv, wv, lv, cv, vu, wu, lu, cu)
		if err := domain.ValidateMeasurement(m); err != nil {
			vRows.Close()
			t.Fatalf("invalid variant measurement on %q (id=%d): %v", pname, id, err)
		}
		varMeas[id] = m
		varCountsByProduct[pname]++
	}
	if err := vRows.Err(); err != nil {
		vRows.Close()
		t.Fatalf("iterate variants: %v", err)
	}
	vRows.Close()

	// 2. 13 store-bought products have >= 2 variants; Salsa, Fresh and Leftovers have 0 variants.
	multiVariantCount := 0
	for _, pname := range prodNames {
		vc := varCountsByProduct[pname]
		switch pname {
		case "Salsa, Fresh", "Leftovers":
			if vc != 0 {
				t.Fatalf("expected 0 variants for %q, got %d", pname, vc)
			}
		default:
			if vc < 2 {
				t.Fatalf("expected >= 2 variants for %q, got %d", pname, vc)
			}
			multiVariantCount++
		}
	}
	if multiVariantCount != 13 {
		t.Fatalf("expected 13 multi-variant products, got %d", multiVariantCount)
	}

	// 3. Every store-bought product spans > 365 days across >= 2 stores with non-nil unit prices; Leftovers has 0 priced items.
	todayStr := "2026-11-25"
	oneYearCutoff := baseNow.AddDate(0, 0, -366).Format(dateLayout)
	type prodStat struct {
		minDate   string
		maxDate   string
		stores    map[int64]bool
		pricedCnt int
	}
	stats := make(map[string]*prodStat)
	for _, pname := range prodNames {
		stats[pname] = &prodStat{stores: make(map[int64]bool)}
	}

	iRows, err := conn.Query(`SELECT product_id, variant_id, store_id, price_cents, purchased_on_date, consumed_on_date FROM items`)
	if err != nil {
		t.Fatalf("query items: %v", err)
	}
	for iRows.Next() {
		var pid int64
		var vid, sid, price sql.NullInt64
		var purch, cons sql.NullString
		if err := iRows.Scan(&pid, &vid, &sid, &price, &purch, &cons); err != nil {
			iRows.Close()
			t.Fatalf("scan item: %v", err)
		}
		pname := prodNames[pid]
		st := stats[pname]

		if cons.Valid {
			if !purch.Valid || purch.String > cons.String || cons.String >= todayStr {
				iRows.Close()
				t.Fatalf("invalid consumed history dates on %q: purchased=%v consumed=%v today=%s", pname, purch, cons, todayStr)
			}
		}

		if price.Valid {
			if pname == "Leftovers" {
				iRows.Close()
				t.Fatalf("expected Leftovers to remain unpriced")
			}
			st.pricedCnt++
			if sid.Valid {
				st.stores[sid.Int64] = true
			}
			if purch.Valid {
				if st.minDate == "" || purch.String < st.minDate {
					st.minDate = purch.String
				}
				if st.maxDate == "" || purch.String > st.maxDate {
					st.maxDate = purch.String
				}
			}
			var vm domain.Measurement
			if vid.Valid {
				vm = varMeas[vid.Int64]
			}
			p := price.Int64
			if up := domain.CalculateUnitPrice(&p, domain.Measurement{}, vm, prodMeas[pid]); up == nil {
				iRows.Close()
				t.Fatalf("expected non-nil unit price for %q (variant=%v, price=%d)", pname, vid, p)
			}
		}
	}
	if err := iRows.Err(); err != nil {
		iRows.Close()
		t.Fatalf("iterate items: %v", err)
	}
	iRows.Close()

	for pname, st := range stats {
		if pname == "Leftovers" {
			if st.pricedCnt != 0 {
				t.Fatalf("expected 0 priced items for Leftovers, got %d", st.pricedCnt)
			}
			continue
		}
		if st.pricedCnt < 6 {
			t.Fatalf("expected >= 6 priced items for %q, got %d", pname, st.pricedCnt)
		}
		if len(st.stores) < 2 {
			t.Fatalf("expected >= 2 stores for %q, got %d", pname, len(st.stores))
		}
		if st.minDate == "" || st.minDate > oneYearCutoff {
			t.Fatalf("expected %q min purchase date <= %s (> 365d span), got %s", pname, oneYearCutoff, st.minDate)
		}
	}

	// 4. Verify Milk, Whole latest 3 consumed items preserve 10-day purchase-to-due intervals.
	mRows, err := conn.Query(`
		SELECT julianday(i.due_on_date) - julianday(i.purchased_on_date)
		FROM items i
		JOIN products p ON p.id = i.product_id
		WHERE p.name = 'Milk, Whole' AND i.consumed_on_date IS NOT NULL
		ORDER BY i.consumed_on_date DESC, i.id DESC
		LIMIT 3
	`)
	if err != nil {
		t.Fatalf("query Milk rolling avg rows: %v", err)
	}
	milkRowCount := 0
	for mRows.Next() {
		var span float64
		if err := mRows.Scan(&span); err != nil {
			mRows.Close()
			t.Fatalf("scan milk span: %v", err)
		}
		if span != 10 {
			mRows.Close()
			t.Fatalf("expected 10-day Milk purchase-to-due span, got %v", span)
		}
		milkRowCount++
	}
	if err := mRows.Err(); err != nil {
		mRows.Close()
		t.Fatalf("iterate milk rows: %v", err)
	}
	mRows.Close()
	if milkRowCount != 3 {
		t.Fatalf("expected 3 consumed Milk rows, got %d", milkRowCount)
	}
}
