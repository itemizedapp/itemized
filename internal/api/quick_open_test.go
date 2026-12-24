package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"testing/fstest"

	"itemized/internal/db"
	"itemized/internal/domain"
)

func TestProductUnopenedCountAndOpenNextFEFO(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>spa</body></html>")},
	})
	h := srv.Handler()

	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{"email": "admin@home.local", "password": "password123"}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "admin@home.local", "password": "password123", "mode": "bearer"}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	token := loginResp.Token

	// Configure a browser_pdf printer to verify pdf_urls on open-next when due date changes.
	rec = doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name":            "Local PDF",
		"driver":          "browser_pdf",
		"label_width_mm":  57.15,
		"label_height_mm": 31.75,
		"dpi":             300,
		"media_type":      "die_cut",
		"enabled":         true,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create printer: %d %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry"}, token)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Shelf", "is_freezer": false}, token)
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)

	// Helper to create products and items.
	createProduct := func(body map[string]any) int64 {
		t.Helper()
		body["category_id"] = catResp.Category.ID
		body["default_location_id"] = locResp.Location.ID
		r := doReq(t, h, http.MethodPost, "/api/products", body, token)
		if r.Code != http.StatusCreated {
			t.Fatalf("create product: %d %s", r.Code, r.Body.String())
		}
		var resp struct {
			Product Product `json:"product"`
		}
		_ = json.Unmarshal(r.Body.Bytes(), &resp)
		return resp.Product.ID
	}

	createItem := func(productID int64, due *string) int64 {
		t.Helper()
		body := map[string]any{"product_id": productID, "location_id": locResp.Location.ID, "quantity": 1}
		if due != nil {
			body["due_on_date"] = *due
		}
		r := doReq(t, h, http.MethodPost, "/api/items", body, token)
		if r.Code != http.StatusCreated {
			t.Fatalf("create item: %d %s", r.Code, r.Body.String())
		}
		var resp struct {
			Items []Item `json:"items"`
		}
		_ = json.Unmarshal(r.Body.Bytes(), &resp)
		return resp.Items[0].ID
	}

	getProductCounts := func(productID int64) (int, int) {
		t.Helper()
		// Verify GET /api/products/{id}
		r := doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", productID), nil, token)
		if r.Code != http.StatusOK {
			t.Fatalf("get product %d: %d %s", productID, r.Code, r.Body.String())
		}
		var detailResp struct {
			Product Product `json:"product"`
		}
		_ = json.Unmarshal(r.Body.Bytes(), &detailResp)

		// Verify GET /api/products matches detail counts.
		lr := doReq(t, h, http.MethodGet, "/api/products?status=all", nil, token)
		if lr.Code != http.StatusOK {
			t.Fatalf("list products: %d %s", lr.Code, lr.Body.String())
		}
		var listResp struct {
			Products []Product `json:"products"`
		}
		_ = json.Unmarshal(lr.Body.Bytes(), &listResp)
		for _, p := range listResp.Products {
			if p.ID == productID {
				if p.InStockCount != detailResp.Product.InStockCount || p.UnopenedCount != detailResp.Product.UnopenedCount {
					t.Fatalf("mismatch between list (%d/%d) and detail (%d/%d) for product %d",
						p.InStockCount, p.UnopenedCount, detailResp.Product.InStockCount, detailResp.Product.UnopenedCount, productID)
				}
				return p.InStockCount, p.UnopenedCount
			}
		}
		t.Fatalf("product %d missing from GET /api/products", productID)
		return 0, 0
	}

	pid := createProduct(map[string]any{
		"name":                     "Olive Oil",
		"default_due_days_on_open": 7,
		"label_print_mode":         "per_item",
		"use_average_for_due_date": false,
	})

	// Auth / validation / missing / empty stock edge cases.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/open-next", pid), nil, "")
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated expected 401, got %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodPost, "/api/products/abc/open-next", nil, token)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid id expected 400, got %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodPost, "/api/products/99999/open-next", nil, token)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("missing product expected 404, got %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/open-next", pid), nil, token)
	if rec.Code != http.StatusConflict {
		t.Fatalf("out-of-stock expected 409, got %d: %s", rec.Code, rec.Body.String())
	}
	if inStock, unopened := getProductCounts(pid); inStock != 0 || unopened != 0 {
		t.Fatalf("empty product expected 0/0, got %d/%d", inStock, unopened)
	}

	// Create mixed items:
	// - openedItem (soonest due, already opened)
	// - consumedItem (unopened, consumed)
	// - unsetFirst (no due date, lowest id among unset)
	// - lateItem (due far future)
	// - soonItem (soonest unopened)
	// - unsetSecond (no due date, higher id)
	today := todayUTC()
	dOpened := today.AddDate(0, 0, 10).Format(domain.DateLayout)
	dSoon := today.AddDate(0, 0, 30).Format(domain.DateLayout)
	dLate := today.AddDate(0, 0, 60).Format(domain.DateLayout)

	openedItem := createItem(pid, &dOpened)
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/open", openedItem), nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("pre-open item: %d %s", rec.Code, rec.Body.String())
	}
	consumedItem := createItem(pid, &dSoon)
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/consume", consumedItem), nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("pre-consume item: %d %s", rec.Code, rec.Body.String())
	}
	unsetFirst := createItem(pid, nil)
	lateItem := createItem(pid, &dLate)
	soonItem := createItem(pid, &dSoon)
	unsetSecond := createItem(pid, nil)

	// 1 opened in stock + 4 unopened in stock = 5 in stock, 4 unopened (consumedItem excluded).
	if inStock, unopened := getProductCounts(pid); inStock != 5 || unopened != 4 {
		t.Fatalf("mixed product expected 5/4, got %d/%d", inStock, unopened)
	}

	expectedOpenOrder := []int64{soonItem, lateItem, unsetFirst, unsetSecond}
	expectedDue := today.AddDate(0, 0, 7).Format(domain.DateLayout)
	expectedToday := today.Format(domain.DateLayout)
	for i, wantID := range expectedOpenOrder {
		r := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/open-next", pid), nil, token)
		if r.Code != http.StatusOK {
			t.Fatalf("open-next #%d expected 200, got %d: %s", i, r.Code, r.Body.String())
		}
		var resp struct {
			Item          Item     `json:"item"`
			Previous      Item     `json:"previous"`
			PrintWarnings []string `json:"print_warnings"`
			PDFURLs       []string `json:"pdf_urls"`
		}
		if err := json.Unmarshal(r.Body.Bytes(), &resp); err != nil {
			t.Fatalf("decode open-next #%d: %v", i, err)
		}
		if resp.Item.ID != wantID {
			t.Fatalf("open-next #%d opened item %d, want %d", i, resp.Item.ID, wantID)
		}
		if resp.Previous.OpenedOnDate != nil {
			t.Fatalf("open-next #%d expected previous.opened_on_date=nil, got %v", i, *resp.Previous.OpenedOnDate)
		}
		if resp.Item.OpenedOnDate == nil || *resp.Item.OpenedOnDate != expectedToday {
			t.Fatalf("open-next #%d expected opened_on_date=%s, got %v", i, expectedToday, resp.Item.OpenedOnDate)
		}
		if resp.Item.DueOnDate == nil || *resp.Item.DueOnDate != expectedDue {
			t.Fatalf("open-next #%d expected due_on_date=%s, got %v", i, expectedDue, resp.Item.DueOnDate)
		}
		if i == 0 && (resp.Previous.DueOnDate == nil || *resp.Previous.DueOnDate != dSoon) {
			t.Fatalf("open-next #0 expected previous.due_on_date=%s, got %v", dSoon, resp.Previous.DueOnDate)
		}
		if len(resp.PDFURLs) != 1 || !strings.HasPrefix(resp.PDFURLs[0], fmt.Sprintf("/api/labels/item/%d/pdf", wantID)) {
			t.Fatalf("open-next #%d expected pdf_url for item %d, got %+v", i, wantID, resp.PDFURLs)
		}
		if inStock, unopened := getProductCounts(pid); inStock != 5 || unopened != 4-(i+1) {
			t.Fatalf("after open-next #%d expected 5/%d, got %d/%d", i, 4-(i+1), inStock, unopened)
		}
	}

	// All in-stock items are now opened -> unopened_count is 0 and open-next returns 409.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/open-next", pid), nil, token)
	if rec.Code != http.StatusConflict {
		t.Fatalf("all-opened expected 409, got %d: %s", rec.Code, rec.Body.String())
	}

	// Product without default_due_days_on_open preserves existing due_on_date and emits no pdf_urls.
	noOpenDaysPID := createProduct(map[string]any{
		"name":                     "Dried Oregano",
		"label_print_mode":         "per_item",
		"use_average_for_due_date": false,
	})
	oreganoItem := createItem(noOpenDaysPID, &dLate)
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/open-next", noOpenDaysPID), nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("open-next without default_due_days_on_open: %d %s", rec.Code, rec.Body.String())
	}
	var noDaysResp struct {
		Item    Item     `json:"item"`
		PDFURLs []string `json:"pdf_urls"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &noDaysResp)
	if noDaysResp.Item.ID != oreganoItem || noDaysResp.Item.OpenedOnDate == nil || *noDaysResp.Item.OpenedOnDate != expectedToday {
		t.Fatalf("unexpected oregano open result: %+v", noDaysResp.Item)
	}
	if noDaysResp.Item.DueOnDate == nil || *noDaysResp.Item.DueOnDate != dLate {
		t.Fatalf("expected preserved due_on_date=%s, got %v", dLate, noDaysResp.Item.DueOnDate)
	}
	if len(noDaysResp.PDFURLs) != 0 {
		t.Fatalf("expected no pdf_urls when due date unchanged, got %+v", noDaysResp.PDFURLs)
	}

	// Product with disable_due_date=true tie-breaks by lowest id, leaves due_on_date untouched, and skips reprint.
	disabledPID := createProduct(map[string]any{
		"name":                     "Sea Salt",
		"default_due_days_on_open": 5,
		"disable_due_date":         true,
		"label_print_mode":         "per_item",
		"use_average_for_due_date": false,
	})
	saltFirst := createItem(disabledPID, nil)
	_ = createItem(disabledPID, nil)
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/open-next", disabledPID), nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("open-next disable_due_date: %d %s", rec.Code, rec.Body.String())
	}
	var disabledResp struct {
		Item    Item     `json:"item"`
		PDFURLs []string `json:"pdf_urls"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &disabledResp)
	if disabledResp.Item.ID != saltFirst {
		t.Fatalf("disable_due_date expected lowest id %d, got %d", saltFirst, disabledResp.Item.ID)
	}
	if disabledResp.Item.DueOnDate != nil {
		t.Fatalf("disable_due_date expected nil due_on_date, got %v", *disabledResp.Item.DueOnDate)
	}
	if len(disabledResp.PDFURLs) != 0 {
		t.Fatalf("disable_due_date expected no pdf_urls, got %+v", disabledResp.PDFURLs)
	}
}
