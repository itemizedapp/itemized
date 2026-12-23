package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"testing/fstest"

	"itemized/internal/db"
)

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
