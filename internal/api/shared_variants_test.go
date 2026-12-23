package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"testing/fstest"

	"itemized/internal/db"
)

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
