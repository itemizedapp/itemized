package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"path/filepath"
	"testing"

	"itemized/internal/db"
)

func TestConsumeNextProductItemFEFOAndEdgeCases(t *testing.T) {
	h, token := setupTestAuthedHandler(t)

	// Create category, location, and product.
	rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Dairy"}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create category: %d %s", rec.Code, rec.Body.String())
	}
	var catResp struct {
		Category Category `json:"category"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Fridge", "is_freezer": false}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create location: %d %s", rec.Code, rec.Body.String())
	}
	var locResp struct {
		Location Location `json:"location"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)

	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                     "Milk, Whole",
		"category_id":              catResp.Category.ID,
		"default_location_id":      locResp.Location.ID,
		"use_average_for_due_date": false,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product: %d %s", rec.Code, rec.Body.String())
	}
	var prodResp struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	pid := prodResp.Product.ID

	// 404 for missing product.
	rec = doReq(t, h, http.MethodPost, "/api/products/99999/consume-next", nil, token)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("missing product expected 404, got %d", rec.Code)
	}

	// 409 when product has no unconsumed items.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/consume-next", pid), nil, token)
	if rec.Code != http.StatusConflict {
		t.Fatalf("empty stock expected 409, got %d: %s", rec.Code, rec.Body.String())
	}

	// Add 4 items: unset due date #1, later due date, soonest due date, unset due date #2.
	createItem := func(due *string) int64 {
		t.Helper()
		body := map[string]any{"product_id": pid, "location_id": locResp.Location.ID, "quantity": 1}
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

	dLate := "2026-12-20"
	dSoon := "2026-12-05"
	idUnset1 := createItem(nil)
	idLate := createItem(&dLate)
	idSoon := createItem(&dSoon)
	idUnset2 := createItem(nil)

	consumeNext := func() (Item, Item) {
		t.Helper()
		r := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/consume-next", pid), nil, token)
		if r.Code != http.StatusOK {
			t.Fatalf("consume-next expected 200, got %d: %s", r.Code, r.Body.String())
		}
		var resp struct {
			Item     Item `json:"item"`
			Previous Item `json:"previous"`
		}
		if err := json.Unmarshal(r.Body.Bytes(), &resp); err != nil {
			t.Fatalf("decode consume-next: %v", err)
		}
		return resp.Item, resp.Previous
	}

	// 1st consume -> soonest due date (idSoon).
	it, prev := consumeNext()
	if it.ID != idSoon || it.ConsumedOnDate == nil || prev.ConsumedOnDate != nil {
		t.Fatalf("1st consume expected id=%d consumed, got item=%+v prev=%+v", idSoon, it, prev)
	}
	// 2nd consume -> later due date (idLate).
	it, _ = consumeNext()
	if it.ID != idLate {
		t.Fatalf("2nd consume expected id=%d, got %d", idLate, it.ID)
	}
	// 3rd consume -> earliest-entered unset due date (idUnset1).
	it, _ = consumeNext()
	if it.ID != idUnset1 {
		t.Fatalf("3rd consume expected id=%d, got %d", idUnset1, it.ID)
	}
	// 4th consume -> second unset due date (idUnset2).
	it, _ = consumeNext()
	if it.ID != idUnset2 {
		t.Fatalf("4th consume expected id=%d, got %d", idUnset2, it.ID)
	}
	// 5th consume -> 409 Conflict.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/consume-next", pid), nil, token)
	if rec.Code != http.StatusConflict {
		t.Fatalf("5th consume expected 409, got %d", rec.Code)
	}
}

func TestConsumeReasonDispositionsAndProductHistory(t *testing.T) {
	h, token := setupTestAuthedHandler(t)

	rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Dairy"}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create category: %d %s", rec.Code, rec.Body.String())
	}
	var catResp struct {
		Category Category `json:"category"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Fridge"}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create location: %d %s", rec.Code, rec.Body.String())
	}
	var locResp struct {
		Location Location `json:"location"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Milk", "category_id": catResp.Category.ID, "default_location_id": locResp.Location.ID,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product: %d %s", rec.Code, rec.Body.String())
	}
	var prodResp struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	pid := prodResp.Product.ID

	createItems := func(qty int) []int64 {
		t.Helper()
		r := doReq(t, h, http.MethodPost, "/api/items", map[string]any{
			"product_id": pid, "location_id": locResp.Location.ID, "quantity": qty,
		}, token)
		if r.Code != http.StatusCreated {
			t.Fatalf("create items: %d %s", r.Code, r.Body.String())
		}
		var resp struct {
			Items []Item `json:"items"`
		}
		_ = json.Unmarshal(r.Body.Bytes(), &resp)
		ids := make([]int64, len(resp.Items))
		for i, it := range resp.Items {
			ids[i] = it.ID
		}
		return ids
	}

	ids := createItems(3)
	idUsed, idSpoiled, idBulk := ids[0], ids[1], ids[2]

	// Default consumption records "used".
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/consume", idUsed), nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("default consume: %d %s", rec.Code, rec.Body.String())
	}
	var consumeResp struct {
		Item Item `json:"item"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &consumeResp)
	if consumeResp.Item.ConsumedReason == nil || *consumeResp.Item.ConsumedReason != "used" {
		t.Fatalf("default consume reason = %v, want used", consumeResp.Item.ConsumedReason)
	}

	// Standard consume accepts "spoiled".
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/consume", idSpoiled), map[string]any{"reason": "spoiled"}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("spoiled consume: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &consumeResp)
	if consumeResp.Item.ConsumedReason == nil || *consumeResp.Item.ConsumedReason != "spoiled" {
		t.Fatalf("spoiled consume reason = %v, want spoiled", consumeResp.Item.ConsumedReason)
	}

	// Unsupported reasons (including "missing") are rejected without mutating state.
	for _, bad := range []string{"missing", "donated"} {
		rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/consume", idBulk), map[string]any{"reason": bad}, token)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("consume reason %q expected 422, got %d %s", bad, rec.Code, rec.Body.String())
		}
	}

	// Bulk consume accepts "spoiled".
	rec = doReq(t, h, http.MethodPost, "/api/items/bulk", map[string]any{
		"action": "consume", "item_ids": []int64{idBulk}, "reason": "spoiled",
	}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("bulk consume: %d %s", rec.Code, rec.Body.String())
	}

	// Product detail exposes the bounded, most-recent-first consumed history.
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", pid), nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("product detail: %d %s", rec.Code, rec.Body.String())
	}
	var detail struct {
		RecentConsumed []Item `json:"recent_consumed"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &detail)
	if len(detail.RecentConsumed) != 3 {
		t.Fatalf("recent_consumed length = %d, want 3", len(detail.RecentConsumed))
	}
	if detail.RecentConsumed[0].ID != idBulk || detail.RecentConsumed[1].ID != idSpoiled || detail.RecentConsumed[2].ID != idUsed {
		t.Fatalf("recent_consumed order = %d,%d,%d, want %d,%d,%d",
			detail.RecentConsumed[0].ID, detail.RecentConsumed[1].ID, detail.RecentConsumed[2].ID,
			idBulk, idSpoiled, idUsed)
	}
	if detail.RecentConsumed[0].ConsumedReason == nil || *detail.RecentConsumed[0].ConsumedReason != "spoiled" {
		t.Fatalf("recent_consumed[0] reason = %v, want spoiled", detail.RecentConsumed[0].ConsumedReason)
	}

	// Restoring clears both the consumed date and disposition.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", idSpoiled), map[string]any{"consumed_on_date": nil}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("restore item: %d %s", rec.Code, rec.Body.String())
	}
	var patchResp struct {
		Item Item `json:"item"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &patchResp)
	if patchResp.Item.ConsumedOnDate != nil || patchResp.Item.ConsumedReason != nil {
		t.Fatalf("restored item dates = %v/%v, want null/null", patchResp.Item.ConsumedOnDate, patchResp.Item.ConsumedReason)
	}

	// PATCH accepts explicit dispositions, including "missing".
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", idBulk), map[string]any{"consumed_reason": "missing"}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch reason: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &patchResp)
	if patchResp.Item.ConsumedReason == nil || *patchResp.Item.ConsumedReason != "missing" {
		t.Fatalf("patched reason = %v, want missing", patchResp.Item.ConsumedReason)
	}
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", idBulk), map[string]any{"consumed_reason": "donated"}, token)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("patch invalid reason expected 422, got %d %s", rec.Code, rec.Body.String())
	}
}

func TestRecentConsumedHistoryIsBoundedToTwenty(t *testing.T) {
	h, token := setupTestAuthedHandler(t)

	rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry"}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create category: %d %s", rec.Code, rec.Body.String())
	}
	var catResp struct {
		Category Category `json:"category"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Shelf"}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create location: %d %s", rec.Code, rec.Body.String())
	}
	var locResp struct {
		Location Location `json:"location"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Beans", "category_id": catResp.Category.ID, "default_location_id": locResp.Location.ID,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product: %d %s", rec.Code, rec.Body.String())
	}
	var prodResp struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	pid := prodResp.Product.ID

	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": pid, "location_id": locResp.Location.ID, "quantity": 25,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create items: %d %s", rec.Code, rec.Body.String())
	}
	var created struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &created)
	ids := make([]int64, len(created.Items))
	var maxID int64
	for i, it := range created.Items {
		ids[i] = it.ID
		if it.ID > maxID {
			maxID = it.ID
		}
	}
	rec = doReq(t, h, http.MethodPost, "/api/items/bulk", map[string]any{
		"action": "consume", "item_ids": ids,
	}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("bulk consume: %d %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", pid), nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("product detail: %d %s", rec.Code, rec.Body.String())
	}
	var detail struct {
		RecentConsumed []Item `json:"recent_consumed"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &detail)
	if len(detail.RecentConsumed) != 20 {
		t.Fatalf("recent_consumed length = %d, want 20", len(detail.RecentConsumed))
	}
	if detail.RecentConsumed[0].ID != maxID {
		t.Fatalf("recent_consumed[0] id = %d, want highest id %d", detail.RecentConsumed[0].ID, maxID)
	}
}

func TestAccountQuickActionsPreferenceAPI(t *testing.T) {
	h, token := setupTestAuthedHandler(t)

	// GET /api/auth/me defaults to quick_actions_enabled: true.
	rec := doReq(t, h, http.MethodGet, "/api/auth/me", nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/auth/me expected 200, got %d", rec.Code)
	}
	var meResp struct {
		User struct {
			QuickActionsEnabled bool `json:"quick_actions_enabled"`
		} `json:"user"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &meResp)
	if !meResp.User.QuickActionsEnabled {
		t.Fatalf("expected default quick_actions_enabled=true")
	}

	// PATCH /api/auth/account toggles quick_actions_enabled to false independently.
	rec = doReq(t, h, http.MethodPatch, "/api/auth/account", map[string]any{
		"quick_actions_enabled": false,
	}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH /api/auth/account expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &meResp)
	if meResp.User.QuickActionsEnabled {
		t.Fatalf("expected quick_actions_enabled=false after PATCH")
	}

	// GET /api/auth/status reflects the persisted false value.
	rec = doReq(t, h, http.MethodGet, "/api/auth/status", nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/auth/status expected 200, got %d", rec.Code)
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &meResp)
	if meResp.User.QuickActionsEnabled {
		t.Fatalf("expected /api/auth/status quick_actions_enabled=false")
	}
}

func TestConsumeAllProductItems(t *testing.T) {
	h, token := setupTestAuthedHandler(t)

	// Unauthenticated request -> 401.
	rec := doReq(t, h, http.MethodPost, "/api/products/1/consume-all", nil, "")
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated expected 401, got %d", rec.Code)
	}

	// Invalid product ID -> 400.
	rec = doReq(t, h, http.MethodPost, "/api/products/abc/consume-all", nil, token)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid product id expected 400, got %d", rec.Code)
	}

	// Missing product -> 404.
	rec = doReq(t, h, http.MethodPost, "/api/products/99999/consume-all", nil, token)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("missing product expected 404, got %d", rec.Code)
	}

	// Create category, location, and product.
	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry"}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create category: %d %s", rec.Code, rec.Body.String())
	}
	var catResp struct {
		Category Category `json:"category"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Shelf"}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create location: %d %s", rec.Code, rec.Body.String())
	}
	var locResp struct {
		Location Location `json:"location"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)

	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                     "Pasta",
		"category_id":              catResp.Category.ID,
		"default_location_id":      locResp.Location.ID,
		"use_average_for_due_date": false,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product: %d %s", rec.Code, rec.Body.String())
	}
	var prodResp struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	pid := prodResp.Product.ID

	// Empty stock -> 409.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/consume-all", pid), nil, token)
	if rec.Code != http.StatusConflict {
		t.Fatalf("empty stock expected 409, got %d: %s", rec.Code, rec.Body.String())
	}

	createItem := func(due *string) int64 {
		t.Helper()
		body := map[string]any{"product_id": pid, "location_id": locResp.Location.ID, "quantity": 1}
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

	// Create 1 previously consumed item (spoiled, historical date) and 3 unconsumed items.
	dSoon := "2026-12-05"
	dLate := "2026-12-20"
	idOldConsumed := createItem(nil)
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", idOldConsumed), map[string]any{
		"consumed_on_date": "2026-12-01",
		"consumed_reason":  "spoiled",
	}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("mark historical consumed: %d %s", rec.Code, rec.Body.String())
	}
	idUnset := createItem(nil)
	idLate := createItem(&dLate)
	idSoon := createItem(&dSoon)

	// Unsupported reasons -> 422 without modifying state.
	for _, bad := range []string{"missing", "donated"} {
		rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/consume-all", pid), map[string]any{"reason": bad}, token)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("consume-all reason %q expected 422, got %d %s", bad, rec.Code, rec.Body.String())
		}
	}

	// Consume all unconsumed items with default reason ("used").
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/consume-all", pid), nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("consume-all expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var allResp struct {
		Items         []Item `json:"items"`
		ConsumedCount int    `json:"consumed_count"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &allResp); err != nil {
		t.Fatalf("decode consume-all: %v", err)
	}
	if allResp.ConsumedCount != 3 || len(allResp.Items) != 3 {
		t.Fatalf("expected 3 consumed items, got count=%d len=%d", allResp.ConsumedCount, len(allResp.Items))
	}
	if allResp.Items[0].ID != idSoon || allResp.Items[1].ID != idLate || allResp.Items[2].ID != idUnset {
		t.Fatalf("expected FEFO order [%d, %d, %d], got [%d, %d, %d]",
			idSoon, idLate, idUnset,
			allResp.Items[0].ID, allResp.Items[1].ID, allResp.Items[2].ID)
	}
	for _, it := range allResp.Items {
		if it.ConsumedOnDate == nil {
			t.Fatalf("expected item %d to have consumed_on_date set", it.ID)
		}
		if it.ConsumedReason == nil || *it.ConsumedReason != "used" {
			t.Fatalf("expected item %d consumed_reason=used, got %v", it.ID, it.ConsumedReason)
		}
	}

	// Previously consumed item must retain its original date and "spoiled" reason.
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d?include_consumed=true", pid), nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("get product detail: %d %s", rec.Code, rec.Body.String())
	}
	var detail struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &detail)
	foundOld := false
	for _, it := range detail.Items {
		if it.ID == idOldConsumed {
			foundOld = true
			if it.ConsumedOnDate == nil || *it.ConsumedOnDate != "2026-12-01" {
				t.Fatalf("historical consumed date altered: %v", it.ConsumedOnDate)
			}
			if it.ConsumedReason == nil || *it.ConsumedReason != "spoiled" {
				t.Fatalf("historical consumed reason altered: %v", it.ConsumedReason)
			}
		}
	}
	if !foundOld {
		t.Fatalf("historical consumed item %d not found", idOldConsumed)
	}

	// Calling consume-all again when none left -> 409.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/consume-all", pid), nil, token)
	if rec.Code != http.StatusConflict {
		t.Fatalf("second consume-all expected 409, got %d", rec.Code)
	}

	// Add 2 more items and test optional reason: "spoiled".
	idS1 := createItem(nil)
	idS2 := createItem(nil)
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/consume-all", pid), map[string]any{"reason": "spoiled"}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("consume-all spoiled expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &allResp)
	if allResp.ConsumedCount != 2 || len(allResp.Items) != 2 {
		t.Fatalf("expected 2 spoiled items, got count=%d len=%d", allResp.ConsumedCount, len(allResp.Items))
	}
	if allResp.Items[0].ID != idS1 || allResp.Items[1].ID != idS2 {
		t.Fatalf("unexpected spoiled item IDs: %+v", allResp.Items)
	}
	for _, it := range allResp.Items {
		if it.ConsumedReason == nil || *it.ConsumedReason != "spoiled" {
			t.Fatalf("expected item %d consumed_reason=spoiled, got %v", it.ID, it.ConsumedReason)
		}
	}
}

func setupConsumeAllFixture(t *testing.T, dbPath string) (*Server, http.Handler, string, int64, int64, int64, int64) {
	t.Helper()
	conn, err := db.Open(dbPath)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	srv := NewServer(conn, nil)
	h := srv.Handler()

	rec := doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email": "admin@home.local", "password": "password123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup expected 201, got %d: %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("login expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var loginResp struct {
		Token string `json:"token"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &loginResp); err != nil {
		t.Fatalf("decode login: %v", err)
	}
	token := loginResp.Token

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry"}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create category: %d %s", rec.Code, rec.Body.String())
	}
	var catResp struct {
		Category Category `json:"category"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Kitchen"}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create parent location: %d %s", rec.Code, rec.Body.String())
	}
	var parentLocResp struct {
		Location Location `json:"location"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &parentLocResp)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{
		"name":      "Shelf",
		"parent_id": parentLocResp.Location.ID,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create child location: %d %s", rec.Code, rec.Body.String())
	}
	var childLocResp struct {
		Location Location `json:"location"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &childLocResp)

	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                     "Pasta",
		"category_id":              catResp.Category.ID,
		"default_location_id":      childLocResp.Location.ID,
		"use_average_for_due_date": false,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product: %d %s", rec.Code, rec.Body.String())
	}
	var prodResp struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	pid := prodResp.Product.ID

	createItem := func(due *string) int64 {
		t.Helper()
		body := map[string]any{
			"product_id":  pid,
			"location_id": childLocResp.Location.ID,
			"quantity":    1,
		}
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

	dSoon := "2026-12-05"
	dLate := "2026-12-20"
	idUnset := createItem(nil)
	idLate := createItem(&dLate)
	idSoon := createItem(&dSoon)

	return srv, h, token, pid, idSoon, idLate, idUnset
}

func TestConsumeAllAfterCommitDBFailureReturnsUndoSet(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "consume_all.db")
	srv, h, token, pid, idSoon, idLate, idUnset := setupConsumeAllFixture(t, dbPath)

	srv.afterConsumeAllCommitHook = func() {
		_ = srv.DB.Close()
	}

	rec := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/consume-all", pid), nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("consume-all expected 200 even after post-commit db close, got %d: %s", rec.Code, rec.Body.String())
	}

	var resp struct {
		Items         []Item `json:"items"`
		ConsumedCount int    `json:"consumed_count"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode consume-all: %v", err)
	}
	if resp.ConsumedCount != 3 || len(resp.Items) != 3 {
		t.Fatalf("expected 3 consumed items, got count=%d len=%d", resp.ConsumedCount, len(resp.Items))
	}
	if resp.Items[0].ID != idSoon || resp.Items[1].ID != idLate || resp.Items[2].ID != idUnset {
		t.Fatalf("expected FEFO order [%d, %d, %d], got [%d, %d, %d]",
			idSoon, idLate, idUnset, resp.Items[0].ID, resp.Items[1].ID, resp.Items[2].ID)
	}
	for _, it := range resp.Items {
		if it.ProductName != "Pasta" {
			t.Fatalf("expected product_name Pasta, got %q", it.ProductName)
		}
		if it.LocationName != "Kitchen > Shelf" {
			t.Fatalf("expected location_name Kitchen > Shelf, got %q", it.LocationName)
		}
		if it.ConsumedOnDate == nil || *it.ConsumedOnDate == "" {
			t.Fatalf("expected item %d consumed_on_date to be set", it.ID)
		}
		if it.ConsumedReason == nil || *it.ConsumedReason != "used" {
			t.Fatalf("expected item %d consumed_reason=used, got %v", it.ID, it.ConsumedReason)
		}
		if it.UpdatedAt == "" {
			t.Fatalf("expected item %d updated_at to be set", it.ID)
		}
	}

	reopened, err := db.Open(dbPath)
	if err != nil {
		t.Fatalf("reopen db: %v", err)
	}
	defer reopened.Close()

	var persisted int
	if err := reopened.QueryRow(`SELECT COUNT(*) FROM items WHERE product_id = ? AND consumed_on_date IS NOT NULL AND consumed_reason = 'used'`, pid).Scan(&persisted); err != nil {
		t.Fatalf("query persisted items: %v", err)
	}
	if persisted != 3 {
		t.Fatalf("expected 3 persisted consumed items, got %d", persisted)
	}
}

func TestConsumeAllConcurrentInterleavePreservesSnapshotAndCount(t *testing.T) {
	srv, h, token, pid, idSoon, idLate, idUnset := setupConsumeAllFixture(t, ":memory:")

	var hookErr error
	srv.afterConsumeAllCommitHook = func() {
		if _, err := srv.DB.Exec(`DELETE FROM items WHERE id = ?`, idLate); err != nil {
			hookErr = fmt.Errorf("delete interleaved item: %w", err)
			return
		}
		if _, err := srv.DB.Exec(`UPDATE items SET consumed_reason = 'spoiled' WHERE id = ?`, idSoon); err != nil {
			hookErr = fmt.Errorf("update interleaved item: %w", err)
		}
	}

	rec := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/consume-all", pid), nil, token)
	if hookErr != nil {
		t.Fatalf("post-commit hook failed: %v", hookErr)
	}
	if rec.Code != http.StatusOK {
		t.Fatalf("consume-all expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	var resp struct {
		Items         []Item `json:"items"`
		ConsumedCount int    `json:"consumed_count"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode consume-all: %v", err)
	}
	if resp.ConsumedCount != 3 || len(resp.Items) != 3 {
		t.Fatalf("expected consumed_count=3 and len=3 from tx snapshot, got count=%d len=%d", resp.ConsumedCount, len(resp.Items))
	}
	if resp.Items[0].ID != idSoon || resp.Items[1].ID != idLate || resp.Items[2].ID != idUnset {
		t.Fatalf("expected FEFO order [%d, %d, %d], got [%d, %d, %d]",
			idSoon, idLate, idUnset, resp.Items[0].ID, resp.Items[1].ID, resp.Items[2].ID)
	}
	for _, it := range resp.Items {
		if it.ConsumedReason == nil || *it.ConsumedReason != "used" {
			t.Fatalf("expected item %d snapshot consumed_reason=used, got %v", it.ID, it.ConsumedReason)
		}
	}
}

func TestConsumeAllPreCommitFailureRollsBack(t *testing.T) {
	srv, h, token, pid, idSoon, idLate, idUnset := setupConsumeAllFixture(t, ":memory:")

	if _, err := srv.DB.Exec(`
		CREATE TRIGGER test_abort_item_update BEFORE UPDATE ON items
		BEGIN
			SELECT RAISE(ABORT, 'injected update failure');
		END;
	`); err != nil {
		t.Fatalf("create trigger: %v", err)
	}

	rec := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/consume-all", pid), nil, token)
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500 on injected update failure, got %d: %s", rec.Code, rec.Body.String())
	}

	var inStock int
	if err := srv.DB.QueryRow(`SELECT COUNT(*) FROM items WHERE product_id = ? AND consumed_on_date IS NULL`, pid).Scan(&inStock); err != nil {
		t.Fatalf("count unconsumed items: %v", err)
	}
	if inStock != 3 {
		t.Fatalf("expected 3 unconsumed items after rollback, got %d", inStock)
	}

	if _, err := srv.DB.Exec(`DROP TRIGGER test_abort_item_update`); err != nil {
		t.Fatalf("drop trigger: %v", err)
	}

	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/consume-all", pid), nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("retry consume-all expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Items         []Item `json:"items"`
		ConsumedCount int    `json:"consumed_count"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode retry response: %v", err)
	}
	if resp.ConsumedCount != 3 || len(resp.Items) != 3 {
		t.Fatalf("expected 3 consumed items on retry, got count=%d len=%d", resp.ConsumedCount, len(resp.Items))
	}
	if resp.Items[0].ID != idSoon || resp.Items[1].ID != idLate || resp.Items[2].ID != idUnset {
		t.Fatalf("expected FEFO order [%d, %d, %d], got [%d, %d, %d]",
			idSoon, idLate, idUnset, resp.Items[0].ID, resp.Items[1].ID, resp.Items[2].ID)
	}
}
