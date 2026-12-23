package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"

	"itemized/internal/db"
)

// setupSharedItemsTestServer creates an in-memory server with an admin user
// and returns the server, its handler, and a bearer token.
func setupSharedItemsTestServer(t *testing.T) (*Server, http.Handler, string) {
	t.Helper()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>itemized-spa</body></html>")},
	}
	srv := NewServer(conn, spaFS)
	h := srv.Handler()

	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{"email": "admin@home.local", "password": "password123"}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "admin@home.local", "password": "password123", "mode": "bearer"}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	return srv, h, loginResp.Token
}

// doReqRaw sends a raw (possibly malformed) JSON body.
func doReqRaw(t *testing.T, h http.Handler, method, path, rawBody, bearer string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(rawBody))
	req.Header.Set("Content-Type", "application/json")
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

// createSharedItemsFixture creates a category, location, product and one stock
// item, returning their IDs.
func createSharedItemsFixture(t *testing.T, h http.Handler, tok string) (catID, locID, prodID, itemID int64) {
	t.Helper()
	rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Dairy"}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create category: %d %s", rec.Code, rec.Body.String())
	}
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	catID = catResp.Category.ID

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Fridge"}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create location: %d %s", rec.Code, rec.Body.String())
	}
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	locID = locResp.Location.ID

	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Milk", "category_id": catID, "default_location_id": locID, "label_print_mode": "none",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product: %d %s", rec.Code, rec.Body.String())
	}
	var prodResp struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	prodID = prodResp.Product.ID

	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": prodID, "quantity": 1, "label_print_mode": "none",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create item: %d %s", rec.Code, rec.Body.String())
	}
	var itemsResp struct{ Items []Item }
	_ = json.Unmarshal(rec.Body.Bytes(), &itemsResp)
	if len(itemsResp.Items) != 1 {
		t.Fatalf("expected 1 created item, got %d", len(itemsResp.Items))
	}
	itemID = itemsResp.Items[0].ID
	return catID, locID, prodID, itemID
}

// TestPurchaseItemRequiredCustomField verifies that PurchaseItem (which
// delegates to CreateItems) enforces required item custom fields: a purchase
// without the required field creates no items and returns an error, and a
// purchase with the field succeeds.
func TestPurchaseItemRequiredCustomField(t *testing.T) {
	srv, h, tok := setupSharedItemsTestServer(t)
	catID, locID, prodID, _ := createSharedItemsFixture(t, h, tok)

	// Mark an item-scoped boolean field as required on the category.
	rec := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", catID), map[string]any{
		"name": "Tested", "scope": "item", "field_type": "boolean", "required": true,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create required item field: %d %s", rec.Code, rec.Body.String())
	}

	ctx := context.Background()

	// Purchase without the required custom field: error, no items created.
	items, err := srv.PurchaseItem(ctx, PurchaseItemParams{ProductID: prodID, Quantity: 2})
	if err == nil {
		t.Fatalf("expected error purchasing without required custom field, got items %+v", items)
	}
	if !strings.Contains(err.Error(), "required") {
		t.Fatalf("expected required-field error, got %q", err.Error())
	}
	var count int
	if err := srv.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM items WHERE product_id = ?`, prodID).Scan(&count); err != nil {
		t.Fatalf("count items: %v", err)
	}
	if count != 1 { // only the fixture item exists
		t.Fatalf("expected no new items after failed purchase, got %d total", count)
	}

	// Purchase with the required custom field succeeds.
	items, err = srv.PurchaseItem(ctx, PurchaseItemParams{
		ProductID:    prodID,
		Quantity:     2,
		LocationID:   &locID,
		CustomFields: map[string]any{"tested": true},
	})
	if err != nil {
		t.Fatalf("purchase with required custom field: %v", err)
	}
	if len(items) != 2 {
		t.Fatalf("expected 2 purchased items, got %d", len(items))
	}
	for _, it := range items {
		if it.CustomFields["tested"] != true {
			t.Fatalf("expected custom field tested=true on item %d, got %+v", it.ID, it.CustomFields)
		}
	}
	if err := srv.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM items WHERE product_id = ?`, prodID).Scan(&count); err != nil {
		t.Fatalf("count items: %v", err)
	}
	if count != 3 {
		t.Fatalf("expected 3 total items after successful purchase, got %d", count)
	}
}

// TestItemHandlerErrorPaths covers the status codes the refactored item
// handlers (create, update, delete, open, transfer) can return that were not
// exercised by existing tests.
func TestItemHandlerErrorPaths(t *testing.T) {
	_, h, tok := setupSharedItemsTestServer(t)
	_, locID, prodID, itemID := createSharedItemsFixture(t, h, tok)

	// --- handleCreateItems (POST /api/items) ---

	// 422 product_id is required.
	rec := doReq(t, h, http.MethodPost, "/api/items", map[string]any{}, tok)
	if rec.Code != http.StatusUnprocessableEntity || !strings.Contains(rec.Body.String(), "product_id is required") {
		t.Fatalf("POST /api/items without product_id expected 422 product_id is required, got %d: %s", rec.Code, rec.Body.String())
	}

	// 404 product not found.
	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{"product_id": 999}, tok)
	if rec.Code != http.StatusNotFound || !strings.Contains(rec.Body.String(), "product not found") {
		t.Fatalf("POST /api/items unknown product expected 404 product not found, got %d: %s", rec.Code, rec.Body.String())
	}

	// 422 invalid purchased_on_date.
	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{"product_id": prodID, "purchased_on_date": "not-a-date"}, tok)
	if rec.Code != http.StatusUnprocessableEntity || !strings.Contains(rec.Body.String(), "invalid purchased_on_date") {
		t.Fatalf("POST /api/items invalid purchased_on_date expected 422, got %d: %s", rec.Code, rec.Body.String())
	}

	// 422 invalid measurement (more than one dimension set).
	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": prodID, "volume_value": 1, "volume_unit": "gal", "weight_value": 1, "weight_unit": "kg",
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity || !strings.Contains(rec.Body.String(), "only one measurement type") {
		t.Fatalf("POST /api/items multi-dimension measurement expected 422, got %d: %s", rec.Code, rec.Body.String())
	}

	// 400 invalid json.
	rec = doReqRaw(t, h, http.MethodPost, "/api/items", "{not json", tok)
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "invalid json") {
		t.Fatalf("POST /api/items malformed json expected 400, got %d: %s", rec.Code, rec.Body.String())
	}

	// --- handleUpdateItem (PATCH /api/items/{id}) ---

	// 400 invalid item id.
	rec = doReq(t, h, http.MethodPatch, "/api/items/abc", map[string]any{"notes": "x"}, tok)
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "invalid item id") {
		t.Fatalf("PATCH /api/items/abc expected 400 invalid item id, got %d: %s", rec.Code, rec.Body.String())
	}

	// 404 item not found.
	rec = doReq(t, h, http.MethodPatch, "/api/items/999", map[string]any{"notes": "x"}, tok)
	if rec.Code != http.StatusNotFound || !strings.Contains(rec.Body.String(), "item not found") {
		t.Fatalf("PATCH /api/items/999 expected 404 item not found, got %d: %s", rec.Code, rec.Body.String())
	}

	// 400 invalid json on an existing item.
	rec = doReqRaw(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", itemID), "{not json", tok)
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "invalid json") {
		t.Fatalf("PATCH /api/items/%d malformed json expected 400, got %d: %s", itemID, rec.Code, rec.Body.String())
	}

	// --- handleDeleteItem (DELETE /api/items/{id}) ---

	// 400 invalid item id.
	rec = doReq(t, h, http.MethodDelete, "/api/items/abc", nil, tok)
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "invalid item id") {
		t.Fatalf("DELETE /api/items/abc expected 400 invalid item id, got %d: %s", rec.Code, rec.Body.String())
	}

	// 404 item not found.
	rec = doReq(t, h, http.MethodDelete, "/api/items/999", nil, tok)
	if rec.Code != http.StatusNotFound || !strings.Contains(rec.Body.String(), "item not found") {
		t.Fatalf("DELETE /api/items/999 expected 404 item not found, got %d: %s", rec.Code, rec.Body.String())
	}

	// 200 ok on delete, and a repeat delete returns 404.
	rec = doReq(t, h, http.MethodDelete, fmt.Sprintf("/api/items/%d", itemID), nil, tok)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"ok":true`) {
		t.Fatalf("DELETE /api/items/%d expected 200 ok, got %d: %s", itemID, rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodDelete, fmt.Sprintf("/api/items/%d", itemID), nil, tok)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("repeat DELETE /api/items/%d expected 404, got %d: %s", itemID, rec.Code, rec.Body.String())
	}

	// Recreate an item for the open/transfer tests.
	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": prodID, "quantity": 1, "label_print_mode": "none",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("recreate item: %d %s", rec.Code, rec.Body.String())
	}
	var itemsResp struct{ Items []Item }
	_ = json.Unmarshal(rec.Body.Bytes(), &itemsResp)
	itemID = itemsResp.Items[0].ID

	// --- handleOpenItem (POST /api/items/{id}/open) ---

	// 400 invalid item id.
	rec = doReq(t, h, http.MethodPost, "/api/items/abc/open", nil, tok)
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "invalid item id") {
		t.Fatalf("POST /api/items/abc/open expected 400 invalid item id, got %d: %s", rec.Code, rec.Body.String())
	}

	// 404 item not found.
	rec = doReq(t, h, http.MethodPost, "/api/items/999/open", nil, tok)
	if rec.Code != http.StatusNotFound || !strings.Contains(rec.Body.String(), "item not found") {
		t.Fatalf("POST /api/items/999/open expected 404 item not found, got %d: %s", rec.Code, rec.Body.String())
	}

	// --- handleTransferItem (POST /api/items/{id}/transfer) ---

	// 400 invalid item id.
	rec = doReq(t, h, http.MethodPost, "/api/items/abc/transfer", map[string]any{"location_id": locID}, tok)
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "invalid item id") {
		t.Fatalf("POST /api/items/abc/transfer expected 400 invalid item id, got %d: %s", rec.Code, rec.Body.String())
	}

	// 400 location_id is required.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/transfer", itemID), map[string]any{}, tok)
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "location_id is required") {
		t.Fatalf("POST transfer without location_id expected 400 location_id is required, got %d: %s", rec.Code, rec.Body.String())
	}

	// 404 item or location not found (unknown item).
	rec = doReq(t, h, http.MethodPost, "/api/items/999/transfer", map[string]any{"location_id": locID}, tok)
	if rec.Code != http.StatusNotFound || !strings.Contains(rec.Body.String(), "item or location not found") {
		t.Fatalf("POST transfer unknown item expected 404, got %d: %s", rec.Code, rec.Body.String())
	}

	// 404 item or location not found (unknown location).
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/transfer", itemID), map[string]any{"location_id": 9999}, tok)
	if rec.Code != http.StatusNotFound || !strings.Contains(rec.Body.String(), "item or location not found") {
		t.Fatalf("POST transfer unknown location expected 404, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestBulkUpdateRejectsBadValues(t *testing.T) {
	_, h, tok := setupSharedItemsTestServer(t)
	_, _, _, itemID := createSharedItemsFixture(t, h, tok)
	rec := doReq(t, h, http.MethodPost, "/api/items/bulk", map[string]any{"action": "update_due_date", "item_ids": []int64{itemID}, "due_on_date": "next week"}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/items/bulk", map[string]any{"action": "update_variant", "item_ids": []int64{itemID}, "variant_id": 9999}, tok)
	if !strings.Contains(rec.Body.String(), `"processed":0`) {
		t.Fatalf("expected the item to be skipped, got %d: %s", rec.Code, rec.Body.String())
	}
}
