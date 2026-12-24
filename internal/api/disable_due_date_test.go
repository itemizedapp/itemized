package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
)

func TestDisableDueDateProductCRUDAndSuppression(t *testing.T) {
	h, token := setupTestAuthedHandler(t)

	cat := createTestCategoryForCatDefaults(t, h, token, "Household", nil, nil)
	pantry := createTestLocationForCatDefaults(t, h, token, "Pantry", nil, false)
	freezer := createTestLocationForCatDefaults(t, h, token, "Freezer", nil, true)

	// 1. Omitting disable_due_date defaults to false.
	rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                       "Paper Towels",
		"category_id":                cat.ID,
		"default_location_id":        pantry.ID,
		"default_due_days":           14,
		"default_due_days_on_open":   5,
		"default_due_days_on_freeze": 90,
		"default_due_days_on_thaw":   3,
		"use_average_for_due_date":   false,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product: expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var prodResp struct {
		Product Product `json:"product"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &prodResp); err != nil {
		t.Fatalf("decode product: %v", err)
	}
	if prodResp.Product.DisableDueDate {
		t.Fatalf("expected omitted disable_due_date to default false")
	}
	pid := prodResp.Product.ID

	// Add an item with an overdue due_on_date (legacy state before disabling)
	// and a second item in freezer with a later date to check FIFO ordering.
	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id":  pid,
		"location_id": freezer.ID,
		"due_on_date": "2099-12-31",
		"quantity":    1,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create first item: %d %s", rec.Code, rec.Body.String())
	}
	var itemResp1 struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &itemResp1)
	firstItemID := itemResp1.Items[0].ID

	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id":  pid,
		"location_id": pantry.ID,
		"due_on_date": "2020-01-01",
		"quantity":    1,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create second item: %d %s", rec.Code, rec.Body.String())
	}
	var itemResp2 struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &itemResp2)
	secondItemID := itemResp2.Items[0].ID

	// Sanity check while enabled: second item (overdue) is next due.
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", pid), nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("get product: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	if !prodResp.Product.Overdue || prodResp.Product.NextDueOnDate == nil || *prodResp.Product.NextDueOnDate != "2020-01-01" {
		t.Fatalf("expected overdue next_due_on_date=2020-01-01 while enabled, got %+v", prodResp.Product)
	}

	// 2. Disable due dates non-destructively (keeps default_due_days* intact).
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/products/%d", pid), map[string]any{
		"name":                       "Paper Towels",
		"category_id":                cat.ID,
		"default_location_id":        pantry.ID,
		"default_due_days":           14,
		"default_due_days_on_open":   5,
		"default_due_days_on_freeze": 90,
		"default_due_days_on_thaw":   3,
		"use_average_for_due_date":   false,
		"disable_due_date":           true,
	}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("disable due date: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	p := prodResp.Product
	if !p.DisableDueDate {
		t.Fatalf("expected disable_due_date=true")
	}
	if p.DefaultDueDays == nil || *p.DefaultDueDays != 14 ||
		p.DefaultDueDaysOnOpen == nil || *p.DefaultDueDaysOnOpen != 5 ||
		p.DefaultDueDaysOnFreeze == nil || *p.DefaultDueDaysOnFreeze != 90 ||
		p.DefaultDueDaysOnThaw == nil || *p.DefaultDueDaysOnThaw != 3 {
		t.Fatalf("expected stored due-date defaults preserved non-destructively, got %+v", p)
	}
	if p.NextDueOnDate != nil || p.Overdue || p.DueSoon || p.CalculatedDueDays != nil {
		t.Fatalf("expected due status suppressed, got next_due=%v overdue=%v due_soon=%v calc=%v",
			p.NextDueOnDate, p.Overdue, p.DueSoon, p.CalculatedDueDays)
	}
	// FIFO next_location_name should be Freezer (first item inserted) rather than Pantry (overdue).
	if p.NextLocationName != "Freezer" {
		t.Fatalf("expected FIFO next_location_name=Freezer, got %q", p.NextLocationName)
	}

	// Catalog overdue & due_soon filters must exclude the disabled product.
	for _, status := range []string{"overdue", "due_soon"} {
		rec = doReq(t, h, http.MethodGet, "/api/products?status="+status, nil, token)
		if rec.Code != http.StatusOK {
			t.Fatalf("list products %s: %d %s", status, rec.Code, rec.Body.String())
		}
		var listResp struct {
			Products []Product `json:"products"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &listResp)
		for _, lp := range listResp.Products {
			if lp.ID == pid {
				t.Fatalf("expected disabled product excluded from status=%s", status)
			}
		}
	}

	// Resolve and Summary must also suppress next_due_on_date and report FIFO next item.
	rec = doReq(t, h, http.MethodGet, "/api/resolve?q=Paper%20Towels", nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("resolve: %d %s", rec.Code, rec.Body.String())
	}
	var resolveResp ResolveResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &resolveResp)
	if len(resolveResp.Candidates) != 1 || resolveResp.Candidates[0].NextDueOnDate != nil {
		t.Fatalf("expected resolve candidate with nil next_due_on_date, got %+v", resolveResp.Candidates)
	}
	if resolveResp.Candidates[0].NextItemID == nil || *resolveResp.Candidates[0].NextItemID != firstItemID {
		t.Fatalf("expected resolve FIFO next_item_id=%d, got %+v", firstItemID, resolveResp.Candidates[0].NextItemID)
	}

	// GET /api/items emits due_on_date: null for disabled product and excludes from due_after/due_before.
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/items?product_id=%d", pid), nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("list items: %d %s", rec.Code, rec.Body.String())
	}
	var itemsList struct {
		Items []integrationItem `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &itemsList)
	if len(itemsList.Items) != 2 {
		t.Fatalf("expected 2 items, got %d", len(itemsList.Items))
	}
	for _, it := range itemsList.Items {
		if it.DueOnDate != nil {
			t.Fatalf("expected integration item due_on_date=nil for disabled product, got %v", *it.DueOnDate)
		}
	}
	for _, qs := range []string{"due_after=2019-01-01", "due_before=2030-01-01", "due_after=2019-01-01&due_before=2030-01-01"} {
		rec = doReq(t, h, http.MethodGet, "/api/items?"+qs, nil, token)
		if rec.Code != http.StatusOK {
			t.Fatalf("list items %s: %d %s", qs, rec.Code, rec.Body.String())
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &itemsList)
		for _, it := range itemsList.Items {
			if it.ProductID == pid {
				t.Fatalf("expected disabled product excluded for %s", qs)
			}
		}
	}

	// Open and Transfer must NOT modify due_on_date on disabled product.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/open", secondItemID), nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("open item: %d %s", rec.Code, rec.Body.String())
	}
	var openResp struct {
		Item Item `json:"item"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &openResp)
	if openResp.Item.DueOnDate == nil || *openResp.Item.DueOnDate != "2020-01-01" {
		t.Fatalf("expected open to preserve legacy due_on_date unchanged, got %v", openResp.Item.DueOnDate)
	}

	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/transfer", secondItemID), map[string]any{
		"location_id": freezer.ID,
	}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("transfer item: %d %s", rec.Code, rec.Body.String())
	}
	var transferResp struct {
		Item Item `json:"item"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &transferResp)
	if transferResp.Item.DueOnDate == nil || *transferResp.Item.DueOnDate != "2020-01-01" {
		t.Fatalf("expected transfer to preserve legacy due_on_date unchanged, got %v", transferResp.Item.DueOnDate)
	}

	// Bulk update moving location without explicit due_on_date must NOT apply freeze/thaw rules.
	rec = doReq(t, h, http.MethodPost, "/api/items/bulk", map[string]any{
		"action":   "update",
		"item_ids": []int64{secondItemID},
		"fields": map[string]any{
			"location_id": pantry.ID,
		},
	}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("bulk update: %d %s", rec.Code, rec.Body.String())
	}

	// Workflow purchase without explicit due_on_date must leave due_on_date NULL.
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"product_id":  pid,
		"location_id": pantry.ID,
		"quantity":    1,
	}, token)
	if rec.Code != http.StatusCreated && rec.Code != http.StatusOK {
		t.Fatalf("purchase workflow: %d %s", rec.Code, rec.Body.String())
	}
	var purchResp struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &purchResp)
	if len(purchResp.Items) != 1 || purchResp.Items[0].DueOnDate != nil {
		t.Fatalf("expected purchased item with nil due_on_date, got %+v", purchResp.Items)
	}

	// Re-enabling restores overdue status from preserved legacy due_on_date.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/products/%d", pid), map[string]any{
		"name":                       "Paper Towels",
		"category_id":                cat.ID,
		"default_location_id":        pantry.ID,
		"default_due_days":           14,
		"default_due_days_on_open":   5,
		"default_due_days_on_freeze": 90,
		"default_due_days_on_thaw":   3,
		"use_average_for_due_date":   false,
		"disable_due_date":           false,
	}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("re-enable due date: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	if prodResp.Product.DisableDueDate || !prodResp.Product.Overdue || prodResp.Product.NextDueOnDate == nil || *prodResp.Product.NextDueOnDate != "2020-01-01" {
		t.Fatalf("expected re-enabled product to restore overdue 2020-01-01, got %+v", prodResp.Product)
	}
}

func TestDisableDueDateShoppingAndLabels(t *testing.T) {
	srv, h, token, _ := setupShoppingTestEnv(t)

	cat := createTestCategoryForCatDefaults(t, h, token, "Supplies", nil, nil)
	pantry := createTestLocationForCatDefaults(t, h, token, "Pantry", nil, false)
	freezer := createTestLocationForCatDefaults(t, h, token, "Freezer", nil, true)

	// Create disabled product inline via shopping cart new_product.
	rec := doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"quantity":         1,
		"going_to_freezer": true,
		"new_product": map[string]any{
			"name":                       "Trash Bags",
			"category_id":                cat.ID,
			"default_location_id":        pantry.ID,
			"default_due_days":           30,
			"default_due_days_on_freeze": 365,
			"disable_due_date":           true,
		},
	}, token)
	if rec.Code != http.StatusOK && rec.Code != http.StatusCreated {
		t.Fatalf("add cart new_product: %d %s", rec.Code, rec.Body.String())
	}
	var cartResp struct {
		Shopping ShoppingState `json:"shopping"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &cartResp)
	if len(cartResp.Shopping.CartItems) != 1 {
		t.Fatalf("expected 1 cart item, got %d", len(cartResp.Shopping.CartItems))
	}
	ci := cartResp.Shopping.CartItems[0]
	if !ci.DisableDueDate || ci.EffectiveDueOnDate != nil || ci.CalculatedDueDays != nil {
		t.Fatalf("expected disabled cart item with nil effective due date, got %+v", ci)
	}

	// Commit cart -> item due_on_date must be NULL even though going_to_freezer=true.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart/commit", map[string]any{}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("commit cart: %d %s", rec.Code, rec.Body.String())
	}
	var itemsResp struct {
		Items []Item `json:"items"`
	}
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", ci.ProductID), nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("get committed product: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &itemsResp)
	if len(itemsResp.Items) != 1 || itemsResp.Items[0].DueOnDate != nil {
		t.Fatalf("expected committed item with nil due_on_date, got %+v", itemsResp.Items)
	}
	itemID := itemsResp.Items[0].ID

	// Put away to freezer must NOT compute a due date.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/put-away/transfer", map[string]any{
		"item_ids":    []int64{itemID},
		"location_id": freezer.ID,
	}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("put away transfer: %d %s", rec.Code, rec.Body.String())
	}
	it, err := srv.getItemByID(t.Context(), itemID)
	if err != nil {
		t.Fatalf("getItemByID: %v", err)
	}
	if it.DueOnDate != nil {
		t.Fatalf("expected put-away item to stay nil due_on_date, got %v", *it.DueOnDate)
	}

	// Legacy stored due_on_date must still be omitted from printed item label payloads.
	legacyDue := "2026-12-31"
	it.DueOnDate = &legacyDue
	payload := srv.itemLabelPayload(t.Context(), nil, *it)
	if payload.DueOnDate != "" {
		t.Fatalf("expected itemLabelPayload to omit due_on_date for disabled product, got %q", payload.DueOnDate)
	}
}
