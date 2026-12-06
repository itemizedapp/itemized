package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"itemized/internal/db"
)

func createResolveProduct(t *testing.T, h http.Handler, tok string, catID, locID int64, name string, extra map[string]any) int64 {
	t.Helper()
	body := map[string]any{
		"name": name, "category_id": catID, "default_location_id": locID,
		"label_print_mode": "none",
	}
	for k, v := range extra {
		body[k] = v
	}
	rec := doReq(t, h, http.MethodPost, "/api/products", body, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product %q expected 201, got %d: %s", name, rec.Code, rec.Body.String())
	}
	var resp struct {
		Product Product `json:"product"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode product %q: %v", name, err)
	}
	return resp.Product.ID
}

func insertResolveItem(t *testing.T, srv *Server, productID, locationID int64, due *string) int64 {
	t.Helper()
	now := db.NowUTC()
	res, err := srv.DB.Exec(`
		INSERT INTO items (product_id, location_id, purchased_on_date, due_on_date, created_at, updated_at)
		VALUES (?, ?, '2026-11-20', ?, ?, ?)
	`, productID, locationID, due, now, now)
	if err != nil {
		t.Fatalf("insert item: %v", err)
	}
	id, err := res.LastInsertId()
	if err != nil {
		t.Fatalf("insert item id: %v", err)
	}
	return id
}

func resolveRequest(t *testing.T, h http.Handler, tok, query string) ResolveResponse {
	t.Helper()
	rec := doReq(t, h, http.MethodGet, "/api/resolve?"+query, nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/resolve?%s expected 200, got %d: %s", query, rec.Code, rec.Body.String())
	}
	var resp ResolveResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode resolve response: %v", err)
	}
	if resp.Candidates == nil {
		t.Fatalf("candidates must decode as a slice, got nil for ?%s: %s", query, rec.Body.String())
	}
	return resp
}

func candidateNames(resp ResolveResponse) []string {
	names := make([]string, len(resp.Candidates))
	for i, c := range resp.Candidates {
		names[i] = c.Name
	}
	return names
}

func TestResolveProductNameRankingAndJSONShape(t *testing.T) {
	srv, h, tok, catID, locID := setupCatalogTestServer(t)
	_ = srv

	createResolveProduct(t, h, tok, catID, locID, "Milk Chocolate", nil)
	createResolveProduct(t, h, tok, catID, locID, "Buttermilk", nil)
	createResolveProduct(t, h, tok, catID, locID, "Milk", nil)
	createResolveProduct(t, h, tok, catID, locID, "Almond Milk", nil)

	rec := doReq(t, h, http.MethodGet, "/api/resolve?q=milk", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/resolve expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	var raw map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &raw); err != nil {
		t.Fatalf("decode raw response: %v", err)
	}
	for _, key := range []string{"query", "exact_match", "ambiguous", "candidates"} {
		if _, ok := raw[key]; !ok {
			t.Fatalf("response missing top-level key %q: %v", key, raw)
		}
	}
	if raw["query"] != "milk" {
		t.Fatalf("query = %v, want milk", raw["query"])
	}
	if raw["exact_match"] != true || raw["ambiguous"] != false {
		t.Fatalf("exact_match/ambiguous = %v/%v, want true/false", raw["exact_match"], raw["ambiguous"])
	}

	rawCandidates, ok := raw["candidates"].([]any)
	if !ok || len(rawCandidates) != 4 {
		t.Fatalf("candidates = %v, want 4 entries", raw["candidates"])
	}
	wantNames := []string{"Milk", "Milk Chocolate", "Almond Milk", "Buttermilk"}
	wantTypes := []string{"exact", "prefix", "whole_word", "substring"}
	for i, entry := range rawCandidates {
		cand, ok := entry.(map[string]any)
		if !ok {
			t.Fatalf("candidate %d is not an object: %v", i, entry)
		}
		if cand["name"] != wantNames[i] || cand["match_type"] != wantTypes[i] {
			t.Fatalf("candidate %d = %v/%v, want %s/%s", i, cand["name"], cand["match_type"], wantNames[i], wantTypes[i])
		}
		wantKeys := []string{
			"product_id", "name", "match_type", "in_stock_count", "next_item_id",
			"next_due_on_date", "on_shopping_list", "manually_added_to_shopping_list",
			"low_stock", "low_stock_amount", "minimum_value", "category_id",
			"category_name", "default_location_id", "default_location_name",
		}
		if len(cand) != len(wantKeys) {
			t.Fatalf("candidate %d has unexpected key set: %v", i, cand)
		}
		for _, key := range wantKeys {
			if _, ok := cand[key]; !ok {
				t.Fatalf("candidate %d missing key %q: %v", i, key, cand)
			}
		}
		if _, ok := cand["product_id"].(float64); !ok {
			t.Fatalf("product_id must be numeric, got %T", cand["product_id"])
		}
		if _, ok := cand["category_id"].(float64); !ok {
			t.Fatalf("category_id must be non-null numeric, got %T", cand["category_id"])
		}
		if _, ok := cand["default_location_id"].(float64); !ok {
			t.Fatalf("default_location_id must be non-null numeric, got %T", cand["default_location_id"])
		}
		for _, key := range []string{"category_name", "default_location_name"} {
			if _, ok := cand[key].(string); !ok {
				t.Fatalf("%s must be a non-null string, got %T", key, cand[key])
			}
		}
		for _, key := range []string{"on_shopping_list", "manually_added_to_shopping_list", "low_stock"} {
			if _, ok := cand[key].(bool); !ok {
				t.Fatalf("%s must be a bool, got %T", key, cand[key])
			}
		}
		if cand["category_id"] == nil || cand["default_location_id"] == nil {
			t.Fatalf("category_id/default_location_id must not be null: %v", cand)
		}
	}

	resp := resolveRequest(t, h, tok, "q=milk")
	if got := candidateNames(resp); len(got) != 4 || got[0] != "Milk" || got[1] != "Milk Chocolate" || got[2] != "Almond Milk" || got[3] != "Buttermilk" {
		t.Fatalf("ranked names = %v", got)
	}
}

func TestResolveExactDuplicatesAndAmbiguityBeforeLimit(t *testing.T) {
	srv, h, tok, catID, locID := setupCatalogTestServer(t)

	now := db.NowUTC()
	for i := 0; i < 2; i++ {
		if _, err := srv.DB.Exec(`
			INSERT INTO products (name, category_id, default_location_id, label_print_mode, created_at, updated_at)
			VALUES ('Duplicate Exact', ?, ?, 'none', ?, ?)
		`, catID, locID, now, now); err != nil {
			t.Fatalf("insert duplicate product: %v", err)
		}
	}

	resp := resolveRequest(t, h, tok, "q=duplicate%20exact")
	if len(resp.Candidates) != 2 {
		t.Fatalf("duplicate exact candidates = %v, want 2", candidateNames(resp))
	}
	if !resp.ExactMatch || !resp.Ambiguous {
		t.Fatalf("exact_match/ambiguous = %v/%v, want true/true", resp.ExactMatch, resp.Ambiguous)
	}
	if resp.Candidates[0].ProductID >= resp.Candidates[1].ProductID {
		t.Fatalf("duplicate candidates must tie-break by product ID ascending: %v", resp.Candidates)
	}

	createResolveProduct(t, h, tok, catID, locID, "Milk Chocolate", nil)
	createResolveProduct(t, h, tok, catID, locID, "Milk Coffee", nil)

	resp = resolveRequest(t, h, tok, "q=milk&limit=1")
	if len(resp.Candidates) != 1 {
		t.Fatalf("limit=1 candidates = %v, want 1", candidateNames(resp))
	}
	if resp.ExactMatch || !resp.Ambiguous {
		t.Fatalf("prefix limit=1 exact_match/ambiguous = %v/%v, want false/true", resp.ExactMatch, resp.Ambiguous)
	}
	if resp.Candidates[0].MatchType != "prefix" {
		t.Fatalf("limit=1 candidate = %+v, want a prefix match", resp.Candidates[0])
	}
}

func TestResolveNoMatchAndValidation(t *testing.T) {
	_, h, tok, catID, locID := setupCatalogTestServer(t)
	createResolveProduct(t, h, tok, catID, locID, "Milk", nil)

	resp := resolveRequest(t, h, tok, "q=zzzzzzzz")
	if len(resp.Candidates) != 0 || resp.ExactMatch || resp.Ambiguous {
		t.Fatalf("no-match response = %+v, want empty/false/false", resp)
	}

	rec := doReq(t, h, http.MethodGet, "/api/resolve?q=zzzzzzzz", nil, tok)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"candidates":[]`) {
		t.Fatalf("no-match body must serialize candidates as [] (got %d): %s", rec.Code, rec.Body.String())
	}

	invalid := []string{
		"/api/resolve",
		"/api/resolve?q=%20%20",
		"/api/resolve?q=,,,",
		"/api/resolve?q=milk&limit=0",
		"/api/resolve?q=milk&limit=-1",
		"/api/resolve?q=milk&limit=abc",
		"/api/resolve?q=milk&limit=51",
	}
	for _, path := range invalid {
		rec := doReq(t, h, http.MethodGet, path, nil, tok)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("GET %s expected 400, got %d: %s", path, rec.Code, rec.Body.String())
		}
		var payload map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil || payload["error"] == nil {
			t.Fatalf("GET %s expected an error field, got %s", path, rec.Body.String())
		}
	}

	rec = doReq(t, h, http.MethodGet, "/api/resolve?q=milk", nil, "")
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated GET /api/resolve expected 401, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestResolveLimitBoundaries(t *testing.T) {
	_, h, tok, catID, locID := setupCatalogTestServer(t)
	for i := 1; i <= 12; i++ {
		createResolveProduct(t, h, tok, catID, locID, fmt.Sprintf("ZLimit Item %02d", i), nil)
	}

	if resp := resolveRequest(t, h, tok, "q=zlimit"); len(resp.Candidates) != 10 {
		t.Fatalf("default limit candidates = %d, want 10", len(resp.Candidates))
	}
	if resp := resolveRequest(t, h, tok, "q=zlimit&limit=2"); len(resp.Candidates) != 2 {
		t.Fatalf("limit=2 candidates = %d, want 2", len(resp.Candidates))
	}
	if resp := resolveRequest(t, h, tok, "q=zlimit&limit=50"); len(resp.Candidates) != 12 {
		t.Fatalf("limit=50 candidates = %d, want 12", len(resp.Candidates))
	}
}

func TestResolveNextItemMatchesSummary(t *testing.T) {
	srv, h, tok, catID, locID := setupCatalogTestServer(t)
	productID := createResolveProduct(t, h, tok, catID, locID, "Next Milk", nil)

	due := todayUTC().AddDate(0, 0, 2).Format("2006-01-02")
	firstTie := insertResolveItem(t, srv, productID, locID, &due)
	insertResolveItem(t, srv, productID, locID, &due)
	insertResolveItem(t, srv, productID, locID, nil)

	rec := doReq(t, h, http.MethodGet, "/api/summary", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/summary expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var summary struct {
		DueSoonProducts []SummaryProduct `json:"due_soon_products"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &summary); err != nil {
		t.Fatalf("decode summary: %v", err)
	}
	var summaryProduct *SummaryProduct
	for i := range summary.DueSoonProducts {
		if summary.DueSoonProducts[i].ID == productID {
			summaryProduct = &summary.DueSoonProducts[i]
			break
		}
	}
	if summaryProduct == nil || summaryProduct.NextItemID == nil || *summaryProduct.NextItemID != firstTie {
		t.Fatalf("summary next item = %+v, want item %d", summaryProduct, firstTie)
	}

	resp := resolveRequest(t, h, tok, "q=next%20milk")
	if len(resp.Candidates) != 1 {
		t.Fatalf("resolve candidates = %v, want one", candidateNames(resp))
	}
	cand := resp.Candidates[0]
	if cand.InStockCount != 3 {
		t.Fatalf("in_stock_count = %d, want 3", cand.InStockCount)
	}
	if cand.NextItemID == nil || *cand.NextItemID != *summaryProduct.NextItemID {
		t.Fatalf("resolve next_item_id = %v, want %v", cand.NextItemID, *summaryProduct.NextItemID)
	}
	if cand.NextDueOnDate == nil || summaryProduct.NextDueOnDate == nil || *cand.NextDueOnDate != *summaryProduct.NextDueOnDate {
		t.Fatalf("resolve next_due_on_date = %v, want %v", cand.NextDueOnDate, summaryProduct.NextDueOnDate)
	}
}

func TestResolveStockAndShoppingListFields(t *testing.T) {
	srv, h, tok, catID, locID := setupCatalogTestServer(t)

	emptyID := createResolveProduct(t, h, tok, catID, locID, "Empty Resolve", nil)

	minThree := 3
	lowID := createResolveProduct(t, h, tok, catID, locID, "Low Resolve", map[string]any{"minimum_value": minThree})
	due := "2026-12-01"
	insertResolveItem(t, srv, lowID, locID, &due)

	manualID := createResolveProduct(t, h, tok, catID, locID, "Manual Resolve", nil)
	rec := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/toggle-shopping-list", manualID), nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("toggle shopping list expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	minTwo := 2
	bothID := createResolveProduct(t, h, tok, catID, locID, "Both Resolve", map[string]any{"minimum_value": minTwo})
	insertResolveItem(t, srv, bothID, locID, &due)
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/toggle-shopping-list", bothID), nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("toggle shopping list expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	byID := func(resp ResolveResponse, id int64) ResolveCandidate {
		t.Helper()
		for _, c := range resp.Candidates {
			if c.ProductID == id {
				return c
			}
		}
		t.Fatalf("candidate %d not found in %v", id, candidateNames(resp))
		return ResolveCandidate{}
	}

	empty := byID(resolveRequest(t, h, tok, "q=empty%20resolve"), emptyID)
	if empty.InStockCount != 0 || empty.NextItemID != nil || empty.NextDueOnDate != nil {
		t.Fatalf("out-of-stock candidate = %+v, want zero in_stock_count and null next fields", empty)
	}
	if empty.LowStock || empty.OnShoppingList || empty.ManuallyAddedToShoppingList {
		t.Fatalf("out-of-stock candidate flags = %+v, want all false", empty)
	}

	low := byID(resolveRequest(t, h, tok, "q=low%20resolve"), lowID)
	if !low.LowStock || low.LowStockAmount == nil || *low.LowStockAmount != 2 {
		t.Fatalf("low-stock candidate = %+v, want low_stock_amount 2", low)
	}
	if !low.OnShoppingList || low.ManuallyAddedToShoppingList {
		t.Fatalf("low-stock list flags = %+v, want on list without manual pin", low)
	}
	if low.MinimumValue == nil || *low.MinimumValue != minThree {
		t.Fatalf("minimum_value = %v, want %d", low.MinimumValue, minThree)
	}

	manual := byID(resolveRequest(t, h, tok, "q=manual%20resolve"), manualID)
	if !manual.ManuallyAddedToShoppingList || !manual.OnShoppingList {
		t.Fatalf("manual candidate flags = %+v, want manual and on list", manual)
	}
	if manual.LowStock || manual.LowStockAmount != nil {
		t.Fatalf("manual candidate low-stock fields = %+v, want none", manual)
	}

	both := byID(resolveRequest(t, h, tok, "q=both%20resolve"), bothID)
	if !both.ManuallyAddedToShoppingList || !both.OnShoppingList || !both.LowStock {
		t.Fatalf("combined candidate flags = %+v, want manual, on list, and low stock", both)
	}
	if both.LowStockAmount == nil || *both.LowStockAmount != 1 {
		t.Fatalf("combined low_stock_amount = %v, want 1", both.LowStockAmount)
	}
}

func TestResolveFuzzyNumericAndReadOnly(t *testing.T) {
	srv, h, tok, catID, locID := setupCatalogTestServer(t)

	createResolveProduct(t, h, tok, catID, locID, "Cashews", nil)

	fuzzy := resolveRequest(t, h, tok, "q=cashewz")
	if len(fuzzy.Candidates) != 1 || fuzzy.Candidates[0].Name != "Cashews" || fuzzy.Candidates[0].MatchType != "fuzzy" {
		t.Fatalf("fuzzy candidates = %+v, want Cashews/fuzzy", fuzzy.Candidates)
	}

	// A product with this barcode exists, but numeric input is a product name,
	// not a barcode lookup.
	barcodeProduct := createResolveProduct(t, h, tok, catID, locID, "Barcode Holder", nil)
	rec := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", barcodeProduct), map[string]any{"name": "Pack"}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create variant expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var variantResp struct {
		Variant Variant `json:"variant"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &variantResp)
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/variants/%d/barcodes", variantResp.Variant.ID), map[string]any{"barcode": "012345678905"}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create barcode expected 201, got %d: %s", rec.Code, rec.Body.String())
	}

	numeric := resolveRequest(t, h, tok, "q=012345678905")
	if len(numeric.Candidates) != 0 {
		t.Fatalf("numeric input candidates = %v, want none (name-only matching)", candidateNames(numeric))
	}

	// Resolve must not mutate inventory or shopping-list state.
	due := "2026-12-10"
	pinnedID := createResolveProduct(t, h, tok, catID, locID, "Read Only Milk", nil)
	insertResolveItem(t, srv, pinnedID, locID, &due)
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/toggle-shopping-list", pinnedID), nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("toggle shopping list expected 200, got %d", rec.Code)
	}

	before := doReq(t, h, http.MethodGet, "/api/summary", nil, tok)
	if before.Code != http.StatusOK {
		t.Fatalf("summary before expected 200, got %d", before.Code)
	}
	resp := resolveRequest(t, h, tok, "q=read%20only%20milk")
	after := doReq(t, h, http.MethodGet, "/api/summary", nil, tok)
	if after.Code != http.StatusOK {
		t.Fatalf("summary after expected 200, got %d", after.Code)
	}
	if before.Body.String() != after.Body.String() {
		t.Fatalf("resolve mutated summary state:\nbefore: %s\nafter:  %s", before.Body.String(), after.Body.String())
	}
	if len(resp.Candidates) != 1 || !resp.Candidates[0].OnShoppingList || !resp.Candidates[0].ManuallyAddedToShoppingList {
		t.Fatalf("read-only candidate = %+v, want pinned shopping-list product", resp.Candidates)
	}
}
