package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
)

func createTestLocationForCatDefaults(t *testing.T, h http.Handler, token, name string, parentID *int64, isFreezer bool) Location {
	t.Helper()
	body := map[string]any{"name": name, "is_freezer": isFreezer}
	if parentID != nil {
		body["parent_id"] = *parentID
	}
	rec := doReq(t, h, http.MethodPost, "/api/locations", body, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create location %q expected 201, got %d: %s", name, rec.Code, rec.Body.String())
	}
	var resp struct {
		Location Location `json:"location"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode location: %v", err)
	}
	return resp.Location
}

func createTestCategoryForCatDefaults(t *testing.T, h http.Handler, token, name string, parentID *int64, defaultLocID *int64) Category {
	t.Helper()
	body := map[string]any{"name": name}
	if parentID != nil {
		body["parent_id"] = *parentID
	}
	if defaultLocID != nil {
		body["default_location_id"] = *defaultLocID
	}
	rec := doReq(t, h, http.MethodPost, "/api/categories", body, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create category %q expected 201, got %d: %s", name, rec.Code, rec.Body.String())
	}
	var resp struct {
		Category Category `json:"category"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode category: %v", err)
	}
	return resp.Category
}

func TestCategoryDefaultLocationCRUDAndInheritance(t *testing.T) {
	h, token := setupTestAuthedHandler(t)

	kitchen := createTestLocationForCatDefaults(t, h, token, "Kitchen", nil, false)
	pantry := createTestLocationForCatDefaults(t, h, token, "Pantry", &kitchen.ID, false)
	fridge := createTestLocationForCatDefaults(t, h, token, "Refrigerator", &kitchen.ID, false)
	garage := createTestLocationForCatDefaults(t, h, token, "Garage", nil, false)
	garageFridge := createTestLocationForCatDefaults(t, h, token, "Garage Fridge", &garage.ID, false)

	// Invalid default_location_id on create -> 422.
	for _, badID := range []int64{0, -1, 99999} {
		rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{
			"name":                "Bad",
			"default_location_id": badID,
		}, token)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("create with bad default_location_id=%d expected 422, got %d: %s", badID, rec.Code, rec.Body.String())
		}
	}

	// Build 3-level hierarchy: Groceries (Pantry) -> Dairy & Eggs (Refrigerator) -> Cheese (inherits Dairy/Refrigerator)
	// and Groceries -> Baking (inherits Groceries/Pantry).
	groceries := createTestCategoryForCatDefaults(t, h, token, "Groceries", nil, &pantry.ID)
	if groceries.DefaultLocationID == nil || *groceries.DefaultLocationID != pantry.ID {
		t.Fatalf("expected groceries direct default %d, got %+v", pantry.ID, groceries.DefaultLocationID)
	}
	if groceries.DefaultLocationName != "Kitchen > Pantry" || groceries.EffectiveDefaultLocationName != "Kitchen > Pantry" {
		t.Fatalf("unexpected groceries location names: direct=%q effective=%q", groceries.DefaultLocationName, groceries.EffectiveDefaultLocationName)
	}
	if groceries.DefaultLocationInherited {
		t.Fatalf("expected groceries default_location_inherited=false")
	}

	dairy := createTestCategoryForCatDefaults(t, h, token, "Dairy & Eggs", &groceries.ID, &fridge.ID)
	cheese := createTestCategoryForCatDefaults(t, h, token, "Cheese", &dairy.ID, nil)
	baking := createTestCategoryForCatDefaults(t, h, token, "Baking", &groceries.ID, nil)
	misc := createTestCategoryForCatDefaults(t, h, token, "Misc", nil, nil)

	if cheese.DefaultLocationID != nil {
		t.Fatalf("expected cheese direct default nil, got %+v", cheese.DefaultLocationID)
	}
	if cheese.EffectiveDefaultLocationID == nil || *cheese.EffectiveDefaultLocationID != fridge.ID {
		t.Fatalf("expected cheese effective default %d, got %+v", fridge.ID, cheese.EffectiveDefaultLocationID)
	}
	if !cheese.DefaultLocationInherited || cheese.EffectiveDefaultLocationName != "Kitchen > Refrigerator" {
		t.Fatalf("unexpected cheese inheritance: %+v", cheese)
	}
	if cheese.DefaultLocationSourceCategoryID == nil || *cheese.DefaultLocationSourceCategoryID != dairy.ID || cheese.DefaultLocationSourceCategoryName != "Dairy & Eggs" {
		t.Fatalf("unexpected cheese source category: id=%+v name=%q", cheese.DefaultLocationSourceCategoryID, cheese.DefaultLocationSourceCategoryName)
	}

	if baking.EffectiveDefaultLocationID == nil || *baking.EffectiveDefaultLocationID != pantry.ID || !baking.DefaultLocationInherited || baking.DefaultLocationSourceCategoryName != "Groceries" {
		t.Fatalf("unexpected baking inheritance: %+v", baking)
	}
	if misc.EffectiveDefaultLocationID != nil || misc.DefaultLocationInherited {
		t.Fatalf("expected misc unresolved default, got %+v", misc)
	}

	// Create a product in Dairy & Eggs with explicit Garage Fridge override.
	rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                "Milk",
		"category_id":         dairy.ID,
		"default_location_id": garageFridge.ID,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create Milk expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var prodResp struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	milkID := prodResp.Product.ID

	// PATCH omitting default_location_id preserves direct value.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/categories/%d", dairy.ID), map[string]any{
		"name":      "Dairy & Eggs",
		"parent_id": groceries.ID,
	}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch dairy omit expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var catResp struct {
		Category Category `json:"category"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	if catResp.Category.DefaultLocationID == nil || *catResp.Category.DefaultLocationID != fridge.ID {
		t.Fatalf("expected omitting default_location_id to preserve %d, got %+v", fridge.ID, catResp.Category.DefaultLocationID)
	}

	// PATCH invalid default_location_id -> 422.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/categories/%d", dairy.ID), map[string]any{
		"name":                "Dairy & Eggs",
		"parent_id":           groceries.ID,
		"default_location_id": 99999,
	}, token)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("patch dairy unknown loc expected 422, got %d: %s", rec.Code, rec.Body.String())
	}

	// PATCH changing default_location_id does NOT retroactively modify existing products.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/categories/%d", dairy.ID), map[string]any{
		"name":                "Dairy & Eggs",
		"parent_id":           groceries.ID,
		"default_location_id": pantry.ID,
	}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch dairy change loc expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", milkID), nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("get Milk expected 200, got %d", rec.Code)
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	if prodResp.Product.DefaultLocationID != garageFridge.ID {
		t.Fatalf("expected Milk default_location_id unchanged (%d), got %d", garageFridge.ID, prodResp.Product.DefaultLocationID)
	}

	// Restore dairy -> fridge, then clear with explicit null -> resumes inheriting from Groceries (Pantry).
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/categories/%d", dairy.ID), map[string]any{
		"name":                "Dairy & Eggs",
		"parent_id":           groceries.ID,
		"default_location_id": nil,
	}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch dairy null expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	if catResp.Category.DefaultLocationID != nil || !catResp.Category.DefaultLocationInherited || catResp.Category.EffectiveDefaultLocationID == nil || *catResp.Category.EffectiveDefaultLocationID != pantry.ID {
		t.Fatalf("expected cleared dairy to inherit Pantry, got %+v", catResp.Category)
	}

	// Reparent Cheese under Misc -> loses inherited default.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/categories/%d", cheese.ID), map[string]any{
		"name":      "Cheese",
		"parent_id": misc.ID,
	}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("reparent cheese expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	if catResp.Category.EffectiveDefaultLocationID != nil || catResp.Category.DefaultLocationInherited {
		t.Fatalf("expected reparented cheese to have no default, got %+v", catResp.Category)
	}

	// Reparent Cheese back under Groceries -> inherits Pantry again.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/categories/%d", cheese.ID), map[string]any{
		"name":      "Cheese",
		"parent_id": groceries.ID,
	}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("reparent cheese back expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	if catResp.Category.EffectiveDefaultLocationID == nil || *catResp.Category.EffectiveDefaultLocationID != pantry.ID {
		t.Fatalf("expected cheese to inherit Pantry, got %+v", catResp.Category)
	}

	// Deleting a location referenced only by a category succeeds and sets default_location_id to null.
	tempLoc := createTestLocationForCatDefaults(t, h, token, "Temp Shelf", nil, false)
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/categories/%d", dairy.ID), map[string]any{
		"name":                "Dairy & Eggs",
		"parent_id":           groceries.ID,
		"default_location_id": tempLoc.ID,
	}, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("assign temp loc expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodDelete, fmt.Sprintf("/api/locations/%d", tempLoc.ID), nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("delete location referenced only by category expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/categories/%d", dairy.ID), nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("get dairy expected 200, got %d", rec.Code)
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	if catResp.Category.DefaultLocationID != nil || !catResp.Category.DefaultLocationInherited || catResp.Category.EffectiveDefaultLocationID == nil || *catResp.Category.EffectiveDefaultLocationID != pantry.ID {
		t.Fatalf("expected dairy to fall back to Pantry after location delete, got %+v", catResp.Category)
	}
}

func TestCategoryDefaultLocationProductCreationFallback(t *testing.T) {
	h, token := setupTestAuthedHandler(t)

	kitchen := createTestLocationForCatDefaults(t, h, token, "Kitchen", nil, false)
	pantry := createTestLocationForCatDefaults(t, h, token, "Pantry", &kitchen.ID, false)
	freezer := createTestLocationForCatDefaults(t, h, token, "Freezer", &kitchen.ID, true)
	garage := createTestLocationForCatDefaults(t, h, token, "Garage", nil, false)

	groceries := createTestCategoryForCatDefaults(t, h, token, "Groceries", nil, &pantry.ID)
	baking := createTestCategoryForCatDefaults(t, h, token, "Baking", &groceries.ID, nil)
	frozen := createTestCategoryForCatDefaults(t, h, token, "Frozen Foods", &groceries.ID, &freezer.ID)
	noDefault := createTestCategoryForCatDefaults(t, h, token, "Uncategorized", nil, nil)

	// 1. POST /api/products inherits from ancestor when omitted.
	rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":        "Flour",
		"category_id": baking.ID,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/products fallback expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var prodResp struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	if prodResp.Product.DefaultLocationID != pantry.ID {
		t.Fatalf("expected Flour default_location_id=%d, got %d", pantry.ID, prodResp.Product.DefaultLocationID)
	}

	// Explicit override wins.
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                "Bulk Flour",
		"category_id":         baking.ID,
		"default_location_id": garage.ID,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/products override expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	if prodResp.Product.DefaultLocationID != garage.ID {
		t.Fatalf("expected Bulk Flour override location=%d, got %d", garage.ID, prodResp.Product.DefaultLocationID)
	}

	// No category default and omitted location -> 422.
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":        "Mystery",
		"category_id": noDefault.ID,
	}, token)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("POST /api/products without default expected 422, got %d: %s", rec.Code, rec.Body.String())
	}

	// 2. POST /api/workflows/purchase with new_product.
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"new_product": map[string]any{
			"name":        "Peas, Frozen",
			"category_id": frozen.ID,
		},
		"location_id": freezer.ID,
		"quantity":    1,
	}, token)
	if rec.Code != http.StatusCreated && rec.Code != http.StatusOK {
		t.Fatalf("purchase fallback expected 200/201, got %d: %s", rec.Code, rec.Body.String())
	}
	var purchResp struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &purchResp)
	if purchResp.Product.DefaultLocationID != freezer.ID {
		t.Fatalf("expected purchased Peas default_location_id=%d, got %d", freezer.ID, purchResp.Product.DefaultLocationID)
	}

	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"new_product": map[string]any{
			"name":        "Mystery Purchase",
			"category_id": noDefault.ID,
		},
		"location_id": freezer.ID,
		"quantity":    1,
	}, token)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("purchase without default expected 422, got %d: %s", rec.Code, rec.Body.String())
	}

	// 3. POST /api/shopping/cart with new_product.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"new_product": map[string]any{
			"name":        "Corn, Frozen",
			"category_id": frozen.ID,
		},
		"quantity": 1,
	}, token)
	if rec.Code != http.StatusCreated && rec.Code != http.StatusOK {
		t.Fatalf("cart fallback expected 200/201, got %d: %s", rec.Code, rec.Body.String())
	}
	var cartResp struct {
		CartItemID int64 `json:"cart_item_id"`
		Shopping   struct {
			CartItems []struct {
				ID                int64 `json:"id"`
				ProductID         int64 `json:"product_id"`
				DefaultLocationID int64 `json:"default_location_id"`
			} `json:"cart_items"`
		} `json:"shopping"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &cartResp)
	var foundCartLoc int64
	for _, ci := range cartResp.Shopping.CartItems {
		if ci.ID == cartResp.CartItemID {
			foundCartLoc = ci.DefaultLocationID
			break
		}
	}
	if foundCartLoc != freezer.ID {
		t.Fatalf("expected cart Corn default_location_id=%d, got %d (resp=%s)", freezer.ID, foundCartLoc, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"new_product": map[string]any{
			"name":        "Mystery Cart",
			"category_id": noDefault.ID,
		},
		"quantity": 1,
	}, token)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("cart without default expected 422, got %d: %s", rec.Code, rec.Body.String())
	}

	// 4. POST /api/shopping-list creating product by name.
	rec = doReq(t, h, http.MethodPost, "/api/shopping-list", map[string]any{
		"name":        "Berries, Frozen",
		"category_id": frozen.ID,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("shopping-list fallback expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var listResp struct {
		Item struct {
			ID int64 `json:"id"`
		} `json:"item"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &listResp)
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", listResp.Item.ID), nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("get shopping-list product expected 200, got %d", rec.Code)
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	if prodResp.Product.DefaultLocationID != freezer.ID {
		t.Fatalf("expected shopping-list Berries default_location_id=%d, got %d", freezer.ID, prodResp.Product.DefaultLocationID)
	}

	rec = doReq(t, h, http.MethodPost, "/api/shopping-list", map[string]any{
		"name":        "Mystery List Item",
		"category_id": noDefault.ID,
	}, token)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("shopping-list without default expected 422, got %d: %s", rec.Code, rec.Body.String())
	}
}
