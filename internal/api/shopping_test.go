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

	"github.com/itemizedapp/itemized/internal/db"
	"github.com/itemizedapp/itemized/internal/domain"
	"github.com/itemizedapp/itemized/internal/printer"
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

	// Seed categories: Dairy -> Cheese, Produce, Bakery, UnorderedCat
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

	// Seed location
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

	// Seed products on shopping list in each category.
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

	// Admin starts session on member's shared layout.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/sessions", map[string]any{
		"store_layout_id": layoutID,
	}, adminToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("start session failed: %d %s", rec.Code, rec.Body.String())
	}
	var startResp struct {
		Joined  bool                  `json:"joined"`
		Session ShoppingSessionDetail `json:"session"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &startResp)
	if startResp.Joined {
		t.Fatalf("expected joined=false for new session")
	}

	// Verify groups: Bakery -> Produce -> Snacks (unordered); Cheese excluded via Dairy parent.
	if len(startResp.Session.Groups) != 3 {
		t.Fatalf("expected 3 groups (Bakery, Produce, Snacks), got %d: %+v", len(startResp.Session.Groups), startResp.Session.Groups)
	}
	if startResp.Session.Groups[0].CategoryID != bakeryID ||
		startResp.Session.Groups[1].CategoryID != produceID ||
		startResp.Session.Groups[2].CategoryID != newCatID || !startResp.Session.Groups[2].Unordered {
		t.Fatalf("unexpected group order: %+v", startResp.Session.Groups)
	}

	// Deleting layout with active session must fail with 409.
	rec = doReq(t, h, http.MethodDelete, fmt.Sprintf("/api/store-layouts/%d", layoutID), nil, adminToken)
	if rec.Code != http.StatusConflict {
		t.Fatalf("expected 409 deleting layout with active session, got %d", rec.Code)
	}

	// Member auto-joins the same active session.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/sessions", map[string]any{
		"store_layout_id": layoutID,
	}, memberToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("member auto-join expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var joinResp struct {
		Joined  bool                  `json:"joined"`
		Session ShoppingSessionDetail `json:"session"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &joinResp)
	if !joinResp.Joined || joinResp.Session.ID != startResp.Session.ID {
		t.Fatalf("expected member to join session %d, got joined=%v id=%d", startResp.Session.ID, joinResp.Joined, joinResp.Session.ID)
	}

	// Cancel session, then delete layout should succeed.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/shopping/sessions/%d/cancel", startResp.Session.ID), nil, memberToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("cancel session expected 200, got %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodDelete, fmt.Sprintf("/api/store-layouts/%d", layoutID), nil, memberToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("delete layout after cancel expected 200, got %d", rec.Code)
	}
}

func TestShoppingSSESync(t *testing.T) {
	_, h, adminToken, memberToken := setupShoppingTestEnv(t)

	// Seed layout + session
	rec := doReq(t, h, http.MethodPost, "/api/store-layouts", map[string]any{"name": "Trader Joe's"}, adminToken)
	var lr struct {
		StoreLayout StoreLayout `json:"store_layout"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &lr)

	rec = doReq(t, h, http.MethodPost, "/api/shopping/sessions", map[string]any{"store_layout_id": lr.StoreLayout.ID}, adminToken)
	var sr struct {
		Session ShoppingSessionDetail `json:"session"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &sr)
	sessionID := sr.Session.ID

	ts := httptest.NewServer(h)
	defer ts.Close()

	// Subscribe two SSE clients.
	subscribe := func(token string) (*http.Response, context.CancelFunc) {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		req, _ := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("%s/api/shopping/sessions/%d/events", ts.URL, sessionID), nil)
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

	// Read initial ": connected" comment from both streams.
	if line, err := r1.ReadString('\n'); err != nil || !strings.HasPrefix(line, ": connected") {
		t.Fatalf("client 1 expected connected comment, got %q (err=%v)", line, err)
	}
	if line, err := r2.ReadString('\n'); err != nil || !strings.HasPrefix(line, ": connected") {
		t.Fatalf("client 2 expected connected comment, got %q (err=%v)", line, err)
	}

	// Trigger a session close via cancel -> both subscribers must receive event: session_closed.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/shopping/sessions/%d/cancel", sessionID), nil, adminToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("cancel failed: %d", rec.Code)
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

	if ev := readEvent(r1); ev != "session_closed" {
		t.Fatalf("client 1 expected session_closed, got %q", ev)
	}
	if ev := readEvent(r2); ev != "session_closed" {
		t.Fatalf("client 2 expected session_closed, got %q", ev)
	}
}

func TestShoppingFullLifecycleCommitPrintAndTransfer(t *testing.T) {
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

	// Seed category and locations (Fridge, Pantry, Chest Freezer).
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

	// Create layout & start session
	rec = doReq(t, h, http.MethodPost, "/api/store-layouts", map[string]any{"name": "Grocery"}, adminToken)
	var lr struct {
		StoreLayout StoreLayout `json:"store_layout"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &lr)

	rec = doReq(t, h, http.MethodPost, "/api/shopping/sessions", map[string]any{"store_layout_id": lr.StoreLayout.ID}, adminToken)
	var sr struct {
		Session ShoppingSessionDetail `json:"session"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &sr)
	sid := sr.Session.ID

	// Dismiss Peas, verify it moves to dismissed_items without clearing product's manual flag.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/shopping/sessions/%d/dismiss", sid), map[string]any{"product_id": peasID}, memberToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("dismiss failed: %d", rec.Code)
	}
	var disResp struct {
		Session ShoppingSessionDetail `json:"session"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &disResp)
	if len(disResp.Session.DismissedItems) != 1 || disResp.Session.DismissedItems[0].ProductID != peasID {
		t.Fatalf("expected peas dismissed, got %+v", disResp.Session.DismissedItems)
	}
	// Undismiss Peas
	rec = doReq(t, h, http.MethodDelete, fmt.Sprintf("/api/shopping/sessions/%d/dismiss/%d", sid, peasID), nil, memberToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("undismiss failed: %d", rec.Code)
	}

	// Stage Chicken: qty=1 first -> check partial progress 1/3.
	// Enter a 10-day due date, set going_to_freezer=true -> must override to +365 days!
	today := todayUTC()
	entered10 := today.AddDate(0, 0, 10).Format(domain.DateLayout)
	expected365 := today.AddDate(0, 0, 365).Format(domain.DateLayout)

	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/shopping/sessions/%d/cart", sid), map[string]any{
		"product_id":       chickenID,
		"quantity":         1,
		"due_on_date":      entered10,
		"going_to_freezer": true,
	}, memberToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("stage chicken failed: %d %s", rec.Code, rec.Body.String())
	}
	var cartResp struct {
		CartItemID int64                 `json:"cart_item_id"`
		Session    ShoppingSessionDetail `json:"session"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &cartResp)
	// Verify no real items exist yet and no labels printed yet.
	if len(drv.jobs) != 0 {
		t.Fatalf("expected 0 print jobs while staged, got %d", len(drv.jobs))
	}
	if len(cartResp.Session.Groups) != 1 {
		t.Fatalf("expected 1 group")
	}
	for _, it := range cartResp.Session.Groups[0].Items {
		if it.ProductID == chickenID {
			if it.InCartQuantity != 1 || it.NeededQuantity != 3 || it.Captured {
				t.Fatalf("expected chicken 1/3 not captured, got %d/%d captured=%v", it.InCartQuantity, it.NeededQuantity, it.Captured)
			}
		}
	}
	// Update staged chicken quantity to 2 and verify effective due date is +365.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/shopping/sessions/%d/cart/%d", sid, cartResp.CartItemID), map[string]any{
		"quantity": 2,
	}, adminToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("update cart item failed: %d %s", rec.Code, rec.Body.String())
	}
	var updResp struct {
		Session ShoppingSessionDetail `json:"session"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &updResp)
	if updResp.Session.CartItems[0].EffectiveDueOnDate == nil || *updResp.Session.CartItems[0].EffectiveDueOnDate != expected365 {
		t.Fatalf("expected effective due %s, got %v", expected365, updResp.Session.CartItems[0].EffectiveDueOnDate)
	}

	// Stage Frozen Peas with going_to_freezer=false (overriding freezer default!) -> should keep non-freezer due (+14d).
	expectedPeas14 := today.AddDate(0, 0, 14).Format(domain.DateLayout)
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/shopping/sessions/%d/cart", sid), map[string]any{
		"product_id":       peasID,
		"quantity":         1,
		"going_to_freezer": false,
	}, memberToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("stage peas failed: %d %s", rec.Code, rec.Body.String())
	}

	// Stage an unknown barcode as a brand-new product -> creates catalog product immediately, stages item.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/shopping/sessions/%d/cart", sid), map[string]any{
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

	// Commit session!
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/shopping/sessions/%d/commit", sid), nil, adminToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("commit failed: %d %s", rec.Code, rec.Body.String())
	}
	var commitResp struct {
		Session        ShoppingSessionDetail `json:"session"`
		CommittedItems []Item                `json:"committed_items"`
		PDFURLs        []string              `json:"pdf_urls"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &commitResp)
	if commitResp.Session.Phase != "transferring" {
		t.Fatalf("expected transferring phase, got %s", commitResp.Session.Phase)
	}
	if len(commitResp.CommittedItems) != 4 { // 2 chicken + 1 peas + 1 salami
		t.Fatalf("expected 4 committed items, got %d", len(commitResp.CommittedItems))
	}
	// 2 per_item labels for chicken + 1 single product label for peas = 3 network jobs, 1 consolidated batch PDF URL.
	if len(drv.jobs) != 3 {
		t.Fatalf("expected 3 print jobs on commit, got %d", len(drv.jobs))
	}
	if len(commitResp.PDFURLs) != 1 || !strings.Contains(commitResp.PDFURLs[0], "entries=") {
		t.Fatalf("expected 1 consolidated mixed batch pdf_url, got %+v", commitResp.PDFURLs)
	}
	// Fetch the consolidated batch PDF to verify it renders cleanly.
	pdfRec := doReq(t, h, http.MethodGet, commitResp.PDFURLs[0], nil, adminToken)
	if pdfRec.Code != http.StatusOK || !strings.HasPrefix(pdfRec.Body.String(), "%PDF-") {
		t.Fatalf("expected valid PDF from batch URL, got %d", pdfRec.Code)
	}

	// Duplicate commit must return 409 Conflict.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/shopping/sessions/%d/commit", sid), nil, memberToken)
	if rec.Code != http.StatusConflict {
		t.Fatalf("expected 409 on duplicate commit, got %d", rec.Code)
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
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/shopping/sessions/%d/transfer", sid), map[string]any{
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
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/shopping/sessions/%d/transfer", sid), map[string]any{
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

	// Transfer last remaining item (Salami) -> session must auto-complete!
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/shopping/sessions/%d/transfer", sid), map[string]any{
		"item_ids":    []int64{salamiItemID},
		"location_id": fridgeID,
	}, adminToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("transfer salami failed: %d %s", rec.Code, rec.Body.String())
	}
	var finalTransfer struct {
		Remaining int                   `json:"remaining"`
		Completed bool                  `json:"completed"`
		Session   ShoppingSessionDetail `json:"session"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &finalTransfer)
	if finalTransfer.Remaining != 0 || !finalTransfer.Completed || finalTransfer.Session.Phase != "completed" {
		t.Fatalf("expected auto-completion, got %+v", finalTransfer)
	}
}

func TestShoppingRejoinWithRollingAverageProducts(t *testing.T) {
	_, h, adminToken, _ := setupShoppingTestEnv(t)

	rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Produce"}, adminToken)
	var catOut struct{ Category struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &catOut)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Fridge"}, adminToken)
	var locOut struct{ Location struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &locOut)

	// Product with use_average_for_due_date = true on shopping list AND staged in cart.
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                            "Bananas",
		"category_id":                     catOut.Category.ID,
		"default_location_id":             locOut.Location.ID,
		"default_due_days":                5,
		"use_average_for_due_date":        true,
		"manually_added_to_shopping_list": true,
	}, adminToken)
	var pOut struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &pOut)

	rec = doReq(t, h, http.MethodPost, "/api/store-layouts", map[string]any{"name": "Publix"}, adminToken)
	var lr struct {
		StoreLayout StoreLayout `json:"store_layout"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &lr)

	// Start session and stage 2 units of the rolling-average product.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/sessions", map[string]any{"store_layout_id": lr.StoreLayout.ID}, adminToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("start session failed: %d %s", rec.Code, rec.Body.String())
	}
	var sr struct {
		Session ShoppingSessionDetail `json:"session"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &sr)

	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/shopping/sessions/%d/cart", sr.Session.ID), map[string]any{
		"product_id": pOut.Product.ID,
		"quantity":   2,
	}, adminToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("stage item failed: %d %s", rec.Code, rec.Body.String())
	}

	// Rejoin active session with a bounded context timeout — must not deadlock on single SQLite conn.
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	req := httptest.NewRequest(http.MethodPost, "/api/shopping/sessions", strings.NewReader(fmt.Sprintf(`{"store_layout_id":%d}`, lr.StoreLayout.ID)))
	req = req.WithContext(ctx)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+adminToken)
	rejoinRec := httptest.NewRecorder()
	h.ServeHTTP(rejoinRec, req)
	if rejoinRec.Code != http.StatusOK {
		t.Fatalf("rejoin session expected 200, got %d: %s", rejoinRec.Code, rejoinRec.Body.String())
	}
	var rejoinResp struct {
		Joined  bool                  `json:"joined"`
		Session ShoppingSessionDetail `json:"session"`
	}
	_ = json.Unmarshal(rejoinRec.Body.Bytes(), &rejoinResp)
	if !rejoinResp.Joined || len(rejoinResp.Session.CartItems) != 1 || rejoinResp.Session.CartItems[0].Quantity != 2 {
		t.Fatalf("unexpected rejoin response: %+v", rejoinResp)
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

	rec = doReq(t, h, http.MethodPost, "/api/store-layouts", map[string]any{"name": "Trader Joe's"}, adminToken)
	var lr struct {
		StoreLayout StoreLayout `json:"store_layout"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &lr)

	rec = doReq(t, h, http.MethodPost, "/api/shopping/sessions", map[string]any{"store_layout_id": lr.StoreLayout.ID}, adminToken)
	var sr struct {
		Session ShoppingSessionDetail `json:"session"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &sr)

	// Stage 3 units -> commit will print 3 item labels.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/shopping/sessions/%d/cart", sr.Session.ID), map[string]any{
		"product_id": pOut.Product.ID, "quantity": 3,
	}, adminToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("stage failed: %d %s", rec.Code, rec.Body.String())
	}

	req := httptest.NewRequest(http.MethodPost, fmt.Sprintf("/api/shopping/sessions/%d/commit", sr.Session.ID), nil).WithContext(reqCtx)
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
