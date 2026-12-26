package api

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"itemized/internal/db"
	"itemized/internal/domain"
	"itemized/internal/printer"
)

func setupShoppingTestEnv(t *testing.T) (*Server, http.Handler, string, string) {
	t.Helper()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	srv := NewServer(conn, nil)
	h := srv.Handler()

	// Admin setup
	rec := doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email": "admin@home.local", "password": "password123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup failed: %d %s", rec.Code, rec.Body.String())
	}
	var loginResp struct {
		Token string `json:"token"`
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	if err := json.Unmarshal(rec.Body.Bytes(), &loginResp); err != nil || loginResp.Token == "" {
		t.Fatalf("admin login failed: %d %s", rec.Code, rec.Body.String())
	}
	adminToken := loginResp.Token

	// Create member user
	rec = doReq(t, h, http.MethodPost, "/api/users", map[string]any{
		"email": "member@home.local", "password": "password123", "role": "member",
	}, adminToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create member failed: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "member@home.local", "password": "password123", "mode": "bearer",
	}, "")
	var memberLogin struct {
		Token string `json:"token"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &memberLogin); err != nil || memberLogin.Token == "" {
		t.Fatalf("member login failed: %d %s", rec.Code, rec.Body.String())
	}
	return srv, h, adminToken, memberLogin.Token
}

func TestShoppingStoreLayoutsAndHierarchy(t *testing.T) {
	_, h, adminToken, memberToken := setupShoppingTestEnv(t)

	createCat := func(name string, parentID *int64) int64 {
		body := map[string]any{"name": name}
		if parentID != nil {
			body["parent_id"] = *parentID
		}
		rec := doReq(t, h, http.MethodPost, "/api/categories", body, adminToken)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create cat %s: %d %s", name, rec.Code, rec.Body.String())
		}
		var out struct {
			Category struct{ ID int64 } `json:"category"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.Category.ID
	}
	dairyID := createCat("Dairy", nil)
	cheeseID := createCat("Cheese", &dairyID)
	produceID := createCat("Produce", nil)
	bakeryID := createCat("Bakery", nil)

	rec := doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Fridge"}, adminToken)
	var locOut struct {
		Location struct{ ID int64 } `json:"location"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &locOut)
	fridgeID := locOut.Location.ID

	// Member creates a shared Store Layout: Bakery first, Produce second, Dairy excluded.
	rec = doReq(t, h, http.MethodPost, "/api/store-layouts", map[string]any{
		"name": "Costco",
		"categories": []map[string]any{
			{"category_id": bakeryID, "sort_order": 1, "excluded": false},
			{"category_id": produceID, "sort_order": 2, "excluded": false},
			{"category_id": dairyID, "sort_order": 3, "excluded": true},
		},
	}, memberToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("member create store layout failed: %d %s", rec.Code, rec.Body.String())
	}
	var layoutResp struct {
		StoreLayout StoreLayout `json:"store_layout"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &layoutResp)
	layoutID := layoutResp.StoreLayout.ID

	// Create a new category AFTER saving layout.
	newCatID := createCat("Snacks", nil)

	createShoppingProd := func(name string, catID int64) int64 {
		rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
			"name":                            name,
			"category_id":                     catID,
			"default_location_id":             fridgeID,
			"manually_added_to_shopping_list": true,
		}, adminToken)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create prod %s: %d %s", name, rec.Code, rec.Body.String())
		}
		var out struct {
			Product struct{ ID int64 } `json:"product"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.Product.ID
	}
	createShoppingProd("Cheddar", cheeseID)
	createShoppingProd("Apples", produceID)
	createShoppingProd("Sourdough", bakeryID)
	createShoppingProd("Pretzels", newCatID)

	// Zero-setup All view includes all 4 categories sorted alphabetically.
	rec = doReq(t, h, http.MethodGet, "/api/shopping", nil, adminToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/shopping failed: %d %s", rec.Code, rec.Body.String())
	}
	var allResp struct {
		Shopping ShoppingState `json:"shopping"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &allResp)
	if allResp.Shopping.StoreLayout != nil || len(allResp.Shopping.Groups) != 4 || allResp.Shopping.Counts.ToBuy != 4 {
		t.Fatalf("expected All view with 4 groups and 4 to_buy, got layout=%v groups=%d to_buy=%d",
			allResp.Shopping.StoreLayout, len(allResp.Shopping.Groups), allResp.Shopping.Counts.ToBuy)
	}

	// Layout view orders Bakery -> Produce -> Snacks (unordered); Cheese excluded via Dairy parent.
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/shopping?store_layout_id=%d", layoutID), nil, memberToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/shopping with layout failed: %d %s", rec.Code, rec.Body.String())
	}
	var layoutViewResp struct {
		Shopping ShoppingState `json:"shopping"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &layoutViewResp)
	if layoutViewResp.Shopping.StoreLayout == nil || layoutViewResp.Shopping.StoreLayout.ID != layoutID {
		t.Fatalf("expected active store layout %d, got %+v", layoutID, layoutViewResp.Shopping.StoreLayout)
	}
	if len(layoutViewResp.Shopping.Groups) != 3 {
		t.Fatalf("expected 3 groups (Bakery, Produce, Snacks), got %d: %+v", len(layoutViewResp.Shopping.Groups), layoutViewResp.Shopping.Groups)
	}
	if layoutViewResp.Shopping.Groups[0].CategoryID != bakeryID ||
		layoutViewResp.Shopping.Groups[1].CategoryID != produceID ||
		layoutViewResp.Shopping.Groups[2].CategoryID != newCatID || !layoutViewResp.Shopping.Groups[2].Unordered {
		t.Fatalf("unexpected group order: %+v", layoutViewResp.Shopping.Groups)
	}

	// Deleting a store layout succeeds immediately without session lock, and ?store_layout_id=<deleted> falls back to All.
	rec = doReq(t, h, http.MethodDelete, fmt.Sprintf("/api/store-layouts/%d", layoutID), nil, memberToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("delete layout expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/shopping?store_layout_id=%d", layoutID), nil, adminToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/shopping after layout delete expected 200 fallback, got %d", rec.Code)
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &allResp)
	if allResp.Shopping.StoreLayout != nil || len(allResp.Shopping.Groups) != 4 {
		t.Fatalf("expected fallback to All view after layout delete, got layout=%v groups=%d",
			allResp.Shopping.StoreLayout, len(allResp.Shopping.Groups))
	}
}

func TestShoppingSSESync(t *testing.T) {
	_, h, adminToken, memberToken := setupShoppingTestEnv(t)

	rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Dairy"}, adminToken)
	var catOut struct{ Category struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &catOut)
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Fridge"}, adminToken)
	var locOut struct{ Location struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &locOut)
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                "Milk",
		"category_id":         catOut.Category.ID,
		"default_location_id": locOut.Location.ID,
	}, adminToken)
	var prodOut struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &prodOut)

	ts := httptest.NewServer(h)
	defer ts.Close()

	subscribe := func(token string) (*http.Response, context.CancelFunc) {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		req, _ := http.NewRequestWithContext(ctx, http.MethodGet, ts.URL+"/api/shopping/events", nil)
		req.Header.Set("Authorization", "Bearer "+token)
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			cancel()
			t.Fatalf("sse connect failed: %v", err)
		}
		if resp.StatusCode != http.StatusOK {
			cancel()
			t.Fatalf("sse status %d", resp.StatusCode)
		}
		return resp, cancel
	}

	resp1, cancel1 := subscribe(adminToken)
	defer cancel1()
	defer resp1.Body.Close()

	resp2, cancel2 := subscribe(memberToken)
	defer cancel2()
	defer resp2.Body.Close()

	r1 := bufio.NewReader(resp1.Body)
	r2 := bufio.NewReader(resp2.Body)

	if line, err := r1.ReadString('\n'); err != nil || !strings.HasPrefix(line, ": connected") {
		t.Fatalf("client 1 expected connected comment, got %q (err=%v)", line, err)
	}
	if line, err := r2.ReadString('\n'); err != nil || !strings.HasPrefix(line, ": connected") {
		t.Fatalf("client 2 expected connected comment, got %q (err=%v)", line, err)
	}

	readEvent := func(br *bufio.Reader) string {
		for {
			line, err := br.ReadString('\n')
			if err != nil {
				t.Fatalf("read sse event failed: %v", err)
			}
			if strings.HasPrefix(line, "event: ") {
				return strings.TrimSpace(strings.TrimPrefix(line, "event: "))
			}
		}
	}

	// Cart mutation broadcasts cart_updated to both subscribers.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"product_id": prodOut.Product.ID,
		"quantity":   1,
	}, adminToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("add cart failed: %d %s", rec.Code, rec.Body.String())
	}
	if ev := readEvent(r1); ev != "cart_updated" {
		t.Fatalf("client 1 expected cart_updated, got %q", ev)
	}
	if ev := readEvent(r2); ev != "cart_updated" {
		t.Fatalf("client 2 expected cart_updated, got %q", ev)
	}

	// Home Assistant check-off on /api/shopping-list also broadcasts over /api/shopping/events.
	rec = doReq(t, h, http.MethodPut, fmt.Sprintf("/api/shopping-list/%d", prodOut.Product.ID), map[string]any{
		"checked": true,
	}, memberToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("shopping-list check failed: %d %s", rec.Code, rec.Body.String())
	}
	if ev := readEvent(r1); ev != "shopping_updated" {
		t.Fatalf("client 1 expected shopping_updated, got %q", ev)
	}
}

func TestShoppingFullLifecycleAutoMergeCommitPrintAndPutAway(t *testing.T) {
	srv, h, adminToken, memberToken := setupShoppingTestEnv(t)

	// Register fake IPP printer + browser_pdf printer.
	drv := &fakeDriver{}
	srv.Printer.RegisterDriver(printer.DriverIPPZPL, drv)

	rec := doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Zebra", "driver": "ipp_zpl", "endpoint": "http://127.0.0.1:631/ipp/print", "enabled": true,
	}, adminToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create ipp printer: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Browser PDF", "driver": "browser_pdf", "enabled": true,
	}, adminToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create browser_pdf printer: %d %s", rec.Code, rec.Body.String())
	}
	var browserResp struct {
		Printer PrinterRecord `json:"printer"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &browserResp)
	browserPrinterID := browserResp.Printer.ID

	// Seed category and locations (Fridge, Chest Freezer).
	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Meat"}, adminToken)
	var catOut struct{ Category struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &catOut)
	catID := catOut.Category.ID

	createLoc := func(name string, freezer bool) int64 {
		rec := doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": name, "is_freezer": freezer}, adminToken)
		var out struct{ Location struct{ ID int64 } }
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.Location.ID
	}
	fridgeID := createLoc("Fridge", false)
	freezerID := createLoc("Chest Freezer", true)

	// Product 1: Chicken (default Fridge, default_due_days=7, freeze=365, min=3, manual=true, per_item)
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                            "Chicken Breast",
		"category_id":                     catID,
		"default_location_id":             fridgeID,
		"default_due_days":                7,
		"default_due_days_on_freeze":      365,
		"default_due_days_on_thaw":        3,
		"minimum_value":                   3,
		"manually_added_to_shopping_list": true,
		"label_print_mode":                "per_item",
	}, adminToken)
	var p1Out struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &p1Out)
	chickenID := p1Out.Product.ID

	// Product 2: Frozen Peas (default Chest Freezer, default_due_days=14, freeze=180, thaw=4, single label)
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                            "Frozen Peas",
		"category_id":                     catID,
		"default_location_id":             freezerID,
		"default_due_days":                14,
		"default_due_days_on_freeze":      180,
		"default_due_days_on_thaw":        4,
		"manually_added_to_shopping_list": true,
		"label_print_mode":                "single",
	}, adminToken)
	var p2Out struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &p2Out)
	peasID := p2Out.Product.ID

	// Dismiss Peas ("Hide for now"), verify it moves to dismissed_items without clearing product's manual flag.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/dismiss", map[string]any{"product_id": peasID}, memberToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("dismiss failed: %d", rec.Code)
	}
	var disResp struct {
		Shopping ShoppingState `json:"shopping"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &disResp)
	if len(disResp.Shopping.DismissedItems) != 1 || disResp.Shopping.DismissedItems[0].ProductID != peasID {
		t.Fatalf("expected peas dismissed, got %+v", disResp.Shopping.DismissedItems)
	}
	// Undismiss Peas
	rec = doReq(t, h, http.MethodDelete, fmt.Sprintf("/api/shopping/dismiss/%d", peasID), nil, memberToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("undismiss failed: %d", rec.Code)
	}

	// Quick-add Chicken (qty=3, details_confirmed=false via /api/shopping-list).
	rec = doReq(t, h, http.MethodPut, fmt.Sprintf("/api/shopping-list/%d", chickenID), map[string]any{
		"checked": true,
	}, memberToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("quick check chicken failed: %d %s", rec.Code, rec.Body.String())
	}

	// Scan 1 unit of Chicken with details_confirmed=true -> auto-merges by decrementing unreviewed 3 -> 2!
	today := todayUTC()
	entered10 := today.AddDate(0, 0, 10).Format(domain.DateLayout)
	expected365 := today.AddDate(0, 0, 365).Format(domain.DateLayout)

	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"product_id":       chickenID,
		"quantity":         1,
		"due_on_date":      entered10,
		"going_to_freezer": true,
	}, memberToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("stage chicken failed: %d %s", rec.Code, rec.Body.String())
	}
	var cartResp struct {
		CartItemID int64         `json:"cart_item_id"`
		Shopping   ShoppingState `json:"shopping"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &cartResp)
	if len(drv.jobs) != 0 {
		t.Fatalf("expected 0 print jobs while in cart, got %d", len(drv.jobs))
	}
	if cartResp.Shopping.Counts.InCart != 2 || cartResp.Shopping.Counts.NeedsDetails != 1 {
		t.Fatalf("expected 2 cart entries (1 confirmed + 1 unreviewed) and 1 needs_details, got counts=%+v", cartResp.Shopping.Counts)
	}
	// Unreviewed entry must float to index 0; confirmed entry is index 1, totaling 3 units.
	if cartResp.Shopping.CartItems[0].DetailsConfirmed || cartResp.Shopping.CartItems[0].Quantity != 2 || cartResp.Shopping.CartItems[1].Quantity != 1 {
		t.Fatalf("expected unreviewed qty=2 first and confirmed qty=1 second, got %+v", cartResp.Shopping.CartItems)
	}

	// Confirm the remaining 2 unreviewed chicken by scanning 2 units -> replaces unreviewed row!
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"product_id":       chickenID,
		"quantity":         2,
		"due_on_date":      entered10,
		"going_to_freezer": true,
	}, adminToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("auto-merge replace failed: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &cartResp)
	if cartResp.Shopping.Counts.NeedsDetails != 0 || cartResp.Shopping.Counts.InCart != 2 {
		t.Fatalf("expected 0 needs_details and 2 in_cart entries after full auto-merge, got %+v", cartResp.Shopping.Counts)
	}
	if len(cartResp.Shopping.CartItems) != 2 || cartResp.Shopping.CartItems[0].Quantity+cartResp.Shopping.CartItems[1].Quantity != 3 {
		t.Fatalf("expected 2 confirmed cart entries totaling 3 units, got %+v", cartResp.Shopping.CartItems)
	}
	// Delete the first confirmed entry so total chicken is 2, matching the rest of the lifecycle check.
	rec = doReq(t, h, http.MethodDelete, fmt.Sprintf("/api/shopping/cart/%d", cartResp.Shopping.CartItems[0].ID), nil, adminToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("delete cart item failed: %d %s", rec.Code, rec.Body.String())
	}
	var updResp struct {
		Shopping ShoppingState `json:"shopping"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &updResp)
	if updResp.Shopping.CartItems[0].EffectiveDueOnDate == nil || *updResp.Shopping.CartItems[0].EffectiveDueOnDate != expected365 {
		t.Fatalf("expected effective due %s, got %v", expected365, updResp.Shopping.CartItems[0].EffectiveDueOnDate)
	}

	// Stage Frozen Peas with going_to_freezer=false (overriding freezer default!) -> keeps non-freezer due (+14d).
	expectedPeas14 := today.AddDate(0, 0, 14).Format(domain.DateLayout)
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"product_id":       peasID,
		"quantity":         1,
		"going_to_freezer": false,
	}, memberToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("stage peas failed: %d %s", rec.Code, rec.Body.String())
	}

	// Stage an unknown barcode as a brand-new product -> creates catalog product immediately, stages item.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"new_product": map[string]any{
			"name":                "Artisan Salami",
			"category_id":         catID,
			"default_location_id": fridgeID,
			"label_print_mode":    "none",
		},
		"barcode":  "012345678905",
		"quantity": 1,
	}, adminToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("stage new product failed: %d %s", rec.Code, rec.Body.String())
	}

	// Also dismiss a product before commit to confirm commit clears dismissals.
	_ = doReq(t, h, http.MethodPost, "/api/shopping/dismiss", map[string]any{"product_id": chickenID}, adminToken)

	// Commit cart!
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart/commit", nil, adminToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("commit failed: %d %s", rec.Code, rec.Body.String())
	}
	var commitResp struct {
		Shopping       ShoppingState `json:"shopping"`
		CommittedItems []Item        `json:"committed_items"`
		PDFURLs        []string      `json:"pdf_urls"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &commitResp)
	if len(commitResp.CommittedItems) != 4 { // 2 chicken + 1 peas + 1 salami
		t.Fatalf("expected 4 committed items, got %d", len(commitResp.CommittedItems))
	}
	if len(commitResp.Shopping.CartItems) != 0 || len(commitResp.Shopping.DismissedItems) != 0 || len(commitResp.Shopping.PutAwayItems) != 4 {
		t.Fatalf("expected empty cart/dismissals and 4 put_away items, got cart=%d dismissed=%d put_away=%d",
			len(commitResp.Shopping.CartItems), len(commitResp.Shopping.DismissedItems), len(commitResp.Shopping.PutAwayItems))
	}
	// 2 per_item labels for chicken + 1 single product label for peas = 3 network jobs on resolved LAN printer (no pdf_urls broadcast).
	if len(drv.jobs) != 3 {
		t.Fatalf("expected 3 print jobs on commit, got %d", len(drv.jobs))
	}
	if len(commitResp.PDFURLs) != 0 {
		t.Fatalf("expected no pdf_urls when resolved printer is LAN, got %+v", commitResp.PDFURLs)
	}
	// Verify consolidated mixed batch PDF endpoint directly with browser_pdf printer_id.
	batchEntries := fmt.Sprintf("item:%d,product:%d", commitResp.CommittedItems[0].ID, peasID)
	batchURL := fmt.Sprintf("/api/labels/batch/pdf?entries=%s&printer_id=%d", batchEntries, browserPrinterID)
	pdfRec := doReq(t, h, http.MethodGet, batchURL, nil, adminToken)
	if pdfRec.Code != http.StatusOK || !strings.HasPrefix(pdfRec.Body.String(), "%PDF-") {
		t.Fatalf("expected valid PDF from batch URL, got %d", pdfRec.Code)
	}

	// Duplicate/empty commit must return 409 Conflict.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart/commit", nil, memberToken)
	if rec.Code != http.StatusConflict {
		t.Fatalf("expected 409 on empty/duplicate commit, got %d", rec.Code)
	}

	// Verify manually_added_to_shopping_list was cleared on chicken & peas.
	p1After, _ := srv.getProductByID(context.Background(), chickenID)
	if p1After.ManuallyAddedToShoppingList {
		t.Fatalf("expected chicken manual shopping list flag cleared")
	}

	// Find committed item IDs by product.
	var chickenItemIDs []int64
	var peasItemID, salamiItemID int64
	for _, it := range commitResp.CommittedItems {
		switch it.ProductID {
		case chickenID:
			chickenItemIDs = append(chickenItemIDs, it.ID)
			if it.DueOnDate == nil || *it.DueOnDate != expected365 {
				t.Fatalf("expected committed chicken due %s, got %v", expected365, it.DueOnDate)
			}
		case peasID:
			peasItemID = it.ID
			if it.DueOnDate == nil || *it.DueOnDate != expectedPeas14 {
				t.Fatalf("expected committed peas due %s, got %v", expectedPeas14, it.DueOnDate)
			}
		default:
			salamiItemID = it.ID
		}
	}

	// Transfer Chicken (going_to_freezer=true) to Chest Freezer -> NO reprint!
	jobsBefore := len(drv.jobs)
	rec = doReq(t, h, http.MethodPost, "/api/shopping/put-away/transfer", map[string]any{
		"item_ids":    chickenItemIDs,
		"location_id": freezerID,
	}, adminToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("transfer chicken failed: %d %s", rec.Code, rec.Body.String())
	}
	if len(drv.jobs) != jobsBefore {
		t.Fatalf("expected NO reprint transferring going_to_freezer=true chicken to freezer, got %d new jobs", len(drv.jobs)-jobsBefore)
	}

	// Transfer Frozen Peas (default=freezer, going_to_freezer=false) to Fridge -> must NOT apply thaw due date and must NOT reprint!
	rec = doReq(t, h, http.MethodPost, "/api/shopping/put-away/transfer", map[string]any{
		"item_ids":    []int64{peasItemID},
		"location_id": fridgeID,
	}, memberToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("transfer peas failed: %d %s", rec.Code, rec.Body.String())
	}
	peasAfter, _ := srv.getItemByID(context.Background(), peasItemID)
	if peasAfter.DueOnDate == nil || *peasAfter.DueOnDate != expectedPeas14 {
		t.Fatalf("expected peas due date unchanged (%s), got %v", expectedPeas14, peasAfter.DueOnDate)
	}
	if len(drv.jobs) != jobsBefore {
		t.Fatalf("expected NO reprint for peas, got %d new jobs", len(drv.jobs)-jobsBefore)
	}

	// Click Done with Salami still remaining -> clears put_away queue while keeping Salami in default location!
	_ = salamiItemID
	rec = doReq(t, h, http.MethodPost, "/api/shopping/put-away/done", nil, adminToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("put-away done failed: %d %s", rec.Code, rec.Body.String())
	}
	var doneResp struct {
		Shopping ShoppingState `json:"shopping"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &doneResp)
	if doneResp.Shopping.Counts.PutAway != 0 {
		t.Fatalf("expected 0 put_away items after Done, got %d", doneResp.Shopping.Counts.PutAway)
	}
	salamiAfter, _ := srv.getItemByID(context.Background(), salamiItemID)
	if salamiAfter == nil || salamiAfter.LocationID == nil || *salamiAfter.LocationID != fridgeID {
		t.Fatalf("expected salami to stay in default location %d, got %+v", fridgeID, salamiAfter)
	}
}

func TestShoppingClearCartAndEnrichWithScan(t *testing.T) {
	srv, h, adminToken, _ := setupShoppingTestEnv(t)

	rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry"}, adminToken)
	var catOut struct{ Category struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &catOut)
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Shelf"}, adminToken)
	var locOut struct{ Location struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &locOut)

	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                "Oats",
		"category_id":         catOut.Category.ID,
		"default_location_id": locOut.Location.ID,
	}, adminToken)
	var pOut struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &pOut)

	// Quick add unreviewed item.
	rec = doReq(t, h, http.MethodPut, fmt.Sprintf("/api/shopping-list/%d", pOut.Product.ID), map[string]any{"checked": true}, adminToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("check failed: %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodGet, "/api/shopping", nil, adminToken)
	var stateResp struct {
		Shopping ShoppingState `json:"shopping"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &stateResp)
	if len(stateResp.Shopping.CartItems) != 1 || stateResp.Shopping.CartItems[0].DetailsConfirmed {
		t.Fatalf("expected 1 unreviewed cart item, got %+v", stateResp.Shopping.CartItems)
	}
	cartID := stateResp.Shopping.CartItems[0].ID

	// Enrich via PATCH with variant + barcode + details_confirmed=true.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/shopping/cart/%d", cartID), map[string]any{
		"variant_name":      "32 oz",
		"barcode":           "099887766554",
		"barcode_quantity":  1,
		"quantity":          2,
		"details_confirmed": true,
	}, adminToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("enrich patch failed: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &stateResp)
	if !stateResp.Shopping.CartItems[0].DetailsConfirmed || stateResp.Shopping.CartItems[0].VariantName != "32 oz" || stateResp.Shopping.CartItems[0].Quantity != 2 {
		t.Fatalf("expected enriched cart item, got %+v", stateResp.Shopping.CartItems[0])
	}
	var barcodeCount int
	_ = srv.DB.QueryRow(`SELECT COUNT(1) FROM barcodes WHERE barcode = '099887766554'`).Scan(&barcodeCount)
	if barcodeCount != 1 {
		t.Fatalf("expected barcode saved during enrichment, got %d", barcodeCount)
	}

	// Clear Cart discards cart without creating inventory.
	rec = doReq(t, h, http.MethodDelete, "/api/shopping/cart", nil, adminToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("clear cart failed: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &stateResp)
	if len(stateResp.Shopping.CartItems) != 0 {
		t.Fatalf("expected empty cart after clear, got %d", len(stateResp.Shopping.CartItems))
	}
}

func TestShoppingCartRejectsVariantFromAnotherProduct(t *testing.T) {
	srv, h, adminToken, _ := setupShoppingTestEnv(t)

	rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry"}, adminToken)
	var catOut struct{ Category struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &catOut)
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Shelf"}, adminToken)
	var locOut struct{ Location struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &locOut)

	createProduct := func(name string) int64 {
		rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
			"name":                name,
			"category_id":         catOut.Category.ID,
			"default_location_id": locOut.Location.ID,
		}, adminToken)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create product %s: %d %s", name, rec.Code, rec.Body.String())
		}
		var out struct{ Product Product }
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.Product.ID
	}
	productA := createProduct("Oats")
	productB := createProduct("Flour")

	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", productB), map[string]any{"name": "1 kg"}, adminToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create variant: %d %s", rec.Code, rec.Body.String())
	}
	var variantOut struct{ Variant Variant }
	_ = json.Unmarshal(rec.Body.Bytes(), &variantOut)
	variantB := variantOut.Variant.ID

	// Adding a cart row for product A with product B's variant must be rejected before any write.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"product_id": productA,
		"variant_id": variantB,
		"barcode":    "0123456789012",
	}, adminToken)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for mismatched variant, got %d %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "variant does not belong to product") {
		t.Fatalf("expected mismatched variant error, got %s", rec.Body.String())
	}
	var cartCount, barcodeCount int
	_ = srv.DB.QueryRow(`SELECT COUNT(1) FROM shopping_cart_items`).Scan(&cartCount)
	if cartCount != 0 {
		t.Fatalf("expected no cart rows written for rejected add, got %d", cartCount)
	}
	_ = srv.DB.QueryRow(`SELECT COUNT(1) FROM barcodes WHERE barcode = ?`, "0123456789012").Scan(&barcodeCount)
	if barcodeCount != 0 {
		t.Fatalf("expected no barcode written for rejected add, got %d", barcodeCount)
	}

	// The update path must reject the same mismatch and leave the cart row untouched.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"product_id":        productA,
		"quantity":          1,
		"details_confirmed": false,
	}, adminToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("add cart item: %d %s", rec.Code, rec.Body.String())
	}
	var cartResp struct {
		CartItemID int64 `json:"cart_item_id"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &cartResp)
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/shopping/cart/%d", cartResp.CartItemID), map[string]any{
		"variant_id":        variantB,
		"barcode":           "0123456789013",
		"details_confirmed": true,
	}, adminToken)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for mismatched variant update, got %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, "/api/shopping", nil, adminToken)
	var stateResp struct {
		Shopping ShoppingState `json:"shopping"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &stateResp)
	if len(stateResp.Shopping.CartItems) != 1 {
		t.Fatalf("expected 1 cart item, got %d", len(stateResp.Shopping.CartItems))
	}
	item := stateResp.Shopping.CartItems[0]
	if item.VariantID != nil || item.DetailsConfirmed {
		t.Fatalf("expected cart item unchanged after rejected update, got %+v", item)
	}
	_ = srv.DB.QueryRow(`SELECT COUNT(1) FROM barcodes WHERE barcode = ?`, "0123456789013").Scan(&barcodeCount)
	if barcodeCount != 0 {
		t.Fatalf("expected no barcode written for rejected update, got %d", barcodeCount)
	}
}

type cancelOnFirstPrintDriver struct {
	cancel     context.CancelFunc
	printCalls int
	mediaCalls int
	ctxErrs    []error
}

func (d *cancelOnFirstPrintDriver) Print(ctx context.Context, _ printer.PrinterConfig, _ *printer.RenderedLabel) error {
	d.printCalls++
	if d.printCalls == 1 && d.cancel != nil {
		d.cancel()
	}
	d.ctxErrs = append(d.ctxErrs, ctx.Err())
	return ctx.Err()
}

func (d *cancelOnFirstPrintDriver) MediaReady(_ context.Context, _ string) (string, error) {
	d.mediaCalls++
	return "na_label_2.25x1.25in", nil
}

func TestShoppingCommitSingleMediaReadyAndDetachedContext(t *testing.T) {
	srv, h, adminToken, _ := setupShoppingTestEnv(t)

	reqCtx, cancelReq := context.WithCancel(context.Background())
	defer cancelReq()

	drv := &cancelOnFirstPrintDriver{cancel: cancelReq}
	srv.Printer.RegisterDriver(printer.DriverIPPZPL, drv)

	doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Zebra ZSB", "driver": "ipp_zpl", "endpoint": "http://192.168.1.50:631/ipp/print",
		"enabled": true, "auto_detect_media": true,
	}, adminToken)

	rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Dairy"}, adminToken)
	var catOut struct{ Category struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &catOut)
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Fridge"}, adminToken)
	var locOut struct{ Location struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &locOut)

	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Milk, Whole", "category_id": catOut.Category.ID,
		"default_location_id": locOut.Location.ID, "label_print_mode": "per_item",
	}, adminToken)
	var pOut struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &pOut)

	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"product_id": pOut.Product.ID, "quantity": 3,
	}, adminToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("stage failed: %d %s", rec.Code, rec.Body.String())
	}

	req := httptest.NewRequest(http.MethodPost, "/api/shopping/cart/commit", nil).WithContext(reqCtx)
	req.Header.Set("Authorization", "Bearer "+adminToken)
	commitRec := httptest.NewRecorder()
	h.ServeHTTP(commitRec, req)

	if reqCtx.Err() == nil {
		t.Fatalf("expected simulated client request context to be canceled during print #1")
	}
	if drv.mediaCalls != 1 {
		t.Fatalf("expected exactly 1 MediaReady probe across 3-label commit, got %d", drv.mediaCalls)
	}
	if drv.printCalls != 3 {
		t.Fatalf("expected all 3 labels printed despite client disconnect, got %d", drv.printCalls)
	}
	for i, ce := range drv.ctxErrs {
		if ce != nil {
			t.Fatalf("label #%d received canceled context error: %v", i+1, ce)
		}
	}
}

func TestShoppingCartStoreAndUnitPriceLifecycle(t *testing.T) {
	_, h, adminToken, memberToken := setupShoppingTestEnv(t)

	rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Dairy"}, adminToken)
	var catOut struct{ Category struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &catOut)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Fridge"}, adminToken)
	var locOut struct{ Location struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &locOut)

	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                "Yogurt, Greek",
		"category_id":         catOut.Category.ID,
		"default_location_id": locOut.Location.ID,
		"label_print_mode":    "none",
	}, adminToken)
	var pOut struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &pOut)

	// Create two stores with name only (no aisle layout rules required).
	rec = doReq(t, h, http.MethodPost, "/api/store-layouts", map[string]any{"name": "Trader Joe's", "categories": []any{}}, memberToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create store 1: %d %s", rec.Code, rec.Body.String())
	}
	var s1 struct {
		StoreLayout StoreLayout `json:"store_layout"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &s1)

	rec = doReq(t, h, http.MethodPost, "/api/store-layouts", map[string]any{"name": "Costco", "categories": []any{}}, memberToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create store 2: %d %s", rec.Code, rec.Body.String())
	}
	var s2 struct {
		StoreLayout StoreLayout `json:"store_layout"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &s2)

	// Reject negative item_price_cents and unknown store_id on POST /api/shopping/cart.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"product_id":       pOut.Product.ID,
		"quantity":         1,
		"item_price_cents": -50,
	}, memberToken)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for negative item_price_cents, got %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"product_id": pOut.Product.ID,
		"quantity":   1,
		"store_id":   999999,
	}, memberToken)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for unknown store_id, got %d", rec.Code)
	}

	// Stage cart item with store_id and item_price_cents.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"product_id":        pOut.Product.ID,
		"quantity":          3,
		"store_id":          s1.StoreLayout.ID,
		"item_price_cents":  399,
		"details_confirmed": false,
	}, memberToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("stage cart item: %d %s", rec.Code, rec.Body.String())
	}
	var addOut struct {
		CartItemID int64         `json:"cart_item_id"`
		Shopping   ShoppingState `json:"shopping"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &addOut)
	if len(addOut.Shopping.CartItems) != 1 ||
		addOut.Shopping.CartItems[0].StoreID == nil || *addOut.Shopping.CartItems[0].StoreID != s1.StoreLayout.ID ||
		addOut.Shopping.CartItems[0].StoreName != "Trader Joe's" ||
		addOut.Shopping.CartItems[0].ItemPriceCents == nil || *addOut.Shopping.CartItems[0].ItemPriceCents != 399 {
		t.Fatalf("unexpected staged cart item: %+v", addOut.Shopping.CartItems)
	}

	// PATCH validation: negative price and unknown store return 422.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/shopping/cart/%d", addOut.CartItemID), map[string]any{
		"item_price_cents": -1,
	}, memberToken)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on PATCH negative price, got %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/shopping/cart/%d", addOut.CartItemID), map[string]any{
		"store_id": 888888,
	}, memberToken)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on PATCH unknown store, got %d", rec.Code)
	}

	// PATCH updates store_id and item_price_cents, and clearing works with null.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/shopping/cart/%d", addOut.CartItemID), map[string]any{
		"store_id":          s2.StoreLayout.ID,
		"item_price_cents":  249,
		"details_confirmed": true,
	}, memberToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH cart item: %d %s", rec.Code, rec.Body.String())
	}
	var patchOut struct {
		Shopping ShoppingState `json:"shopping"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &patchOut)
	ci := patchOut.Shopping.CartItems[0]
	if ci.StoreID == nil || *ci.StoreID != s2.StoreLayout.ID || ci.StoreName != "Costco" || ci.ItemPriceCents == nil || *ci.ItemPriceCents != 249 {
		t.Fatalf("unexpected patched cart item: %+v", ci)
	}

	// Commit propagates store_id and item_price_cents onto all 3 created items.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart/commit", map[string]any{}, memberToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("commit cart: %d %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", pOut.Product.ID), nil, memberToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET product: %d %s", rec.Code, rec.Body.String())
	}
	var prodResp struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	if len(prodResp.Items) != 3 {
		t.Fatalf("expected 3 committed items, got %d", len(prodResp.Items))
	}
	for i, it := range prodResp.Items {
		if it.StoreID == nil || *it.StoreID != s2.StoreLayout.ID || it.StoreName != "Costco" || it.PriceCents == nil || *it.PriceCents != 249 {
			t.Fatalf("item %d missing propagated store/price: %+v", i, it)
		}
	}
}

func TestShoppingPatchListNeededQuantity(t *testing.T) {
	e := newShoppingListTestEnv(t)

	findView := func(state ShoppingState, productID int64) ShoppingListItemView {
		t.Helper()
		for _, g := range state.Groups {
			for _, it := range g.Items {
				if it.ProductID == productID {
					return it
				}
			}
		}
		t.Fatalf("product %d not present in shopping state", productID)
		return ShoppingListItemView{}
	}
	quantityOf := func(productID int64) int {
		t.Helper()
		var q int
		if err := e.conn.QueryRow(`SELECT COALESCE(shopping_list_quantity, -1) FROM products WHERE id = ?`, productID).Scan(&q); err != nil {
			t.Fatalf("load shopping_list_quantity for %d: %v", productID, err)
		}
		return q
	}
	getShopping := func() ShoppingState {
		t.Helper()
		rec := doReq(t, e.h, http.MethodGet, "/api/shopping", nil, e.tok)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET /api/shopping expected 200, got %d: %s", rec.Code, rec.Body.String())
		}
		var resp struct {
			Shopping ShoppingState `json:"shopping"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatalf("decode shopping: %v", err)
		}
		return resp.Shopping
	}
	patch := func(productID int64, needed int) *httptest.ResponseRecorder {
		t.Helper()
		return doReq(t, e.h, http.MethodPatch, "/api/shopping/list/"+itoa(productID), map[string]any{"needed_quantity": needed}, e.tok)
	}

	low := e.createProduct(t, map[string]any{"name": "Low Stock Need", "minimum_value": 3})
	e.addStock(t, low.ID, 1)

	view := findView(getShopping(), low.ID)
	if view.NeededQuantity != 2 || view.MinNeededQuantity != 2 {
		t.Fatalf("expected initial needed=2 min=2, got needed=%d min=%d", view.NeededQuantity, view.MinNeededQuantity)
	}

	// Bump above the low-stock shortage.
	rec := patch(low.ID, 4)
	if rec.Code != http.StatusOK {
		t.Fatalf("bump needed expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var bumpResp struct {
		Shopping ShoppingState `json:"shopping"`
		Removed  bool          `json:"removed"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &bumpResp)
	view = findView(bumpResp.Shopping, low.ID)
	if view.NeededQuantity != 4 || view.MinNeededQuantity != 2 || bumpResp.Removed {
		t.Fatalf("expected needed=4 min=2 removed=false, got needed=%d min=%d removed=%v", view.NeededQuantity, view.MinNeededQuantity, bumpResp.Removed)
	}
	if got := quantityOf(low.ID); got != 4 {
		t.Fatalf("expected persisted shopping_list_quantity=4, got %d", got)
	}

	// Lower back to the shortage clears the override without pinning it manually.
	rec = patch(low.ID, 2)
	if rec.Code != http.StatusOK {
		t.Fatalf("lower needed expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if got := quantityOf(low.ID); got != -1 {
		t.Fatalf("expected shopping_list_quantity cleared, got %d", got)
	}
	var manual int
	_ = e.conn.QueryRow(`SELECT manually_added_to_shopping_list FROM products WHERE id = ?`, low.ID).Scan(&manual)
	if manual != 0 {
		t.Fatalf("expected low-stock override clear to leave manual flag off, got %d", manual)
	}

	// Values below the floor or above the batch maximum are rejected without mutation.
	for _, needed := range []int{1, 0, maxBatchQuantity + 1} {
		rec = patch(low.ID, needed)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("needed=%d expected 422, got %d: %s", needed, rec.Code, rec.Body.String())
		}
	}
	if got := quantityOf(low.ID); got != -1 {
		t.Fatalf("rejected patches should not mutate quantity, got %d", got)
	}

	// Stepping a manual-only item to zero removes it and its staged cart rows.
	manualOnly := e.createProduct(t, map[string]any{"name": "Manual Need", "manually_added_to_shopping_list": true})
	e.seedPending(t, manualOnly.ID, 2, "")
	rec = patch(manualOnly.ID, 0)
	if rec.Code != http.StatusOK {
		t.Fatalf("remove manual item expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var removeResp struct {
		Removed bool `json:"removed"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &removeResp)
	if !removeResp.Removed {
		t.Fatalf("expected removed=true")
	}
	var cartCount int
	_ = e.conn.QueryRow(`SELECT COUNT(1) FROM shopping_cart_items WHERE product_id = ?`, manualOnly.ID).Scan(&cartCount)
	if cartCount != 0 {
		t.Fatalf("expected staged cart rows deleted, got %d", cartCount)
	}
	_ = e.conn.QueryRow(`SELECT manually_added_to_shopping_list FROM products WHERE id = ?`, manualOnly.ID).Scan(&manual)
	if manual != 0 || quantityOf(manualOnly.ID) != -1 {
		t.Fatalf("expected manual flag and quantity cleared, got manual=%d", manual)
	}

	// A stored quantity keeps the item on the list after the product stops being
	// low stock (for example by lowering its minimum), so the override can never
	// become orphaned on a product that disappeared from the list.
	recovered := e.createProduct(t, map[string]any{"name": "Recovered Override", "minimum_value": 3})
	e.addStock(t, recovered.ID, 1)
	if rec = patch(recovered.ID, 4); rec.Code != http.StatusOK {
		t.Fatalf("override bump expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, e.h, http.MethodPatch, "/api/products/"+itoa(recovered.ID), map[string]any{
		"name":                            "Recovered Override",
		"category_id":                     e.catID,
		"default_location_id":             e.locID,
		"minimum_value":                   1,
		"manually_added_to_shopping_list": false,
		"label_print_mode":                "none",
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("product edit expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	view = findView(getShopping(), recovered.ID)
	if view.NeededQuantity != 4 {
		t.Fatalf("expected recovered-stock override to stay on list with needed=4, got needed=%d", view.NeededQuantity)
	}
	prodRec := doReq(t, e.h, http.MethodGet, "/api/products/"+itoa(recovered.ID), nil, e.tok)
	if prodRec.Code != http.StatusOK {
		t.Fatalf("GET product expected 200, got %d: %s", prodRec.Code, prodRec.Body.String())
	}
	var prodResp struct {
		Product Product `json:"product"`
	}
	if err := json.Unmarshal(prodRec.Body.Bytes(), &prodResp); err != nil {
		t.Fatalf("decode product: %v", err)
	}
	if !prodResp.Product.OnShoppingList {
		t.Fatalf("expected product with stored quantity to report on_shopping_list=true")
	}

	// A concurrent stock drop raises the floor before a decrement, which is rejected.
	drop := e.createProduct(t, map[string]any{"name": "Drop Stock Need", "minimum_value": 3})
	e.addStock(t, drop.ID, 1)
	if rec = patch(drop.ID, 4); rec.Code != http.StatusOK {
		t.Fatalf("initial bump expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if _, err := e.conn.Exec(`DELETE FROM items WHERE product_id = ?`, drop.ID); err != nil {
		t.Fatalf("drop stock: %v", err)
	}
	rec = patch(drop.ID, 2)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("decrement below raised floor expected 422, got %d: %s", rec.Code, rec.Body.String())
	}
	if got := quantityOf(drop.ID); got != 4 {
		t.Fatalf("expected override preserved at 4 after rejected decrement, got %d", got)
	}
}

func TestShoppingPutAwayOrderSelectiveDoneAndFreezerReconciliation(t *testing.T) {
	srv, h, adminToken, _ := setupShoppingTestEnv(t)

	drv := &fakeDriver{}
	srv.Printer.RegisterDriver(printer.DriverIPPZPL, drv)

	rec := doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Zebra", "driver": "ipp_zpl", "endpoint": "http://127.0.0.1:631/ipp/print", "enabled": true,
	}, adminToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create ipp printer: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Browser PDF", "driver": "browser_pdf", "enabled": true,
	}, adminToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create browser_pdf printer: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Produce"}, adminToken)
	var catOut struct{ Category struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &catOut)
	catID := catOut.Category.ID

	createLoc := func(name string, freezer bool) int64 {
		rec := doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": name, "is_freezer": freezer}, adminToken)
		var out struct{ Location struct{ ID int64 } }
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.Location.ID
	}
	pantryID := createLoc("Pantry", false)
	fridgeID := createLoc("Fridge", false)
	freezerID := createLoc("Chest Freezer", true)

	createProd := func(payload map[string]any) int64 {
		rec := doReq(t, h, http.MethodPost, "/api/products", payload, adminToken)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create product failed: %d %s", rec.Code, rec.Body.String())
		}
		var out struct{ Product Product }
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.Product.ID
	}

	// 1. Zucchini: default Pantry (non-freezer), NO default_due_days, freeze=180, per_item
	zucchiniID := createProd(map[string]any{
		"name":                       "Zucchini",
		"category_id":                catID,
		"default_location_id":        pantryID,
		"default_due_days_on_freeze": 180,
		"label_print_mode":           "per_item",
	})
	// 2. Apples: default Fridge (non-freezer), due=7, freeze=90, per_item
	applesID := createProd(map[string]any{
		"name":                       "Apples",
		"category_id":                catID,
		"default_location_id":        fridgeID,
		"default_due_days":           7,
		"default_due_days_on_freeze": 90,
		"label_print_mode":           "per_item",
	})
	// 3. Mango: default Chest Freezer (freezer), due=14, freeze=120, per_item
	mangoID := createProd(map[string]any{
		"name":                       "Mango",
		"category_id":                catID,
		"default_location_id":        freezerID,
		"default_due_days":           14,
		"default_due_days_on_freeze": 120,
		"label_print_mode":           "per_item",
	})
	// 4. Berries: default Chest Freezer (freezer), due=5, freeze=60, per_item (matched baseline)
	berriesID := createProd(map[string]any{
		"name":                       "Berries",
		"category_id":                catID,
		"default_location_id":        freezerID,
		"default_due_days":           5,
		"default_due_days_on_freeze": 60,
		"label_print_mode":           "per_item",
	})

	stageCart := func(productID int64, qty int, goingToFreezer bool) {
		rec := doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
			"product_id":       productID,
			"quantity":         qty,
			"going_to_freezer": goingToFreezer,
		}, adminToken)
		if rec.Code != http.StatusCreated {
			t.Fatalf("stage product %d failed: %d %s", productID, rec.Code, rec.Body.String())
		}
	}

	// Stage in reverse-alphabetical order: Zucchini (qty 2), Apples (qty 1), Mango (qty 1), Berries (qty 1).
	stageCart(zucchiniID, 2, true) // non_freezer_due_on_date = NULL, due = +180d
	stageCart(applesID, 1, true)   // non_freezer_due_on_date = +7d, due = +90d
	stageCart(mangoID, 1, false)   // going_to_freezer=false -> due = +14d
	stageCart(berriesID, 1, true)  // going_to_freezer=true matches freezer default -> due = +60d

	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart/commit", nil, adminToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("commit cart failed: %d %s", rec.Code, rec.Body.String())
	}
	var commitResp struct {
		Shopping ShoppingState `json:"shopping"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &commitResp)

	// Verify Put Away ordering matches first-printed-first commit order (pa.item_id ASC), not alphabetical.
	pa := commitResp.Shopping.PutAwayItems
	if len(pa) != 5 {
		t.Fatalf("expected 5 put_away_items, got %d", len(pa))
	}
	expectedNames := []string{"Zucchini", "Zucchini", "Apples", "Mango", "Berries"}
	for i, exp := range expectedNames {
		if pa[i].ProductName != exp {
			t.Fatalf("put_away_items[%d]: expected %q, got %q (all=%+v)", i, exp, pa[i].ProductName, pa)
		}
		if i > 0 && pa[i].ItemID <= pa[i-1].ItemID {
			t.Fatalf("expected strictly ascending item_id order, got %d after %d", pa[i].ItemID, pa[i-1].ItemID)
		}
	}
	zucchini1ID := pa[0].ItemID
	zucchini2ID := pa[1].ItemID
	applesItemID := pa[2].ItemID
	mangoItemID := pa[3].ItemID
	berriesItemID := pa[4].ItemID

	today := todayUTC()
	expected7 := today.AddDate(0, 0, 7).Format(domain.DateLayout)
	expected120 := today.AddDate(0, 0, 120).Format(domain.DateLayout)
	expected60 := today.AddDate(0, 0, 60).Format(domain.DateLayout)

	// Case A1: Set Location transfer on Zucchini #1 (wasFreezer=true, non_freezer_due_on_date=NULL -> Pantry non-freezer)
	// must clear due_on_date to NULL and reprint 1 label.
	jobsBefore := len(drv.jobs)
	rec = doReq(t, h, http.MethodPost, "/api/shopping/put-away/transfer", map[string]any{
		"item_ids":    []int64{zucchini1ID},
		"location_id": pantryID,
	}, adminToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("transfer zucchini1 failed: %d %s", rec.Code, rec.Body.String())
	}
	var transferResp struct {
		Shopping ShoppingState `json:"shopping"`
		PDFURLs  []string      `json:"pdf_urls"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &transferResp)
	z1After, _ := srv.getItemByID(context.Background(), zucchini1ID)
	if z1After.DueOnDate != nil {
		t.Fatalf("expected zucchini1 due_on_date cleared to nil after non-freezer transfer, got %v", *z1After.DueOnDate)
	}
	if len(drv.jobs) != jobsBefore+1 || len(transferResp.PDFURLs) != 0 {
		t.Fatalf("expected 1 LAN reprint job and no pdf_urls for zucchini1, got jobs=%d pdfs=%v", len(drv.jobs)-jobsBefore, transferResp.PDFURLs)
	}

	// Case A2 + B: Selective Default Location (POST /api/shopping/put-away/done with item_ids)
	// on Zucchini #2 (clears freezer-only due date to NULL) and Apples (restores +7d),
	// leaving Mango and Berries in Put Away and batch-reprinting 2 labels.
	jobsBefore = len(drv.jobs)
	rec = doReq(t, h, http.MethodPost, "/api/shopping/put-away/done", map[string]any{
		"item_ids": []int64{zucchini2ID, applesItemID},
	}, adminToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("selective put-away done failed: %d %s", rec.Code, rec.Body.String())
	}
	var doneResp struct {
		Shopping      ShoppingState `json:"shopping"`
		Placed        int           `json:"placed"`
		Remaining     int           `json:"remaining"`
		PrintWarnings []string      `json:"print_warnings"`
		PDFURLs       []string      `json:"pdf_urls"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &doneResp)
	if doneResp.Placed != 2 || doneResp.Remaining != 2 || len(doneResp.Shopping.PutAwayItems) != 2 {
		t.Fatalf("expected placed=2 remaining=2, got placed=%d remaining=%d items=%d", doneResp.Placed, doneResp.Remaining, len(doneResp.Shopping.PutAwayItems))
	}
	z2After, _ := srv.getItemByID(context.Background(), zucchini2ID)
	if z2After.DueOnDate != nil {
		t.Fatalf("expected zucchini2 due_on_date cleared to nil on Default Location, got %v", *z2After.DueOnDate)
	}
	applesAfter, _ := srv.getItemByID(context.Background(), applesItemID)
	if applesAfter.DueOnDate == nil || *applesAfter.DueOnDate != expected7 {
		t.Fatalf("expected apples due_on_date restored to %s on Default Location, got %v", expected7, applesAfter.DueOnDate)
	}
	if len(drv.jobs) != jobsBefore+2 || len(doneResp.PDFURLs) != 0 {
		t.Fatalf("expected 2 LAN reprint jobs and no pdf_urls, got jobs=%d pdfs=%v", len(drv.jobs)-jobsBefore, doneResp.PDFURLs)
	}

	// Case C: Empty-body Done clears remaining Mango (wasFreezer=false -> freezer default, applies +120d and reprints 1)
	// and Berries (wasFreezer=true matches freezer default -> keeps +60d, NO reprint).
	jobsBefore = len(drv.jobs)
	rec = doReq(t, h, http.MethodPost, "/api/shopping/put-away/done", nil, adminToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("full put-away done failed: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &doneResp)
	if doneResp.Placed != 2 || doneResp.Remaining != 0 || doneResp.Shopping.Counts.PutAway != 0 {
		t.Fatalf("expected placed=2 remaining=0 after full Done, got %+v", doneResp)
	}
	mangoAfter, _ := srv.getItemByID(context.Background(), mangoItemID)
	if mangoAfter.DueOnDate == nil || *mangoAfter.DueOnDate != expected120 {
		t.Fatalf("expected mango due_on_date updated to %s on Done, got %v", expected120, mangoAfter.DueOnDate)
	}
	berriesAfter, _ := srv.getItemByID(context.Background(), berriesItemID)
	if berriesAfter.DueOnDate == nil || *berriesAfter.DueOnDate != expected60 {
		t.Fatalf("expected berries due_on_date unchanged at %s on Done, got %v", expected60, berriesAfter.DueOnDate)
	}
	if len(drv.jobs) != jobsBefore+1 || len(doneResp.PDFURLs) != 0 {
		t.Fatalf("expected exactly 1 LAN reprint (mango only, not berries) and no pdf_urls, got jobs=%d pdfs=%v", len(drv.jobs)-jobsBefore, doneResp.PDFURLs)
	}
}

func TestShoppingPutAwaySetAsDefaultLocation(t *testing.T) {
	srv, h, adminToken, memberToken := setupShoppingTestEnv(t)

	createLoc := func(name string, freezer bool) int64 {
		rec := doReq(t, h, http.MethodPost, "/api/locations", map[string]any{
			"name": name, "is_freezer": freezer,
		}, adminToken)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create loc %s failed: %d %s", name, rec.Code, rec.Body.String())
		}
		var out struct {
			Location struct{ ID int64 } `json:"location"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.Location.ID
	}
	pantryID := createLoc("Pantry", false)
	fridgeID := createLoc("Fridge", false)
	garageID := createLoc("Garage", false)
	freezerID := createLoc("Chest Freezer", true)

	rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Staples"}, adminToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create cat failed: %d %s", rec.Code, rec.Body.String())
	}
	var catOut struct {
		Category struct{ ID int64 } `json:"category"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &catOut)

	createProd := func(name string, defLoc int64) int64 {
		rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
			"name":                name,
			"category_id":         catOut.Category.ID,
			"default_location_id": defLoc,
			"label_print_mode":    "none",
		}, adminToken)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create prod %s failed: %d %s", name, rec.Code, rec.Body.String())
		}
		var out struct {
			Product struct{ ID int64 } `json:"product"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.Product.ID
	}

	pastaID := createProd("Pasta", pantryID)
	beansID := createProd("Black Beans", pantryID)
	milkID := createProd("Whole Milk", fridgeID)
	sparklingID := createProd("Sparkling Water", pantryID)

	for _, entry := range []struct {
		pid int64
		qty int
	}{
		{pastaID, 1},
		{beansID, 1},
		{milkID, 2},
		{sparklingID, 2},
	} {
		rec = doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
			"product_id":        entry.pid,
			"quantity":          entry.qty,
			"details_confirmed": true,
		}, adminToken)
		if rec.Code != http.StatusCreated {
			t.Fatalf("stage cart %d failed: %d %s", entry.pid, rec.Code, rec.Body.String())
		}
	}

	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart/commit", nil, adminToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("commit cart failed: %d %s", rec.Code, rec.Body.String())
	}
	var commitResp struct {
		Shopping ShoppingState `json:"shopping"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &commitResp)

	byProduct := make(map[int64][]int64)
	for _, pa := range commitResp.Shopping.PutAwayItems {
		byProduct[pa.ProductID] = append(byProduct[pa.ProductID], pa.ItemID)
	}

	// 1. Omitted / false set_as_default_location leaves default_location_id unchanged.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/put-away/transfer", map[string]any{
		"item_ids":                byProduct[pastaID],
		"location_id":             fridgeID,
		"set_as_default_location": false,
	}, memberToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("transfer pasta failed: %d %s", rec.Code, rec.Body.String())
	}
	var tResp struct {
		Shopping               ShoppingState `json:"shopping"`
		Transferred            int           `json:"transferred"`
		DefaultLocationUpdated int           `json:"default_location_updated"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &tResp)
	if tResp.Transferred != 1 || tResp.DefaultLocationUpdated != 0 {
		t.Fatalf("expected transferred=1 default_location_updated=0, got %+v", tResp)
	}
	pastaProd, _ := srv.getProductByID(context.Background(), pastaID)
	if pastaProd.DefaultLocationID != pantryID {
		t.Fatalf("expected pasta default_location_id to remain %d, got %d", pantryID, pastaProd.DefaultLocationID)
	}

	// 2. Stale / non-put-away item_ids with set_as_default_location=true must NOT mutate default_location_id.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/put-away/transfer", map[string]any{
		"item_ids":                byProduct[pastaID],
		"location_id":             garageID,
		"set_as_default_location": true,
	}, adminToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("stale transfer failed: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &tResp)
	if tResp.Transferred != 0 || tResp.DefaultLocationUpdated != 0 {
		t.Fatalf("expected stale transfer=0 default_location_updated=0, got %+v", tResp)
	}
	pastaProd, _ = srv.getProductByID(context.Background(), pastaID)
	if pastaProd.DefaultLocationID != pantryID {
		t.Fatalf("stale item_id must not change pasta default_location_id, got %d", pastaProd.DefaultLocationID)
	}

	// 3. Multi-item / multi-product transfer with set_as_default_location=true updates every distinct product once.
	multiIDs := append([]int64{}, byProduct[beansID]...)
	multiIDs = append(multiIDs, byProduct[milkID]...)
	rec = doReq(t, h, http.MethodPost, "/api/shopping/put-away/transfer", map[string]any{
		"item_ids":                multiIDs,
		"location_id":             freezerID,
		"set_as_default_location": true,
	}, adminToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("multi transfer failed: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &tResp)
	if tResp.Transferred != 3 || tResp.DefaultLocationUpdated != 2 {
		t.Fatalf("expected transferred=3 default_location_updated=2, got %+v", tResp)
	}
	beansProd, _ := srv.getProductByID(context.Background(), beansID)
	milkProd, _ := srv.getProductByID(context.Background(), milkID)
	if beansProd.DefaultLocationID != freezerID || milkProd.DefaultLocationID != freezerID {
		t.Fatalf("expected both beans (%d) and milk (%d) default_location_id=%d", beansProd.DefaultLocationID, milkProd.DefaultLocationID, freezerID)
	}

	// 4. Partial Put Away with set_as_default_location=true followed by Done moves remaining sibling item to new default.
	spark1 := byProduct[sparklingID][0]
	spark2 := byProduct[sparklingID][1]
	rec = doReq(t, h, http.MethodPost, "/api/shopping/put-away/transfer", map[string]any{
		"item_ids":                []int64{spark1},
		"location_id":             garageID,
		"set_as_default_location": true,
	}, memberToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("partial transfer sparkling failed: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &tResp)
	if tResp.Transferred != 1 || tResp.DefaultLocationUpdated != 1 || len(tResp.Shopping.PutAwayItems) != 1 {
		t.Fatalf("expected sparkling1 transferred=1 default_location_updated=1 remaining=1, got %+v", tResp)
	}
	if tResp.Shopping.PutAwayItems[0].DefaultLocationID != garageID {
		t.Fatalf("expected remaining put-away item to reflect updated default_location_id %d, got %d", garageID, tResp.Shopping.PutAwayItems[0].DefaultLocationID)
	}

	rec = doReq(t, h, http.MethodPost, "/api/shopping/put-away/done", map[string]any{
		"item_ids": []int64{spark2},
	}, memberToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("done for remaining sparkling2 failed: %d %s", rec.Code, rec.Body.String())
	}
	spark2Item, _ := srv.getItemByID(context.Background(), spark2)
	if spark2Item == nil || spark2Item.LocationID == nil || *spark2Item.LocationID != garageID {
		t.Fatalf("expected remaining sparkling2 moved to updated default location %d, got %+v", garageID, spark2Item)
	}
}

func TestShoppingListOmitsCapturedItems(t *testing.T) {
	e := newShoppingListTestEnv(t)

	// Create a second category so fulfilling the only item in a category drops that group.
	catRec := doReq(t, e.h, http.MethodPost, "/api/categories", map[string]any{"name": "Bakery"}, e.tok)
	if catRec.Code != http.StatusCreated {
		t.Fatalf("create Bakery category failed: %d %s", catRec.Code, catRec.Body.String())
	}
	var catResp struct {
		Category Category `json:"category"`
	}
	_ = json.Unmarshal(catRec.Body.Bytes(), &catResp)
	bakeryID := catResp.Category.ID

	milk := e.createProduct(t, map[string]any{"name": "Milk", "minimum_value": 2})
	bread := e.createProduct(t, map[string]any{
		"name":                            "Sourdough",
		"category_id":                     bakeryID,
		"manually_added_to_shopping_list": true,
	})
	eggs := e.createProduct(t, map[string]any{"name": "Eggs", "minimum_value": 1})

	getShopping := func() ShoppingState {
		t.Helper()
		rec := doReq(t, e.h, http.MethodGet, "/api/shopping", nil, e.tok)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET /api/shopping failed: %d %s", rec.Code, rec.Body.String())
		}
		var resp struct {
			Shopping ShoppingState `json:"shopping"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatalf("decode shopping: %v", err)
		}
		return resp.Shopping
	}
	findListItem := func(state ShoppingState, productID int64) (ShoppingListItemView, bool) {
		for _, g := range state.Groups {
			for _, it := range g.Items {
				if it.ProductID == productID {
					return it, true
				}
			}
		}
		return ShoppingListItemView{}, false
	}
	hasGroup := func(state ShoppingState, categoryID int64) bool {
		for _, g := range state.Groups {
			if g.CategoryID == categoryID {
				return true
			}
		}
		return false
	}
	hasDismissed := func(state ShoppingState, productID int64) bool {
		for _, d := range state.DismissedItems {
			if d.ProductID == productID {
				return true
			}
		}
		return false
	}

	// Dismiss Eggs initially so we can verify captured dismissed items are omitted.
	if rec := doReq(t, e.h, http.MethodPost, "/api/shopping/dismiss", map[string]any{"product_id": eggs.ID}, e.tok); rec.Code != http.StatusOK {
		t.Fatalf("dismiss eggs failed: %d %s", rec.Code, rec.Body.String())
	}

	initial := getShopping()
	if initial.Counts.ToBuy != 2 || !hasGroup(initial, bakeryID) || !hasDismissed(initial, eggs.ID) {
		t.Fatalf("unexpected initial state: to_buy=%d groups=%+v dismissed=%+v", initial.Counts.ToBuy, initial.Groups, initial.DismissedItems)
	}

	// (a) Stage full needed quantity for Sourdough (only item in Bakery).
	rec := doReq(t, e.h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"product_id":        bread.ID,
		"quantity":          1,
		"details_confirmed": false,
	}, e.tok)
	if rec.Code != http.StatusCreated && rec.Code != http.StatusOK {
		t.Fatalf("stage bread failed: %d %s", rec.Code, rec.Body.String())
	}
	var breadCartResp struct {
		CartItemID int64         `json:"cart_item_id"`
		Shopping   ShoppingState `json:"shopping"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &breadCartResp)
	breadCartID := breadCartResp.CartItemID

	if _, ok := findListItem(breadCartResp.Shopping, bread.ID); ok {
		t.Fatalf("expected fulfilled Sourdough to be omitted from groups")
	}
	if hasGroup(breadCartResp.Shopping, bakeryID) {
		t.Fatalf("expected empty Bakery group to be omitted once Sourdough is in cart")
	}
	if breadCartResp.Shopping.Counts.ToBuy != 1 {
		t.Fatalf("expected counts.to_buy=1, got %d", breadCartResp.Shopping.Counts.ToBuy)
	}

	// External /api/shopping-list MUST remain unaffected and report Sourdough as checked.
	extRec := doReq(t, e.h, http.MethodGet, "/api/shopping-list", nil, e.tok)
	if extRec.Code != http.StatusOK {
		t.Fatalf("GET /api/shopping-list failed: %d %s", extRec.Code, extRec.Body.String())
	}
	var extResp struct {
		Items []ShoppingListItem `json:"items"`
	}
	_ = json.Unmarshal(extRec.Body.Bytes(), &extResp)
	foundExtBread := false
	for _, it := range extResp.Items {
		if it.ID == bread.ID {
			foundExtBread = true
			if !it.Checked || it.PendingQuantity != 1 {
				t.Fatalf("expected /api/shopping-list bread checked=true pending=1, got checked=%v pending=%d", it.Checked, it.PendingQuantity)
			}
		}
	}
	if !foundExtBread {
		t.Fatalf("expected /api/shopping-list to still include fulfilled bread")
	}

	// (b) Partial staging for Milk (1 of 2) keeps Milk visible in groups with captured=false.
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"product_id":        milk.ID,
		"quantity":          1,
		"details_confirmed": false,
	}, e.tok)
	if rec.Code != http.StatusCreated && rec.Code != http.StatusOK {
		t.Fatalf("stage partial milk failed: %d %s", rec.Code, rec.Body.String())
	}
	var milkCartResp struct {
		CartItemID int64         `json:"cart_item_id"`
		Shopping   ShoppingState `json:"shopping"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &milkCartResp)
	milkItem, ok := findListItem(milkCartResp.Shopping, milk.ID)
	if !ok {
		t.Fatalf("expected partially staged Milk to remain in groups")
	}
	if milkItem.InCartQuantity != 1 || milkItem.Captured || milkItem.NeededQuantity != 2 {
		t.Fatalf("unexpected partial Milk view: %+v", milkItem)
	}
	if milkCartResp.Shopping.Counts.ToBuy != 1 {
		t.Fatalf("expected counts.to_buy=1 with partial Milk, got %d", milkCartResp.Shopping.Counts.ToBuy)
	}

	// Fulfill Milk completely (2 of 2) -> omitted from groups, to_buy becomes 0.
	rec = doReq(t, e.h, http.MethodPatch, "/api/shopping/cart/"+itoa(milkCartResp.CartItemID), map[string]any{"quantity": 2}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch milk qty=2 failed: %d %s", rec.Code, rec.Body.String())
	}
	afterFullMilk := getShopping()
	if _, ok := findListItem(afterFullMilk, milk.ID); ok || afterFullMilk.Counts.ToBuy != 0 {
		t.Fatalf("expected Milk omitted and to_buy=0, got to_buy=%d groups=%+v", afterFullMilk.Counts.ToBuy, afterFullMilk.Groups)
	}

	// (c) Reducing Milk in cart to 1 restores it to groups with 1 in cart.
	rec = doReq(t, e.h, http.MethodPatch, "/api/shopping/cart/"+itoa(milkCartResp.CartItemID), map[string]any{"quantity": 1}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch milk qty=1 failed: %d %s", rec.Code, rec.Body.String())
	}
	afterReduceMilk := getShopping()
	milkItem, ok = findListItem(afterReduceMilk, milk.ID)
	if !ok || milkItem.InCartQuantity != 1 || milkItem.Captured || afterReduceMilk.Counts.ToBuy != 1 {
		t.Fatalf("expected reduced Milk back in groups with in_cart=1 to_buy=1, got ok=%v item=%+v to_buy=%d", ok, milkItem, afterReduceMilk.Counts.ToBuy)
	}

	// (e) Raising needed_quantity above in_cart_quantity on fulfilled Sourdough restores it to groups.
	rec = doReq(t, e.h, http.MethodPatch, "/api/shopping/list/"+itoa(bread.ID), map[string]any{"needed_quantity": 2}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("bump bread needed_quantity failed: %d %s", rec.Code, rec.Body.String())
	}
	afterBump := getShopping()
	breadItem, ok := findListItem(afterBump, bread.ID)
	if !ok || breadItem.InCartQuantity != 1 || breadItem.NeededQuantity != 2 || breadItem.Captured || !hasGroup(afterBump, bakeryID) {
		t.Fatalf("expected bumped Sourdough back in Bakery group, got ok=%v item=%+v", ok, breadItem)
	}

	// Deleting Sourdough cart row keeps it on List with in_cart_quantity=0.
	if rec := doReq(t, e.h, http.MethodDelete, "/api/shopping/cart/"+itoa(breadCartID), nil, e.tok); rec.Code != http.StatusOK {
		t.Fatalf("delete bread cart item failed: %d %s", rec.Code, rec.Body.String())
	}
	afterDelBread := getShopping()
	breadItem, ok = findListItem(afterDelBread, bread.ID)
	if !ok || breadItem.InCartQuantity != 0 || breadItem.NeededQuantity != 2 {
		t.Fatalf("expected Sourdough in groups with in_cart=0 needed=2 after delete, got ok=%v item=%+v", ok, breadItem)
	}

	// (d) Dismissed Eggs checked off via /api/shopping-list (leaving dismissal row intact)
	// is omitted from dismissed_items while captured, and returns when unchecked/removed.
	eggsRec := doReq(t, e.h, http.MethodPut, "/api/shopping-list/"+itoa(eggs.ID), map[string]any{
		"checked":  true,
		"quantity": 1,
	}, e.tok)
	if eggsRec.Code != http.StatusOK {
		t.Fatalf("check off eggs failed: %d %s", eggsRec.Code, eggsRec.Body.String())
	}
	if hasDismissed(getShopping(), eggs.ID) {
		t.Fatalf("expected captured dismissed Eggs to be omitted from dismissed_items")
	}

	if rec := doReq(t, e.h, http.MethodPut, "/api/shopping-list/"+itoa(eggs.ID), map[string]any{
		"checked": false,
	}, e.tok); rec.Code != http.StatusOK {
		t.Fatalf("uncheck eggs failed: %d %s", rec.Code, rec.Body.String())
	}
	if !hasDismissed(getShopping(), eggs.ID) {
		t.Fatalf("expected un-captured Eggs to return to dismissed_items")
	}
}
