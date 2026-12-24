package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"itemized/internal/db"
)

func doJSONReqWithCookie(t *testing.T, h http.Handler, method, path string, body any, cookie *http.Cookie) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode body: %v", err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if cookie != nil {
		req.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func setupCustomFieldsTestServer(t *testing.T) (*Server, http.Handler, *http.Cookie, string, string) {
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
	cookies := rec.Result().Cookies()
	if len(cookies) == 0 {
		t.Fatalf("missing session cookie")
	}

	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	bearerTok := loginResp.Token

	rec = doReq(t, h, http.MethodPost, "/api/auth/tokens", map[string]any{
		"name": "Home Assistant",
	}, bearerTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create PAT failed: %d %s", rec.Code, rec.Body.String())
	}
	var patResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &patResp)

	return srv, h, cookies[0], bearerTok, patResp.Token
}

func TestCategoryCustomFieldDefinitionsAndInheritance(t *testing.T) {
	_, h, _, tok, _ := setupCustomFieldsTestServer(t)

	createCat := func(name string, parentID *int64) int64 {
		t.Helper()
		body := map[string]any{"name": name}
		if parentID != nil {
			body["parent_id"] = *parentID
		}
		rec := doReq(t, h, http.MethodPost, "/api/categories", body, tok)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create category %q: %d %s", name, rec.Code, rec.Body.String())
		}
		var resp struct{ Category Category }
		_ = json.Unmarshal(rec.Body.Bytes(), &resp)
		return resp.Category.ID
	}

	foodID := createCat("Food", nil)
	pantryID := createCat("Pantry", &foodID)
	otherID := createCat("Other", nil)

	// Derive key when omitted.
	rec := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", foodID), map[string]any{
		"name":       "Calories",
		"scope":      "product",
		"field_type": "number",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create calories: %d %s", rec.Code, rec.Body.String())
	}
	var fResp struct{ Field CategoryCustomField }
	_ = json.Unmarshal(rec.Body.Bytes(), &fResp)
	caloriesID := fResp.Field.ID
	if fResp.Field.Key != "calories" || fResp.Field.Sensitive || fResp.Field.Inherited {
		t.Fatalf("unexpected calories field: %+v", fResp.Field)
	}

	// Derive multi-word snake_case key.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", pantryID), map[string]any{
		"name":       "Card Number",
		"scope":      "item",
		"field_type": "text",
		"sensitive":  true,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create card_number: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &fResp)
	cardFieldID := fResp.Field.ID
	if fResp.Field.Key != "card_number" || !fResp.Field.Sensitive {
		t.Fatalf("unexpected card_number field: %+v", fResp.Field)
	}

	// Child inherits parent fields ordered root-to-leaf.
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/categories/%d/fields", pantryID), nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("list pantry fields: %d %s", rec.Code, rec.Body.String())
	}
	var listResp struct{ Fields []CategoryCustomField }
	_ = json.Unmarshal(rec.Body.Bytes(), &listResp)
	if len(listResp.Fields) != 2 {
		t.Fatalf("expected 2 fields on pantry, got %d: %+v", len(listResp.Fields), listResp.Fields)
	}
	if listResp.Fields[0].Key != "calories" || !listResp.Fields[0].Inherited {
		t.Fatalf("first field should be inherited calories, got %+v", listResp.Fields[0])
	}
	if listResp.Fields[1].Key != "card_number" || listResp.Fields[1].Inherited {
		t.Fatalf("second field should be direct card_number, got %+v", listResp.Fields[1])
	}

	// Duplicate key on descendant rejected (409).
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", pantryID), map[string]any{
		"name":       "Calories",
		"scope":      "product",
		"field_type": "number",
	}, tok)
	if rec.Code != http.StatusConflict {
		t.Fatalf("expected 409 for descendant duplicate key, got %d: %s", rec.Code, rec.Body.String())
	}

	// Duplicate key on ancestor rejected (409).
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", foodID), map[string]any{
		"name":       "Card Number",
		"scope":      "item",
		"field_type": "text",
	}, tok)
	if rec.Code != http.StatusConflict {
		t.Fatalf("expected 409 for ancestor duplicate key, got %d: %s", rec.Code, rec.Body.String())
	}

	// Duplicate key on unrelated sibling branch allowed, then reparenting under Food rejected (409).
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", otherID), map[string]any{
		"name":       "Calories",
		"scope":      "product",
		"field_type": "number",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201 on unrelated branch, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/categories/%d", otherID), map[string]any{
		"name":      "Other",
		"parent_id": foodID,
	}, tok)
	if rec.Code != http.StatusConflict {
		t.Fatalf("expected 409 on reparent collision, got %d: %s", rec.Code, rec.Body.String())
	}

	// Invalid explicit key rejected (422).
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", foodID), map[string]any{
		"name":       "Bad Key",
		"key":        "123-Bad",
		"scope":      "product",
		"field_type": "text",
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for invalid key, got %d: %s", rec.Code, rec.Body.String())
	}

	// Immutable scope/field_type/key rejected on PATCH (422).
	for _, patch := range []map[string]any{
		{"scope": "item"},
		{"field_type": "text"},
		{"key": "energy"},
	} {
		rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/categories/%d/fields/%d", foodID, caloriesID), patch, tok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("expected 422 for immutable patch %+v, got %d: %s", patch, rec.Code, rec.Body.String())
		}
	}

	// Mutable name, sensitive, sort_order succeed.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/categories/%d/fields/%d", foodID, caloriesID), map[string]any{
		"name":       "Energy (kcal)",
		"sensitive":  true,
		"sort_order": 5,
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 updating mutable attributes, got %d: %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &fResp)
	if fResp.Field.Name != "Energy (kcal)" || !fResp.Field.Sensitive || fResp.Field.SortOrder != 5 || fResp.Field.Key != "calories" {
		t.Fatalf("unexpected updated field: %+v", fResp.Field)
	}

	// Delete field succeeds and returns 200.
	rec = doReq(t, h, http.MethodDelete, fmt.Sprintf("/api/categories/%d/fields/%d", pantryID, cardFieldID), nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 deleting field, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/categories/%d/fields", pantryID), nil, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &listResp)
	if len(listResp.Fields) != 1 || listResp.Fields[0].Key != "calories" {
		t.Fatalf("expected only calories remaining, got %+v", listResp.Fields)
	}
}

func TestReorderCategoryFields(t *testing.T) {
	_, h, _, tok, _ := setupCustomFieldsTestServer(t)

	rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Parent"}, tok)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	parentID := catResp.Category.ID

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Child", "parent_id": parentID}, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	childID := catResp.Category.ID

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Empty"}, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	emptyID := catResp.Category.ID

	createField := func(catID int64, name string) int64 {
		r := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", catID), map[string]any{
			"name": name, "scope": "product", "field_type": "text",
		}, tok)
		if r.Code != http.StatusCreated {
			t.Fatalf("create field %s: %d %s", name, r.Code, r.Body.String())
		}
		var resp struct{ Field CategoryCustomField }
		_ = json.Unmarshal(r.Body.Bytes(), &resp)
		return resp.Field.ID
	}

	parentFieldID := createField(parentID, "Origin")
	idA := createField(childID, "Alpha")
	idB := createField(childID, "Beta")
	idC := createField(childID, "Gamma")

	// Empty direct field list succeeds with 200.
	rec = doReq(t, h, http.MethodPut, fmt.Sprintf("/api/categories/%d/fields/reorder", emptyID), map[string]any{
		"field_ids": []int64{},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("reorder empty category: got %d, want 200 (%s)", rec.Code, rec.Body.String())
	}

	// Unknown category returns 404.
	rec = doReq(t, h, http.MethodPut, "/api/categories/999999/fields/reorder", map[string]any{
		"field_ids": []int64{},
	}, tok)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("reorder unknown category: got %d, want 404 (%s)", rec.Code, rec.Body.String())
	}

	// Missing field_ids, incomplete set, duplicates, inherited ID, and unknown ID return 422 without mutating order.
	badPayloads := []struct {
		name string
		body map[string]any
	}{
		{"missing field_ids", map[string]any{}},
		{"incomplete set", map[string]any{"field_ids": []int64{idC, idA}}},
		{"duplicate ids", map[string]any{"field_ids": []int64{idA, idA, idB, idC}}},
		{"inherited parent id", map[string]any{"field_ids": []int64{parentFieldID, idA, idB, idC}}},
		{"unknown id", map[string]any{"field_ids": []int64{idA, idB, 999999}}},
	}
	for _, tc := range badPayloads {
		rec = doReq(t, h, http.MethodPut, fmt.Sprintf("/api/categories/%d/fields/reorder", childID), tc.body, tok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("reorder %s: got %d, want 422 (%s)", tc.name, rec.Code, rec.Body.String())
		}
	}

	// Confirm order was unchanged after rejected requests.
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/categories/%d/fields", childID), nil, tok)
	var listResp struct{ Fields []CategoryCustomField }
	_ = json.Unmarshal(rec.Body.Bytes(), &listResp)
	if len(listResp.Fields) != 4 || listResp.Fields[0].ID != parentFieldID || listResp.Fields[1].ID != idA || listResp.Fields[2].ID != idB || listResp.Fields[3].ID != idC {
		t.Fatalf("unexpected order after failed reorders: %+v", listResp.Fields)
	}

	// Valid multi-position reorder updates sort_order atomically while keeping inherited field first.
	rec = doReq(t, h, http.MethodPut, fmt.Sprintf("/api/categories/%d/fields/reorder", childID), map[string]any{
		"field_ids": []int64{idC, idA, idB},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("reorder child fields: got %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &listResp)
	if len(listResp.Fields) != 4 ||
		!listResp.Fields[0].Inherited || listResp.Fields[0].ID != parentFieldID ||
		listResp.Fields[1].ID != idC || listResp.Fields[1].SortOrder != 0 ||
		listResp.Fields[2].ID != idA || listResp.Fields[2].SortOrder != 1 ||
		listResp.Fields[3].ID != idB || listResp.Fields[3].SortOrder != 2 {
		t.Fatalf("unexpected order from reorder response: %+v", listResp.Fields)
	}

	// Subsequent GET reflects persisted sort_order.
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/categories/%d/fields", childID), nil, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &listResp)
	if len(listResp.Fields) != 4 ||
		listResp.Fields[0].ID != parentFieldID ||
		listResp.Fields[1].ID != idC || listResp.Fields[1].SortOrder != 0 ||
		listResp.Fields[2].ID != idA || listResp.Fields[2].SortOrder != 1 ||
		listResp.Fields[3].ID != idB || listResp.Fields[3].SortOrder != 2 {
		t.Fatalf("unexpected persisted order: %+v", listResp.Fields)
	}
}

func TestScopedCustomFieldsWritesResolutionMergeAndRecategorization(t *testing.T) {
	srv, h, cookie, tok, patTok := setupCustomFieldsTestServer(t)

	// Categories: Food > Snacks, Other
	makeCat := func(name string, parent *int64) int64 {
		body := map[string]any{"name": name}
		if parent != nil {
			body["parent_id"] = *parent
		}
		r := doReq(t, h, http.MethodPost, "/api/categories", body, tok)
		var resp struct{ Category Category }
		_ = json.Unmarshal(r.Body.Bytes(), &resp)
		return resp.Category.ID
	}
	foodID := makeCat("Food", nil)
	snacksID := makeCat("Snacks", &foodID)
	otherID := makeCat("Other", nil)

	// Location
	rec := doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Pantry"}, tok)
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	locID := locResp.Location.ID

	// Fields: product-scoped calories (number), vegan (boolean), item-scoped note_tag (text), pin (text, sensitive)
	makeField := func(catID int64, body map[string]any) int64 {
		r := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", catID), body, tok)
		if r.Code != http.StatusCreated {
			t.Fatalf("create field %+v: %d %s", body, r.Code, r.Body.String())
		}
		var resp struct{ Field CategoryCustomField }
		_ = json.Unmarshal(r.Body.Bytes(), &resp)
		return resp.Field.ID
	}
	makeField(foodID, map[string]any{"name": "Calories", "scope": "product", "field_type": "number"})
	makeField(foodID, map[string]any{"name": "Vegan", "scope": "product", "field_type": "boolean"})
	makeField(snacksID, map[string]any{"name": "Note Tag", "scope": "item", "field_type": "text"})
	makeField(snacksID, map[string]any{"name": "PIN", "scope": "item", "field_type": "text", "sensitive": true})

	// Scope mismatch rejected on product create (422).
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Bad Prod", "category_id": snacksID, "default_location_id": locID,
		"label_print_mode": "none", "custom_fields": map[string]any{"note_tag": "oops"},
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on scope mismatch product create, got %d: %s", rec.Code, rec.Body.String())
	}

	// Type mismatch rejected (422).
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Bad Type", "category_id": snacksID, "default_location_id": locID,
		"label_print_mode": "none", "custom_fields": map[string]any{"calories": "180"},
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on type mismatch product create, got %d: %s", rec.Code, rec.Body.String())
	}

	// Create product with product-scoped custom fields.
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Crackers", "category_id": snacksID, "default_location_id": locID,
		"label_print_mode": "none",
		"custom_fields":    map[string]any{"calories": 180, "vegan": true},
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product: %d %s", rec.Code, rec.Body.String())
	}
	var prodResp struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	prodID := prodResp.Product.ID

	// Create Variant A with override calories=220, Variant B omitting calories (inherits 180).
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", prodID), map[string]any{
		"name": "Variant A", "custom_fields": map[string]any{"calories": 220},
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create variant A: %d %s", rec.Code, rec.Body.String())
	}
	var varResp struct{ Variant Variant }
	_ = json.Unmarshal(rec.Body.Bytes(), &varResp)
	varAID := varResp.Variant.ID

	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", prodID), map[string]any{
		"name": "Variant B",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create variant B: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &varResp)
	varBID := varResp.Variant.ID

	// Scope mismatch rejected on variant PATCH (422).
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/variants/%d", varAID), map[string]any{
		"name": "Variant A", "custom_fields": map[string]any{"note_tag": "nope"},
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on variant scope mismatch, got %d", rec.Code)
	}

	// Create item via POST /api/items with leading-zero sensitive PIN and non-sensitive note_tag.
	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": prodID, "variant_id": varAID, "location_id": locID,
		"notes": "Top shelf", "label_print_mode": "none",
		"custom_fields": map[string]any{"note_tag": "snack", "pin": "0042"},
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create item A: %d %s", rec.Code, rec.Body.String())
	}
	var itemsResp struct{ Items []Item }
	_ = json.Unmarshal(rec.Body.Bytes(), &itemsResp)
	itemAID := itemsResp.Items[0].ID

	// Create item via POST /api/workflows/purchase on Variant B with long digit string text value.
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"product_id": prodID, "variant_id": varBID, "location_id": locID,
		"notes": "Bulk box", "label_print_mode": "none",
		"custom_fields": map[string]any{"note_tag": "6006491234567890"},
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("purchase item B: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &itemsResp)
	itemBID := itemsResp.Items[0].ID

	// Scope mismatch rejected on item PATCH (422).
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", itemAID), map[string]any{
		"custom_fields": map[string]any{"calories": 999},
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on item scope mismatch, got %d", rec.Code)
	}

	// Verify editing non-sensitive field preserves unrevealed sensitive PIN.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", itemAID), map[string]any{
		"custom_fields": map[string]any{"note_tag": "movie-snack"},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch item A: %d %s", rec.Code, rec.Body.String())
	}

	// Verify GET /api/items resolves variant override + product default + item values and omits sensitive PIN.
	rec = doReq(t, h, http.MethodGet, "/api/items", nil, patTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/items: %d %s", rec.Code, rec.Body.String())
	}
	var listResp listItemsResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &listResp); err != nil {
		t.Fatalf("decode items: %v", err)
	}
	byID := map[int64]integrationItem{}
	for _, it := range listResp.Items {
		byID[it.ID] = it
	}
	itA := byID[itemAID]
	if itA.VariantID == nil || *itA.VariantID != varAID || itA.VariantName == nil || *itA.VariantName != "Variant A" {
		t.Fatalf("unexpected variant metadata on item A: %+v", itA)
	}
	if itA.Notes == nil || *itA.Notes != "Top shelf" {
		t.Fatalf("unexpected notes on item A: %+v", itA)
	}
	if itA.CustomFields["calories"] != float64(220) || itA.CustomFields["vegan"] != true || itA.CustomFields["note_tag"] != "movie-snack" {
		t.Fatalf("unexpected resolved custom_fields on item A: %+v", itA.CustomFields)
	}
	if _, leaked := itA.CustomFields["pin"]; leaked {
		t.Fatalf("sensitive field pin leaked in GET /api/items: %+v", itA.CustomFields)
	}
	itB := byID[itemBID]
	if itB.CustomFields["calories"] != float64(180) || itB.CustomFields["note_tag"] != "6006491234567890" {
		t.Fatalf("unexpected resolved custom_fields on item B (text preservation/inherit): %+v", itB.CustomFields)
	}

	// Clearing variant override (calories: null) restores inheritance of 180.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/variants/%d", varAID), map[string]any{
		"name": "Variant A", "custom_fields": map[string]any{"calories": nil},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("clear variant override: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, "/api/items", nil, patTok)
	_ = json.Unmarshal(rec.Body.Bytes(), &listResp)
	for _, it := range listResp.Items {
		if it.ID == itemAID && it.CustomFields["calories"] != float64(180) {
			t.Fatalf("expected variant A to inherit calories=180 after clear, got %+v", it.CustomFields)
		}
	}

	// Default GET /api/products/{id} masks sensitive pin & reports sensitive_fields_set.
	rec = doReqWithCookie(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", prodID), cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/products/{id}: %d %s", rec.Code, rec.Body.String())
	}
	var detail struct {
		Product Product `json:"product"`
		Items   []Item  `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &detail)
	for _, it := range detail.Items {
		if it.ID == itemAID {
			if _, leaked := it.CustomFields["pin"]; leaked {
				t.Fatalf("sensitive pin leaked on default GET /api/products/{id}")
			}
			if len(it.SensitiveFieldsSet) != 1 || it.SensitiveFieldsSet[0] != "pin" {
				t.Fatalf("expected sensitive_fields_set=[pin], got %+v", it.SensitiveFieldsSet)
			}
		}
	}

	// Interactive cookie session can reveal sensitive pin with ?include_sensitive=true.
	rec = doReqWithCookie(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d?include_sensitive=true", prodID), cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("cookie ?include_sensitive=true: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &detail)
	for _, it := range detail.Items {
		if it.ID == itemAID && it.CustomFields["pin"] != "0042" {
			t.Fatalf("expected revealed pin='0042', got %+v", it.CustomFields)
		}
	}

	// Personal API Token is denied ?include_sensitive=true (403 Forbidden) in local mode.
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d?include_sensitive=true", prodID), nil, patTok)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("PAT local mode ?include_sensitive=true: got %d, want 403 (%s)", rec.Code, rec.Body.String())
	}

	// Recategorize product to Other and back to Snacks: values are preserved.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/products/%d", prodID), map[string]any{
		"name": "Crackers", "category_id": otherID, "default_location_id": locID, "label_print_mode": "none",
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("recategorize to Other: %d %s", rec.Code, rec.Body.String())
	}
	var count int
	_ = srv.DB.QueryRow(`SELECT COUNT(1) FROM item_custom_field_values WHERE item_id = ?`, itemAID).Scan(&count)
	if count != 2 {
		t.Fatalf("expected 2 item custom field rows preserved after recategorization, got %d", count)
	}
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/products/%d", prodID), map[string]any{
		"name": "Crackers", "category_id": snacksID, "default_location_id": locID, "label_print_mode": "none",
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("recategorize back to Snacks: %d %s", rec.Code, rec.Body.String())
	}

	// Merge: target product keeps its own product_custom_field_values; moved variants & items retain theirs.
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Crackers Target", "category_id": snacksID, "default_location_id": locID,
		"label_print_mode": "none",
		"custom_fields":    map[string]any{"calories": 150},
	}, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	targetID := prodResp.Product.ID

	rec = doReq(t, h, http.MethodPost, "/api/products/merge", map[string]any{
		"target_product_id": targetID, "source_product_ids": []int64{prodID},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("merge products: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReqWithCookie(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d?include_sensitive=true", targetID), cookie)
	_ = json.Unmarshal(rec.Body.Bytes(), &detail)
	if detail.Product.CustomFields["calories"] != float64(150) {
		t.Fatalf("expected target product calories=150 preserved on merge, got %+v", detail.Product.CustomFields)
	}
	foundItemA := false
	for _, it := range detail.Items {
		if it.ID == itemAID {
			foundItemA = true
			if it.CustomFields["pin"] != "0042" || it.CustomFields["note_tag"] != "movie-snack" {
				t.Fatalf("expected moved item A custom fields preserved on merge, got %+v", it.CustomFields)
			}
		}
	}
	if !foundItemA {
		t.Fatalf("expected item A moved to target product")
	}

	// GET /api/products never exposes sensitive values even if a product-scoped sensitive field exists.
	makeField(snacksID, map[string]any{"name": "Secret Code", "scope": "product", "field_type": "text", "sensitive": true})
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/products/%d", targetID), map[string]any{
		"name": "Crackers Target", "category_id": snacksID, "default_location_id": locID,
		"label_print_mode": "none", "custom_fields": map[string]any{"secret_code": "TOPSECRET"},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("set sensitive product field: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReqWithCookie(t, h, http.MethodGet, "/api/products?status=all", cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/products: %d", rec.Code)
	}
	if bytesContains := rec.Body.String(); jsonContainsString(bytesContains, "TOPSECRET") {
		t.Fatalf("sensitive product field leaked in GET /api/products: %s", bytesContains)
	}
}

func jsonContainsString(body, substr string) bool {
	return len(substr) > 0 && len(body) >= len(substr) && containsSubstr(body, substr)
}

func containsSubstr(s, sub string) bool {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}

func TestSensitiveRevealHomeAssistantMode(t *testing.T) {
	srv, h := newHATestServer(t)
	adminHeaders := map[string]string{
		"X-Remote-User-Id":           "ha-admin",
		"X-Remote-User-Name":         "admin",
		"X-Remote-User-Display-Name": "HA Admin",
		"X-Remote-User-Groups":       "system-admin",
	}

	// Setup category, field, location, product via trusted HA Ingress headers.
	rec := haRequest(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Gift Cards"}, "172.30.32.2:1234", adminHeaders)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)

	rec = haRequest(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", catResp.Category.ID), map[string]any{
		"name": "PIN", "scope": "product", "field_type": "text", "sensitive": true,
	}, "172.30.32.2:1234", adminHeaders)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create field: %d %s", rec.Code, rec.Body.String())
	}

	rec = haRequest(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Wallet"}, "172.30.32.2:1234", adminHeaders)
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)

	rec = haRequest(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Visa Card", "category_id": catResp.Category.ID, "default_location_id": locResp.Location.ID,
		"label_print_mode": "none", "custom_fields": map[string]any{"pin": "0451"},
	}, "172.30.32.2:1234", adminHeaders)
	var prodResp struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)

	// Trusted HA Ingress header can reveal sensitive plaintext.
	rec = haRequest(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d?include_sensitive=true", prodResp.Product.ID), nil, "172.30.32.2:1234", adminHeaders)
	if rec.Code != http.StatusOK || !containsSubstr(rec.Body.String(), "0451") {
		t.Fatalf("HA Ingress ?include_sensitive=true failed: %d %s", rec.Code, rec.Body.String())
	}

	// Mint a Personal API Token in HA mode and confirm it is rejected with 403.
	rec = haRequest(t, h, http.MethodPost, "/api/auth/tokens", map[string]any{"name": "HASS"}, "172.30.32.2:1234", adminHeaders)
	var patResp struct{ Token string }
	_ = json.Unmarshal(rec.Body.Bytes(), &patResp)
	patHeaders := map[string]string{"Authorization": "Bearer " + patResp.Token}

	rec = haRequest(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d?include_sensitive=true", prodResp.Product.ID), nil, "10.0.0.5:1234", patHeaders)
	if rec.Code != http.StatusForbidden || containsSubstr(rec.Body.String(), "0451") {
		t.Fatalf("HA PAT ?include_sensitive=true expected 403 without plaintext, got %d %s", rec.Code, rec.Body.String())
	}

	// Demo mode allows interactive reveal.
	_ = srv
	rec = haRequest(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", prodResp.Product.ID), nil, "10.0.0.5:1234", patHeaders)
	if rec.Code != http.StatusOK || containsSubstr(rec.Body.String(), "0451") {
		t.Fatalf("HA PAT default product detail should succeed without plaintext, got %d %s", rec.Code, rec.Body.String())
	}
}

func TestPATDeniedCategoryCustomFieldMutations(t *testing.T) {
	_, h, cookie, tok, patTok := setupCustomFieldsTestServer(t)

	rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Wallet"}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create category: %d %s", rec.Code, rec.Body.String())
	}
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	catID := catResp.Category.ID

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Safe"}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create location: %d %s", rec.Code, rec.Body.String())
	}
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	locID := locResp.Location.ID

	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", catID), map[string]any{
		"name": "PIN", "scope": "item", "field_type": "text", "sensitive": true,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create sensitive field: %d %s", rec.Code, rec.Body.String())
	}
	var fieldResp struct{ Field CategoryCustomField }
	_ = json.Unmarshal(rec.Body.Bytes(), &fieldResp)
	fieldID := fieldResp.Field.ID

	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Visa Card", "category_id": catID, "default_location_id": locID, "label_print_mode": "none",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product: %d %s", rec.Code, rec.Body.String())
	}
	var prodResp struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	prodID := prodResp.Product.ID

	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": prodID, "location_id": locID, "label_print_mode": "none",
		"custom_fields": map[string]any{"pin": "0042"},
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create item: %d %s", rec.Code, rec.Body.String())
	}

	// PAT cannot create, update (including clearing sensitive), or delete definitions.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", catID), map[string]any{
		"name": "Extra", "scope": "item", "field_type": "text",
	}, patTok)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("PAT create field: got %d, want 403 (%s)", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/categories/%d/fields/%d", catID, fieldID), map[string]any{
		"sensitive": false,
	}, patTok)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("PAT clear sensitive: got %d, want 403 (%s)", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPut, fmt.Sprintf("/api/categories/%d/fields/reorder", catID), map[string]any{
		"field_ids": []int64{fieldID},
	}, patTok)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("PAT reorder fields: got %d, want 403 (%s)", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodDelete, fmt.Sprintf("/api/categories/%d/fields/%d", catID, fieldID), nil, patTok)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("PAT delete field: got %d, want 403 (%s)", rec.Code, rec.Body.String())
	}

	// PAT can still list definitions and cannot read the sensitive value.
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/categories/%d/fields", catID), nil, patTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("PAT list fields: %d %s", rec.Code, rec.Body.String())
	}
	var listResp struct{ Fields []CategoryCustomField }
	_ = json.Unmarshal(rec.Body.Bytes(), &listResp)
	if len(listResp.Fields) != 1 || listResp.Fields[0].ID != fieldID || !listResp.Fields[0].Sensitive {
		t.Fatalf("PAT mutation changed field definitions: %+v", listResp.Fields)
	}
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", prodID), nil, patTok)
	if rec.Code != http.StatusOK || containsSubstr(rec.Body.String(), "0042") {
		t.Fatalf("PAT GET product leaked sensitive value: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, "/api/items", nil, patTok)
	if rec.Code != http.StatusOK || containsSubstr(rec.Body.String(), "0042") {
		t.Fatalf("PAT GET items leaked sensitive value: %d %s", rec.Code, rec.Body.String())
	}

	// Interactive cookie session can still create, update, and delete definitions.
	rec = doJSONReqWithCookie(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", catID), map[string]any{
		"name": "Expiry", "scope": "item", "field_type": "text",
	}, cookie)
	if rec.Code != http.StatusCreated {
		t.Fatalf("cookie create field: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &fieldResp)
	secondID := fieldResp.Field.ID
	rec = doJSONReqWithCookie(t, h, http.MethodPatch, fmt.Sprintf("/api/categories/%d/fields/%d", catID, secondID), map[string]any{
		"name": "Expiry Date",
	}, cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("cookie patch field: %d %s", rec.Code, rec.Body.String())
	}
	rec = doJSONReqWithCookie(t, h, http.MethodDelete, fmt.Sprintf("/api/categories/%d/fields/%d", catID, secondID), nil, cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("cookie delete field: %d %s", rec.Code, rec.Body.String())
	}
}

func TestPATDeniedCategoryCustomFieldMutationsHomeAssistantMode(t *testing.T) {
	_, h := newHATestServer(t)
	adminHeaders := map[string]string{
		"X-Remote-User-Id":           "ha-admin",
		"X-Remote-User-Name":         "admin",
		"X-Remote-User-Display-Name": "HA Admin",
		"X-Remote-User-Groups":       "system-admin",
	}

	rec := haRequest(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Wallet"}, "172.30.32.2:1234", adminHeaders)
	if rec.Code != http.StatusCreated {
		t.Fatalf("HA create category: %d %s", rec.Code, rec.Body.String())
	}
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	catID := catResp.Category.ID

	rec = haRequest(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", catID), map[string]any{
		"name": "PIN", "scope": "product", "field_type": "text", "sensitive": true,
	}, "172.30.32.2:1234", adminHeaders)
	if rec.Code != http.StatusCreated {
		t.Fatalf("HA create field: %d %s", rec.Code, rec.Body.String())
	}
	var fieldResp struct{ Field CategoryCustomField }
	_ = json.Unmarshal(rec.Body.Bytes(), &fieldResp)
	fieldID := fieldResp.Field.ID

	rec = haRequest(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Safe"}, "172.30.32.2:1234", adminHeaders)
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)

	rec = haRequest(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Visa Card", "category_id": catID, "default_location_id": locResp.Location.ID,
		"label_print_mode": "none", "custom_fields": map[string]any{"pin": "0451"},
	}, "172.30.32.2:1234", adminHeaders)
	if rec.Code != http.StatusCreated {
		t.Fatalf("HA create product: %d %s", rec.Code, rec.Body.String())
	}
	var prodResp struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	prodID := prodResp.Product.ID

	rec = haRequest(t, h, http.MethodPost, "/api/auth/tokens", map[string]any{"name": "HASS"}, "172.30.32.2:1234", adminHeaders)
	var patResp struct{ Token string }
	_ = json.Unmarshal(rec.Body.Bytes(), &patResp)
	patHeaders := map[string]string{"Authorization": "Bearer " + patResp.Token}

	rec = haRequest(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", catID), map[string]any{
		"name": "Extra", "scope": "product", "field_type": "text",
	}, "10.0.0.5:1234", patHeaders)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("HA PAT create field: got %d, want 403 (%s)", rec.Code, rec.Body.String())
	}
	rec = haRequest(t, h, http.MethodPatch, fmt.Sprintf("/api/categories/%d/fields/%d", catID, fieldID), map[string]any{
		"sensitive": false,
	}, "10.0.0.5:1234", patHeaders)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("HA PAT clear sensitive: got %d, want 403 (%s)", rec.Code, rec.Body.String())
	}
	rec = haRequest(t, h, http.MethodPut, fmt.Sprintf("/api/categories/%d/fields/reorder", catID), map[string]any{
		"field_ids": []int64{fieldID},
	}, "10.0.0.5:1234", patHeaders)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("HA PAT reorder fields: got %d, want 403 (%s)", rec.Code, rec.Body.String())
	}
	rec = haRequest(t, h, http.MethodDelete, fmt.Sprintf("/api/categories/%d/fields/%d", catID, fieldID), nil, "10.0.0.5:1234", patHeaders)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("HA PAT delete field: got %d, want 403 (%s)", rec.Code, rec.Body.String())
	}
	rec = haRequest(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", prodID), nil, "10.0.0.5:1234", patHeaders)
	if rec.Code != http.StatusOK || containsSubstr(rec.Body.String(), "0451") {
		t.Fatalf("HA PAT GET product leaked sensitive value: %d %s", rec.Code, rec.Body.String())
	}

	// Trusted HA Ingress header can still update and delete definitions.
	rec = haRequest(t, h, http.MethodPatch, fmt.Sprintf("/api/categories/%d/fields/%d", catID, fieldID), map[string]any{
		"name": "Card PIN",
	}, "172.30.32.2:1234", adminHeaders)
	if rec.Code != http.StatusOK {
		t.Fatalf("HA Ingress patch field: %d %s", rec.Code, rec.Body.String())
	}
	rec = haRequest(t, h, http.MethodDelete, fmt.Sprintf("/api/categories/%d/fields/%d", catID, fieldID), nil, "172.30.32.2:1234", adminHeaders)
	if rec.Code != http.StatusOK {
		t.Fatalf("HA Ingress delete field: %d %s", rec.Code, rec.Body.String())
	}
}

func TestPurchaseAndCartNewProductAndVariantCustomFields(t *testing.T) {
	_, h, cookie, tok, _ := setupCustomFieldsTestServer(t)

	rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Filters"}, tok)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	catID := catResp.Category.ID

	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", catID), map[string]any{
		"name": "MERV Rating", "scope": "product", "field_type": "number",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create merv_rating field: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", catID), map[string]any{
		"name": "Batch Code", "scope": "item", "field_type": "text",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create batch_code field: %d %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Basement"}, tok)
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	locID := locResp.Location.ID

	// 1. POST /api/shopping/cart rejects item-scoped field in new_product.custom_fields or variant_custom_fields (422) without creating rows.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"new_product": map[string]any{
			"name": "Bad Cart Filter", "category_id": catID, "default_location_id": locID,
			"custom_fields": map[string]any{"batch_code": "wrong-scope"},
		},
		"quantity": 1,
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for item-scoped field in new_product.custom_fields, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"new_product": map[string]any{
			"name": "Bad Cart Filter 2", "category_id": catID, "default_location_id": locID,
		},
		"variant_custom_fields": map[string]any{"merv_rating": "not-a-number"},
		"quantity":              1,
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for wrong-type variant_custom_fields, got %d: %s", rec.Code, rec.Body.String())
	}

	// 2. POST /api/shopping/cart with new_product.custom_fields + variant_custom_fields persists both.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"new_product": map[string]any{
			"name": "Air Filter 16x25", "category_id": catID, "default_location_id": locID,
			"label_print_mode": "none",
			"custom_fields":    map[string]any{"merv_rating": 11},
		},
		"variant_name":          "3-Pack MERV 13",
		"variant_custom_fields": map[string]any{"merv_rating": 13},
		"quantity":              1,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/shopping/cart failed: %d %s", rec.Code, rec.Body.String())
	}
	var cartResp struct {
		CartItemID int64 `json:"cart_item_id"`
		Shopping   struct {
			CartItems []struct {
				ID        int64 `json:"id"`
				ProductID int64 `json:"product_id"`
				VariantID int64 `json:"variant_id"`
			} `json:"cart_items"`
		} `json:"shopping"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &cartResp)
	if len(cartResp.Shopping.CartItems) != 1 {
		t.Fatalf("expected 1 cart item, got %+v", cartResp.Shopping.CartItems)
	}
	cartProdID := cartResp.Shopping.CartItems[0].ProductID
	rec = doReqWithCookie(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", cartProdID), cookie)
	var detail struct {
		Product  Product   `json:"product"`
		Variants []Variant `json:"variants"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &detail)
	if detail.Product.CustomFields["merv_rating"] != float64(11) {
		t.Fatalf("expected new product merv_rating=11, got %+v", detail.Product.CustomFields)
	}
	if len(detail.Variants) != 1 || detail.Variants[0].CustomFields["merv_rating"] != float64(13) {
		t.Fatalf("expected new variant merv_rating=13, got %+v", detail.Variants)
	}

	// 3. PATCH /api/shopping/cart/{cartItemId} attaching a new variant with variant_custom_fields alone creates variant & persists value.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"product_id": cartProdID, "quantity": 1, "details_confirmed": false,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("seed second cart item: %d %s", rec.Code, rec.Body.String())
	}
	var secondCartResp struct {
		CartItemID int64 `json:"cart_item_id"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &secondCartResp)

	// Invalid scope rejected (422).
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/shopping/cart/%d", secondCartResp.CartItemID), map[string]any{
		"variant_custom_fields": map[string]any{"batch_code": "bad"},
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on PATCH cart scope mismatch, got %d: %s", rec.Code, rec.Body.String())
	}

	// Valid variant_custom_fields without variant_name creates a variant and saves merv_rating=16.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/shopping/cart/%d", secondCartResp.CartItemID), map[string]any{
		"variant_custom_fields": map[string]any{"merv_rating": 16},
		"details_confirmed":     true,
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH /api/shopping/cart/{id} failed: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReqWithCookie(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", cartProdID), cookie)
	_ = json.Unmarshal(rec.Body.Bytes(), &detail)
	found16 := false
	for _, v := range detail.Variants {
		if v.CustomFields["merv_rating"] == float64(16) {
			found16 = true
		}
	}
	if !found16 {
		t.Fatalf("expected PATCH cart to create variant with merv_rating=16, got %+v", detail.Variants)
	}

	// 4. POST /api/workflows/purchase with new_product.custom_fields + variant_custom_fields (even without variant_name) persists both.
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"new_product": map[string]any{
			"name": "Air Filter 20x20", "category_id": catID, "default_location_id": locID,
			"label_print_mode": "none",
			"custom_fields":    map[string]any{"merv_rating": 8},
		},
		"variant_custom_fields": map[string]any{"merv_rating": 10},
		"custom_fields":         map[string]any{"batch_code": "LOT-007"},
		"location_id":           locID,
		"quantity":              1,
		"label_print_mode":      "none",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/workflows/purchase failed: %d %s", rec.Code, rec.Body.String())
	}
	var purchResp struct {
		Product Product `json:"product"`
		Items   []Item  `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &purchResp)
	rec = doReqWithCookie(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", purchResp.Product.ID), cookie)
	_ = json.Unmarshal(rec.Body.Bytes(), &detail)
	if detail.Product.CustomFields["merv_rating"] != float64(8) {
		t.Fatalf("expected purchase new product merv_rating=8, got %+v", detail.Product.CustomFields)
	}
	if len(detail.Variants) != 1 || detail.Variants[0].CustomFields["merv_rating"] != float64(10) {
		t.Fatalf("expected purchase new variant merv_rating=10, got %+v", detail.Variants)
	}
}

func TestCategoryCustomFieldsRequiredEnforcement(t *testing.T) {
	_, h, cookie, tok, _ := setupCustomFieldsTestServer(t)

	// Setup category + location.
	rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Electronics"}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create category: %d %s", rec.Code, rec.Body.String())
	}
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	catID := catResp.Category.ID

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Office"}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create location: %d %s", rec.Code, rec.Body.String())
	}
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	locID := locResp.Location.ID

	// 1. Default required is false; non-boolean PATCH returns 422; toggle works.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", catID), map[string]any{
		"name": "Model Code", "scope": "product", "field_type": "text", "sensitive": true,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create model_code field: %d %s", rec.Code, rec.Body.String())
	}
	var fResp struct{ Field CategoryCustomField }
	_ = json.Unmarshal(rec.Body.Bytes(), &fResp)
	if fResp.Field.Required {
		t.Fatalf("expected required default false, got true")
	}
	prodFieldID := fResp.Field.ID

	// Create a legacy product and item BEFORE marking fields required.
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Router", "category_id": catID, "default_location_id": locID, "label_print_mode": "none",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create legacy product: %d %s", rec.Code, rec.Body.String())
	}
	var legacyProdResp struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &legacyProdResp)
	legacyProdID := legacyProdResp.Product.ID

	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": legacyProdID, "location_id": locID, "quantity": 1,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create legacy item: %d %s", rec.Code, rec.Body.String())
	}
	var legacyItemResp struct{ Items []Item }
	_ = json.Unmarshal(rec.Body.Bytes(), &legacyItemResp)
	legacyItemID := legacyItemResp.Items[0].ID

	// Invalid required type returns 422.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/categories/%d/fields/%d", catID, prodFieldID), map[string]any{
		"required": "yes",
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for non-bool required, got %d %s", rec.Code, rec.Body.String())
	}

	// Mark product field required=true.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/categories/%d/fields/%d", catID, prodFieldID), map[string]any{
		"required": true,
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("enable required on prod field: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &fResp)
	if !fResp.Field.Required {
		t.Fatalf("expected required=true after PATCH")
	}

	// Create required item-scoped boolean field.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", catID), map[string]any{
		"name": "Tested", "scope": "item", "field_type": "boolean", "required": true,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create required item field: %d %s", rec.Code, rec.Body.String())
	}

	// 2. Product create without required field -> 422.
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Switch", "category_id": catID, "default_location_id": locID, "label_print_mode": "none",
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 creating product without required field, got %d %s", rec.Code, rec.Body.String())
	}

	// Legacy product without value fails PATCH until populated.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/products/%d", legacyProdID), map[string]any{
		"name": "Router v2", "category_id": catID, "default_location_id": locID, "label_print_mode": "none",
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 editing legacy product without required value, got %d %s", rec.Code, rec.Body.String())
	}

	// Creating variant on legacy product (which lacks product value) without value -> 422.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", legacyProdID), map[string]any{
		"name": "Rev A",
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 creating variant when product lacks required value, got %d %s", rec.Code, rec.Body.String())
	}

	// Creating variant on legacy product WITH value succeeds; clearing it on edit fails 422.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", legacyProdID), map[string]any{
		"name": "Rev A", "custom_fields": map[string]any{"model_code": "R100"},
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201 creating variant with required value, got %d %s", rec.Code, rec.Body.String())
	}
	var legacyVarResp struct{ Variant Variant }
	_ = json.Unmarshal(rec.Body.Bytes(), &legacyVarResp)
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/variants/%d", legacyVarResp.Variant.ID), map[string]any{
		"name": "Rev A", "custom_fields": map[string]any{"model_code": nil},
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 clearing required variant value when product lacks value, got %d %s", rec.Code, rec.Body.String())
	}

	// Populate sensitive required product field via PATCH.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/products/%d", legacyProdID), map[string]any{
		"name": "Router", "category_id": catID, "default_location_id": locID, "label_print_mode": "none",
		"custom_fields": map[string]any{"model_code": "SEC-999"},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 populating required product field, got %d %s", rec.Code, rec.Body.String())
	}

	// Editing product WITHOUT re-submitting sensitive value succeeds.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/products/%d", legacyProdID), map[string]any{
		"name": "Router Pro", "category_id": catID, "default_location_id": locID, "label_print_mode": "none",
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 editing product with existing sensitive required value, got %d %s", rec.Code, rec.Body.String())
	}

	// Clearing required product field fails 422.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/products/%d", legacyProdID), map[string]any{
		"name": "Router Pro", "category_id": catID, "default_location_id": locID, "label_print_mode": "none",
		"custom_fields": map[string]any{"model_code": nil},
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 clearing required product field, got %d %s", rec.Code, rec.Body.String())
	}

	// 3. Variant on product WITH value may omit and clear override back to inherit.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", legacyProdID), map[string]any{
		"name": "Rev B",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201 creating variant inheriting required product value, got %d %s", rec.Code, rec.Body.String())
	}
	var revBResp struct{ Variant Variant }
	_ = json.Unmarshal(rec.Body.Bytes(), &revBResp)
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/variants/%d", revBResp.Variant.ID), map[string]any{
		"name": "Rev B", "custom_fields": map[string]any{"model_code": "REV-B"},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 setting variant override, got %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/variants/%d", revBResp.Variant.ID), map[string]any{
		"name": "Rev B", "custom_fields": map[string]any{"model_code": nil},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 clearing variant override when product has value, got %d %s", rec.Code, rec.Body.String())
	}

	// 4. Item create / purchase / edit / lifecycle-only undo.
	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": legacyProdID, "location_id": locID, "quantity": 1,
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 creating item without required field, got %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": legacyProdID, "location_id": locID, "quantity": 1,
		"custom_fields": map[string]any{"tested": true},
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201 creating item with required boolean field, got %d %s", rec.Code, rec.Body.String())
	}
	var newItemResp struct{ Items []Item }
	_ = json.Unmarshal(rec.Body.Bytes(), &newItemResp)
	newItemID := newItemResp.Items[0].ID

	// Editing item that has value succeeds without re-submitting; clearing fails 422.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", newItemID), map[string]any{
		"notes": "passed check",
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 editing item with existing required value, got %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", newItemID), map[string]any{
		"custom_fields": map[string]any{"tested": nil},
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 clearing required item field, got %d %s", rec.Code, rec.Body.String())
	}

	// Legacy item without value: non-lifecycle PATCH -> 422; lifecycle-only PATCH -> 200.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", legacyItemID), map[string]any{
		"notes": "should fail",
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 editing legacy item without required value, got %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", legacyItemID), map[string]any{
		"consumed_on_date": "2026-12-18", "consumed_reason": "used",
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 lifecycle-only consume patch on legacy item, got %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", legacyItemID), map[string]any{
		"consumed_on_date": nil,
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 lifecycle-only undo consume on legacy item, got %d %s", rec.Code, rec.Body.String())
	}

	// Purchase workflow: missing item field -> 422; missing new_product field -> 422; valid -> 201.
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"product_id": legacyProdID, "location_id": locID, "quantity": 1, "label_print_mode": "none",
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 purchase without required item field, got %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"new_product": map[string]any{
			"name": "Modem", "category_id": catID, "default_location_id": locID, "label_print_mode": "none",
		},
		"custom_fields": map[string]any{"tested": true},
		"location_id":   locID, "quantity": 1, "label_print_mode": "none",
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 purchase new_product without required product field, got %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"new_product": map[string]any{
			"name": "Modem", "category_id": catID, "default_location_id": locID, "label_print_mode": "none",
			"custom_fields": map[string]any{"model_code": "MOD-1"},
		},
		"variant_name":  "Black",
		"custom_fields": map[string]any{"tested": false},
		"location_id":   locID, "quantity": 1, "label_print_mode": "none",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201 purchase new_product + new variant inheriting product value, got %d %s", rec.Code, rec.Body.String())
	}

	// Shopping cart: new_product missing required product field -> 422.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"new_product": map[string]any{
			"name": "Hub", "category_id": catID, "default_location_id": locID, "label_print_mode": "none",
		},
		"quantity": 1,
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 cart add new_product without required product field, got %d %s", rec.Code, rec.Body.String())
	}
	rec = doReqWithCookie(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d?include_sensitive=true", legacyProdID), cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 interactive product detail, got %d", rec.Code)
	}
}
