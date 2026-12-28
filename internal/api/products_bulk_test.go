package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"itemized/internal/db"
)

func setupBulkProductsTest(t *testing.T) (*Server, http.Handler, string) {
	t.Helper()
	conn, err := db.Open(":memory:")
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
		t.Fatalf("setup failed: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	return srv, h, loginResp.Token
}

func TestBulkProductsAtomicPartialUpdateAndDedupe(t *testing.T) {
	_, h, tok := setupBulkProductsTest(t)

	cat1 := createTestCategory(t, h, tok, "Pantry")
	cat2 := createTestCategory(t, h, tok, "Dairy")
	loc1 := createTestLocation(t, h, tok, "Shelf", false)
	loc2 := createTestLocation(t, h, tok, "Fridge", false)

	p1 := createBulkTestProduct(t, h, tok, map[string]any{
		"name":                    "Oats",
		"category_id":             cat1,
		"default_location_id":     loc1,
		"default_due_days":        30,
		"use_average_for_due_date": false,
		"label_print_mode":        "per_item",
		"minimum_value":           2,
	})
	p2 := createBulkTestProduct(t, h, tok, map[string]any{
		"name":                     "Milk",
		"category_id":              cat1,
		"default_location_id":      loc2,
		"default_due_days":         7,
		"use_average_for_due_date": false,
		"label_print_mode":         "none",
		"minimum_value":            1,
	})

	rec := doReq(t, h, http.MethodPost, "/api/products/bulk", map[string]any{
		"action":      "update",
		"product_ids": []int64{p1, p2, p1, 999999},
		"fields": map[string]any{
			"category_id":      cat2,
			"label_print_mode": "single",
		},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d %s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Processed int `json:"processed"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if resp.Processed != 2 {
		t.Fatalf("expected processed=2, got %d", resp.Processed)
	}

	got1 := getTestProduct(t, h, tok, p1)
	if got1.CategoryID != cat2 || got1.LabelPrintMode != "single" {
		t.Fatalf("p1 updated fields mismatch: %+v", got1)
	}
	if got1.DefaultLocationID != loc1 || got1.DefaultDueDays == nil || *got1.DefaultDueDays != 30 || got1.MinimumValue == nil || *got1.MinimumValue != 2 {
		t.Fatalf("p1 omitted fields should remain unchanged: %+v", got1)
	}

	got2 := getTestProduct(t, h, tok, p2)
	if got2.CategoryID != cat2 || got2.LabelPrintMode != "single" {
		t.Fatalf("p2 updated fields mismatch: %+v", got2)
	}
	if got2.DefaultLocationID != loc2 || got2.DefaultDueDays == nil || *got2.DefaultDueDays != 7 || got2.MinimumValue == nil || *got2.MinimumValue != 1 {
		t.Fatalf("p2 omitted fields should remain unchanged: %+v", got2)
	}
}

func TestBulkProductsDisableDueDateNonDestructive(t *testing.T) {
	_, h, tok := setupBulkProductsTest(t)

	catID := createTestCategory(t, h, tok, "Staples")
	locID := createTestLocation(t, h, tok, "Pantry", false)

	pID := createBulkTestProduct(t, h, tok, map[string]any{
		"name":                       "Flour",
		"category_id":                catID,
		"default_location_id":        locID,
		"default_due_days":           14,
		"default_due_days_on_open":   5,
		"default_due_days_on_freeze": 90,
		"default_due_days_on_thaw":   3,
		"use_average_for_due_date":   true,
	})

	itemDue := "2027-01-15"
	itemRec := doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id":  pID,
		"location_id": locID,
		"due_on_date": itemDue,
		"quantity":    1,
	}, tok)
	if itemRec.Code != http.StatusCreated {
		t.Fatalf("create item failed: %d %s", itemRec.Code, itemRec.Body.String())
	}

	rec := doReq(t, h, http.MethodPost, "/api/products/bulk", map[string]any{
		"action":      "update",
		"product_ids": []int64{pID},
		"fields":      map[string]any{"disable_due_date": true},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d %s", rec.Code, rec.Body.String())
	}

	got := getTestProduct(t, h, tok, pID)
	if !got.DisableDueDate {
		t.Fatalf("expected disable_due_date=true")
	}
	if !got.UseAverageForDueDate ||
		got.DefaultDueDays == nil || *got.DefaultDueDays != 14 ||
		got.DefaultDueDaysOnOpen == nil || *got.DefaultDueDaysOnOpen != 5 ||
		got.DefaultDueDaysOnFreeze == nil || *got.DefaultDueDaysOnFreeze != 90 ||
		got.DefaultDueDaysOnThaw == nil || *got.DefaultDueDaysOnThaw != 3 {
		t.Fatalf("expected stored due-date defaults preserved, got %+v", got)
	}

	// Verify existing item row retains stored due_on_date.
	detRec := doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", pID), nil, tok)
	var det struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(detRec.Body.Bytes(), &det)
	if len(det.Items) != 1 || det.Items[0].DueOnDate == nil || *det.Items[0].DueOnDate != itemDue {
		t.Fatalf("expected item due_on_date %q preserved, got %+v", itemDue, det.Items)
	}
}

func TestBulkProductsReplenishmentRules(t *testing.T) {
	_, h, tok := setupBulkProductsTest(t)

	catID := createTestCategory(t, h, tok, "Cleaning")
	locID := createTestLocation(t, h, tok, "Cabinet", false)

	pTracked := createBulkTestProduct(t, h, tok, map[string]any{
		"name":                "Detergent",
		"category_id":         catID,
		"default_location_id": locID,
		"minimum_value":       2,
		"track_partial_stock": true,
		"replenish_lead_days": 7,
	})
	pUntracked := createBulkTestProduct(t, h, tok, map[string]any{
		"name":                "Sponges",
		"category_id":         catID,
		"default_location_id": locID,
		"minimum_value":       2,
		"track_partial_stock": false,
	})

	// Explicit replenish_lead_days fails atomically when one product lacks track_partial_stock.
	rec := doReq(t, h, http.MethodPost, "/api/products/bulk", map[string]any{
		"action":      "update",
		"product_ids": []int64{pTracked, pUntracked},
		"fields":      map[string]any{"replenish_lead_days": 5},
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422, got %d %s", rec.Code, rec.Body.String())
	}
	if got := getTestProduct(t, h, tok, pTracked); got.ReplenishLeadDays == nil || *got.ReplenishLeadDays != 7 {
		t.Fatalf("expected pTracked unchanged after 422, got %+v", got)
	}

	// Setting prerequisites together with replenish_lead_days succeeds.
	rec = doReq(t, h, http.MethodPost, "/api/products/bulk", map[string]any{
		"action":      "update",
		"product_ids": []int64{pTracked, pUntracked},
		"fields": map[string]any{
			"track_partial_stock": true,
			"minimum_value":       3,
			"replenish_lead_days": 5,
		},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d %s", rec.Code, rec.Body.String())
	}
	for _, pid := range []int64{pTracked, pUntracked} {
		got := getTestProduct(t, h, tok, pid)
		if !got.TrackPartialStock || got.MinimumValue == nil || *got.MinimumValue != 3 || got.ReplenishLeadDays == nil || *got.ReplenishLeadDays != 5 {
			t.Fatalf("unexpected product %d after enabling replenishment: %+v", pid, got)
		}
	}

	// Auto-clear replenish_lead_days when disabling track_partial_stock.
	rec = doReq(t, h, http.MethodPost, "/api/products/bulk", map[string]any{
		"action":      "update",
		"product_ids": []int64{pTracked},
		"fields":      map[string]any{"track_partial_stock": false},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 disabling partial stock, got %d %s", rec.Code, rec.Body.String())
	}
	if got := getTestProduct(t, h, tok, pTracked); got.TrackPartialStock || got.ReplenishLeadDays != nil {
		t.Fatalf("expected track_partial_stock=false and replenish_lead_days=nil, got %+v", got)
	}

	// Auto-clear replenish_lead_days when setting minimum_value to 0.
	rec = doReq(t, h, http.MethodPost, "/api/products/bulk", map[string]any{
		"action":      "update",
		"product_ids": []int64{pUntracked},
		"fields":      map[string]any{"minimum_value": 0},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 zeroing minimum_value, got %d %s", rec.Code, rec.Body.String())
	}
	if got := getTestProduct(t, h, tok, pUntracked); got.MinimumValue == nil || *got.MinimumValue != 0 || got.ReplenishLeadDays != nil {
		t.Fatalf("expected minimum_value=0 and replenish_lead_days=nil, got %+v", got)
	}

	// Re-enable minimum_value and lead_days, then clear minimum_value to null.
	rec = doReq(t, h, http.MethodPost, "/api/products/bulk", map[string]any{
		"action":      "update",
		"product_ids": []int64{pUntracked},
		"fields":      map[string]any{"minimum_value": 2, "replenish_lead_days": 4},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 re-enabling lead days, got %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/products/bulk", map[string]any{
		"action":      "update",
		"product_ids": []int64{pUntracked},
		"fields":      map[string]any{"minimum_value": nil},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 clearing minimum_value, got %d %s", rec.Code, rec.Body.String())
	}
	if got := getTestProduct(t, h, tok, pUntracked); got.MinimumValue != nil || got.ReplenishLeadDays != nil {
		t.Fatalf("expected minimum_value=nil and replenish_lead_days=nil, got %+v", got)
	}
}

func TestBulkProductsRecategorizeSkipsRequiredCustomFieldsAndPreservesValues(t *testing.T) {
	_, h, tok := setupBulkProductsTest(t)

	srcCat := createTestCategory(t, h, tok, "General")
	dstCat := createTestCategory(t, h, tok, "Electronics")
	locID := createTestLocation(t, h, tok, "Office", false)

	// Add optional product field on source category and required product field on destination category.
	rec := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", srcCat), map[string]any{
		"name":       "Notes Tag",
		"key":        "notes_tag",
		"scope":      "product",
		"field_type": "text",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create src field: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", srcCat), map[string]any{
		"name":       "Serial",
		"key":        "serial",
		"scope":      "item",
		"field_type": "text",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create src item field: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", dstCat), map[string]any{
		"name":       "Model Code",
		"key":        "model_code",
		"scope":      "product",
		"field_type": "text",
		"required":   true,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create dst required field: %d %s", rec.Code, rec.Body.String())
	}

	pID := createBulkTestProduct(t, h, tok, map[string]any{
		"name":                "Router",
		"category_id":         srcCat,
		"default_location_id": locID,
		"custom_fields":       map[string]any{"notes_tag": "mesh"},
	})
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", pID), map[string]any{
		"name":          "v2",
		"custom_fields": map[string]any{"notes_tag": "wifi6"},
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create variant: %d %s", rec.Code, rec.Body.String())
	}
	var vResp struct{ Variant Variant }
	_ = json.Unmarshal(rec.Body.Bytes(), &vResp)

	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id":    pID,
		"variant_id":    vResp.Variant.ID,
		"location_id":   locID,
		"quantity":      1,
		"custom_fields": map[string]any{"serial": "SN-123"},
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create item: %d %s", rec.Code, rec.Body.String())
	}

	// Bulk move into dstCat (which has required model_code) succeeds without requiring model_code.
	rec = doReq(t, h, http.MethodPost, "/api/products/bulk", map[string]any{
		"action":      "update",
		"product_ids": []int64{pID},
		"fields":      map[string]any{"category_id": dstCat},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 recategorizing into category with required field, got %d %s", rec.Code, rec.Body.String())
	}
	if got := getTestProduct(t, h, tok, pID); got.CategoryID != dstCat {
		t.Fatalf("expected category_id=%d, got %d", dstCat, got.CategoryID)
	}

	// Move back to srcCat and confirm stored product, variant, and item custom field values are intact.
	rec = doReq(t, h, http.MethodPost, "/api/products/bulk", map[string]any{
		"action":      "update",
		"product_ids": []int64{pID},
		"fields":      map[string]any{"category_id": srcCat},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 moving back to srcCat, got %d %s", rec.Code, rec.Body.String())
	}
	detRec := doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", pID), nil, tok)
	var det struct {
		Product  Product   `json:"product"`
		Variants []Variant `json:"variants"`
		Items    []Item    `json:"items"`
	}
	_ = json.Unmarshal(detRec.Body.Bytes(), &det)
	if det.Product.CustomFields["notes_tag"] != "mesh" {
		t.Fatalf("expected product custom field preserved, got %+v", det.Product.CustomFields)
	}
	if len(det.Variants) != 1 || det.Variants[0].CustomFields["notes_tag"] != "wifi6" {
		t.Fatalf("expected variant custom field preserved, got %+v", det.Variants)
	}
	if len(det.Items) != 1 || det.Items[0].CustomFields["serial"] != "SN-123" {
		t.Fatalf("expected item custom field preserved, got %+v", det.Items)
	}
}

func TestBulkProductsValidationErrorsAtomic(t *testing.T) {
	_, h, tok := setupBulkProductsTest(t)

	catID := createTestCategory(t, h, tok, "Pantry")
	locID := createTestLocation(t, h, tok, "Shelf", false)
	pID := createBulkTestProduct(t, h, tok, map[string]any{
		"name":                "Pasta",
		"category_id":         catID,
		"default_location_id": locID,
		"default_due_days":    10,
		"label_print_mode":    "per_item",
		"minimum_value":       1,
	})

	cases := []struct {
		name string
		body map[string]any
	}{
		{"empty product_ids", map[string]any{"action": "update", "product_ids": []int64{}, "fields": map[string]any{"label_print_mode": "none"}}},
		{"unsupported action", map[string]any{"action": "delete", "product_ids": []int64{pID}, "fields": map[string]any{"label_print_mode": "none"}}},
		{"empty fields", map[string]any{"action": "update", "product_ids": []int64{pID}, "fields": map[string]any{}}},
		{"null fields", map[string]any{"action": "update", "product_ids": []int64{pID}, "fields": nil}},
		{"unsupported name", map[string]any{"action": "update", "product_ids": []int64{pID}, "fields": map[string]any{"name": "New"}}},
		{"unsupported measurement", map[string]any{"action": "update", "product_ids": []int64{pID}, "fields": map[string]any{"weight_value": 1.5}}},
		{"unsupported custom_fields", map[string]any{"action": "update", "product_ids": []int64{pID}, "fields": map[string]any{"custom_fields": map[string]any{"a": "b"}}}},
		{"unsupported use_item_names", map[string]any{"action": "update", "product_ids": []int64{pID}, "fields": map[string]any{"use_item_names": true}}},
		{"unsupported use_item_measurements", map[string]any{"action": "update", "product_ids": []int64{pID}, "fields": map[string]any{"use_item_measurements": true}}},
		{"unknown category_id", map[string]any{"action": "update", "product_ids": []int64{pID}, "fields": map[string]any{"category_id": 99999}}},
		{"null category_id", map[string]any{"action": "update", "product_ids": []int64{pID}, "fields": map[string]any{"category_id": nil}}},
		{"unknown default_location_id", map[string]any{"action": "update", "product_ids": []int64{pID}, "fields": map[string]any{"default_location_id": 99999}}},
		{"null default_location_id", map[string]any{"action": "update", "product_ids": []int64{pID}, "fields": map[string]any{"default_location_id": nil}}},
		{"invalid label_print_mode", map[string]any{"action": "update", "product_ids": []int64{pID}, "fields": map[string]any{"label_print_mode": "bogus"}}},
		{"zero default_due_days", map[string]any{"action": "update", "product_ids": []int64{pID}, "fields": map[string]any{"default_due_days": 0}}},
		{"negative default_due_days_on_open", map[string]any{"action": "update", "product_ids": []int64{pID}, "fields": map[string]any{"default_due_days_on_open": -2}}},
		{"zero replenish_lead_days", map[string]any{"action": "update", "product_ids": []int64{pID}, "fields": map[string]any{"replenish_lead_days": 0}}},
		{"negative minimum_value", map[string]any{"action": "update", "product_ids": []int64{pID}, "fields": map[string]any{"minimum_value": -1}}},
		{"non-bool disable_due_date", map[string]any{"action": "update", "product_ids": []int64{pID}, "fields": map[string]any{"disable_due_date": "true"}}},
		{"float due_days", map[string]any{"action": "update", "product_ids": []int64{pID}, "fields": map[string]any{"default_due_days": 2.5}}},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rec := doReq(t, h, http.MethodPost, "/api/products/bulk", tc.body, tok)
			if rec.Code != http.StatusUnprocessableEntity {
				t.Fatalf("case %q: expected 422, got %d %s", tc.name, rec.Code, rec.Body.String())
			}
		})
	}

	got := getTestProduct(t, h, tok, pID)
	if got.CategoryID != catID || got.DefaultLocationID != locID || got.LabelPrintMode != "per_item" || got.DefaultDueDays == nil || *got.DefaultDueDays != 10 {
		t.Fatalf("product should remain unchanged after validation failures: %+v", got)
	}
}

func createTestCategory(t *testing.T, h http.Handler, tok, name string) int64 {
	t.Helper()
	rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": name}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create category %q: %d %s", name, rec.Code, rec.Body.String())
	}
	var resp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	return resp.Category.ID
}

func createTestLocation(t *testing.T, h http.Handler, tok, name string, isFreezer bool) int64 {
	t.Helper()
	rec := doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": name, "is_freezer": isFreezer}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create location %q: %d %s", name, rec.Code, rec.Body.String())
	}
	var resp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	return resp.Location.ID
}

func createBulkTestProduct(t *testing.T, h http.Handler, tok string, body map[string]any) int64 {
	t.Helper()
	rec := doReq(t, h, http.MethodPost, "/api/products", body, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product: %d %s", rec.Code, rec.Body.String())
	}
	var resp struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	return resp.Product.ID
}

func getTestProduct(t *testing.T, h http.Handler, tok string, id int64) Product {
	t.Helper()
	rec := doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", id), nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("get product %d: %d %s", id, rec.Code, rec.Body.String())
	}
	var resp struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	return resp.Product
}
