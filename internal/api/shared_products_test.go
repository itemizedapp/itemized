package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"sync"
	"testing"

	"itemized/internal/db"
)

// TestConcurrentConsumeNextItem seeds a product with two unconsumed items and
// runs two goroutines calling ConsumeNextItem concurrently. Both must succeed
// and consume different items: the UPDATE only claims rows that are still
// unconsumed, and a goroutine that loses the race selects the next item again
// instead of consuming the same row twice.
func TestConcurrentConsumeNextItem(t *testing.T) {
	srv, h, tok, catID, locID := setupCatalogTestServer(t)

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
	pid := prodResp.Product.ID

	// Seed two unconsumed items directly (avoids depending on the items
	// handler, which is being refactored separately).
	now := db.NowUTC()
	for i := 0; i < 2; i++ {
		if _, err := srv.DB.Exec(`INSERT INTO items (product_id, location_id, created_at, updated_at) VALUES (?, ?, ?, ?)`, pid, locID, now, now); err != nil {
			t.Fatalf("seed item: %v", err)
		}
	}

	start := make(chan struct{})
	type consumeResult struct {
		item *Item
		err  error
	}
	results := make(chan consumeResult, 2)
	var wg sync.WaitGroup
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			res, err := srv.ConsumeNextItem(context.Background(), pid, "used")
			if err != nil {
				results <- consumeResult{err: err}
				return
			}
			results <- consumeResult{item: res.Item}
		}()
	}
	close(start)
	wg.Wait()
	close(results)

	seen := map[int64]bool{}
	for r := range results {
		if r.err != nil {
			t.Fatalf("concurrent ConsumeNextItem failed: %v", r.err)
		}
		if r.item == nil || r.item.ConsumedOnDate == nil {
			t.Fatalf("expected a consumed item, got %+v", r.item)
		}
		if seen[r.item.ID] {
			t.Fatalf("both goroutines consumed the same item %d", r.item.ID)
		}
		seen[r.item.ID] = true
	}
	if len(seen) != 2 {
		t.Fatalf("expected 2 distinct consumed items, got %d", len(seen))
	}

	var unconsumed int
	if err := srv.DB.QueryRow(`SELECT COUNT(1) FROM items WHERE product_id = ? AND consumed_on_date IS NULL`, pid).Scan(&unconsumed); err != nil {
		t.Fatalf("count unconsumed: %v", err)
	}
	if unconsumed != 0 {
		t.Fatalf("expected no unconsumed items left, got %d", unconsumed)
	}
}

// TestProductErrorPaths covers the status codes of the product and
// product-level consume handlers that existing tests do not exercise:
// update/delete of an unknown or malformed product id (404/400), update with a
// blank name (422), consume-next with a malformed id (400) or invalid reason
// (422), and the create duplicate-name 409 body including existing_product.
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
