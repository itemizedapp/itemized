package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"

	"itemized/internal/db"
)

// HTTP-level handler tests moved from the deleted shared_*_test.go files.
// They exercise routes that still exist after the upstream restore; the fork
// fixes they cover live in design decision 4 of openspec/changes/mcp-http-loopback.

// TestCatalogErrorPaths covers the status codes the category and location
// handlers return that were not exercised elsewhere: 404 on get/update/delete
// of unknown IDs, 409 on deleting a category or location in use by a product,
// and 422 on create with a blank name.
func TestCatalogErrorPaths(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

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
	tok := loginResp.Token

	// Blank name on create.
	for _, path := range []string{"/api/categories", "/api/locations"} {
		rec = doReq(t, h, http.MethodPost, path, map[string]any{"name": "  "}, tok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("POST %s blank name expected 422, got %d: %s", path, rec.Code, rec.Body.String())
		}
	}

	// Unknown IDs: get, update, delete all return 404.
	for _, base := range []string{"/api/categories", "/api/locations"} {
		rec = doReq(t, h, http.MethodGet, fmt.Sprintf("%s/999", base), nil, tok)
		if rec.Code != http.StatusNotFound {
			t.Fatalf("GET %s/999 expected 404, got %d: %s", base, rec.Code, rec.Body.String())
		}
		rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("%s/999", base), map[string]any{"name": "Nope"}, tok)
		if rec.Code != http.StatusNotFound {
			t.Fatalf("PATCH %s/999 expected 404, got %d: %s", base, rec.Code, rec.Body.String())
		}
		rec = doReq(t, h, http.MethodDelete, fmt.Sprintf("%s/999", base), nil, tok)
		if rec.Code != http.StatusNotFound {
			t.Fatalf("DELETE %s/999 expected 404, got %d: %s", base, rec.Code, rec.Body.String())
		}
	}

	// In-use deletes return 409: a product references the category and the
	// location as its default.
	var catResp struct{ Category Category }
	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Dairy"}, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	catID := catResp.Category.ID

	var locResp struct{ Location Location }
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Fridge"}, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	locID := locResp.Location.ID

	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Milk", "category_id": catID, "default_location_id": locID,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product expected 201, got %d: %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodDelete, fmt.Sprintf("/api/categories/%d", catID), nil, tok)
	if rec.Code != http.StatusConflict {
		t.Fatalf("DELETE in-use category expected 409, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodDelete, fmt.Sprintf("/api/locations/%d", locID), nil, tok)
	if rec.Code != http.StatusConflict {
		t.Fatalf("DELETE in-use location expected 409, got %d: %s", rec.Code, rec.Body.String())
	}
}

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
	srv, h, tok := setupSharedItemsTestServer(t)
	catID, locID, _, itemID := createSharedItemsFixture(t, h, tok)
	rec := doReq(t, h, http.MethodPost, "/api/items/bulk", map[string]any{"action": "update_due_date", "item_ids": []int64{itemID}, "due_on_date": "next week"}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422, got %d: %s", rec.Code, rec.Body.String())
	}

	// A variant that exists but belongs to another product must be skipped
	// (fork fix, design decision 4), not applied to the item.
	var prodResp struct{ Product Product }
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Bread", "category_id": catID, "default_location_id": locID, "label_print_mode": "none",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create second product: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	var varResp struct{ Variant Variant }
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", prodResp.Product.ID), map[string]any{"name": "Loaf"}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create foreign variant: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &varResp)

	rec = doReq(t, h, http.MethodPost, "/api/items/bulk", map[string]any{"action": "update_variant", "item_ids": []int64{itemID}, "variant_id": varResp.Variant.ID}, tok)
	if !strings.Contains(rec.Body.String(), `"processed":0`) {
		t.Fatalf("expected the item to be skipped, got %d: %s", rec.Code, rec.Body.String())
	}
	var variantID sql.NullInt64
	if err := srv.DB.QueryRowContext(context.Background(), `SELECT variant_id FROM items WHERE id = ?`, itemID).Scan(&variantID); err != nil {
		t.Fatalf("load item: %v", err)
	}
	if variantID.Valid {
		t.Fatalf("expected variant_id unchanged (NULL), got %d", variantID.Int64)
	}
}

// variantTestEnv holds an in-memory server with an admin bearer token and one
// product (with category and default location) ready for variant tests.
type variantTestEnv struct {
	h      http.Handler
	tok    string
	prodID int64
	catID  int64
	locID  int64
}

func newVariantTestEnv(t *testing.T) *variantTestEnv {
	t.Helper()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { conn.Close() })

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
	if err := json.Unmarshal(rec.Body.Bytes(), &loginResp); err != nil {
		t.Fatalf("decode login response: %v", err)
	}
	tok := loginResp.Token

	var catResp struct{ Category Category }
	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Dairy"}, tok)
	if err := json.Unmarshal(rec.Body.Bytes(), &catResp); err != nil {
		t.Fatalf("decode category response: %v", err)
	}

	var locResp struct{ Location Location }
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Fridge"}, tok)
	if err := json.Unmarshal(rec.Body.Bytes(), &locResp); err != nil {
		t.Fatalf("decode location response: %v", err)
	}

	var prodResp struct{ Product Product }
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Milk", "category_id": catResp.Category.ID, "default_location_id": locResp.Location.ID,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &prodResp); err != nil {
		t.Fatalf("decode product response: %v", err)
	}

	return &variantTestEnv{
		h:      h,
		tok:    tok,
		prodID: prodResp.Product.ID,
		catID:  catResp.Category.ID,
		locID:  locResp.Location.ID,
	}
}

// createTestVariant creates a variant under the env's product and returns its ID.
func (e *variantTestEnv) createTestVariant(t *testing.T, name string) int64 {
	t.Helper()
	rec := doReq(t, e.h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", e.prodID), map[string]any{"name": name}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create variant expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var resp struct{ Variant Variant }
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode variant response: %v", err)
	}
	return resp.Variant.ID
}

// TestCreateVariantErrorPaths covers the status codes handleCreateVariant can
// return that were not exercised elsewhere: 422 on a blank name, 422 on an
// invalid measurement, and 404 when the product does not exist.
func TestCreateVariantErrorPaths(t *testing.T) {
	e := newVariantTestEnv(t)

	rec := doReq(t, e.h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", e.prodID), map[string]any{"name": "  "}, e.tok)
	if rec.Code != http.StatusUnprocessableEntity || !strings.Contains(rec.Body.String(), "name is required") {
		t.Fatalf("create variant blank name expected 422 name is required, got %d: %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, e.h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", e.prodID), map[string]any{
		"name": "Half Gallon", "volume_value": 67.63, "volume_unit": "bogus_unit",
	}, e.tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("create variant invalid measurement expected 422, got %d: %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, e.h, http.MethodPost, "/api/products/999/variants", map[string]any{"name": "Ghost"}, e.tok)
	if rec.Code != http.StatusNotFound || !strings.Contains(rec.Body.String(), "product not found") {
		t.Fatalf("create variant unknown product expected 404 product not found, got %d: %s", rec.Code, rec.Body.String())
	}
}

// TestUpdateVariantErrorPaths covers the status codes handleUpdateVariant can
// return that were not exercised elsewhere: 404 on an unknown variant ID and
// 422 on an invalid measurement.
func TestUpdateVariantErrorPaths(t *testing.T) {
	e := newVariantTestEnv(t)

	rec := doReq(t, e.h, http.MethodPatch, "/api/variants/999", map[string]any{"name": "Nope"}, e.tok)
	if rec.Code != http.StatusNotFound || !strings.Contains(rec.Body.String(), "variant not found") {
		t.Fatalf("update variant unknown id expected 404 variant not found, got %d: %s", rec.Code, rec.Body.String())
	}

	vid := e.createTestVariant(t, "Whole")
	rec = doReq(t, e.h, http.MethodPatch, fmt.Sprintf("/api/variants/%d", vid), map[string]any{
		"name": "Whole", "weight_value": 1.5, "weight_unit": "bogus_unit",
	}, e.tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("update variant invalid measurement expected 422, got %d: %s", rec.Code, rec.Body.String())
	}
}

// TestDeleteVariant covers the status codes handleDeleteVariant returns that
// were not exercised elsewhere: 404 on an unknown variant ID and 200 on a
// successful delete.
func TestDeleteVariant(t *testing.T) {
	e := newVariantTestEnv(t)

	rec := doReq(t, e.h, http.MethodDelete, "/api/variants/999", nil, e.tok)
	if rec.Code != http.StatusNotFound || !strings.Contains(rec.Body.String(), "variant not found") {
		t.Fatalf("delete variant unknown id expected 404 variant not found, got %d: %s", rec.Code, rec.Body.String())
	}

	vid := e.createTestVariant(t, "Skim")
	rec = doReq(t, e.h, http.MethodDelete, fmt.Sprintf("/api/variants/%d", vid), nil, e.tok)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"ok":true`) {
		t.Fatalf("delete variant expected 200 ok, got %d: %s", rec.Code, rec.Body.String())
	}

	// The variant is gone afterwards.
	rec = doReq(t, e.h, http.MethodDelete, fmt.Sprintf("/api/variants/%d", vid), nil, e.tok)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("delete deleted variant expected 404, got %d: %s", rec.Code, rec.Body.String())
	}
}

// TestCreateBarcodeErrorPaths covers the status code handleCreateBarcode
// returns that was not exercised elsewhere: 422 on a blank barcode.
func TestCreateBarcodeErrorPaths(t *testing.T) {
	e := newVariantTestEnv(t)
	vid := e.createTestVariant(t, "2 Percent")

	rec := doReq(t, e.h, http.MethodPost, fmt.Sprintf("/api/variants/%d/barcodes", vid), map[string]any{"barcode": "   "}, e.tok)
	if rec.Code != http.StatusUnprocessableEntity || !strings.Contains(rec.Body.String(), "barcode is required") {
		t.Fatalf("create barcode blank expected 422 barcode is required, got %d: %s", rec.Code, rec.Body.String())
	}
}

// TestDeleteBarcode covers the status codes handleDeleteBarcode returns that
// were not exercised elsewhere: 404 on an unknown barcode ID and 200 on a
// successful delete.
func TestDeleteBarcode(t *testing.T) {
	e := newVariantTestEnv(t)
	vid := e.createTestVariant(t, "1 Percent")

	rec := doReq(t, e.h, http.MethodDelete, "/api/barcodes/999", nil, e.tok)
	if rec.Code != http.StatusNotFound || !strings.Contains(rec.Body.String(), "barcode not found") {
		t.Fatalf("delete barcode unknown id expected 404 barcode not found, got %d: %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, e.h, http.MethodPost, fmt.Sprintf("/api/variants/%d/barcodes", vid), map[string]any{"barcode": "012345678905"}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create barcode expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var bcResp struct{ Barcode Barcode }
	if err := json.Unmarshal(rec.Body.Bytes(), &bcResp); err != nil {
		t.Fatalf("decode barcode response: %v", err)
	}

	rec = doReq(t, e.h, http.MethodDelete, fmt.Sprintf("/api/barcodes/%d", bcResp.Barcode.ID), nil, e.tok)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"ok":true`) {
		t.Fatalf("delete barcode expected 200 ok, got %d: %s", rec.Code, rec.Body.String())
	}

	// The barcode is gone afterwards.
	rec = doReq(t, e.h, http.MethodDelete, fmt.Sprintf("/api/barcodes/%d", bcResp.Barcode.ID), nil, e.tok)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("delete deleted barcode expected 404, got %d: %s", rec.Code, rec.Body.String())
	}
}
