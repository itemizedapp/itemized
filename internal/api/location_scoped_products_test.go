package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"time"
)

func createItemForLocScopeTest(t *testing.T, h http.Handler, token string, productID, locationID int64, due string, qty int) []Item {
	t.Helper()
	body := map[string]any{
		"product_id":  productID,
		"location_id": locationID,
		"quantity":    qty,
	}
	if due != "" {
		body["due_on_date"] = due
	}
	rec := doReq(t, h, http.MethodPost, "/api/items", body, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create items: expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Items []Item `json:"items"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode items: %v", err)
	}
	return resp.Items
}

func TestLocationCountsOrderingAndEmptyArray(t *testing.T) {
	h, token := setupTestAuthedHandler(t)
	cat := createTestCategoryForCatDefaults(t, h, token, "Spices", nil, nil)
	hwr := createTestLocationForCatDefaults(t, h, token, "HWR", nil, false)
	guest := createTestLocationForCatDefaults(t, h, token, "Guest Room", nil, false)
	garage := createTestLocationForCatDefaults(t, h, token, "Garage", nil, false)
	cellar := createTestLocationForCatDefaults(t, h, token, "Cellar", nil, false)

	createProd := func(name string, disableDue bool) Product {
		t.Helper()
		rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
			"name":                name,
			"category_id":         cat.ID,
			"default_location_id": hwr.ID,
			"disable_due_date":    disableDue,
		}, token)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create product %s: %d %s", name, rec.Code, rec.Body.String())
		}
		var resp struct {
			Product Product `json:"product"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatalf("decode product: %v", err)
		}
		return resp.Product
	}

	// Soonest-due location appears first even when it has fewer units;
	// secondary locations sort by count DESC, then name ASC.
	p1 := createProd("Thai Basil", false)
	createItemForLocScopeTest(t, h, token, p1.ID, guest.ID, "2026-12-05", 1)
	createItemForLocScopeTest(t, h, token, p1.ID, hwr.ID, "2026-12-20", 7)
	createItemForLocScopeTest(t, h, token, p1.ID, garage.ID, "2026-12-25", 2)
	createItemForLocScopeTest(t, h, token, p1.ID, cellar.ID, "2026-12-25", 2)

	// disable_due_date uses FIFO entry order for first location.
	p2 := createProd("Salt", true)
	createItemForLocScopeTest(t, h, token, p2.ID, cellar.ID, "2099-12-31", 1)
	createItemForLocScopeTest(t, h, token, p2.ID, hwr.ID, "2020-01-01", 3)

	// Out-of-stock product serializes non-null empty location_counts [].
	p3 := createProd("Out Of Stock", false)

	rec := doReq(t, h, http.MethodGet, "/api/products?status=all", nil, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("list products: %d %s", rec.Code, rec.Body.String())
	}
	var listRaw struct {
		Products []json.RawMessage `json:"products"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &listRaw); err != nil {
		t.Fatalf("decode raw list: %v", err)
	}
	byName := make(map[string]Product)
	for _, raw := range listRaw.Products {
		var p Product
		if err := json.Unmarshal(raw, &p); err != nil {
			t.Fatalf("decode product: %v", err)
		}
		var m map[string]json.RawMessage
		_ = json.Unmarshal(raw, &m)
		if string(m["location_counts"]) == "null" || len(m["location_counts"]) == 0 {
			t.Fatalf("product %s location_counts must be non-null JSON array, got %q", p.Name, string(m["location_counts"]))
		}
		byName[p.Name] = p
	}

	got1 := byName["Thai Basil"].LocationCounts
	want1 := []ProductLocationCount{
		{LocationID: guest.ID, LocationName: "Guest Room", Count: 1},
		{LocationID: hwr.ID, LocationName: "HWR", Count: 7},
		{LocationID: cellar.ID, LocationName: "Cellar", Count: 2},
		{LocationID: garage.ID, LocationName: "Garage", Count: 2},
	}
	if len(got1) != len(want1) {
		t.Fatalf("Thai Basil location_counts len=%d, got %+v", len(got1), got1)
	}
	for i := range want1 {
		if got1[i] != want1[i] {
			t.Fatalf("Thai Basil location_counts[%d] = %+v, want %+v", i, got1[i], want1[i])
		}
	}
	if byName["Thai Basil"].NextLocationName != "Guest Room" {
		t.Fatalf("expected next_location_name=Guest Room, got %q", byName["Thai Basil"].NextLocationName)
	}

	got2 := byName["Salt"].LocationCounts
	if len(got2) != 2 || got2[0].LocationName != "Cellar" || got2[1].LocationName != "HWR" {
		t.Fatalf("expected FIFO Salt location_counts [Cellar, HWR], got %+v", got2)
	}

	got3 := byName["Out Of Stock"].LocationCounts
	if got3 == nil || len(got3) != 0 {
		t.Fatalf("expected empty non-null location_counts for Out Of Stock, got %#v", got3)
	}

	// GET /api/products/{id} also returns non-null location_counts.
	detailRec := doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", p3.ID), nil, token)
	if detailRec.Code != http.StatusOK {
		t.Fatalf("get product detail: %d %s", detailRec.Code, detailRec.Body.String())
	}
	var detailRaw struct {
		Product map[string]json.RawMessage `json:"product"`
	}
	if err := json.Unmarshal(detailRec.Body.Bytes(), &detailRaw); err != nil {
		t.Fatalf("decode detail: %v", err)
	}
	if string(detailRaw.Product["location_counts"]) != "[]" {
		t.Fatalf("expected product detail location_counts=[], got %s", string(detailRaw.Product["location_counts"]))
	}
}

func TestListProductsLocationScopedAggregationAndFiltering(t *testing.T) {
	h, token := setupTestAuthedHandler(t)
	cat := createTestCategoryForCatDefaults(t, h, token, "Pantry Cat", nil, nil)
	hwr := createTestLocationForCatDefaults(t, h, token, "HWR", nil, false)
	guest := createTestLocationForCatDefaults(t, h, token, "Guest Room", nil, false)
	kitchen := createTestLocationForCatDefaults(t, h, token, "Kitchen", nil, false)
	fridge := createTestLocationForCatDefaults(t, h, token, "Fridge", &kitchen.ID, false)
	pantry := createTestLocationForCatDefaults(t, h, token, "Pantry", &kitchen.ID, false)
	garage := createTestLocationForCatDefaults(t, h, token, "Garage", nil, false)

	yesterday := time.Now().UTC().AddDate(0, 0, -1).Format("2006-01-02")
	later := time.Now().UTC().AddDate(0, 0, 30).Format("2006-01-02")

	createProd := func(body map[string]any) Product {
		t.Helper()
		rec := doReq(t, h, http.MethodPost, "/api/products", body, token)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create product: %d %s", rec.Code, rec.Body.String())
		}
		var resp struct {
			Product Product `json:"product"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &resp)
		return resp.Product
	}

	// Thai Basil: default HWR, 7 in HWR (overdue), 1 in Guest Room (later, opened).
	basil := createProd(map[string]any{
		"name":                "Thai Basil",
		"category_id":         cat.ID,
		"default_location_id": hwr.ID,
	})
	createItemForLocScopeTest(t, h, token, basil.ID, hwr.ID, yesterday, 7)
	guestItems := createItemForLocScopeTest(t, h, token, basil.ID, guest.ID, later, 1)
	if rec := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/open", guestItems[0].ID), nil, token); rec.Code != http.StatusOK {
		t.Fatalf("open guest item: %d %s", rec.Code, rec.Body.String())
	}

	// DefaultOnly: default Guest Room, min 3, 1 overdue item in HWR, 0 in Guest Room.
	defOnly := createProd(map[string]any{
		"name":                "Default Only",
		"category_id":         cat.ID,
		"default_location_id": guest.ID,
		"minimum_value":       3,
	})
	createItemForLocScopeTest(t, h, token, defOnly.ID, hwr.ID, yesterday, 1)

	// Oil: track_partial_stock=true, 1 opened at 50% in HWR, 1 unopened in Guest Room.
	oil := createProd(map[string]any{
		"name":                "Olive Oil",
		"category_id":         cat.ID,
		"default_location_id": hwr.ID,
		"track_partial_stock": true,
	})
	hwrOil := createItemForLocScopeTest(t, h, token, oil.ID, hwr.ID, later, 1)
	pct := 50
	if rec := doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", hwrOil[0].ID), map[string]any{
		"remaining_percent": pct,
	}, token); rec.Code != http.StatusOK {
		t.Fatalf("patch oil remaining_percent: %d %s", rec.Code, rec.Body.String())
	}
	createItemForLocScopeTest(t, h, token, oil.ID, guest.ID, later, 1)

	// Parent location product: 2 in Kitchen > Fridge, 1 in Kitchen > Pantry, 3 in Garage.
	soup := createProd(map[string]any{
		"name":                "Soup",
		"category_id":         cat.ID,
		"default_location_id": garage.ID,
	})
	createItemForLocScopeTest(t, h, token, soup.ID, fridge.ID, later, 2)
	createItemForLocScopeTest(t, h, token, soup.ID, pantry.ID, later, 1)
	createItemForLocScopeTest(t, h, token, soup.ID, garage.ID, yesterday, 3)

	getList := func(query string) ([]Product, map[string]int) {
		t.Helper()
		rec := doReq(t, h, http.MethodGet, "/api/products"+query, nil, token)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET /api/products%s: %d %s", query, rec.Code, rec.Body.String())
		}
		var resp struct {
			Products     []Product      `json:"products"`
			StatusCounts map[string]int `json:"status_counts"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatalf("decode list: %v", err)
		}
		return resp.Products, resp.StatusCounts
	}

	// Guest Room in_stock: Thai Basil (1, opened -> unopened_count 0, not overdue) and Olive Oil (effective 1).
	// Default Only MUST be excluded from in_stock, due_soon, overdue and their status_counts.
	guestInStock, guestCounts := getList(fmt.Sprintf("?status=in_stock&location_id=%d", guest.ID))
	if guestCounts["in_stock"] != 2 || guestCounts["overdue"] != 0 || guestCounts["due_soon"] != 0 || guestCounts["all"] != 3 || guestCounts["shopping_list"] != 1 {
		t.Fatalf("unexpected guest status_counts: %+v", guestCounts)
	}
	guestByName := make(map[string]Product)
	for _, p := range guestInStock {
		guestByName[p.Name] = p
	}
	if _, exists := guestByName["Default Only"]; exists {
		t.Fatalf("Default Only must not appear in Guest Room in_stock")
	}
	gotBasil := guestByName["Thai Basil"]
	if gotBasil.InStockCount != 1 || gotBasil.UnopenedCount != 0 || gotBasil.NextLocationName != "Guest Room" || gotBasil.Overdue {
		t.Fatalf("unexpected scoped Thai Basil: %+v", gotBasil)
	}
	if gotBasil.NextDueOnDate == nil || *gotBasil.NextDueOnDate != later {
		t.Fatalf("expected scoped next_due_on_date=%s, got %v", later, gotBasil.NextDueOnDate)
	}
	if len(gotBasil.LocationCounts) != 1 || gotBasil.LocationCounts[0].LocationName != "Guest Room" || gotBasil.LocationCounts[0].Count != 1 {
		t.Fatalf("unexpected scoped Thai Basil location_counts: %+v", gotBasil.LocationCounts)
	}
	gotOil := guestByName["Olive Oil"]
	if gotOil.InStockCount != 1 || gotOil.UnopenedCount != 1 || gotOil.EffectiveStockCount == nil || *gotOil.EffectiveStockCount != 1 {
		t.Fatalf("expected scoped Olive Oil effective_stock_count=1, got %+v", gotOil)
	}

	// Guest Room shopping_list includes Default Only with 0 scoped stock and household-wide low_stock_amount=2.
	guestShop, _ := getList(fmt.Sprintf("?status=shopping_list&location_id=%d", guest.ID))
	if len(guestShop) != 1 || guestShop[0].Name != "Default Only" {
		t.Fatalf("expected only Default Only in Guest Room shopping_list, got %+v", guestShop)
	}
	ds := guestShop[0]
	if ds.InStockCount != 0 || ds.UnopenedCount != 0 || ds.NextLocationName != "" || len(ds.LocationCounts) != 0 || !ds.OnShoppingList || !ds.LowStock || ds.LowStockAmount == nil || *ds.LowStockAmount != 2 {
		t.Fatalf("unexpected Default Only shopping_list fields: %+v", ds)
	}

	// Guest Room all includes all 3 candidates.
	guestAll, _ := getList(fmt.Sprintf("?status=all&location_id=%d", guest.ID))
	if len(guestAll) != 3 {
		t.Fatalf("expected 3 products in Guest Room all, got %d", len(guestAll))
	}

	// Sorting by stock when filtered uses scoped counts (not global):
	// Thai Basil (global 8, scoped 1), Default Only (global 1, scoped 0), Olive Oil (global 2, scoped 1).
	guestSorted, _ := getList(fmt.Sprintf("?status=all&location_id=%d&sort=stock", guest.ID))
	if guestSorted[0].Name != "Olive Oil" || guestSorted[1].Name != "Thai Basil" || guestSorted[2].Name != "Default Only" {
		t.Fatalf("expected scoped stock sort [Olive Oil, Thai Basil, Default Only], got [%s, %s, %s]", guestSorted[0].Name, guestSorted[1].Name, guestSorted[2].Name)
	}

	// Parent location Kitchen includes Fridge (2) and Pantry (1), excludes Garage (3).
	kitchenInStock, _ := getList(fmt.Sprintf("?status=in_stock&location_id=%d", kitchen.ID))
	if len(kitchenInStock) != 1 || kitchenInStock[0].Name != "Soup" {
		t.Fatalf("expected Soup in Kitchen, got %+v", kitchenInStock)
	}
	gotSoup := kitchenInStock[0]
	if gotSoup.InStockCount != 3 || gotSoup.Overdue {
		t.Fatalf("expected Kitchen Soup count=3 and not overdue, got %+v", gotSoup)
	}
	if len(gotSoup.LocationCounts) != 2 || gotSoup.LocationCounts[0].LocationName != "Kitchen > Fridge" || gotSoup.LocationCounts[0].Count != 2 || gotSoup.LocationCounts[1].LocationName != "Kitchen > Pantry" || gotSoup.LocationCounts[1].Count != 1 {
		t.Fatalf("unexpected Kitchen Soup location_counts: %+v", gotSoup.LocationCounts)
	}
}

func TestProductMutationsOptionalLocationScope(t *testing.T) {
	h, token := setupTestAuthedHandler(t)
	cat := createTestCategoryForCatDefaults(t, h, token, "Spices", nil, nil)
	hwr := createTestLocationForCatDefaults(t, h, token, "HWR", nil, false)
	guest := createTestLocationForCatDefaults(t, h, token, "Guest Room", nil, false)
	guestShelf := createTestLocationForCatDefaults(t, h, token, "Shelf", &guest.ID, false)
	emptyLoc := createTestLocationForCatDefaults(t, h, token, "Empty Room", nil, false)

	rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                "Cumin",
		"category_id":         cat.ID,
		"default_location_id": hwr.ID,
	}, token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product: %d %s", rec.Code, rec.Body.String())
	}
	var prodResp struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	pid := prodResp.Product.ID

	hwrItems := createItemForLocScopeTest(t, h, token, pid, hwr.ID, "2026-12-01", 2)
	guestItems := createItemForLocScopeTest(t, h, token, pid, guestShelf.ID, "2026-12-20", 2)

	// Invalid / missing location_id -> 422 on all three endpoints.
	for _, ep := range []string{"consume-next", "open-next", "consume-all"} {
		for _, bad := range []int64{0, -5, 999999} {
			r := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/%s", pid, ep), map[string]any{
				"location_id": bad,
			}, token)
			if r.Code != http.StatusUnprocessableEntity {
				t.Fatalf("%s with location_id=%d expected 422, got %d: %s", ep, bad, r.Code, r.Body.String())
			}
		}
		// Valid location with 0 matching items -> 409 Conflict.
		r := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/%s", pid, ep), map[string]any{
			"location_id": emptyLoc.ID,
		}, token)
		if r.Code != http.StatusConflict {
			t.Fatalf("%s with empty location expected 409, got %d: %s", ep, r.Code, r.Body.String())
		}
	}

	// open-next scoped to Guest Room (descendant Shelf) opens guestItems[0], leaves hwr unopened.
	openRec := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/open-next", pid), map[string]any{
		"location_id": guest.ID,
	}, token)
	if openRec.Code != http.StatusOK {
		t.Fatalf("scoped open-next: %d %s", openRec.Code, openRec.Body.String())
	}
	var openResp struct {
		Item Item `json:"item"`
	}
	_ = json.Unmarshal(openRec.Body.Bytes(), &openResp)
	if openResp.Item.ID != guestItems[0].ID {
		t.Fatalf("expected scoped open-next to open guest item %d, got %d", guestItems[0].ID, openResp.Item.ID)
	}

	// consume-next scoped to Guest Room consumes guestItems[0] (spoiled), leaves hwr untouched.
	consumeRec := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/consume-next", pid), map[string]any{
		"location_id": guest.ID,
		"reason":      "spoiled",
	}, token)
	if consumeRec.Code != http.StatusOK {
		t.Fatalf("scoped consume-next: %d %s", consumeRec.Code, consumeRec.Body.String())
	}
	var consumeResp struct {
		Item Item `json:"item"`
	}
	_ = json.Unmarshal(consumeRec.Body.Bytes(), &consumeResp)
	if consumeResp.Item.ID != guestItems[0].ID || consumeResp.Item.ConsumedReason == nil || *consumeResp.Item.ConsumedReason != "spoiled" {
		t.Fatalf("unexpected scoped consume-next item: %+v", consumeResp.Item)
	}

	// consume-all scoped to Guest Room consumes remaining guestItems[1], leaving both HWR items untouched.
	allRec := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/consume-all", pid), map[string]any{
		"location_id": guest.ID,
	}, token)
	if allRec.Code != http.StatusOK {
		t.Fatalf("scoped consume-all: %d %s", allRec.Code, allRec.Body.String())
	}
	var allResp struct {
		Items         []Item `json:"items"`
		ConsumedCount int64  `json:"consumed_count"`
	}
	_ = json.Unmarshal(allRec.Body.Bytes(), &allResp)
	if allResp.ConsumedCount != 1 || len(allResp.Items) != 1 || allResp.Items[0].ID != guestItems[1].ID {
		t.Fatalf("unexpected scoped consume-all response: %+v", allResp)
	}

	// Verify HWR items are still unopened and unconsumed, and omitted/null location_id consumes them globally.
	globalRec := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/consume-next", pid), map[string]any{
		"location_id": nil,
	}, token)
	if globalRec.Code != http.StatusOK {
		t.Fatalf("null location_id consume-next: %d %s", globalRec.Code, globalRec.Body.String())
	}
	var globalResp struct {
		Item Item `json:"item"`
	}
	_ = json.Unmarshal(globalRec.Body.Bytes(), &globalResp)
	if globalResp.Item.ID != hwrItems[0].ID {
		t.Fatalf("expected global consume-next to consume HWR item %d, got %d", hwrItems[0].ID, globalResp.Item.ID)
	}
}
