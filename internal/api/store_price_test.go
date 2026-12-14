package api

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"testing"
)

func TestCurrencySettingsAndAuthStatus(t *testing.T) {
	_, h, adminTok, memberTok := setupShoppingTestEnv(t)

	// Default currency_code is USD in both /api/settings and /api/auth/status.
	rec := doReq(t, h, http.MethodGet, "/api/settings", nil, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/settings: %d %s", rec.Code, rec.Body.String())
	}
	var settings map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &settings); err != nil {
		t.Fatalf("decode settings: %v", err)
	}
	if settings["currency_code"] != "USD" {
		t.Fatalf("expected default currency_code USD, got %v", settings["currency_code"])
	}

	rec = doReq(t, h, http.MethodGet, "/api/auth/status", nil, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/auth/status: %d %s", rec.Code, rec.Body.String())
	}
	var authStatus map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &authStatus)
	if authStatus["currency_code"] != "USD" {
		t.Fatalf("expected auth status currency_code USD, got %v", authStatus["currency_code"])
	}

	// Non-admin member cannot PATCH /api/settings.
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"currency_code": "EUR"}, memberTok)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for member PATCH /api/settings, got %d", rec.Code)
	}

	// Invalid currency_code returns 422 without changing stored setting.
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"currency_code": "INVALID"}, adminTok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for invalid currency_code, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"currency_code": nil}, adminTok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for null currency_code, got %d: %s", rec.Code, rec.Body.String())
	}

	// Admin updates currency_code with lowercase/whitespace -> normalized to EUR.
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"currency_code": " eur "}, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH /api/settings: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &settings)
	if settings["currency_code"] != "EUR" {
		t.Fatalf("expected normalized currency_code EUR, got %v", settings["currency_code"])
	}

	// Member sees updated currency_code on /api/auth/status.
	rec = doReq(t, h, http.MethodGet, "/api/auth/status", nil, memberTok)
	_ = json.Unmarshal(rec.Body.Bytes(), &authStatus)
	if authStatus["currency_code"] != "EUR" {
		t.Fatalf("expected member auth status currency_code EUR, got %v", authStatus["currency_code"])
	}
}

func TestItemsAndWorkflowPurchaseStoreAndPrice(t *testing.T) {
	_, h, adminTok, memberTok := setupShoppingTestEnv(t)

	rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry"}, adminTok)
	var catOut struct{ Category struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &catOut)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Cupboard"}, adminTok)
	var locOut struct{ Location struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &locOut)

	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                "Oats, Rolled",
		"category_id":         catOut.Category.ID,
		"default_location_id": locOut.Location.ID,
		"weight_value":        16,
		"weight_unit":         "oz",
		"label_print_mode":    "none",
	}, adminTok)
	var pOut struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &pOut)

	rec = doReq(t, h, http.MethodPost, "/api/store-layouts", map[string]any{"name": "Aldi", "categories": []any{}}, memberTok)
	var storeOut struct {
		StoreLayout StoreLayout `json:"store_layout"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &storeOut)
	storeID := storeOut.StoreLayout.ID

	// Reject unknown store_id or negative price_cents on POST /api/items & POST /api/workflows/purchase.
	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": pOut.Product.ID, "store_id": 99999,
	}, memberTok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on POST /api/items unknown store, got %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": pOut.Product.ID, "price_cents": -10,
	}, memberTok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on POST /api/items negative price, got %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"product_id": pOut.Product.ID, "price_cents": -5,
	}, memberTok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on POST /api/workflows/purchase negative price, got %d", rec.Code)
	}

	// POST /api/workflows/purchase with quantity = 2 sets store_id & price_cents on all items.
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"product_id":        pOut.Product.ID,
		"quantity":          2,
		"store_id":          storeID,
		"price_cents":       399,
		"purchased_on_date": "2026-11-15",
	}, memberTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/workflows/purchase: %d %s", rec.Code, rec.Body.String())
	}
	var wfOut struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &wfOut)
	if len(wfOut.Items) != 2 {
		t.Fatalf("expected 2 items, got %d", len(wfOut.Items))
	}
	for _, it := range wfOut.Items {
		if it.StoreID == nil || *it.StoreID != storeID || it.StoreName != "Aldi" || it.PriceCents == nil || *it.PriceCents != 399 {
			t.Fatalf("unexpected purchased item: %+v", it)
		}
	}

	// POST /api/items creates item with store & price; PATCH updates and clears with null.
	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id":        pOut.Product.ID,
		"quantity":          1,
		"store_id":          storeID,
		"price_cents":       450,
		"purchased_on_date": "2026-12-01",
	}, memberTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/items: %d %s", rec.Code, rec.Body.String())
	}
	var itemsOut struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &itemsOut)
	createdID := itemsOut.Items[0].ID

	// Reject negative or unknown on PATCH /api/items/{id}.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", createdID), map[string]any{"price_cents": -1}, memberTok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on PATCH negative price, got %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", createdID), map[string]any{"store_id": 77777}, memberTok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on PATCH unknown store, got %d", rec.Code)
	}

	// Partial PATCH updates price while preserving store_id.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", createdID), map[string]any{"price_cents": 499}, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH /api/items: %d %s", rec.Code, rec.Body.String())
	}
	var patchResp struct {
		Item Item `json:"item"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &patchResp)
	if patchResp.Item.StoreID == nil || *patchResp.Item.StoreID != storeID || patchResp.Item.PriceCents == nil || *patchResp.Item.PriceCents != 499 {
		t.Fatalf("expected preserved store_id and updated price 499, got %+v", patchResp.Item)
	}

	// Clearing both with null sets them to nil.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", createdID), map[string]any{
		"store_id":    nil,
		"price_cents": nil,
	}, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH clear: %d %s", rec.Code, rec.Body.String())
	}
	var clearResp struct {
		Item Item `json:"item"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &clearResp)
	if clearResp.Item.StoreID != nil || clearResp.Item.StoreName != "" || clearResp.Item.PriceCents != nil {
		t.Fatalf("expected cleared store_id/price_cents, got %+v", clearResp.Item)
	}
}

func TestProductPriceHistoryCrossLifecycleGroupingAndStoreDeletion(t *testing.T) {
	_, h, adminTok, memberTok := setupShoppingTestEnv(t)

	rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry"}, adminTok)
	var catOut struct{ Category struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &catOut)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Shelf"}, adminTok)
	var locOut struct{ Location struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &locOut)

	// Product defaults to 16 oz weight.
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                "Peanut Butter",
		"category_id":         catOut.Category.ID,
		"default_location_id": locOut.Location.ID,
		"weight_value":        16,
		"weight_unit":         "oz",
		"label_print_mode":    "none",
	}, adminTok)
	var pOut struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &pOut)
	prodID := pOut.Product.ID

	// Add a 2 lb (= 32 oz) variant.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", prodID), map[string]any{
		"name":         "Family 2 lb Jar",
		"weight_value": 2,
		"weight_unit":  "lb",
	}, memberTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create variant: %d %s", rec.Code, rec.Body.String())
	}
	var vOut struct {
		Variant Variant `json:"variant"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &vOut)

	// Create two stores.
	rec = doReq(t, h, http.MethodPost, "/api/store-layouts", map[string]any{"name": "Aldi", "categories": []any{}}, memberTok)
	var s1 struct {
		StoreLayout StoreLayout `json:"store_layout"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &s1)

	rec = doReq(t, h, http.MethodPost, "/api/store-layouts", map[string]any{"name": "Whole Foods", "categories": []any{}}, memberTok)
	var s2 struct {
		StoreLayout StoreLayout `json:"store_layout"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &s2)

	// Older cheaper purchase: 4 units at Aldi for $3.20 (320 cents) for 16 oz => $0.20/oz, then mark ALL consumed.
	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id":        prodID,
		"quantity":          4,
		"store_id":          s1.StoreLayout.ID,
		"price_cents":       320,
		"purchased_on_date": "2026-11-01",
	}, memberTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create batch 1: %d %s", rec.Code, rec.Body.String())
	}
	var batch1 struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &batch1)
	for _, it := range batch1.Items {
		rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/consume", it.ID), nil, memberTok)
		if rec.Code != http.StatusOK {
			t.Fatalf("consume item %d: %d", it.ID, rec.Code)
		}
	}

	// Newer purchase: 1 unit of 2 lb variant at Whole Foods for $5.99 (599 cents).
	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id":        prodID,
		"variant_id":        vOut.Variant.ID,
		"quantity":          1,
		"store_id":          s2.StoreLayout.ID,
		"price_cents":       599,
		"purchased_on_date": "2026-12-01",
	}, memberTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create batch 2: %d %s", rec.Code, rec.Body.String())
	}

	// Query GET /api/products/{id} with default include_consumed=false.
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", prodID), nil, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET product: %d %s", rec.Code, rec.Body.String())
	}
	var prodResp struct {
		Items        []Item       `json:"items"`
		PriceHistory PriceHistory `json:"price_history"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)

	if len(prodResp.Items) != 1 {
		t.Fatalf("expected 1 in-stock item, got %d", len(prodResp.Items))
	}
	ph := prodResp.PriceHistory
	if ph.LastPurchase == nil || ph.LastPurchase.PriceCents != 599 || ph.LastPurchase.StoreName != "Whole Foods" {
		t.Fatalf("unexpected last_purchase: %+v", ph.LastPurchase)
	}
	if ph.LastPurchase.UnitPriceUnit == nil || *ph.LastPurchase.UnitPriceUnit != "oz" || ph.LastPurchase.UnitPriceCents == nil || math.Abs(*ph.LastPurchase.UnitPriceCents-(599.0/32.0)) > 1e-4 {
		t.Fatalf("unexpected last_purchase unit price: %+v", ph.LastPurchase)
	}
	if ph.LowestPrice == nil || ph.LowestPrice.PriceCents != 320 || ph.LowestPrice.StoreName != "Aldi" {
		t.Fatalf("unexpected lowest_price (consumed older purchase must be retained): %+v", ph.LowestPrice)
	}
	if len(ph.Entries) != 2 {
		t.Fatalf("expected 2 grouped price_history entries, got %d: %+v", len(ph.Entries), ph.Entries)
	}
	if ph.Entries[0].PurchasedOnDate != "2026-12-01" || ph.Entries[0].Quantity != 1 {
		t.Fatalf("unexpected first entry: %+v", ph.Entries[0])
	}
	if ph.Entries[1].PurchasedOnDate != "2026-11-01" || ph.Entries[1].Quantity != 4 || *ph.Entries[1].PriceCents != 320 {
		t.Fatalf("unexpected second grouped entry: %+v", ph.Entries[1])
	}

	// Deleting Aldi preserves the $3.20 price entry with store_id=nil and store_name="".
	rec = doReq(t, h, http.MethodDelete, fmt.Sprintf("/api/store-layouts/%d", s1.StoreLayout.ID), nil, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("delete store: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", prodID), nil, memberTok)
	var afterDeleteResp struct {
		Items        []Item       `json:"items"`
		PriceHistory PriceHistory `json:"price_history"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &afterDeleteResp)
	if afterDeleteResp.PriceHistory.LowestPrice == nil || afterDeleteResp.PriceHistory.LowestPrice.PriceCents != 320 || afterDeleteResp.PriceHistory.LowestPrice.StoreID != nil || afterDeleteResp.PriceHistory.LowestPrice.StoreName != "" {
		t.Fatalf("expected preserved lowest_price after store deletion, got %+v", afterDeleteResp.PriceHistory.LowestPrice)
	}
}

func TestShoppingPriceHints(t *testing.T) {
	type hintEnv struct {
		h       http.Handler
		token   string
		catID   int64
		locID   int64
		shopURL string
	}

	setupHintEnv := func(t *testing.T) hintEnv {
		t.Helper()
		_, h, adminTok, _ := setupShoppingTestEnv(t)
		rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry"}, adminTok)
		var catOut struct{ Category struct{ ID int64 } }
		_ = json.Unmarshal(rec.Body.Bytes(), &catOut)
		rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Shelf"}, adminTok)
		var locOut struct{ Location struct{ ID int64 } }
		_ = json.Unmarshal(rec.Body.Bytes(), &locOut)
		return hintEnv{h: h, token: adminTok, catID: catOut.Category.ID, locID: locOut.Location.ID, shopURL: "/api/shopping"}
	}

	createProduct := func(t *testing.T, env hintEnv, name string, weight float64, weightUnit string) int64 {
		t.Helper()
		body := map[string]any{
			"name":                name,
			"category_id":         env.catID,
			"default_location_id": env.locID,
			"minimum_value":       100,
			"label_print_mode":    "none",
		}
		if weight > 0 {
			body["weight_value"] = weight
			body["weight_unit"] = weightUnit
		}
		rec := doReq(t, env.h, http.MethodPost, "/api/products", body, env.token)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create product %s: %d %s", name, rec.Code, rec.Body.String())
		}
		var out struct{ Product Product }
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.Product.ID
	}

	createVariant := func(t *testing.T, env hintEnv, productID int64, name string, weight float64, weightUnit string) int64 {
		t.Helper()
		rec := doReq(t, env.h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", productID), map[string]any{
			"name": name, "weight_value": weight, "weight_unit": weightUnit,
		}, env.token)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create variant: %d %s", rec.Code, rec.Body.String())
		}
		var out struct{ Variant Variant }
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.Variant.ID
	}

	createStore := func(t *testing.T, env hintEnv, name string) int64 {
		t.Helper()
		rec := doReq(t, env.h, http.MethodPost, "/api/store-layouts", map[string]any{"name": name, "categories": []any{}}, env.token)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create store %s: %d %s", name, rec.Code, rec.Body.String())
		}
		var out struct {
			StoreLayout StoreLayout `json:"store_layout"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.StoreLayout.ID
	}

	addPurchase := func(t *testing.T, env hintEnv, productID int64, variantID *int64, storeID *int64, price int64, date string) {
		t.Helper()
		body := map[string]any{
			"product_id":        productID,
			"quantity":          1,
			"price_cents":       price,
			"purchased_on_date": date,
		}
		if variantID != nil {
			body["variant_id"] = *variantID
		}
		if storeID != nil {
			body["store_id"] = *storeID
		}
		rec := doReq(t, env.h, http.MethodPost, "/api/items", body, env.token)
		if rec.Code != http.StatusCreated {
			t.Fatalf("add purchase: %d %s", rec.Code, rec.Body.String())
		}
	}

	getShopping := func(t *testing.T, env hintEnv, url string) ShoppingState {
		t.Helper()
		rec := doReq(t, env.h, http.MethodGet, url, nil, env.token)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s: %d %s", url, rec.Code, rec.Body.String())
		}
		var out struct {
			Shopping ShoppingState `json:"shopping"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.Shopping
	}

	listHint := func(t *testing.T, state ShoppingState, productID int64) *ShoppingPriceHint {
		t.Helper()
		for _, group := range state.Groups {
			for _, item := range group.Items {
				if item.ProductID == productID {
					return item.PriceHint
				}
			}
		}
		t.Fatalf("product %d not found on shopping list", productID)
		return nil
	}

	t.Run("unit price comparison prefers selected store and nudges cheaper store", func(t *testing.T) {
		env := setupHintEnv(t)
		productID := createProduct(t, env, "Peanut Butter", 16, "oz")
		variantID := createVariant(t, env, productID, "Family 2 lb", 2, "lb")
		wfmID := createStore(t, env, "Whole Foods")
		costcoID := createStore(t, env, "Costco")
		addPurchase(t, env, productID, nil, &wfmID, 599, "2026-12-01")
		addPurchase(t, env, productID, &variantID, &costcoID, 640, "2026-11-15")

		state := getShopping(t, env, fmt.Sprintf("/api/shopping?store_layout_id=%d", wfmID))
		hint := listHint(t, state, productID)
		if hint == nil {
			t.Fatal("expected price hint")
		}
		if !hint.FromSelectedStore || hint.LastPriceCents != 599 || hint.LastStoreName != "Whole Foods" {
			t.Fatalf("unexpected selected-store last price: %+v", hint)
		}
		if hint.LowestPriceCents != 599 {
			t.Fatalf("expected lowest package price 599, got %+v", hint)
		}
		if hint.CheaperStore == nil || hint.CheaperStore.StoreName != "Costco" || hint.CheaperStore.ComparedBy != "unit_price" {
			t.Fatalf("expected Costco unit-price nudge, got %+v", hint.CheaperStore)
		}
		if hint.CheaperStore.UnitPriceCents == nil || hint.CheaperStore.UnitPriceUnit == nil || *hint.CheaperStore.UnitPriceUnit != "oz" {
			t.Fatalf("expected normalized unit price on nudge, got %+v", hint.CheaperStore)
		}

		// Unfiltered view shows the most recent purchase and never nudges cross-store.
		unfiltered := getShopping(t, env, "/api/shopping")
		unfilteredHint := listHint(t, unfiltered, productID)
		if unfilteredHint == nil || unfilteredHint.FromSelectedStore || unfilteredHint.LastPriceCents != 599 || unfilteredHint.LastStoreName != "Whole Foods" {
			t.Fatalf("unexpected unfiltered hint: %+v", unfilteredHint)
		}
		if unfilteredHint.CheaperStore != nil {
			t.Fatalf("expected no cheaper-store nudge when unfiltered, got %+v", unfilteredHint.CheaperStore)
		}

		// Cart items receive the same batched hint metadata.
		rec := doReq(t, env.h, http.MethodPost, "/api/shopping/cart", map[string]any{
			"product_id": productID, "quantity": 1, "store_id": wfmID, "unit_price_cents": 599,
		}, env.token)
		if rec.Code != http.StatusCreated {
			t.Fatalf("add cart item: %d %s", rec.Code, rec.Body.String())
		}
		var cartOut struct {
			Shopping ShoppingState `json:"shopping"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &cartOut)
		if len(cartOut.Shopping.CartItems) != 1 || cartOut.Shopping.CartItems[0].PriceHint == nil || cartOut.Shopping.CartItems[0].PriceHint.LastPriceCents != 599 {
			t.Fatalf("expected cart item price hint, got %+v", cartOut.Shopping.CartItems)
		}
	})

	t.Run("falls back to last purchase anywhere when selected store has no history", func(t *testing.T) {
		env := setupHintEnv(t)
		productID := createProduct(t, env, "Coffee", 0, "")
		traderJoesID := createStore(t, env, "Trader Joe's")
		aldiID := createStore(t, env, "Aldi")
		addPurchase(t, env, productID, nil, &aldiID, 349, "2026-12-01")

		state := getShopping(t, env, fmt.Sprintf("/api/shopping?store_layout_id=%d", traderJoesID))
		hint := listHint(t, state, productID)
		if hint == nil {
			t.Fatal("expected price hint")
		}
		if hint.FromSelectedStore || hint.LastPriceCents != 349 || hint.LastStoreName != "Aldi" || hint.CheaperStore != nil {
			t.Fatalf("unexpected fallback hint: %+v", hint)
		}
	})

	t.Run("ignores outdated historical sale in favor of each store latest price", func(t *testing.T) {
		env := setupHintEnv(t)
		productID := createProduct(t, env, "Pasta", 0, "")
		storeAID := createStore(t, env, "Store A")
		storeBID := createStore(t, env, "Store B")
		addPurchase(t, env, productID, nil, &storeBID, 200, "2026-01-10")
		addPurchase(t, env, productID, nil, &storeBID, 500, "2026-11-10")
		addPurchase(t, env, productID, nil, &storeAID, 480, "2026-12-01")

		state := getShopping(t, env, fmt.Sprintf("/api/shopping?store_layout_id=%d", storeAID))
		hint := listHint(t, state, productID)
		if hint == nil || hint.LastPriceCents != 480 || hint.CheaperStore != nil {
			t.Fatalf("expected no nudge from older Store B sale, got %+v", hint)
		}
		if hint.LowestPriceCents != 200 || hint.LowestStoreName != "Store B" {
			t.Fatalf("expected all-time lowest price retained, got %+v", hint)
		}
	})

	t.Run("skips comparison when measurements are incomparable", func(t *testing.T) {
		env := setupHintEnv(t)
		productID := createProduct(t, env, "Juice", 0, "")
		variantID := createVariant(t, env, productID, "16 oz", 16, "oz")
		storeAID := createStore(t, env, "Store A")
		storeBID := createStore(t, env, "Store B")
		addPurchase(t, env, productID, &variantID, &storeAID, 400, "2026-12-01")
		addPurchase(t, env, productID, nil, &storeBID, 300, "2026-11-01")

		state := getShopping(t, env, fmt.Sprintf("/api/shopping?store_layout_id=%d", storeAID))
		hint := listHint(t, state, productID)
		if hint == nil || hint.CheaperStore != nil {
			t.Fatalf("expected comparison to be skipped, got %+v", hint)
		}
	})

	t.Run("compares raw package prices when neither purchase has measurements", func(t *testing.T) {
		env := setupHintEnv(t)
		productID := createProduct(t, env, "Paper Towels", 0, "")
		storeAID := createStore(t, env, "Store A")
		storeBID := createStore(t, env, "Store B")
		addPurchase(t, env, productID, nil, &storeAID, 500, "2026-12-01")
		addPurchase(t, env, productID, nil, &storeBID, 400, "2026-11-01")

		state := getShopping(t, env, fmt.Sprintf("/api/shopping?store_layout_id=%d", storeAID))
		hint := listHint(t, state, productID)
		if hint == nil || hint.CheaperStore == nil || hint.CheaperStore.StoreName != "Store B" || hint.CheaperStore.ComparedBy != "package_price" {
			t.Fatalf("expected package-price nudge, got %+v", hint)
		}
		if math.Abs(hint.CheaperStore.SavingsPercent-20) > 1e-6 {
			t.Fatalf("expected 20%% savings, got %+v", hint.CheaperStore)
		}
	})

	t.Run("priced item without a store and unpriced item stay quiet", func(t *testing.T) {
		env := setupHintEnv(t)
		storelessProductID := createProduct(t, env, "Storeless Snack", 0, "")
		unpricedProductID := createProduct(t, env, "Unpriced Snack", 0, "")
		storeAID := createStore(t, env, "Store A")
		addPurchase(t, env, storelessProductID, nil, nil, 250, "2026-12-01")

		state := getShopping(t, env, fmt.Sprintf("/api/shopping?store_layout_id=%d", storeAID))
		hint := listHint(t, state, storelessProductID)
		if hint == nil || hint.FromSelectedStore || hint.LastStoreID != nil || hint.LastStoreName != "" || hint.CheaperStore != nil {
			t.Fatalf("unexpected storeless hint: %+v", hint)
		}
		if hint := listHint(t, state, unpricedProductID); hint != nil {
			t.Fatalf("expected nil price hint for unpriced product, got %+v", hint)
		}
	})
}

func TestCountMeasurementUnitPriceAndCrossStoreComparison(t *testing.T) {
	_, h, adminTok, _ := setupShoppingTestEnv(t)

	rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry"}, adminTok)
	var catOut struct{ Category struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &catOut)
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Shelf"}, adminTok)
	var locOut struct{ Location struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &locOut)

	createProduct := func(t *testing.T, name string, countValue float64) int64 {
		t.Helper()
		rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
			"name":                name,
			"category_id":         catOut.Category.ID,
			"default_location_id": locOut.Location.ID,
			"minimum_value":       100,
			"count_value":         countValue,
			"count_unit":          "ct",
			"label_print_mode":    "none",
		}, adminTok)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create product %s: %d %s", name, rec.Code, rec.Body.String())
		}
		var out struct{ Product Product }
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.Product.ID
	}

	createVariant := func(t *testing.T, productID int64, name, valueKey, unitKey string, value float64, unit string) int64 {
		t.Helper()
		rec := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", productID), map[string]any{
			"name": name, valueKey: value, unitKey: unit,
		}, adminTok)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create variant %s: %d %s", name, rec.Code, rec.Body.String())
		}
		var out struct{ Variant Variant }
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.Variant.ID
	}

	createStore := func(t *testing.T, name string) int64 {
		t.Helper()
		rec := doReq(t, h, http.MethodPost, "/api/store-layouts", map[string]any{"name": name, "categories": []any{}}, adminTok)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create store %s: %d %s", name, rec.Code, rec.Body.String())
		}
		var out struct {
			StoreLayout StoreLayout `json:"store_layout"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.StoreLayout.ID
	}

	addPurchase := func(t *testing.T, productID int64, variantID *int64, storeID *int64, price int64, date string) {
		t.Helper()
		body := map[string]any{
			"product_id":        productID,
			"quantity":          1,
			"price_cents":       price,
			"purchased_on_date": date,
		}
		if variantID != nil {
			body["variant_id"] = *variantID
		}
		if storeID != nil {
			body["store_id"] = *storeID
		}
		rec := doReq(t, h, http.MethodPost, "/api/items", body, adminTok)
		if rec.Code != http.StatusCreated {
			t.Fatalf("add purchase: %d %s", rec.Code, rec.Body.String())
		}
	}

	t.Run("product price history normalizes per-count unit prices", func(t *testing.T) {
		productID := createProduct(t, "Eggs", 12)
		variantID := createVariant(t, productID, "18 Count", "count_value", "count_unit", 18, "ct")
		addPurchase(t, productID, nil, nil, 360, "2026-11-01")
		addPurchase(t, productID, &variantID, nil, 450, "2026-12-01")

		rec := doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", productID), nil, adminTok)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET product: %d %s", rec.Code, rec.Body.String())
		}
		var resp struct {
			Variants     []Variant    `json:"variants"`
			PriceHistory PriceHistory `json:"price_history"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &resp)
		if len(resp.Variants) != 1 || resp.Variants[0].CountValue == nil || *resp.Variants[0].CountValue != 18 || *resp.Variants[0].CountUnit != "ct" {
			t.Fatalf("expected 18 ct variant, got %+v", resp.Variants)
		}
		ph := resp.PriceHistory
		if ph.LastPurchase == nil || ph.LastPurchase.UnitPriceUnit == nil || *ph.LastPurchase.UnitPriceUnit != "ct" || ph.LastPurchase.UnitPriceCents == nil || math.Abs(*ph.LastPurchase.UnitPriceCents-25) > 1e-6 {
			t.Fatalf("expected last purchase 25 cents/ct, got %+v", ph.LastPurchase)
		}
		if len(ph.Entries) != 2 {
			t.Fatalf("expected 2 price history entries, got %+v", ph.Entries)
		}
		if ph.Entries[0].UnitPriceUnit == nil || *ph.Entries[0].UnitPriceUnit != "ct" || ph.Entries[0].UnitPriceCents == nil || math.Abs(*ph.Entries[0].UnitPriceCents-25) > 1e-6 {
			t.Fatalf("expected newest entry 25 cents/ct, got %+v", ph.Entries[0])
		}
		if ph.Entries[1].UnitPriceUnit == nil || *ph.Entries[1].UnitPriceUnit != "ct" || ph.Entries[1].UnitPriceCents == nil || math.Abs(*ph.Entries[1].UnitPriceCents-30) > 1e-6 {
			t.Fatalf("expected older entry 30 cents/ct, got %+v", ph.Entries[1])
		}
	})

	t.Run("compares count packs across stores via per-count unit price", func(t *testing.T) {
		productID := createProduct(t, "Trash Bags", 12)
		variantID := createVariant(t, productID, "18 Count", "count_value", "count_unit", 18, "ct")
		storeAID := createStore(t, "Count Store A")
		storeBID := createStore(t, "Count Store B")
		addPurchase(t, productID, nil, &storeAID, 360, "2026-12-01")
		addPurchase(t, productID, &variantID, &storeBID, 450, "2026-11-01")

		rec := doReq(t, h, http.MethodGet, fmt.Sprintf("/api/shopping?store_layout_id=%d", storeAID), nil, adminTok)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET shopping: %d %s", rec.Code, rec.Body.String())
		}
		var out struct{ Shopping ShoppingState }
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		var hint *ShoppingPriceHint
		for _, group := range out.Shopping.Groups {
			for _, item := range group.Items {
				if item.ProductID == productID {
					hint = item.PriceHint
				}
			}
		}
		if hint == nil || hint.CheaperStore == nil {
			t.Fatalf("expected cheaper-store hint, got %+v", hint)
		}
		cheaper := hint.CheaperStore
		if cheaper.StoreName != "Count Store B" || cheaper.ComparedBy != "unit_price" {
			t.Fatalf("expected Store B compared by unit price, got %+v", cheaper)
		}
		if cheaper.UnitPriceUnit == nil || *cheaper.UnitPriceUnit != "ct" || cheaper.UnitPriceCents == nil || math.Abs(*cheaper.UnitPriceCents-25) > 1e-6 {
			t.Fatalf("expected 25 cents/ct nudge, got %+v", cheaper)
		}
		if math.Abs(cheaper.SavingsPercent-16.7) > 1e-6 {
			t.Fatalf("expected 16.7%% savings, got %+v", cheaper)
		}
	})

	t.Run("skips comparison between count and weight dimensions", func(t *testing.T) {
		productID := createProduct(t, "Paper Towels", 12)
		countVariantID := createVariant(t, productID, "12 ct", "count_value", "count_unit", 12, "ct")
		weightVariantID := createVariant(t, productID, "16 oz", "weight_value", "weight_unit", 16, "oz")
		storeAID := createStore(t, "Count Store C")
		storeBID := createStore(t, "Count Store D")
		addPurchase(t, productID, &countVariantID, &storeAID, 360, "2026-12-01")
		addPurchase(t, productID, &weightVariantID, &storeBID, 300, "2026-11-01")

		rec := doReq(t, h, http.MethodGet, fmt.Sprintf("/api/shopping?store_layout_id=%d", storeAID), nil, adminTok)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET shopping: %d %s", rec.Code, rec.Body.String())
		}
		var out struct{ Shopping ShoppingState }
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		var hint *ShoppingPriceHint
		for _, group := range out.Shopping.Groups {
			for _, item := range group.Items {
				if item.ProductID == productID {
					hint = item.PriceHint
				}
			}
		}
		if hint == nil || hint.CheaperStore != nil {
			t.Fatalf("expected incomparable count/weight comparison to be skipped, got %+v", hint)
		}
	})
}
