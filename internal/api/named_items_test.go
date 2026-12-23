package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"itemized/internal/db"
)

func TestNamedItemsLifecycleAndSearch(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, nil)
	h := srv.Handler()

	rec := doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email": "admin@home.local", "password": "password123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	tok := loginResp.Token

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Prepared Food"}, tok)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Freezer", "is_freezer": true}, tok)
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)

	// 1. Default product has use_item_names = false; creating with true persists it.
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Milk, Whole", "category_id": catResp.Category.ID,
		"default_location_id": locResp.Location.ID, "label_print_mode": "none",
	}, tok)
	var milkResp struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &milkResp)
	if milkResp.Product.UseItemNames {
		t.Fatalf("expected default use_item_names = false")
	}

	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Leftovers", "category_id": catResp.Category.ID,
		"default_location_id": locResp.Location.ID, "use_item_names": true,
		"label_print_mode": "none",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create Leftovers: %d %s", rec.Code, rec.Body.String())
	}
	var leftResp struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &leftResp)
	if !leftResp.Product.UseItemNames {
		t.Fatalf("expected Leftovers use_item_names = true")
	}

	// 2. Create named item via POST /api/items (trimmed) and unnamed item on same product (not forced).
	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": leftResp.Product.ID,
		"name":       "  Chicken Tortilla Soup  ",
		"quantity":   1,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create named item: %d %s", rec.Code, rec.Body.String())
	}
	var itemsCreated struct{ Items []Item }
	_ = json.Unmarshal(rec.Body.Bytes(), &itemsCreated)
	if len(itemsCreated.Items) != 1 || itemsCreated.Items[0].Name == nil || *itemsCreated.Items[0].Name != "Chicken Tortilla Soup" {
		t.Fatalf("expected trimmed item name, got %+v", itemsCreated.Items)
	}
	if itemsCreated.Items[0].ProductName != "Leftovers" {
		t.Fatalf("expected product_name Leftovers, got %q", itemsCreated.Items[0].ProductName)
	}
	soupID := itemsCreated.Items[0].ID

	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": leftResp.Product.ID,
		"name":       "   ",
		"quantity":   1,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create unnamed item on use_item_names product: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &itemsCreated)
	if itemsCreated.Items[0].Name != nil {
		t.Fatalf("expected blank name normalized to nil, got %v", *itemsCreated.Items[0].Name)
	}
	unnamedID := itemsCreated.Items[0].ID

	// 3. Create named item via POST /api/workflows/purchase.
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"product_id": leftResp.Product.ID,
		"name":       "Beef Chili",
		"quantity":   1,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("purchase named item: %d %s", rec.Code, rec.Body.String())
	}
	var purchResp struct{ Items []Item }
	_ = json.Unmarshal(rec.Body.Bytes(), &purchResp)
	if len(purchResp.Items) != 1 || purchResp.Items[0].Name == nil || *purchResp.Items[0].Name != "Beef Chili" {
		t.Fatalf("expected purchased item name Beef Chili, got %+v", purchResp.Items)
	}
	chiliID := purchResp.Items[0].ID

	// 4. GET /api/items exposes nullable name while preserving product_name strictly.
	rec = doReq(t, h, http.MethodGet, "/api/items", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/items: %d %s", rec.Code, rec.Body.String())
	}
	var listResp listItemsResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &listResp)
	if len(listResp.Items) != 3 {
		t.Fatalf("expected 3 items, got %d", len(listResp.Items))
	}
	byID := make(map[int64]integrationItem)
	for _, it := range listResp.Items {
		byID[it.ID] = it
		if it.ProductName != "Leftovers" {
			t.Fatalf("expected product_name Leftovers on item %d, got %q", it.ID, it.ProductName)
		}
	}
	if byID[soupID].Name == nil || *byID[soupID].Name != "Chicken Tortilla Soup" {
		t.Fatalf("expected Chicken Tortilla Soup on /api/items, got %+v", byID[soupID])
	}
	if byID[unnamedID].Name != nil {
		t.Fatalf("expected nil name on unnamed item, got %v", *byID[unnamedID].Name)
	}

	// 5. Product search matches active item names without mutating product.name, and ignores consumed items.
	rec = doReq(t, h, http.MethodGet, "/api/products?q=tortilla&status=all", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("search tortilla: %d %s", rec.Code, rec.Body.String())
	}
	var prodSearch struct{ Products []Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &prodSearch)
	if len(prodSearch.Products) != 1 || prodSearch.Products[0].ID != leftResp.Product.ID || prodSearch.Products[0].Name != "Leftovers" {
		t.Fatalf("expected Leftovers returned for tortilla search, got %+v", prodSearch.Products)
	}
	if !reflect.DeepEqual(prodSearch.Products[0].MatchedItemNames, []string{"Chicken Tortilla Soup"}) {
		t.Fatalf("expected matched_item_names [Chicken Tortilla Soup], got %+v", prodSearch.Products[0].MatchedItemNames)
	}

	// Empty query and product-name-only query omit matched_item_names from JSON.
	for _, path := range []string{"/api/products?status=all", "/api/products?q=leftovers&status=all"} {
		rec = doReq(t, h, http.MethodGet, path, nil, tok)
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: %d %s", path, rec.Code, rec.Body.String())
		}
		if strings.Contains(rec.Body.String(), "matched_item_names") {
			t.Fatalf("expected %s to omit matched_item_names, got %s", path, rec.Body.String())
		}
	}

	// Consume Beef Chili, then search "chili" -> should not match once no active item is named chili.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/consume", chiliID), nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("consume chili: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, "/api/products?q=chili&status=all", nil, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &prodSearch)
	if len(prodSearch.Products) != 0 {
		t.Fatalf("expected consumed item name not to match product search, got %+v", prodSearch.Products)
	}

	// 6. PATCH /api/items/{id} and bulk update can edit and clear item.name.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", soupID), map[string]any{"name": "  Spicy Tortilla Soup  "}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch name: %d %s", rec.Code, rec.Body.String())
	}
	var itemPatch struct{ Item Item }
	_ = json.Unmarshal(rec.Body.Bytes(), &itemPatch)
	if itemPatch.Item.Name == nil || *itemPatch.Item.Name != "Spicy Tortilla Soup" {
		t.Fatalf("expected Spicy Tortilla Soup, got %+v", itemPatch.Item)
	}

	rec = doReq(t, h, http.MethodPost, "/api/items/bulk", map[string]any{
		"action":   "update",
		"item_ids": []int64{soupID},
		"fields":   map[string]any{"name": ""},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("bulk clear name: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", leftResp.Product.ID), nil, tok)
	var detailResp struct {
		Product        Product `json:"product"`
		Items          []Item  `json:"items"`
		RecentConsumed []Item  `json:"recent_consumed"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &detailResp)
	for _, it := range detailResp.Items {
		if it.ID == soupID && it.Name != nil {
			t.Fatalf("expected cleared name after bulk update, got %v", *it.Name)
		}
	}
	if len(detailResp.RecentConsumed) != 1 || detailResp.RecentConsumed[0].Name == nil || *detailResp.RecentConsumed[0].Name != "Beef Chili" {
		t.Fatalf("expected recent_consumed to retain Beef Chili name, got %+v", detailResp.RecentConsumed)
	}

	// 7. Label payloads include ItemName when named and leave it empty when unnamed.
	req := httptest.NewRequest(http.MethodGet, "http://itemized.local/", nil)
	ctx := context.Background()
	chiliPayload, err := srv.buildLabelPayload(ctx, req, "item", chiliID)
	if err != nil {
		t.Fatalf("buildLabelPayload(chili): %v", err)
	}
	if chiliPayload.ProductName != "Leftovers" || chiliPayload.ItemName != "Beef Chili" {
		t.Fatalf("unexpected chili label payload: %+v", chiliPayload)
	}
	unnamedPayload, err := srv.buildLabelPayload(ctx, req, "item", unnamedID)
	if err != nil {
		t.Fatalf("buildLabelPayload(unnamed): %v", err)
	}
	if unnamedPayload.ProductName != "Leftovers" || unnamedPayload.ItemName != "" {
		t.Fatalf("unexpected unnamed label payload: %+v", unnamedPayload)
	}
	directNamed := "Roasted Tomato Basil"
	directPayload := srv.itemLabelPayload(ctx, req, Item{
		ID: 99, ProductID: leftResp.Product.ID, ProductName: "Leftovers", Name: &directNamed,
	})
	if directPayload.ItemName != directNamed || directPayload.ProductName != "Leftovers" {
		t.Fatalf("unexpected itemLabelPayload: %+v", directPayload)
	}

	// 8. Multiple and case-insensitively duplicate active item names are deduplicated and relevance-ordered.
	for _, itemName := range []string{"Chicken Tortilla Soup", "  chicken tortilla soup  ", "Tortilla Espanola"} {
		rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
			"product_id": leftResp.Product.ID,
			"name":       itemName,
			"quantity":   1,
		}, tok)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create named item %q: %d %s", itemName, rec.Code, rec.Body.String())
		}
	}
	rec = doReq(t, h, http.MethodGet, "/api/products?q=tortilla&status=all", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("search tortilla dedup: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodSearch)
	if len(prodSearch.Products) != 1 {
		t.Fatalf("expected 1 product, got %+v", prodSearch.Products)
	}
	expectedMatches := []string{"Tortilla Espanola", "Chicken Tortilla Soup"}
	if !reflect.DeepEqual(prodSearch.Products[0].MatchedItemNames, expectedMatches) {
		t.Fatalf("expected matched_item_names %v, got %v", expectedMatches, prodSearch.Products[0].MatchedItemNames)
	}

	// 9. Cross-field product + active item search matches, while product-only query omits matched_item_names.
	rec = doReq(t, h, http.MethodGet, "/api/products?q=leftovers+soup&status=all", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("search leftovers soup: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodSearch)
	if len(prodSearch.Products) != 1 || prodSearch.Products[0].ID != leftResp.Product.ID {
		t.Fatalf("expected Leftovers for cross-field search, got %+v", prodSearch.Products)
	}
	if !reflect.DeepEqual(prodSearch.Products[0].MatchedItemNames, []string{"Chicken Tortilla Soup"}) {
		t.Fatalf("expected matched_item_names [Chicken Tortilla Soup], got %+v", prodSearch.Products[0].MatchedItemNames)
	}

	rec = doReq(t, h, http.MethodGet, "/api/products?q=leftovers&status=all", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("search leftovers only: %d %s", rec.Code, rec.Body.String())
	}
	if strings.Contains(rec.Body.String(), "matched_item_names") {
		t.Fatalf("expected product-only search to omit matched_item_names, got %s", rec.Body.String())
	}
}
