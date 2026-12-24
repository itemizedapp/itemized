package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"itemized/internal/db"
)

// Fork exception tests (design decision 4 of openspec/changes/mcp-http-loopback).
// Each test fails without the kept change, guarding the exceptions that are
// re-applied to upstream-owned files after the restore.

// TestConcurrentConsumeNextItem runs concurrent consume-next call pairs for
// products with two unconsumed items. Both calls must succeed and consume
// different items: the UPDATE only claims rows that are still unconsumed, and
// a call that loses the race selects the next item again instead of consuming
// the same row twice. Without the fix both calls can consume the same item;
// the race window is small (the pool serializes on one connection), so the
// test repeats the pair to catch it reliably.
func TestConcurrentConsumeNextItem(t *testing.T) {
	srv, h, tok, catID, locID := setupCatalogTestServer(t)

	for iter := 0; iter < 15; iter++ {
		rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
			"name": fmt.Sprintf("Milk-%d", iter), "category_id": catID, "default_location_id": locID,
		}, tok)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create product expected 201, got %d: %s", rec.Code, rec.Body.String())
		}
		var prodResp struct {
			Product Product `json:"product"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
		pid := prodResp.Product.ID

		now := db.NowUTC()
		for i := 0; i < 2; i++ {
			if _, err := srv.DB.Exec(`INSERT INTO items (product_id, location_id, created_at, updated_at) VALUES (?, ?, ?, ?)`, pid, locID, now, now); err != nil {
				t.Fatalf("seed item: %v", err)
			}
		}

		type result struct {
			code int
			body string
		}
		results := make(chan result, 2)
		var wg sync.WaitGroup
		for i := 0; i < 2; i++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				req := httptest.NewRequest(http.MethodPost, fmt.Sprintf("/api/products/%d/consume-next", pid), strings.NewReader(`{"reason":"used"}`))
				req.Header.Set("Content-Type", "application/json")
				req.Header.Set("Authorization", "Bearer "+tok)
				rec := httptest.NewRecorder()
				h.ServeHTTP(rec, req)
				results <- result{code: rec.Code, body: rec.Body.String()}
			}()
		}
		wg.Wait()
		close(results)

		seen := map[int64]bool{}
		for r := range results {
			if r.code != http.StatusOK {
				t.Fatalf("iter %d: concurrent consume-next expected 200, got %d: %s", iter, r.code, r.body)
			}
			var out struct {
				Item *Item `json:"item"`
			}
			if err := json.Unmarshal([]byte(r.body), &out); err != nil {
				t.Fatalf("iter %d: decode consume-next response: %v", iter, err)
			}
			if out.Item == nil || out.Item.ConsumedOnDate == nil {
				t.Fatalf("iter %d: expected a consumed item, got %s", iter, r.body)
			}
			if seen[out.Item.ID] {
				t.Fatalf("iter %d: both calls consumed the same item %d", iter, out.Item.ID)
			}
			seen[out.Item.ID] = true
		}
		if len(seen) != 2 {
			t.Fatalf("iter %d: expected 2 distinct consumed items, got %d", iter, len(seen))
		}

		var unconsumed int
		if err := srv.DB.QueryRow(`SELECT COUNT(1) FROM items WHERE product_id = ? AND consumed_on_date IS NULL`, pid).Scan(&unconsumed); err != nil {
			t.Fatalf("count unconsumed: %v", err)
		}
		if unconsumed != 0 {
			t.Fatalf("iter %d: expected no unconsumed items left, got %d", iter, unconsumed)
		}
	}
}

// TestTransferConsumedItemRefused verifies that transferring a consumed item
// is refused with 409. Upstream moves it silently; the fork refuses.
func TestTransferConsumedItemRefused(t *testing.T) {
	srv, h, tok, catID, locID := setupCatalogTestServer(t)
	pid, itemID := seedProductWithItem(t, srv, h, tok, catID, locID)

	rec := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/consume", itemID), map[string]any{"reason": "used"}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("consume expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/transfer", itemID), map[string]any{"location_id": locID}, tok)
	if rec.Code != http.StatusConflict {
		t.Fatalf("transfer of consumed item expected 409, got %d: %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "item is already consumed") {
		t.Fatalf("expected 'item is already consumed', got %s", rec.Body.String())
	}
	_ = pid
}

// TestOpenConsumedItemRefused verifies that opening a consumed item is
// refused with 409. Upstream opens it (setting opened_on_date and
// recalculating the due date); the fork refuses.
func TestOpenConsumedItemRefused(t *testing.T) {
	srv, h, tok, catID, locID := setupCatalogTestServer(t)
	_, itemID := seedProductWithItem(t, srv, h, tok, catID, locID)

	rec := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/consume", itemID), map[string]any{"reason": "used"}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("consume expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/open", itemID), nil, tok)
	if rec.Code != http.StatusConflict {
		t.Fatalf("open of consumed item expected 409, got %d: %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "item is already consumed") {
		t.Fatalf("expected 'item is already consumed', got %s", rec.Body.String())
	}
}

// seedProductWithItem creates a product and one in-stock item, returning
// their IDs.
func seedProductWithItem(t *testing.T, srv *Server, h http.Handler, tok string, catID, locID int64) (int64, int64) {
	t.Helper()
	rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Milk", "category_id": catID, "default_location_id": locID,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var prodResp struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	now := db.NowUTC()
	res, err := srv.DB.Exec(`INSERT INTO items (product_id, location_id, created_at, updated_at) VALUES (?, ?, ?, ?)`, prodResp.Product.ID, locID, now, now)
	if err != nil {
		t.Fatalf("seed item: %v", err)
	}
	itemID, err := res.LastInsertId()
	if err != nil {
		t.Fatalf("item id: %v", err)
	}
	return prodResp.Product.ID, itemID
}

// TestProductErrorPaths covers the status codes of the product and
// product-level consume handlers that existing tests do not exercise:
// update/delete of an unknown or malformed product id (404/400), update with a
// blank name (422), consume-next with a malformed id (400) or invalid reason
// (422), and the create duplicate-name 409 body including existing_product.
// Moved from the deleted shared_products_test.go.
func TestProductErrorPaths(t *testing.T) {
	_, h, tok, catID, locID := setupCatalogTestServer(t)

	createProduct := func(name string) int64 {
		t.Helper()
		rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
			"name": name, "category_id": catID, "default_location_id": locID,
		}, tok)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create product %q expected 201, got %d: %s", name, rec.Code, rec.Body.String())
		}
		var out struct {
			Product Product `json:"product"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.Product.ID
	}

	pid := createProduct("Mustard, Dijon")

	// Duplicate name on create -> 409 with the existing_product body.
	rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "  mustard, dijon  ", "category_id": catID, "default_location_id": locID,
	}, tok)
	if rec.Code != http.StatusConflict {
		t.Fatalf("duplicate create expected 409, got %d: %s", rec.Code, rec.Body.String())
	}
	var conflictResp struct {
		Error           string `json:"error"`
		ExistingProduct struct {
			ID   int64  `json:"id"`
			Name string `json:"name"`
		} `json:"existing_product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &conflictResp)
	if conflictResp.Error != `A product named "Mustard, Dijon" already exists.` {
		t.Fatalf("unexpected conflict error message: %q", conflictResp.Error)
	}
	if conflictResp.ExistingProduct.ID != pid || conflictResp.ExistingProduct.Name != "Mustard, Dijon" {
		t.Fatalf("unexpected existing_product payload: %+v", conflictResp.ExistingProduct)
	}

	// Update of an unknown product -> 404; malformed id -> 400.
	rec = doReq(t, h, http.MethodPatch, "/api/products/999", map[string]any{
		"name": "Nope", "category_id": catID, "default_location_id": locID,
	}, tok)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("PATCH unknown product expected 404, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPatch, "/api/products/abc", map[string]any{
		"name": "Nope", "category_id": catID, "default_location_id": locID,
	}, tok)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("PATCH malformed id expected 400, got %d: %s", rec.Code, rec.Body.String())
	}

	// Update with a blank name -> 422.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/products/%d", pid), map[string]any{
		"name": "  ", "category_id": catID, "default_location_id": locID,
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("PATCH blank name expected 422, got %d: %s", rec.Code, rec.Body.String())
	}

	// Delete of an unknown product -> 404; malformed id -> 400.
	rec = doReq(t, h, http.MethodDelete, "/api/products/999", nil, tok)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("DELETE unknown product expected 404, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodDelete, "/api/products/abc", nil, tok)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("DELETE malformed id expected 400, got %d: %s", rec.Code, rec.Body.String())
	}

	// Consume-next with a malformed id -> 400; invalid reason -> 422.
	rec = doReq(t, h, http.MethodPost, "/api/products/abc/consume-next", nil, tok)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("consume-next malformed id expected 400, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/consume-next", pid), map[string]any{"reason": "donated"}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("consume-next invalid reason expected 422, got %d: %s", rec.Code, rec.Body.String())
	}
}
