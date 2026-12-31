package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"itemized/internal/domain"
)

func TestPartialStockProductValidation(t *testing.T) {
	h, token := setupTestAuthedHandler(t)
	cat := createTestCategoryForCatDefaults(t, h, token, "Staples", nil, nil)
	pantry := createTestLocationForCatDefaults(t, h, token, "Pantry", nil, false)

	// 1. Omitting partial stock fields defaults them off.
	rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                "Sugar",
		"category_id":         cat.ID,
		"default_location_id": pantry.ID,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create default product: %d %s", rec.Code, rec.Body.String())
	}
	var prodResp struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	if prodResp.Product.TrackPartialStock || prodResp.Product.ReplenishLeadDays != nil || prodResp.Product.DepletionForecast != nil {
		t.Fatalf("expected defaults off, got %+v", prodResp.Product)
	}

	// 2. Reject invalid combinations of replenish_lead_days with HTTP 422.
	badCases := []struct {
		name string
		body map[string]any
	}{
		{"lead without track_partial_stock", map[string]any{
			"name": "Bad1", "category_id": cat.ID, "default_location_id": pantry.ID,
			"minimum_value": 1, "track_partial_stock": false, "replenish_lead_days": 7,
		}},
		{"lead without minimum_value", map[string]any{
			"name": "Bad2", "category_id": cat.ID, "default_location_id": pantry.ID,
			"track_partial_stock": true, "replenish_lead_days": 7,
		}},
		{"lead with minimum_value 0", map[string]any{
			"name": "Bad3", "category_id": cat.ID, "default_location_id": pantry.ID,
			"minimum_value": 0, "track_partial_stock": true, "replenish_lead_days": 7,
		}},
		{"lead 0", map[string]any{
			"name": "Bad4", "category_id": cat.ID, "default_location_id": pantry.ID,
			"minimum_value": 1, "track_partial_stock": true, "replenish_lead_days": 0,
		}},
		{"lead negative", map[string]any{
			"name": "Bad5", "category_id": cat.ID, "default_location_id": pantry.ID,
			"minimum_value": 1, "track_partial_stock": true, "replenish_lead_days": -3,
		}},
	}
	for _, tc := range badCases {
		rec = doReq(t, h, http.MethodPost, "/api/products", tc.body, token)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("%s: expected 422, got %d: %s", tc.name, rec.Code, rec.Body.String())
		}
	}

	// 3. Reject invalid new_product via POST /api/workflows/purchase and POST /api/shopping/cart.
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"new_product": map[string]any{
			"name": "BadPurchase", "category_id": cat.ID, "default_location_id": pantry.ID,
			"track_partial_stock": true, "replenish_lead_days": 5,
		},
		"quantity": 1,
	}, token)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("purchase new_product invalid lead: expected 422, got %d: %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"new_product": map[string]any{
			"name": "BadCart", "category_id": cat.ID, "default_location_id": pantry.ID,
			"minimum_value": 0, "track_partial_stock": true, "replenish_lead_days": 5,
		},
		"quantity": 1,
	}, token)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("cart new_product invalid lead: expected 422, got %d: %s", rec.Code, rec.Body.String())
	}

	// 4. Valid create + invalid update clearing minimum_value while leaving lead set.
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Flour", "category_id": cat.ID, "default_location_id": pantry.ID,
		"minimum_value": 1, "track_partial_stock": true, "replenish_lead_days": 7,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create valid tracked product: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	pid := prodResp.Product.ID

	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/products/%d", pid), map[string]any{
		"name": "Flour", "category_id": cat.ID, "default_location_id": pantry.ID,
		"minimum_value": nil, "track_partial_stock": true, "replenish_lead_days": 7,
	}, token)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("clear min while lead set: expected 422, got %d: %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/products/%d", pid), map[string]any{
		"name": "Flour", "category_id": cat.ID, "default_location_id": pantry.ID,
		"minimum_value": 1, "track_partial_stock": false, "replenish_lead_days": 7,
	}, token)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("disable tracking while lead set: expected 422, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPartialStockItemAutoOpenAndReplenishmentParity(t *testing.T) {
	h, token := setupTestAuthedHandler(t)
	cat := createTestCategoryForCatDefaults(t, h, token, "Staples", nil, nil)
	pantry := createTestLocationForCatDefaults(t, h, token, "Pantry", nil, false)
	today := todayUTC()
	todayStr := today.Format(domain.DateLayout)

	// Create tracked product: Flour, 5 lb, min=1, lead=7, default_due_days_on_open=30.
	rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                     "Flour",
		"category_id":              cat.ID,
		"default_location_id":      pantry.ID,
		"minimum_value":            1,
		"track_partial_stock":      true,
		"replenish_lead_days":      7,
		"default_due_days_on_open": 30,
		"weight_value":             5.0,
		"weight_unit":              "lb",
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create flour: %d %s", rec.Code, rec.Body.String())
	}
	var prodResp struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	pid := prodResp.Product.ID

	// Add 1 unopened item.
	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id":  pid,
		"location_id": pantry.ID,
		"quantity":    1,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create item: %d %s", rec.Code, rec.Body.String())
	}
	var created struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &created)
	itemID := created.Items[0].ID

	// Validation: remaining_percent = 0, 101, or malformed remaining_updated_at -> 422.
	for _, body := range []map[string]any{
		{"remaining_percent": 0},
		{"remaining_percent": 101},
		{"remaining_percent": 50.5},
		{"remaining_percent": 50, "remaining_updated_at": "not-a-date"},
	} {
		rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", itemID), body, token)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("bad patch %+v: expected 422, got %d: %s", body, rec.Code, rec.Body.String())
		}
	}

	// Setting remaining_percent=75 on unopened item auto-opens it today and sets due date.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", itemID), map[string]any{
		"remaining_percent": 75,
	}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("auto-open patch: %d %s", rec.Code, rec.Body.String())
	}
	var itemResp struct {
		Item Item `json:"item"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &itemResp)
	if itemResp.Item.OpenedOnDate == nil || *itemResp.Item.OpenedOnDate != todayStr {
		t.Fatalf("expected auto-opened today %s, got %v", todayStr, itemResp.Item.OpenedOnDate)
	}
	if itemResp.Item.RemainingPercent == nil || *itemResp.Item.RemainingPercent != 75 {
		t.Fatalf("expected remaining_percent=75, got %v", itemResp.Item.RemainingPercent)
	}
	if itemResp.Item.RemainingUpdatedAt == nil || *itemResp.Item.RemainingUpdatedAt != todayStr {
		t.Fatalf("expected remaining_updated_at=%s, got %v", todayStr, itemResp.Item.RemainingUpdatedAt)
	}
	wantDue := today.AddDate(0, 0, 30).Format(domain.DateLayout)
	if itemResp.Item.DueOnDate == nil || *itemResp.Item.DueOnDate != wantDue {
		t.Fatalf("expected open due date %s, got %v", wantDue, itemResp.Item.DueOnDate)
	}

	// Backdate opened_on_date to 10d ago and set remaining_percent=20 (cold-start: 80% in 10d = 8%/d -> 2.5d -> 3d left).
	tenDaysAgo := today.AddDate(0, 0, -10).Format(domain.DateLayout)
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", itemID), map[string]any{
		"opened_on_date":       tenDaysAgo,
		"remaining_percent":    20,
		"remaining_updated_at": todayStr,
	}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("cold-start depleting patch: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &itemResp)
	if itemResp.Item.DepletionForecast == nil || itemResp.Item.DepletionForecast.DaysUntilDepletion == nil || *itemResp.Item.DepletionForecast.DaysUntilDepletion != 3 {
		t.Fatalf("expected cold-start 3d left, got %+v", itemResp.Item.DepletionForecast)
	}

	// Parity across all API surfaces: product, products?status=shopping_list, shopping, shopping-list, summary.
	rec = doReq(t, h, http.MethodGet, "/api/products?status=shopping_list", nil, token)
	var listProds struct {
		Products []Product `json:"products"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &listProds)
	if len(listProds.Products) != 1 || listProds.Products[0].ID != pid || !listProds.Products[0].OnShoppingList || listProds.Products[0].LowStock {
		t.Fatalf("products?status=shopping_list mismatch: %+v", listProds.Products)
	}
	if listProds.Products[0].InStockCount != 1 || listProds.Products[0].EffectiveStockCount == nil || *listProds.Products[0].EffectiveStockCount != 0.2 {
		t.Fatalf("expected in_stock=1 effective=0.2, got in_stock=%d effective=%v", listProds.Products[0].InStockCount, listProds.Products[0].EffectiveStockCount)
	}

	rec = doReq(t, h, http.MethodGet, "/api/shopping", nil, token)
	var shopResp struct {
		Shopping ShoppingState `json:"shopping"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &shopResp)
	if shopResp.Shopping.Counts.ToBuy != 1 || len(shopResp.Shopping.Groups) != 1 {
		t.Fatalf("GET /api/shopping expected 1 to_buy item, got %+v", shopResp.Shopping.Counts)
	}
	shopItem := shopResp.Shopping.Groups[0].Items[0]
	if shopItem.Reason == nil || *shopItem.Reason != "depleting" || shopItem.MinNeededQuantity != 1 || shopItem.DepletionForecast == nil {
		t.Fatalf("shopping item mismatch: %+v", shopItem)
	}

	rec = doReq(t, h, http.MethodGet, "/api/shopping-list", nil, token)
	var slResp struct {
		Items []ShoppingListItem `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &slResp)
	if len(slResp.Items) != 1 || slResp.Items[0].Reason == nil || *slResp.Items[0].Reason != "depleting" {
		t.Fatalf("GET /api/shopping-list mismatch: %+v", slResp.Items)
	}

	rec = doReq(t, h, http.MethodGet, "/api/summary", nil, token)
	var sumResp struct {
		Counts               SummaryCounts    `json:"counts"`
		ShoppingListProducts []SummaryProduct `json:"shopping_list_products"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &sumResp)
	if sumResp.Counts.ShoppingList != 1 || sumResp.Counts.LowStock != 0 || len(sumResp.ShoppingListProducts) != 1 {
		t.Fatalf("GET /api/summary mismatch: %+v", sumResp)
	}

	// PATCH /api/shopping/list/{pid} with needed_quantity=0 must be rejected (floor = 1 from depleting).
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/shopping/list/%d", pid), map[string]any{
		"needed_quantity": 0,
	}, token)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 stepping depleting item to 0, got %d: %s", rec.Code, rec.Body.String())
	}

	// DELETE /api/shopping-list/{pid} keeps depleting trigger with reason="depleting".
	rec = doReq(t, h, http.MethodDelete, fmt.Sprintf("/api/shopping-list/%d", pid), nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("DELETE /api/shopping-list: %d %s", rec.Code, rec.Body.String())
	}
	var delResp struct {
		StillOnList bool    `json:"still_on_list"`
		Reason      *string `json:"reason"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &delResp)
	if !delResp.StillOnList || delResp.Reason == nil || *delResp.Reason != "depleting" {
		t.Fatalf("DELETE expected still_on_list=true reason=depleting, got %+v", delResp)
	}

	// Add 1 unopened backup bag -> with min=1 projected stock is 1 -> drops off shopping list!
	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id":  pid,
		"location_id": pantry.ID,
		"quantity":    1,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("add backup item: %d %s", rec.Code, rec.Body.String())
	}
	var backupCreated struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &backupCreated)
	backupID := backupCreated.Items[0].ID

	rec = doReq(t, h, http.MethodGet, "/api/shopping-list", nil, token)
	_ = json.Unmarshal(rec.Body.Bytes(), &slResp)
	if len(slResp.Items) != 0 {
		t.Fatalf("expected backup unit to clear shopping list when min=1, got %+v", slResp.Items)
	}

	// Delete backup bag -> back on list; then raise remaining_percent to 60 (observed 4%/d -> 15d > 7d) -> reversibly clears!
	_ = doReq(t, h, http.MethodDelete, fmt.Sprintf("/api/items/%d", backupID), nil, token)
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", itemID), map[string]any{
		"remaining_percent":    60,
		"remaining_updated_at": todayStr,
	}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("raise remaining_percent: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, "/api/shopping-list", nil, token)
	_ = json.Unmarshal(rec.Body.Bytes(), &slResp)
	if len(slResp.Items) != 0 {
		t.Fatalf("expected upward %% update to reversibly clear shopping list, got %+v", slResp.Items)
	}

	// Consume and restore preserves remaining_percent and remaining_updated_at.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/consume", itemID), map[string]any{"reason": "used"}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("consume: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", itemID), map[string]any{"consumed_on_date": nil}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("restore: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &itemResp)
	if itemResp.Item.RemainingPercent == nil || *itemResp.Item.RemainingPercent != 60 || itemResp.Item.RemainingUpdatedAt == nil || *itemResp.Item.RemainingUpdatedAt != todayStr {
		t.Fatalf("expected remaining_* preserved across consume/restore, got pct=%v upd=%v", itemResp.Item.RemainingPercent, itemResp.Item.RemainingUpdatedAt)
	}

	// Clearing remaining_percent clears remaining_updated_at.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", itemID), map[string]any{"remaining_percent": nil}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("clear remaining_percent: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &itemResp)
	if itemResp.Item.RemainingPercent != nil || itemResp.Item.RemainingUpdatedAt != nil {
		t.Fatalf("expected both cleared, got pct=%v upd=%v", itemResp.Item.RemainingPercent, itemResp.Item.RemainingUpdatedAt)
	}
}

func TestScanResolveHydratesPartialStockMetadataAndForecast(t *testing.T) {
	h, token := setupTestAuthedHandler(t)
	cat := createTestCategoryForCatDefaults(t, h, token, "Dairy", nil, nil)
	fridge := createTestLocationForCatDefaults(t, h, token, "Fridge", nil, false)
	today := todayUTC()
	todayStr := today.Format(domain.DateLayout)
	tenDaysAgo := today.AddDate(0, 0, -10).Format(domain.DateLayout)

	// Tracked product with variant + barcode, 1 opened item (with forecast) and 1 unopened item.
	rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                "Whole Milk",
		"category_id":         cat.ID,
		"default_location_id": fridge.ID,
		"track_partial_stock": true,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create tracked product: %d %s", rec.Code, rec.Body.String())
	}
	var trackedProd struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &trackedProd)

	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", trackedProd.Product.ID), map[string]any{
		"name": "1 gal",
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create variant: %d %s", rec.Code, rec.Body.String())
	}
	var vResp struct {
		Variant struct {
			ID int64 `json:"id"`
		} `json:"variant"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &vResp)

	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/variants/%d/barcodes", vResp.Variant.ID), map[string]any{
		"barcode":          "012345678905",
		"default_quantity": 1,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create barcode: %d %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id":  trackedProd.Product.ID,
		"variant_id":  vResp.Variant.ID,
		"location_id": fridge.ID,
		"quantity":    2,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create tracked items: %d %s", rec.Code, rec.Body.String())
	}
	var trackedItems struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &trackedItems)
	openedID := trackedItems.Items[0].ID
	unopenedID := trackedItems.Items[1].ID

	// Backdate opened item so cold-start forecast yields 3 days left at 20%.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", openedID), map[string]any{
		"opened_on_date":       tenDaysAgo,
		"remaining_percent":    20,
		"remaining_updated_at": todayStr,
	}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch opened item: %d %s", rec.Code, rec.Body.String())
	}

	// Non-tracked product in the same location.
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                "Apples",
		"category_id":         cat.ID,
		"default_location_id": fridge.ID,
		"track_partial_stock": false,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create non-tracked product: %d %s", rec.Code, rec.Body.String())
	}
	var plainProd struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &plainProd)

	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id":  plainProd.Product.ID,
		"location_id": fridge.ID,
		"quantity":    1,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create plain item: %d %s", rec.Code, rec.Body.String())
	}
	var plainItems struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &plainItems)
	plainID := plainItems.Items[0].ID

	// Baseline forecast from GET /api/products/:id.
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", trackedProd.Product.ID), nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("get tracked product: %d %s", rec.Code, rec.Body.String())
	}
	var detail struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &detail)
	var wantForecast *domain.DepletionForecast
	for _, it := range detail.Items {
		if it.ID == openedID {
			wantForecast = it.DepletionForecast
		}
	}
	if wantForecast == nil || wantForecast.DaysUntilDepletion == nil || *wantForecast.DaysUntilDepletion != 3 {
		t.Fatalf("expected baseline forecast 3d, got %+v", wantForecast)
	}

	assertItemForecastMatches := func(label string, it Item) {
		t.Helper()
		switch it.ID {
		case openedID:
			if !it.TrackPartialStock {
				t.Fatalf("%s: opened item expected track_partial_stock=true", label)
			}
			if it.DepletionForecast == nil ||
				it.DepletionForecast.EstimatedRemainingPercent != wantForecast.EstimatedRemainingPercent ||
				it.DepletionForecast.DaysUntilDepletion == nil ||
				*it.DepletionForecast.DaysUntilDepletion != *wantForecast.DaysUntilDepletion {
				t.Fatalf("%s: opened item forecast %+v != want %+v", label, it.DepletionForecast, wantForecast)
			}
		case unopenedID:
			if !it.TrackPartialStock {
				t.Fatalf("%s: unopened tracked item expected track_partial_stock=true", label)
			}
			if it.DepletionForecast != nil {
				t.Fatalf("%s: unopened tracked item expected nil forecast, got %+v", label, it.DepletionForecast)
			}
		case plainID:
			if it.TrackPartialStock {
				t.Fatalf("%s: non-tracked item expected track_partial_stock=false", label)
			}
			if it.DepletionForecast != nil {
				t.Fatalf("%s: non-tracked item expected nil forecast, got %+v", label, it.DepletionForecast)
			}
		}
	}

	// 1. Item QR: tracked opened
	rec = doReq(t, h, http.MethodPost, "/api/scan/resolve", map[string]any{"input": fmt.Sprintf("/go/i/%d", openedID)}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("resolve tracked item: %d %s", rec.Code, rec.Body.String())
	}
	var itemScan struct {
		Kind string `json:"kind"`
		Item Item   `json:"item"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &itemScan)
	if itemScan.Kind != "item" {
		t.Fatalf("expected kind=item, got %s", itemScan.Kind)
	}
	assertItemForecastMatches("item/tracked", itemScan.Item)

	// 2. Item QR: non-tracked
	rec = doReq(t, h, http.MethodPost, "/api/scan/resolve", map[string]any{"input": fmt.Sprintf("/go/i/%d", plainID)}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("resolve plain item: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &itemScan)
	assertItemForecastMatches("item/plain", itemScan.Item)

	// 3. Product QR: tracked
	rec = doReq(t, h, http.MethodPost, "/api/scan/resolve", map[string]any{"input": fmt.Sprintf("/go/p/%d", trackedProd.Product.ID)}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("resolve product: %d %s", rec.Code, rec.Body.String())
	}
	var listScan struct {
		Kind  string `json:"kind"`
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &listScan)
	if listScan.Kind != "product" || len(listScan.Items) != 2 {
		t.Fatalf("expected kind=product with 2 items, got %s (%d)", listScan.Kind, len(listScan.Items))
	}
	for _, it := range listScan.Items {
		assertItemForecastMatches("product", it)
	}

	// 4. Retail barcode: tracked
	rec = doReq(t, h, http.MethodPost, "/api/scan/resolve", map[string]any{"input": "012345678905"}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("resolve barcode: %d %s", rec.Code, rec.Body.String())
	}
	listScan = struct {
		Kind  string `json:"kind"`
		Items []Item `json:"items"`
	}{}
	_ = json.Unmarshal(rec.Body.Bytes(), &listScan)
	if listScan.Kind != "barcode" || len(listScan.Items) != 2 {
		t.Fatalf("expected kind=barcode with 2 items, got %s (%d)", listScan.Kind, len(listScan.Items))
	}
	for _, it := range listScan.Items {
		assertItemForecastMatches("barcode", it)
	}

	// 5. Location QR: mixed tracked and non-tracked items
	rec = doReq(t, h, http.MethodPost, "/api/scan/resolve", map[string]any{"input": fmt.Sprintf("/go/l/%d", fridge.ID)}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("resolve location: %d %s", rec.Code, rec.Body.String())
	}
	listScan = struct {
		Kind  string `json:"kind"`
		Items []Item `json:"items"`
	}{}
	_ = json.Unmarshal(rec.Body.Bytes(), &listScan)
	if listScan.Kind != "location" || len(listScan.Items) != 3 {
		t.Fatalf("expected kind=location with 3 items, got %s (%d)", listScan.Kind, len(listScan.Items))
	}
	for _, it := range listScan.Items {
		assertItemForecastMatches("location", it)
	}
}
