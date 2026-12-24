package api

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"itemized/internal/db"
	"itemized/internal/domain"
	"itemized/internal/printer"
)

type shoppingListTestEnv struct {
	conn  *sql.DB
	srv   *Server
	h     http.Handler
	tok   string
	catID int64
	locID int64
}

func newShoppingListTestEnv(t *testing.T) *shoppingListTestEnv {
	t.Helper()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	srv := NewServer(conn, nil)
	h := srv.Handler()

	rec := doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email": "admin@home.local", "password": "password123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	if loginResp.Token == "" {
		t.Fatalf("expected bearer token, got %d: %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Shopping Tests"}, loginResp.Token)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Test Pantry"}, loginResp.Token)
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	if catResp.Category.ID == 0 || locResp.Location.ID == 0 {
		t.Fatalf("failed to seed category/location: cat=%d loc=%d", catResp.Category.ID, locResp.Location.ID)
	}

	return &shoppingListTestEnv{
		conn:  conn,
		srv:   srv,
		h:     h,
		tok:   loginResp.Token,
		catID: catResp.Category.ID,
		locID: locResp.Location.ID,
	}
}

func (e *shoppingListTestEnv) createProduct(t *testing.T, payload map[string]any) Product {
	t.Helper()
	if _, ok := payload["category_id"]; !ok {
		payload["category_id"] = e.catID
	}
	if _, ok := payload["default_location_id"]; !ok {
		payload["default_location_id"] = e.locID
	}
	if _, ok := payload["label_print_mode"]; !ok {
		payload["label_print_mode"] = "none"
	}
	rec := doReq(t, e.h, http.MethodPost, "/api/products", payload, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product %v expected 201, got %d: %s", payload["name"], rec.Code, rec.Body.String())
	}
	var resp struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	return resp.Product
}

func (e *shoppingListTestEnv) addStock(t *testing.T, productID int64, quantity int) {
	t.Helper()
	rec := doReq(t, e.h, http.MethodPost, "/api/items", map[string]any{
		"product_id": productID, "quantity": quantity, "label_print_mode": "none",
	}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("add stock expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
}

func (e *shoppingListTestEnv) setManual(t *testing.T, productID int64, manual bool) {
	t.Helper()
	v := 0
	if manual {
		v = 1
	}
	if _, err := e.conn.Exec(`UPDATE products SET manually_added_to_shopping_list = ? WHERE id = ?`, v, productID); err != nil {
		t.Fatalf("set manual flag for product %d: %v", productID, err)
	}
}

func (e *shoppingListTestEnv) seedPending(t *testing.T, productID int64, quantity int, purchased string) {
	t.Helper()
	now := db.NowUTC()
	var purchasedArg any
	if purchased != "" {
		purchasedArg = purchased
	}
	if _, err := e.conn.Exec(`
		INSERT INTO shopping_cart_items (product_id, quantity, purchased_on_date, details_confirmed, created_at, updated_at)
		VALUES (?, ?, ?, 0, ?, ?)
	`, productID, quantity, purchasedArg, now, now); err != nil {
		t.Fatalf("seed cart row for product %d: %v", productID, err)
	}
}

func (e *shoppingListTestEnv) getItems(t *testing.T) []ShoppingListItem {
	t.Helper()
	rec := doReq(t, e.h, http.MethodGet, "/api/shopping-list", nil, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/shopping-list expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Items []ShoppingListItem `json:"items"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode shopping list: %v; body=%s", err, rec.Body.String())
	}
	if resp.Items == nil {
		t.Fatalf("expected non-null items array, got null; body=%s", rec.Body.String())
	}
	return resp.Items
}

func findShoppingItem(t *testing.T, items []ShoppingListItem, name string) ShoppingListItem {
	t.Helper()
	for _, it := range items {
		if it.Name == name {
			return it
		}
	}
	t.Fatalf("expected shopping-list item %q, got %+v", name, items)
	return ShoppingListItem{}
}

func TestShoppingListDerivedState(t *testing.T) {
	e := newShoppingListTestEnv(t)

	e.createProduct(t, map[string]any{
		"name": "Manual Only", "manually_added_to_shopping_list": true,
	})
	low := e.createProduct(t, map[string]any{
		"name": "Low Stock", "minimum_value": 5,
	})
	both := e.createProduct(t, map[string]any{
		"name": "Both Reasons", "minimum_value": 5, "manually_added_to_shopping_list": true,
	})
	pendingOnly := e.createProduct(t, map[string]any{
		"name": "Pending Only",
	})
	unrelated := e.createProduct(t, map[string]any{
		"name": "Unrelated Product", "minimum_value": 1,
	})

	e.addStock(t, low.ID, 2)
	e.addStock(t, both.ID, 2)
	e.addStock(t, unrelated.ID, 3)
	e.setManual(t, both.ID, true)
	e.seedPending(t, pendingOnly.ID, 2, "2026-11-30")

	items := e.getItems(t)
	if len(items) != 4 {
		t.Fatalf("expected 4 shopping-list items, got %d: %+v", len(items), items)
	}

	// Deterministic unchecked-first, then case-insensitive name ordering.
	wantOrder := []string{"Both Reasons", "Low Stock", "Manual Only", "Pending Only"}
	for i, want := range wantOrder {
		if items[i].Name != want {
			t.Fatalf("items[%d] = %q, want %q (full order %+v)", i, items[i].Name, want, items)
		}
		if !items[i].OnShoppingList {
			t.Fatalf("every listed item must have on_shopping_list:true, got %+v", items[i])
		}
	}

	manualItem := findShoppingItem(t, items, "Manual Only")
	if manualItem.Reason == nil || *manualItem.Reason != "manual" || manualItem.NeededQuantity != 1 || manualItem.PendingQuantity != 0 || manualItem.Checked {
		t.Fatalf("unexpected manual-only derivation: %+v", manualItem)
	}

	lowItem := findShoppingItem(t, items, "Low Stock")
	if lowItem.Reason == nil || *lowItem.Reason != "low_stock" || lowItem.NeededQuantity != 3 || lowItem.Checked {
		t.Fatalf("unexpected low-stock derivation: %+v", lowItem)
	}
	if !lowItem.LowStock || lowItem.LowStockAmount == nil || *lowItem.LowStockAmount != 3 {
		t.Fatalf("expected current low-stock aggregates, got %+v", lowItem)
	}

	bothItem := findShoppingItem(t, items, "Both Reasons")
	if bothItem.Reason == nil || *bothItem.Reason != "manual" || bothItem.NeededQuantity != 3 {
		t.Fatalf("expected manual reason to win with shortage-based need, got %+v", bothItem)
	}

	pendingItem := findShoppingItem(t, items, "Pending Only")
	if pendingItem.Reason == nil || *pendingItem.Reason != "pending" || pendingItem.PendingQuantity != 2 || pendingItem.NeededQuantity != 0 || !pendingItem.Checked {
		t.Fatalf("unexpected pending-only derivation: %+v", pendingItem)
	}
	if pendingItem.PendingPurchasedOnDate == nil || *pendingItem.PendingPurchasedOnDate != "2026-11-30" {
		t.Fatalf("expected pending purchase date, got %+v", pendingItem.PendingPurchasedOnDate)
	}

	// Pending quantity subtracts from the low-stock base need without going negative.
	e.seedPending(t, low.ID, 1, "")
	items = e.getItems(t)
	lowItem = findShoppingItem(t, items, "Low Stock")
	if lowItem.NeededQuantity != 2 || lowItem.PendingQuantity != 1 || !lowItem.Checked || lowItem.Reason == nil || *lowItem.Reason != "low_stock" {
		t.Fatalf("expected needed=2 pending=1 checked low_stock, got %+v", lowItem)
	}

	// A pending quantity larger than the base need clamps needed quantity at zero.
	if _, err := e.conn.Exec(`UPDATE shopping_cart_items SET quantity = 10 WHERE product_id = ?`, low.ID); err != nil {
		t.Fatalf("update pending quantity: %v", err)
	}
	items = e.getItems(t)
	lowItem = findShoppingItem(t, items, "Low Stock")
	if lowItem.NeededQuantity != 0 {
		t.Fatalf("expected needed quantity clamped to 0, got %+v", lowItem)
	}
}

func TestShoppingListOrderingAndEmptyShape(t *testing.T) {
	e := newShoppingListTestEnv(t)

	items := e.getItems(t)
	if len(items) != 0 {
		t.Fatalf("expected empty shopping list, got %+v", items)
	}
	rec := doReq(t, e.h, http.MethodGet, "/api/shopping-list", nil, e.tok)
	if rec.Body.String() != "{\"items\":[]}\n" {
		t.Fatalf("expected stable empty shape, got %q", rec.Body.String())
	}

	e.createProduct(t, map[string]any{"name": "beta", "manually_added_to_shopping_list": true})
	e.createProduct(t, map[string]any{"name": "Alpha", "manually_added_to_shopping_list": true})
	e.createProduct(t, map[string]any{"name": "gamma", "manually_added_to_shopping_list": true})
	checked := e.createProduct(t, map[string]any{"name": "aardvark"})
	e.seedPending(t, checked.ID, 1, "")

	items = e.getItems(t)
	want := []string{"Alpha", "beta", "gamma", "aardvark"}
	for i, name := range want {
		if items[i].Name != name {
			t.Fatalf("order[%d] = %q, want %q; full=%+v", i, items[i].Name, name, items)
		}
	}
	if !items[3].Checked {
		t.Fatalf("expected checked pending item last, got %+v", items[3])
	}
}

func decodeShoppingListItem(t *testing.T, rec *httptest.ResponseRecorder) ShoppingListItem {
	t.Helper()
	var resp struct {
		Item ShoppingListItem `json:"item"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode shopping-list item: %v; body=%s", err, rec.Body.String())
	}
	return resp.Item
}

func TestShoppingListCheckOffAndUncheck(t *testing.T) {
	e := newShoppingListTestEnv(t)

	low := e.createProduct(t, map[string]any{"name": "Checks Low", "minimum_value": 5})
	e.addStock(t, low.ID, 2)
	manual := e.createProduct(t, map[string]any{
		"name": "Checks Manual", "manually_added_to_shopping_list": true,
	})
	pendingOnly := e.createProduct(t, map[string]any{"name": "Checks Pending"})

	var beforeCount int
	_ = e.conn.QueryRow(`SELECT COUNT(1) FROM items`).Scan(&beforeCount)

	// Default low-stock check-off records the full needed quantity and today's date.
	rec := doReq(t, e.h, http.MethodPut, "/api/shopping-list/"+itoa(low.ID), map[string]any{"checked": true}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("check low expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	item := decodeShoppingListItem(t, rec)
	if item.PendingQuantity != 3 || !item.Checked || item.Reason == nil || *item.Reason != "low_stock" {
		t.Fatalf("expected low-stock default pending 3, got %+v", item)
	}
	if item.PendingPurchasedOnDate == nil || *item.PendingPurchasedOnDate != todayUTC().Format(domain.DateLayout) {
		t.Fatalf("expected today's purchase date, got %+v", item.PendingPurchasedOnDate)
	}
	if !item.OnShoppingList {
		t.Fatalf("checked item must stay on the list, got %+v", item)
	}

	// Repeated retries never inflate quantity.
	rec = doReq(t, e.h, http.MethodPut, "/api/shopping-list/"+itoa(low.ID), map[string]any{"checked": true}, e.tok)
	item = decodeShoppingListItem(t, rec)
	if item.PendingQuantity != 3 {
		t.Fatalf("expected retry to leave pending at 3, got %+v", item)
	}

	// Explicit partial quantity and date update only supplied fields.
	rec = doReq(t, e.h, http.MethodPut, "/api/shopping-list/"+itoa(low.ID), map[string]any{
		"checked": true, "quantity": 2, "purchased_on_date": "2026-11-30",
	}, e.tok)
	item = decodeShoppingListItem(t, rec)
	if item.PendingQuantity != 2 || item.NeededQuantity != 1 || item.PendingPurchasedOnDate == nil || *item.PendingPurchasedOnDate != "2026-11-30" {
		t.Fatalf("expected explicit pending 2 on 2026-11-30, got %+v", item)
	}
	rec = doReq(t, e.h, http.MethodPut, "/api/shopping-list/"+itoa(low.ID), map[string]any{
		"checked": true, "quantity": 2, "purchased_on_date": "2026-11-30",
	}, e.tok)
	item = decodeShoppingListItem(t, rec)
	if item.PendingQuantity != 2 {
		t.Fatalf("expected identical retry to keep pending 2, got %+v", item)
	}

	var afterCount int
	_ = e.conn.QueryRow(`SELECT COUNT(1) FROM items`).Scan(&afterCount)
	if afterCount != beforeCount {
		t.Fatalf("check-off must not create inventory items: before=%d after=%d", beforeCount, afterCount)
	}

	// Manual check-off with an explicit larger quantity is allowed.
	rec = doReq(t, e.h, http.MethodPut, "/api/shopping-list/"+itoa(manual.ID), map[string]any{"checked": true, "quantity": 5}, e.tok)
	item = decodeShoppingListItem(t, rec)
	if item.PendingQuantity != 5 || item.Reason == nil || *item.Reason != "manual" {
		t.Fatalf("expected manual pending 5, got %+v", item)
	}

	// Pending-only check-off, then uncheck drops off the list.
	rec = doReq(t, e.h, http.MethodPut, "/api/shopping-list/"+itoa(pendingOnly.ID), map[string]any{"checked": true, "quantity": 2}, e.tok)
	item = decodeShoppingListItem(t, rec)
	if item.Reason == nil || *item.Reason != "pending" || item.PendingQuantity != 2 {
		t.Fatalf("expected pending-only checked item, got %+v", item)
	}
	rec = doReq(t, e.h, http.MethodPut, "/api/shopping-list/"+itoa(pendingOnly.ID), map[string]any{"checked": false}, e.tok)
	item = decodeShoppingListItem(t, rec)
	if item.OnShoppingList || item.Checked || item.PendingQuantity != 0 || item.Reason != nil {
		t.Fatalf("expected pending-only uncheck off list with null reason, got %+v", item)
	}
	if item.ManuallyAddedToShoppingList {
		t.Fatalf("uncheck must not set the manual flag, got %+v", item)
	}

	// Manual uncheck keeps manual membership; low-stock uncheck keeps shortage membership.
	rec = doReq(t, e.h, http.MethodPut, "/api/shopping-list/"+itoa(manual.ID), map[string]any{"checked": false}, e.tok)
	item = decodeShoppingListItem(t, rec)
	if !item.OnShoppingList || item.Reason == nil || *item.Reason != "manual" || item.PendingQuantity != 0 {
		t.Fatalf("expected manual item to remain listed after uncheck, got %+v", item)
	}
	rec = doReq(t, e.h, http.MethodPut, "/api/shopping-list/"+itoa(low.ID), map[string]any{"checked": false}, e.tok)
	item = decodeShoppingListItem(t, rec)
	if !item.OnShoppingList || item.Reason == nil || *item.Reason != "low_stock" || item.PendingQuantity != 0 {
		t.Fatalf("expected low-stock item to remain listed after uncheck, got %+v", item)
	}
	rec = doReq(t, e.h, http.MethodPut, "/api/shopping-list/"+itoa(low.ID), map[string]any{"checked": false}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected idempotent uncheck, got %d: %s", rec.Code, rec.Body.String())
	}

	// Unknown product -> 404.
	rec = doReq(t, e.h, http.MethodPut, "/api/shopping-list/99999", map[string]any{"checked": true}, e.tok)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("unknown product expected 404, got %d: %s", rec.Code, rec.Body.String())
	}

	// Validation matrix -> 422 and no pending mutation.
	invalidBodies := []map[string]any{
		{"quantity": 1},
		{"checked": "yes"},
		{"checked": true, "quantity": 0},
		{"checked": true, "quantity": 501},
		{"checked": true, "quantity": 1.5},
		{"checked": true, "purchased_on_date": "2026/11/30"},
		{"checked": true, "purchased_on_date": ""},
	}
	for _, body := range invalidBodies {
		rec = doReq(t, e.h, http.MethodPut, "/api/shopping-list/"+itoa(manual.ID), body, e.tok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("invalid body %v expected 422, got %d: %s", body, rec.Code, rec.Body.String())
		}
	}
	var pendingCount int
	_ = e.conn.QueryRow(`SELECT COUNT(1) FROM shopping_cart_items WHERE product_id = ?`, manual.ID).Scan(&pendingCount)
	if pendingCount != 0 {
		t.Fatalf("invalid uncheck/check requests must not create pending state, got %d", pendingCount)
	}
}

func TestShoppingListAddAndRemove(t *testing.T) {
	e := newShoppingListTestEnv(t)

	existing := e.createProduct(t, map[string]any{"name": "Oat Milk"})
	e.createProduct(t, map[string]any{"name": "Manual Remove"})
	low := e.createProduct(t, map[string]any{"name": "Low Remove", "minimum_value": 3})
	e.addStock(t, low.ID, 1)
	e.setManual(t, low.ID, true)

	// Add by product ID is idempotent.
	for i := 0; i < 2; i++ {
		rec := doReq(t, e.h, http.MethodPost, "/api/shopping-list", map[string]any{"product_id": existing.ID}, e.tok)
		if rec.Code != http.StatusOK {
			t.Fatalf("add by id expected 200, got %d: %s", rec.Code, rec.Body.String())
		}
		var resp struct {
			Item    ShoppingListItem `json:"item"`
			Created bool             `json:"created"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &resp)
		if resp.Created || !resp.Item.ManuallyAddedToShoppingList || !resp.Item.OnShoppingList || resp.Item.ID != existing.ID {
			t.Fatalf("unexpected idempotent add response: %+v", resp)
		}
	}
	var productCount int
	_ = e.conn.QueryRow(`SELECT COUNT(1) FROM products WHERE LOWER(name) = 'oat milk'`).Scan(&productCount)
	if productCount != 1 {
		t.Fatalf("add by id must not duplicate products, got %d", productCount)
	}
	var pendingCount int
	_ = e.conn.QueryRow(`SELECT COUNT(1) FROM shopping_cart_items WHERE product_id = ?`, existing.ID).Scan(&pendingCount)
	if pendingCount != 0 {
		t.Fatalf("add must not create pending state, got %d", pendingCount)
	}

	// Add by name pins an existing product case-insensitively, ignoring taxonomy.
	rec := doReq(t, e.h, http.MethodPost, "/api/shopping-list", map[string]any{
		"name": "  oat milk  ", "category_id": 99999, "default_location_id": 99999,
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("add existing name expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var nameResp struct {
		Item    ShoppingListItem `json:"item"`
		Created bool             `json:"created"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &nameResp)
	if nameResp.Created || nameResp.Item.ID != existing.ID || !nameResp.Item.ManuallyAddedToShoppingList {
		t.Fatalf("expected existing Oat Milk pinned, got %+v", nameResp)
	}

	// New name requires taxonomy and creates a per-item manual product.
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping-list", map[string]any{
		"name": "API Oat Milk", "minimum_value": 4,
	}, e.tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("new name without taxonomy expected 422, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping-list", map[string]any{
		"name": "API Oat Milk", "category_id": 99999, "default_location_id": e.locID,
	}, e.tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("new name with missing category expected 422, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping-list", map[string]any{
		"name": "API Oat Milk", "category_id": e.catID, "default_location_id": 99999,
	}, e.tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("new name with missing location expected 422, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping-list", map[string]any{
		"name": "API Oat Milk", "category_id": e.catID, "default_location_id": e.locID, "minimum_value": 4,
	}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("new name expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var createdResp struct {
		Item    ShoppingListItem `json:"item"`
		Created bool             `json:"created"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &createdResp)
	if !createdResp.Created || createdResp.Item.Name != "API Oat Milk" || createdResp.Item.LabelPrintMode != "per_item" || !createdResp.Item.ManuallyAddedToShoppingList || createdResp.Item.MinimumValue == nil || *createdResp.Item.MinimumValue != 4 {
		t.Fatalf("unexpected created product: %+v", createdResp)
	}

	// Request-mode validation.
	for _, body := range []map[string]any{
		{},
		{"product_id": existing.ID, "name": "Oat Milk"},
	} {
		rec = doReq(t, e.h, http.MethodPost, "/api/shopping-list", body, e.tok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("invalid add mode %v expected 422, got %d: %s", body, rec.Code, rec.Body.String())
		}
	}
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping-list", map[string]any{"product_id": 99999}, e.tok)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("unknown product add expected 404, got %d: %s", rec.Code, rec.Body.String())
	}

	// Remove idempotently clears manual + pending membership.
	manualID := int64(0)
	_ = e.conn.QueryRow(`SELECT id FROM products WHERE name = 'Manual Remove'`).Scan(&manualID)
	rec = doReq(t, e.h, http.MethodDelete, "/api/shopping-list/"+itoa(manualID), nil, e.tok)
	if rec.Code != http.StatusOK || !bodyHas(rec, `"still_on_list":false`) || !bodyHas(rec, `"reason":null`) {
		t.Fatalf("remove manual expected false/null, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, e.h, http.MethodDelete, "/api/shopping-list/"+itoa(manualID), nil, e.tok)
	if rec.Code != http.StatusOK || !bodyHas(rec, `"still_on_list":false`) {
		t.Fatalf("expected idempotent remove, got %d: %s", rec.Code, rec.Body.String())
	}

	// Remove pending-only membership.
	e.seedPending(t, existing.ID, 1, "")
	rec = doReq(t, e.h, http.MethodDelete, "/api/shopping-list/"+itoa(existing.ID), nil, e.tok)
	if rec.Code != http.StatusOK || !bodyHas(rec, `"still_on_list":false`) {
		t.Fatalf("remove pending-only expected false, got %d: %s", rec.Code, rec.Body.String())
	}

	// Low stock survives removal.
	rec = doReq(t, e.h, http.MethodDelete, "/api/shopping-list/"+itoa(low.ID), nil, e.tok)
	if rec.Code != http.StatusOK || !bodyHas(rec, `"still_on_list":true`) || !bodyHas(rec, `"reason":"low_stock"`) {
		t.Fatalf("remove low-stock expected true/low_stock, got %d: %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, e.h, http.MethodDelete, "/api/shopping-list/99999", nil, e.tok)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("remove unknown expected 404, got %d: %s", rec.Code, rec.Body.String())
	}
}

func itoa(v int64) string {
	return strconv.FormatInt(v, 10)
}

func bodyHas(rec *httptest.ResponseRecorder, want string) bool {
	return strings.Contains(rec.Body.String(), want)
}

func (e *shoppingListTestEnv) createLocation(t *testing.T, name string) int64 {
	t.Helper()
	rec := doReq(t, e.h, http.MethodPost, "/api/locations", map[string]any{"name": name}, e.tok)
	var resp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	if resp.Location.ID == 0 {
		t.Fatalf("create location %q failed: %d %s", name, rec.Code, rec.Body.String())
	}
	return resp.Location.ID
}

func TestShoppingListPutAway(t *testing.T) {
	e := newShoppingListTestEnv(t)
	fake := &fakeDriver{}
	e.srv.Printer.RegisterDriver(printer.DriverIPPZPL, fake)
	rec := doReq(t, e.h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Put Away Printer", "driver": "ipp_zpl", "endpoint": "http://192.168.1.50:631/ipp/print", "enabled": true,
	}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create printer failed: %d %s", rec.Code, rec.Body.String())
	}

	secondLoc := e.createLocation(t, "Second Pantry")
	product := e.createProduct(t, map[string]any{
		"name": "Pasta Put Away", "default_due_days": 10, "label_print_mode": "per_item",
	})
	e.seedPending(t, product.ID, 2, "2026-11-20")
	e.setManual(t, product.ID, true)

	// Partial put-away honors explicit choices and leaves a precise remainder.
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping-list/"+itoa(product.ID)+"/put-away", map[string]any{
		"quantity": 1, "location_id": secondLoc, "due_on_date": "2026-12-01", "notes": "partial", "label_print_mode": "none",
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("partial put-away expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var partialResp struct {
		Items                    []Item   `json:"items"`
		RemainingPendingQuantity int      `json:"remaining_pending_quantity"`
		PrintWarnings            []string `json:"print_warnings"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &partialResp)
	if len(partialResp.Items) != 1 || partialResp.RemainingPendingQuantity != 1 {
		t.Fatalf("unexpected partial put-away response: %+v", partialResp)
	}
	it := partialResp.Items[0]
	if it.LocationID == nil || *it.LocationID != secondLoc {
		t.Fatalf("expected explicit location %d, got %+v", secondLoc, it.LocationID)
	}
	if it.PurchasedOnDate == nil || *it.PurchasedOnDate != "2026-11-20" {
		t.Fatalf("expected pending purchase date, got %+v", it.PurchasedOnDate)
	}
	if it.DueOnDate == nil || *it.DueOnDate != "2026-12-01" {
		t.Fatalf("expected explicit due date, got %+v", it.DueOnDate)
	}
	if it.Notes == nil || *it.Notes != "partial" {
		t.Fatalf("expected explicit notes, got %+v", it.Notes)
	}
	var pendingQty int
	_ = e.conn.QueryRow(`SELECT COALESCE(SUM(quantity), 0) FROM shopping_cart_items WHERE product_id = ?`, product.ID).Scan(&pendingQty)
	if pendingQty != 1 {
		t.Fatalf("expected pending remainder 1, got %d", pendingQty)
	}
	var manual int
	_ = e.conn.QueryRow(`SELECT manually_added_to_shopping_list FROM products WHERE id = ?`, product.ID).Scan(&manual)
	if manual != 0 {
		t.Fatalf("expected manual flag cleared on partial put-away, got %d", manual)
	}

	// Full default put-away uses product defaults and prints through the normal batch path.
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping-list/"+itoa(product.ID)+"/put-away", map[string]any{}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("full put-away expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var fullResp struct {
		Items                    []Item `json:"items"`
		RemainingPendingQuantity int    `json:"remaining_pending_quantity"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &fullResp)
	if len(fullResp.Items) != 1 || fullResp.RemainingPendingQuantity != 0 {
		t.Fatalf("unexpected full put-away response: %+v", fullResp)
	}
	it = fullResp.Items[0]
	if it.LocationID == nil || *it.LocationID != e.locID || it.DueOnDate == nil || *it.DueOnDate != "2026-11-30" {
		t.Fatalf("expected default location and computed due date, got %+v", it)
	}
	if len(fake.jobs) != 1 {
		t.Fatalf("expected one item label print from per_item mode, got %d", len(fake.jobs))
	}
	var pendingCount int
	_ = e.conn.QueryRow(`SELECT COUNT(1) FROM shopping_cart_items WHERE product_id = ?`, product.ID).Scan(&pendingCount)
	if pendingCount != 0 {
		t.Fatalf("expected pending row deleted after full put-away, got %d", pendingCount)
	}

	var itemCount int
	_ = e.conn.QueryRow(`SELECT COUNT(1) FROM items WHERE product_id = ?`, product.ID).Scan(&itemCount)
	jobsAfter := len(fake.jobs)

	// Repeated put-away is rejected with the exact error and cannot duplicate inventory.
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping-list/"+itoa(product.ID)+"/put-away", map[string]any{}, e.tok)
	if rec.Code != http.StatusConflict || rec.Body.String() != "{\"error\":\"no pending quantity to put away\"}\n" {
		t.Fatalf("repeat put-away expected exact 409, got %d: %s", rec.Code, rec.Body.String())
	}
	var afterCount int
	_ = e.conn.QueryRow(`SELECT COUNT(1) FROM items WHERE product_id = ?`, product.ID).Scan(&afterCount)
	if afterCount != itemCount || len(fake.jobs) != jobsAfter {
		t.Fatalf("repeat put-away must not create items or print: items %d->%d jobs %d->%d", itemCount, afterCount, jobsAfter, len(fake.jobs))
	}

	// A later check-off and uncheck leaves the now pending-only product off-list.
	rec = doReq(t, e.h, http.MethodPut, "/api/shopping-list/"+itoa(product.ID), map[string]any{"checked": true}, e.tok)
	item := decodeShoppingListItem(t, rec)
	if item.PendingQuantity != 1 || !item.Checked {
		t.Fatalf("expected a fresh pending quantity of 1, got %+v", item)
	}
	rec = doReq(t, e.h, http.MethodPut, "/api/shopping-list/"+itoa(product.ID), map[string]any{"checked": false}, e.tok)
	item = decodeShoppingListItem(t, rec)
	if item.OnShoppingList || item.Checked || item.PendingQuantity != 0 || item.Reason != nil {
		t.Fatalf("expected pending-only off-list after uncheck, got %+v", item)
	}
}

func TestShoppingListPutAwayValidation(t *testing.T) {
	e := newShoppingListTestEnv(t)

	product := e.createProduct(t, map[string]any{"name": "Validated Put Away"})
	e.seedPending(t, product.ID, 2, "2026-11-20")

	invalid := []map[string]any{
		{"quantity": 0},
		{"quantity": -1},
		{"quantity": 3},
		{"purchased_on_date": ""},
		{"purchased_on_date": "2026/11/20"},
		{"due_on_date": "not-a-date"},
		{"label_print_mode": "bogus"},
		{"location_id": 99999},
	}
	for _, body := range invalid {
		rec := doReq(t, e.h, http.MethodPost, "/api/shopping-list/"+itoa(product.ID)+"/put-away", body, e.tok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("invalid put-away %v expected 422, got %d: %s", body, rec.Code, rec.Body.String())
		}
	}
	var pendingQty, itemCount int
	_ = e.conn.QueryRow(`SELECT COALESCE(SUM(quantity), 0) FROM shopping_cart_items WHERE product_id = ?`, product.ID).Scan(&pendingQty)
	_ = e.conn.QueryRow(`SELECT COUNT(1) FROM items WHERE product_id = ?`, product.ID).Scan(&itemCount)
	if pendingQty != 2 || itemCount != 0 {
		t.Fatalf("invalid put-away must not mutate state, pending=%d items=%d", pendingQty, itemCount)
	}

	// Empty due_on_date is treated as omitted, unlike purchased_on_date.
	rec := doReq(t, e.h, http.MethodPost, "/api/shopping-list/"+itoa(product.ID)+"/put-away", map[string]any{
		"quantity": 1, "due_on_date": "", "label_print_mode": "none",
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("empty due_on_date should be omitted, got %d: %s", rec.Code, rec.Body.String())
	}

	// Unknown products are 404; existing products without pending state are 409.
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping-list/99999/put-away", map[string]any{}, e.tok)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("unknown product put-away expected 404, got %d: %s", rec.Code, rec.Body.String())
	}
	noPending := e.createProduct(t, map[string]any{"name": "No Pending Put Away"})
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping-list/"+itoa(noPending.ID)+"/put-away", map[string]any{}, e.tok)
	if rec.Code != http.StatusConflict || rec.Body.String() != "{\"error\":\"no pending quantity to put away\"}\n" {
		t.Fatalf("no-pending put-away expected exact 409, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestShoppingListPutAwayLabelModes(t *testing.T) {
	e := newShoppingListTestEnv(t)
	fake := &fakeDriver{}
	e.srv.Printer.RegisterDriver(printer.DriverIPPZPL, fake)
	rec := doReq(t, e.h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Label Mode Printer", "driver": "ipp_zpl", "endpoint": "http://192.168.1.51:631/ipp/print", "enabled": true,
	}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create zpl printer failed: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, e.h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Browser PDF", "driver": "browser_pdf", "enabled": true,
	}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create browser_pdf printer failed: %d %s", rec.Code, rec.Body.String())
	}
	var pdfPrinterResp struct {
		Printer PrinterRecord `json:"printer"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &pdfPrinterResp)

	product := e.createProduct(t, map[string]any{
		"name": "Label Mode Put Away", "label_print_mode": "per_item",
	})
	e.seedPending(t, product.ID, 2, "2026-11-20")

	// With the LAN printer resolved first (no defaults), only LAN prints and pdf_urls is empty.
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping-list/"+itoa(product.ID)+"/put-away", map[string]any{
		"quantity": 1, "label_print_mode": "single",
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("single label put-away expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var singleResp struct {
		PDFURLs []string `json:"pdf_urls"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &singleResp)
	if len(fake.jobs) != 1 {
		t.Fatalf("expected one product label for single mode, got %d jobs", len(fake.jobs))
	}
	if len(singleResp.PDFURLs) != 0 {
		t.Fatalf("expected no pdf_urls when resolved printer is LAN, got %+v", singleResp.PDFURLs)
	}

	// Switch household default to browser_pdf: per_item returns item PDF URL and sends zero LAN jobs.
	rec = doReq(t, e.h, http.MethodPatch, "/api/settings", map[string]any{
		"default_printer_id": pdfPrinterResp.Printer.ID,
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("set browser_pdf default failed: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping-list/"+itoa(product.ID)+"/put-away", map[string]any{
		"quantity": 1, "label_print_mode": "per_item",
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("per_item label put-away expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var perItemResp struct {
		PDFURLs []string `json:"pdf_urls"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &perItemResp)
	if len(fake.jobs) != 1 {
		t.Fatalf("expected zero additional LAN jobs when resolved printer is browser_pdf, got %d jobs", len(fake.jobs))
	}
	if len(perItemResp.PDFURLs) != 1 || !strings.Contains(perItemResp.PDFURLs[0], "/api/labels/item/") {
		t.Fatalf("expected item PDF URL for per_item mode, got %+v", perItemResp.PDFURLs)
	}

	// Also verify single-mode PDF URL when browser_pdf is resolved.
	singleProd := e.createProduct(t, map[string]any{
		"name": "Single PDF Put Away", "label_print_mode": "single",
	})
	e.seedPending(t, singleProd.ID, 1, "2026-11-20")
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping-list/"+itoa(singleProd.ID)+"/put-away", map[string]any{
		"quantity": 1, "label_print_mode": "single",
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("single pdf put-away expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &singleResp)
	if len(singleResp.PDFURLs) != 1 || !strings.Contains(singleResp.PDFURLs[0], "/api/labels/product/") {
		t.Fatalf("expected product PDF URL for single mode, got %+v", singleResp.PDFURLs)
	}

	// Reset household default back to LAN for the printer-failure warning check.
	rec = doReq(t, e.h, http.MethodPatch, "/api/settings", map[string]any{
		"default_printer_id": nil,
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("clear default printer failed: %d %s", rec.Code, rec.Body.String())
	}

	// Printer failures are post-commit warnings, not rollbacks.
	failProduct := e.createProduct(t, map[string]any{
		"name": "Warning Put Away", "label_print_mode": "per_item",
	})
	e.seedPending(t, failProduct.ID, 1, "")
	fake.fail = true
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping-list/"+itoa(failProduct.ID)+"/put-away", map[string]any{}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("printer failure put-away expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var warnResp struct {
		Items         []Item   `json:"items"`
		PrintWarnings []string `json:"print_warnings"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &warnResp)
	if len(warnResp.Items) != 1 || len(warnResp.PrintWarnings) == 0 || !strings.Contains(strings.Join(warnResp.PrintWarnings, ","), "printer offline") {
		t.Fatalf("expected committed item with print warning, got %+v", warnResp)
	}
	var remaining int
	_ = e.conn.QueryRow(`SELECT COUNT(1) FROM shopping_cart_items WHERE product_id = ?`, failProduct.ID).Scan(&remaining)
	if remaining != 0 {
		t.Fatalf("printer warning must not roll back pending state, got %d", remaining)
	}
}

func TestShoppingListPendingClearedOnPurchasePaths(t *testing.T) {
	e := newShoppingListTestEnv(t)

	pendingCount := func(t *testing.T, productID int64) int {
		t.Helper()
		var n int
		_ = e.conn.QueryRow(`SELECT COUNT(1) FROM shopping_cart_items WHERE product_id = ?`, productID).Scan(&n)
		return n
	}
	manualFlag := func(t *testing.T, productID int64) int {
		t.Helper()
		var n int
		_ = e.conn.QueryRow(`SELECT manually_added_to_shopping_list FROM products WHERE id = ?`, productID).Scan(&n)
		return n
	}

	// Direct item creation clears pending in the same transaction.
	direct := e.createProduct(t, map[string]any{"name": "Direct Purchase"})
	e.seedPending(t, direct.ID, 2, "2026-11-20")
	e.setManual(t, direct.ID, true)
	rec := doReq(t, e.h, http.MethodPost, "/api/items", map[string]any{
		"product_id": direct.ID, "quantity": 1, "label_print_mode": "none",
	}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("direct item purchase expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	if pendingCount(t, direct.ID) != 0 || manualFlag(t, direct.ID) != 0 {
		t.Fatalf("expected direct item purchase to clear pending and manual flags")
	}

	// Purchase workflow clears pending in the same transaction.
	workflow := e.createProduct(t, map[string]any{"name": "Workflow Purchase"})
	e.seedPending(t, workflow.ID, 2, "2026-11-20")
	e.setManual(t, workflow.ID, true)
	rec = doReq(t, e.h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"product_id": workflow.ID, "quantity": 1, "label_print_mode": "none",
	}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("workflow purchase expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	if pendingCount(t, workflow.ID) != 0 || manualFlag(t, workflow.ID) != 0 {
		t.Fatalf("expected workflow purchase to clear pending and manual flags")
	}

	// Unified Shopping cart commit clears pending/unreviewed & manual once per product even with repeated cart entries.
	shopping := e.createProduct(t, map[string]any{"name": "Shopping Mode Purchase"})
	e.seedPending(t, shopping.ID, 2, "2026-11-20")
	e.setManual(t, shopping.ID, true)
	for i := 0; i < 2; i++ {
		rec = doReq(t, e.h, http.MethodPost, "/api/shopping/cart", map[string]any{
			"product_id": shopping.ID, "quantity": 1, "label_print_mode": "none",
		}, e.tok)
		if rec.Code != http.StatusCreated {
			t.Fatalf("add cart item %d expected 201, got %d: %s", i, rec.Code, rec.Body.String())
		}
	}
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping/cart/commit", nil, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("commit shopping cart expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var commitResp struct {
		CommittedItems []Item `json:"committed_items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &commitResp)
	if len(commitResp.CommittedItems) != 2 {
		t.Fatalf("expected both repeated cart entries committed, got %d", len(commitResp.CommittedItems))
	}
	if pendingCount(t, shopping.ID) != 0 || manualFlag(t, shopping.ID) != 0 {
		t.Fatalf("expected Shopping Mode commit to clear pending and manual flags")
	}
}

func TestShoppingListAuthAndSummaryRegression(t *testing.T) {
	e := newShoppingListTestEnv(t)

	product := e.createProduct(t, map[string]any{"name": "Auth Product", "minimum_value": 5})

	// Unauthenticated requests are rejected without mutating state.
	unauth := []struct {
		method string
		path   string
		body   any
	}{
		{http.MethodGet, "/api/shopping-list", nil},
		{http.MethodPut, "/api/shopping-list/" + itoa(product.ID), map[string]any{"checked": true}},
		{http.MethodPost, "/api/shopping-list", map[string]any{"product_id": product.ID}},
		{http.MethodDelete, "/api/shopping-list/" + itoa(product.ID), nil},
		{http.MethodPost, "/api/shopping-list/" + itoa(product.ID) + "/put-away", map[string]any{}},
	}
	for _, tc := range unauth {
		rec := doReq(t, e.h, tc.method, tc.path, tc.body, "")
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("unauthenticated %s %s expected 401, got %d: %s", tc.method, tc.path, rec.Code, rec.Body.String())
		}
	}
	var pendingCount, itemCount, manual int
	_ = e.conn.QueryRow(`SELECT COUNT(1) FROM shopping_cart_items WHERE product_id = ?`, product.ID).Scan(&pendingCount)
	_ = e.conn.QueryRow(`SELECT COUNT(1) FROM items WHERE product_id = ?`, product.ID).Scan(&itemCount)
	_ = e.conn.QueryRow(`SELECT manually_added_to_shopping_list FROM products WHERE id = ?`, product.ID).Scan(&manual)
	if pendingCount != 0 || itemCount != 0 || manual != 0 {
		t.Fatalf("unauthenticated requests mutated state: pending=%d items=%d manual=%d", pendingCount, itemCount, manual)
	}

	// A household member (non-admin) can use every shopping-list operation.
	rec := doReq(t, e.h, http.MethodPost, "/api/users", map[string]any{
		"email": "shopper@home.local", "password": "password123", "role": "member",
	}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create member expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, e.h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "shopper@home.local", "password": "password123", "mode": "bearer",
	}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	memberTok := loginResp.Token
	if memberTok == "" {
		t.Fatalf("expected member bearer token, got %d: %s", rec.Code, rec.Body.String())
	}

	if rec := doReq(t, e.h, http.MethodGet, "/api/shopping-list", nil, memberTok); rec.Code != http.StatusOK {
		t.Fatalf("member list expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := doReq(t, e.h, http.MethodPut, "/api/shopping-list/"+itoa(product.ID), map[string]any{"checked": true}, memberTok); rec.Code != http.StatusOK {
		t.Fatalf("member check expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := doReq(t, e.h, http.MethodPost, "/api/shopping-list/"+itoa(product.ID)+"/put-away", map[string]any{"label_print_mode": "none"}, memberTok); rec.Code != http.StatusOK {
		t.Fatalf("member put-away expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := doReq(t, e.h, http.MethodPost, "/api/shopping-list", map[string]any{"product_id": product.ID}, memberTok); rec.Code != http.StatusOK {
		t.Fatalf("member add expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := doReq(t, e.h, http.MethodDelete, "/api/shopping-list/"+itoa(product.ID), nil, memberTok); rec.Code != http.StatusOK {
		t.Fatalf("member remove expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	// Summary keeps its existing product-level contract regardless of pending state.
	summaryProduct := e.createProduct(t, map[string]any{"name": "Summary Stable"})
	rec = doReq(t, e.h, http.MethodGet, "/api/summary", nil, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("summary baseline expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	baseline := rec.Body.String()
	if strings.Contains(baseline, "checked") || strings.Contains(baseline, "pending") {
		t.Fatalf("summary must not expose pending/checked fields: %s", baseline)
	}

	rec = doReq(t, e.h, http.MethodPut, "/api/shopping-list/"+itoa(summaryProduct.ID), map[string]any{"checked": true}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("summary product check expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, e.h, http.MethodGet, "/api/summary", nil, e.tok)
	if rec.Body.String() != baseline {
		t.Fatalf("summary changed after pending check-off:\nbaseline=%s\nafter=%s", baseline, rec.Body.String())
	}
	rec = doReq(t, e.h, http.MethodPut, "/api/shopping-list/"+itoa(summaryProduct.ID), map[string]any{"checked": false}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("summary product uncheck expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, e.h, http.MethodGet, "/api/summary", nil, e.tok)
	if rec.Body.String() != baseline {
		t.Fatalf("summary changed after pending uncheck:\nbaseline=%s\nafter=%s", baseline, rec.Body.String())
	}
}

func TestShoppingListQuantityParityAndClearing(t *testing.T) {
	e := newShoppingListTestEnv(t)

	findView := func(state ShoppingState, productID int64) ShoppingListItemView {
		t.Helper()
		for _, g := range state.Groups {
			for _, it := range g.Items {
				if it.ProductID == productID {
					return it
				}
			}
		}
		t.Fatalf("product %d not present in shopping state", productID)
		return ShoppingListItemView{}
	}

	product := e.createProduct(t, map[string]any{"name": "Parity Quantity"})

	// Adding with an explicit quantity persists the override on both surfaces.
	rec := doReq(t, e.h, http.MethodPost, "/api/shopping-list", map[string]any{
		"product_id": product.ID, "quantity": 4,
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/shopping-list with quantity expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var addResp struct {
		Item ShoppingListItem `json:"item"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &addResp)
	if addResp.Item.NeededQuantity != 4 || addResp.Item.ShoppingListQuantity == nil || *addResp.Item.ShoppingListQuantity != 4 {
		t.Fatalf("expected added item needed=4 quantity=4, got needed=%d quantity=%v", addResp.Item.NeededQuantity, addResp.Item.ShoppingListQuantity)
	}

	listItem := findShoppingItem(t, e.getItems(t), "Parity Quantity")
	if listItem.NeededQuantity != 4 || listItem.ShoppingListQuantity == nil || *listItem.ShoppingListQuantity != 4 {
		t.Fatalf("expected GET /api/shopping-list needed=4 quantity=4, got needed=%d quantity=%v", listItem.NeededQuantity, listItem.ShoppingListQuantity)
	}

	rec = doReq(t, e.h, http.MethodGet, "/api/shopping", nil, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/shopping expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var shoppingResp struct {
		Shopping ShoppingState `json:"shopping"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &shoppingResp)
	view := findView(shoppingResp.Shopping, product.ID)
	if view.NeededQuantity != 4 || view.MinNeededQuantity != 0 {
		t.Fatalf("expected shopping needed=4 min=0, got needed=%d min=%d", view.NeededQuantity, view.MinNeededQuantity)
	}

	// Invalid quantities are rejected.
	for _, qty := range []int{0, -1, maxBatchQuantity + 1} {
		rec = doReq(t, e.h, http.MethodPost, "/api/shopping-list", map[string]any{
			"product_id": product.ID, "quantity": qty,
		}, e.tok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("quantity=%d expected 422, got %d: %s", qty, rec.Code, rec.Body.String())
		}
	}

	// Integration check-off stages the effective needed quantity.
	rec = doReq(t, e.h, http.MethodPut, "/api/shopping-list/"+itoa(product.ID), map[string]any{"checked": true}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT /api/shopping-list expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var staged int
	if err := e.conn.QueryRow(`SELECT COALESCE(SUM(quantity), 0) FROM shopping_cart_items WHERE product_id = ?`, product.ID).Scan(&staged); err != nil {
		t.Fatalf("load staged quantity: %v", err)
	}
	if staged != 4 {
		t.Fatalf("expected 4 staged units from override, got %d", staged)
	}

	// Deleting clears both the manual pin and the override.
	rec = doReq(t, e.h, http.MethodDelete, "/api/shopping-list/"+itoa(product.ID), nil, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("DELETE /api/shopping-list expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var stored any
	if err := e.conn.QueryRow(`SELECT shopping_list_quantity FROM products WHERE id = ?`, product.ID).Scan(&stored); err != nil {
		t.Fatalf("load quantity after delete: %v", err)
	}
	if stored != nil {
		t.Fatalf("expected shopping_list_quantity NULL after delete, got %v", stored)
	}

	// Toggling off also clears the override.
	toggled := e.createProduct(t, map[string]any{"name": "Toggle Quantity", "manually_added_to_shopping_list": true})
	if _, err := e.conn.Exec(`UPDATE products SET shopping_list_quantity = 4 WHERE id = ?`, toggled.ID); err != nil {
		t.Fatalf("seed toggle quantity: %v", err)
	}
	rec = doReq(t, e.h, http.MethodPost, "/api/products/"+itoa(toggled.ID)+"/toggle-shopping-list", nil, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("toggle off expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var manual int
	if err := e.conn.QueryRow(`SELECT manually_added_to_shopping_list, shopping_list_quantity FROM products WHERE id = ?`, toggled.ID).Scan(&manual, &stored); err != nil {
		t.Fatalf("load toggled product: %v", err)
	}
	if manual != 0 || stored != nil {
		t.Fatalf("expected toggle-off to clear manual and quantity, got manual=%d quantity=%v", manual, stored)
	}
}

func TestShoppingListPutAwaySetAsDefaultLocation(t *testing.T) {
	e := newShoppingListTestEnv(t)

	rec := doReq(t, e.h, http.MethodPost, "/api/locations", map[string]any{"name": "Garage"}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create second location expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var locResp struct {
		Location struct{ ID int64 } `json:"location"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	altLocID := locResp.Location.ID

	// 1. Default / false leaves product.default_location_id unchanged.
	p1 := e.createProduct(t, map[string]any{"name": "Oat Milk"})
	e.seedPending(t, p1.ID, 1, "")
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping-list/"+itoa(p1.ID)+"/put-away", map[string]any{
		"location_id":             altLocID,
		"set_as_default_location": false,
		"label_print_mode":        "none",
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("put-away false expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var gotDef int64
	if err := e.conn.QueryRow(`SELECT default_location_id FROM products WHERE id = ?`, p1.ID).Scan(&gotDef); err != nil {
		t.Fatalf("query default_location_id: %v", err)
	}
	if gotDef != e.locID {
		t.Fatalf("expected default_location_id unchanged (%d), got %d", e.locID, gotDef)
	}

	// 2. set_as_default_location=true updates product.default_location_id atomically.
	p2 := e.createProduct(t, map[string]any{"name": "Almond Milk"})
	e.seedPending(t, p2.ID, 1, "")
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping-list/"+itoa(p2.ID)+"/put-away", map[string]any{
		"location_id":             altLocID,
		"set_as_default_location": true,
		"label_print_mode":        "none",
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("put-away true expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if err := e.conn.QueryRow(`SELECT default_location_id FROM products WHERE id = ?`, p2.ID).Scan(&gotDef); err != nil {
		t.Fatalf("query default_location_id: %v", err)
	}
	if gotDef != altLocID {
		t.Fatalf("expected default_location_id updated to %d, got %d", altLocID, gotDef)
	}

	// 3. Invalid location_id returns 422 without updating default_location_id.
	p3 := e.createProduct(t, map[string]any{"name": "Soy Milk"})
	e.seedPending(t, p3.ID, 1, "")
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping-list/"+itoa(p3.ID)+"/put-away", map[string]any{
		"location_id":             99999,
		"set_as_default_location": true,
		"label_print_mode":        "none",
	}, e.tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("invalid location_id expected 422, got %d: %s", rec.Code, rec.Body.String())
	}
	if err := e.conn.QueryRow(`SELECT default_location_id FROM products WHERE id = ?`, p3.ID).Scan(&gotDef); err != nil {
		t.Fatalf("query default_location_id: %v", err)
	}
	if gotDef != e.locID {
		t.Fatalf("expected default_location_id unchanged (%d) on 422, got %d", e.locID, gotDef)
	}
}
