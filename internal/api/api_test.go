package api

import (
	"bytes"
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math/big"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"itemized/internal/db"
	"itemized/internal/printer"
)

type fakeDriver struct {
	jobs []string
	fail bool
}

func (f *fakeDriver) Print(_ context.Context, _ printer.PrinterConfig, label *printer.RenderedLabel) error {
	if f.fail {
		return errors.New("printer offline")
	}
	f.jobs = append(f.jobs, string(printer.EncodeZPL(label)))
	return nil
}

func (f *fakeDriver) MediaReady(_ context.Context, _ string) (string, error) {
	return "na_label_2.25x1in", nil
}

func doReq(t *testing.T, h http.Handler, method, path string, body any, bearer string) *httptest.ResponseRecorder {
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
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestFullAPILifecycle(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>itemized-spa</body></html>")},
	}
	srv := NewServer(conn, spaFS)
	drv := &fakeDriver{}
	srv.Printer.RegisterDriver(printer.DriverIPPZPL, drv)
	h := srv.Handler()

	// 1. Healthcheck
	rec := doReq(t, h, http.MethodGet, "/up", nil, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /up expected 200, got %d", rec.Code)
	}

	// 2. First-run admin setup + lockout
	rec = doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email": "admin@home.local", "password": "password123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email": "evil@home.local", "password": "password123",
	}, "")
	if rec.Code != http.StatusForbidden {
		t.Fatalf("second setup expected 403, got %d", rec.Code)
	}

	// 3. Bearer login for admin, create member, verify member gets 403 on /api/users
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("admin login expected 200, got %d", rec.Code)
	}
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	adminTok := loginResp.Token

	rec = doReq(t, h, http.MethodPost, "/api/users", map[string]any{
		"email": "member@home.local", "password": "password123", "role": "member",
	}, adminTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create member expected 201, got %d: %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "member@home.local", "password": "password123", "mode": "bearer",
	}, "")
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	memberTok := loginResp.Token

	rec = doReq(t, h, http.MethodGet, "/api/users", nil, memberTok)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("member GET /api/users expected 403, got %d", rec.Code)
	}

	// 4. Create category, normal location, freezer location
	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Dairy"}, adminTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create category failed: %d %s", rec.Code, rec.Body.String())
	}
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Fridge", "is_freezer": false}, adminTok)
	var fridgeResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &fridgeResp)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Chest Freezer", "is_freezer": true}, adminTok)
	var freezerResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &freezerResp)

	// 5. Configure printer + custom label template override + test reset
	rec = doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Zebra ZSB", "driver": "ipp_zpl", "endpoint": "http://192.168.1.50:631/ipp/print", "enabled": true,
	}, adminTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create printer failed: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPut, "/api/label-templates/item", map[string]any{
		"content": `{"version":1,"padding_mm":2,"qr":{"enabled":true,"position":"middle_left","size":"md"},"fields":[{"field":"product_name","enabled":true,"position":"top_right","align":"left","size":"lg","bold":true,"max_lines":2}]}`,
	}, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("upsert template failed: %d %s", rec.Code, rec.Body.String())
	}

	// 6. Purchase workflow: creates product + variant + 2 barcodes + 2 items + prints 2 labels
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"new_product": map[string]any{
			"name":                       "Milk, Whole",
			"category_id":                catResp.Category.ID,
			"default_location_id":        fridgeResp.Location.ID,
			"default_due_days":           10,
			"default_due_days_on_open":   5,
			"default_due_days_on_freeze": 90,
			"minimum_value":              3,
			"label_print_mode":           "per_item",
		},
		"variant_name":            "Gallon",
		"barcode":                 "012345678905",
		"barcode_quantity":        1,
		"second_barcode":          "012345678999",
		"second_barcode_quantity": 2,
		"quantity":                2,
	}, adminTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("purchase workflow failed: %d %s", rec.Code, rec.Body.String())
	}
	var purchResp struct {
		Product Product `json:"product"`
		Items   []Item  `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &purchResp)
	if len(purchResp.Items) != 2 {
		t.Fatalf("expected 2 items, got %d", len(purchResp.Items))
	}
	if len(drv.jobs) != 2 || !strings.Contains(drv.jobs[0], "^GFA,") || !strings.Contains(drv.jobs[1], "^GFA,") {
		t.Fatalf("expected 2 rendered item print jobs, got %d jobs", len(drv.jobs))
	}

	// Duplicate barcode on another variant returns 409 Conflict
	var vID int64
	_ = conn.QueryRow(`SELECT id FROM variants LIMIT 1`).Scan(&vID)
	rec = doReq(t, h, http.MethodPost, "/api/variants/1/barcodes", map[string]any{"barcode": "012345678905"}, adminTok)
	if rec.Code != http.StatusConflict {
		t.Fatalf("expected 409 for duplicate barcode, got %d", rec.Code)
	}

	// 7. FTS5 search + shopping list check (2 in stock < minimum_value 3 -> on shopping list!)
	rec = doReq(t, h, http.MethodGet, "/api/products?status=shopping_list&q=mil", nil, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("list products failed: %d", rec.Code)
	}
	var listResp struct {
		Products []Product `json:"products"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &listResp)
	if len(listResp.Products) != 1 || !listResp.Products[0].OnShoppingList {
		t.Fatalf("expected Milk on shopping list via FTS search, got %+v", listResp.Products)
	}

	// 8. Seed legacy_uuid on item 1 and verify BOTH /go/i/<legacy_uuid> and /api/scan/resolve work!
	legacyUUID := "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
	if _, err := conn.Exec(`UPDATE items SET legacy_uuid = ? WHERE id = ?`, legacyUUID, purchResp.Items[0].ID); err != nil {
		t.Fatalf("set legacy_uuid: %v", err)
	}

	rec = doReq(t, h, http.MethodPost, "/api/scan/resolve", map[string]any{
		"input": "https://my.itemizedapp.com/go/i/" + legacyUUID,
	}, memberTok)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"kind":"item"`) {
		t.Fatalf("legacy QR resolve failed: %d %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodPost, "/api/scan/resolve", map[string]any{
		"input": "https://itemized.local/go/i/1",
	}, memberTok)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"kind":"item"`) {
		t.Fatalf("integer QR resolve failed: %d %s", rec.Code, rec.Body.String())
	}

	// Browser QR links (/go/i/:id, /go/p/:id, /go/l/:id) serve SPA directly for the QR Quick Action screen
	for _, qrPath := range []string{"/go/i/" + legacyUUID, "/go/p/1", "/go/l/1"} {
		rec = doReq(t, h, http.MethodGet, qrPath, nil, memberTok)
		if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "itemized-spa") {
			t.Fatalf("expected 200 SPA HTML for %s, got %d -> %s", qrPath, rec.Code, rec.Body.String())
		}
	}

	// 9. Consume item 1 + Already-consumed idempotency + Undo via PATCH
	rec = doReq(t, h, http.MethodPost, "/api/items/1/consume", nil, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("consume failed: %d", rec.Code)
	}
	var firstConsume struct {
		AlreadyConsumed bool `json:"already_consumed"`
		Item            Item `json:"item"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &firstConsume)
	if firstConsume.AlreadyConsumed || firstConsume.Item.ConsumedOnDate == nil {
		t.Fatalf("expected initial consume already_consumed=false with date set, got %+v", firstConsume)
	}
	// Backdate consumed_on_date, then re-consume and verify original date is preserved with already_consumed=true
	rec = doReq(t, h, http.MethodPatch, "/api/items/1", map[string]any{"consumed_on_date": "2026-10-01"}, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("backdate consume failed: %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodPost, "/api/items/1/consume", nil, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("re-consume failed: %d", rec.Code)
	}
	var repeatConsume struct {
		AlreadyConsumed bool `json:"already_consumed"`
		Item            Item `json:"item"`
		Previous        Item `json:"previous"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &repeatConsume)
	if !repeatConsume.AlreadyConsumed || repeatConsume.Item.ConsumedOnDate == nil || *repeatConsume.Item.ConsumedOnDate != "2026-10-01" {
		t.Fatalf("expected already_consumed=true preserving 2026-10-01, got %+v", repeatConsume)
	}
	// Consumed QR link serves SPA directly and /api/scan/resolve returns the item with consumed_on_date intact
	rec = doReq(t, h, http.MethodGet, "/go/i/1", nil, memberTok)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "itemized-spa") {
		t.Fatalf("expected 200 SPA HTML for /go/i/1, got %d -> %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/scan/resolve", map[string]any{"input": "/go/i/1"}, memberTok)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"consumed_on_date":"2026-10-01"`) {
		t.Fatalf("expected scan resolve for consumed item 1 to include consumed_on_date, got %d -> %s", rec.Code, rec.Body.String())
	}
	// Undo consume
	rec = doReq(t, h, http.MethodPatch, "/api/items/1", map[string]any{"consumed_on_date": nil}, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("undo consume failed: %d", rec.Code)
	}

	// 10. Transfer item 1 to freezer -> applies default_due_days_on_freeze (90)
	rec = doReq(t, h, http.MethodPost, "/api/items/1/transfer", map[string]any{"location_id": freezerResp.Location.ID}, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("transfer to freezer failed: %d %s", rec.Code, rec.Body.String())
	}

	// 11. Inventory Audit summary + apply on Fridge (item 2 is there; scan nothing -> proposes consuming item 2)
	rec = doReq(t, h, http.MethodPost, "/api/workflows/inventory/summary", map[string]any{
		"location_id":      fridgeResp.Location.ID,
		"scanned_item_ids": []int64{},
	}, memberTok)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"to_consume"`) {
		t.Fatalf("inventory summary failed: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/workflows/inventory/apply", map[string]any{
		"location_id":      fridgeResp.Location.ID,
		"consume_item_ids": []int64{purchResp.Items[1].ID},
	}, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("inventory apply failed: %d %s", rec.Code, rec.Body.String())
	}
	// Audit reconciliation stamps "missing" on consumed units.
	rec = doReq(t, h, http.MethodGet, "/api/items?status=consumed", nil, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("consumed list after audit failed: %d %s", rec.Code, rec.Body.String())
	}
	var audited listItemsResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &audited)
	foundMissing := false
	for _, it := range audited.Items {
		if it.ID == purchResp.Items[1].ID {
			foundMissing = it.ConsumedReason != nil && *it.ConsumedReason == "missing"
		}
	}
	if !foundMissing {
		t.Fatalf("audit consume for item %d did not record consumed_reason=missing: %s", purchResp.Items[1].ID, rec.Body.String())
	}

	// 12. Offline printer returns non-fatal warning on purchase
	drv.fail = true
	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": purchResp.Product.ID, "quantity": 1,
	}, adminTok)
	if rec.Code != http.StatusCreated || !strings.Contains(rec.Body.String(), "printer offline") {
		t.Fatalf("expected 201 with non-fatal print_warnings, got %d %s", rec.Code, rec.Body.String())
	}

	// 13. Reset label template restores default
	rec = doReq(t, h, http.MethodDelete, "/api/label-templates/item", nil, adminTok)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "product_name") {
		t.Fatalf("reset template failed: %d %s", rec.Code, rec.Body.String())
	}

	// 14. LLM classify when unconfigured returns enabled:false gracefully
	rec = doReq(t, h, http.MethodPost, "/api/upc/classify", map[string]any{"title": "Milk"}, adminTok)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"enabled":false`) {
		t.Fatalf("unconfigured classify failed: %d %s", rec.Code, rec.Body.String())
	}
}

func TestShoppingListClearedOnPurchase(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>itemized-spa</body></html>")},
	}
	srv := NewServer(conn, spaFS)
	h := srv.Handler()

	// Setup admin + bearer token
	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{"email": "admin@home.local", "password": "password123"}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "admin@home.local", "password": "password123", "mode": "bearer"}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	tok := loginResp.Token

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry"}, tok)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Shelf"}, tok)
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)

	// Scenario 1: Manually added product with no minimum_value leaves shopping list on purchase
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Pasta", "category_id": catResp.Category.ID, "default_location_id": locResp.Location.ID,
		"manually_added_to_shopping_list": true, "label_print_mode": "none",
	}, tok)
	var prod1 struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &prod1)
	if !prod1.Product.OnShoppingList || !prod1.Product.ManuallyAddedToShoppingList {
		t.Fatalf("expected Pasta to start manually on shopping list")
	}

	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"product_id": prod1.Product.ID, "quantity": 1, "label_print_mode": "none",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("purchase Pasta failed: %d %s", rec.Code, rec.Body.String())
	}
	var purch1 struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &purch1)
	if purch1.Product.ManuallyAddedToShoppingList || purch1.Product.OnShoppingList {
		t.Fatalf("expected Pasta removed from shopping list after purchase, got manual=%v on_list=%v",
			purch1.Product.ManuallyAddedToShoppingList, purch1.Product.OnShoppingList)
	}

	// Scenario 2 & 3: Manually added product with minimum_value=3
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Soup", "category_id": catResp.Category.ID, "default_location_id": locResp.Location.ID,
		"minimum_value": 3, "manually_added_to_shopping_list": true, "label_print_mode": "none",
	}, tok)
	var prod2 struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &prod2)

	// Buy 2 via /api/items -> manual flag clears, but stock (2) < min (3) so still on shopping list
	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": prod2.Product.ID, "quantity": 2, "label_print_mode": "none",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create items Soup failed: %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodGet, "/api/products/2", nil, tok)
	var soupAfter2 struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &soupAfter2)
	if soupAfter2.Product.ManuallyAddedToShoppingList {
		t.Fatalf("expected Soup manual flag cleared after purchase")
	}
	if !soupAfter2.Product.OnShoppingList || soupAfter2.Product.InStockCount != 2 {
		t.Fatalf("expected Soup to remain on shopping list (stock 2 < min 3), got %+v", soupAfter2.Product)
	}

	// Buy 1 more via /api/workflows/purchase -> stock (3) >= min (3), leaves shopping list
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"product_id": prod2.Product.ID, "quantity": 1, "label_print_mode": "none",
	}, tok)
	var soupAfter3 struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &soupAfter3)
	if soupAfter3.Product.ManuallyAddedToShoppingList || soupAfter3.Product.OnShoppingList {
		t.Fatalf("expected Soup off shopping list once stock reaches 3, got manual=%v on_list=%v",
			soupAfter3.Product.ManuallyAddedToShoppingList, soupAfter3.Product.OnShoppingList)
	}
}

func TestPurchaseWorkflowVariantMeasurements(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>itemized-spa</body></html>")},
	}
	srv := NewServer(conn, spaFS)
	h := srv.Handler()

	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{"email": "admin@home.local", "password": "password123"}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "admin@home.local", "password": "password123", "mode": "bearer"}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	tok := loginResp.Token

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Beverages"}, tok)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Fridge"}, tok)
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)

	// Invalid variant measurement should be rejected with 422
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"new_product": map[string]any{
			"name": "Soda, Cola", "category_id": catResp.Category.ID, "default_location_id": locResp.Location.ID, "label_print_mode": "none",
		},
		"variant_name":         "Pepsi Cola",
		"variant_volume_value": 67.63,
		"variant_volume_unit":  "bogus_unit",
		"quantity":             1,
		"label_print_mode":     "none",
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for invalid variant unit, got %d %s", rec.Code, rec.Body.String())
	}

	// Valid product + variant measurement should persist on both
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"new_product": map[string]any{
			"name": "Soda, Cola", "category_id": catResp.Category.ID, "default_location_id": locResp.Location.ID,
			"volume_value": 67.63, "volume_unit": "fl_oz", "label_print_mode": "none",
		},
		"variant_name":         "Pepsi Cola",
		"variant_volume_value": 67.63,
		"variant_volume_unit":  "fl_oz",
		"barcode":              "012000001291",
		"barcode_quantity":     1,
		"quantity":             1,
		"label_print_mode":     "none",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201 for valid purchase with measurements, got %d %s", rec.Code, rec.Body.String())
	}
	var purchResp struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &purchResp)
	if purchResp.Product.VolumeValue == nil || *purchResp.Product.VolumeValue != 67.63 || purchResp.Product.VolumeUnit == nil || *purchResp.Product.VolumeUnit != "fl_oz" {
		t.Fatalf("expected product measurement 67.63 fl_oz, got %+v", purchResp.Product)
	}

	rec = doReq(t, h, http.MethodGet, "/api/products/1", nil, tok)
	var detail struct {
		Variants []Variant `json:"variants"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &detail)
	if len(detail.Variants) != 1 {
		t.Fatalf("expected 1 variant, got %d", len(detail.Variants))
	}
	v := detail.Variants[0]
	if v.Name != "Pepsi Cola" || v.VolumeValue == nil || *v.VolumeValue != 67.63 || v.VolumeUnit == nil || *v.VolumeUnit != "fl_oz" {
		t.Fatalf("expected variant Pepsi Cola with 67.63 fl_oz, got %+v", v)
	}
}

func TestNextLocationNameAndBulkUpdateVariant(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>itemized-spa</body></html>")},
	}
	srv := NewServer(conn, spaFS)
	h := srv.Handler()

	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{"email": "admin@home.local", "password": "password123"}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "admin@home.local", "password": "password123", "mode": "bearer"}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	tok := loginResp.Token

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Drinks"}, tok)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)

	makeLoc := func(name string) int64 {
		r := doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": name}, tok)
		var lr struct{ Location Location }
		_ = json.Unmarshal(r.Body.Bytes(), &lr)
		return lr.Location.ID
	}
	pantryID := makeLoc("Pantry")
	kitchenID := makeLoc("Kitchen")
	garageID := makeLoc("Garage")
	fridgeID := makeLoc("Fridge")

	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Soda, Cola", "category_id": catResp.Category.ID, "default_location_id": pantryID, "label_print_mode": "none",
	}, tok)
	var prodResp struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	if prodResp.Product.NextLocationName != "" {
		t.Fatalf("expected empty next_location_name when out of stock, got %q", prodResp.Product.NextLocationName)
	}

	// Create two variants
	rec = doReq(t, h, http.MethodPost, "/api/products/1/variants", map[string]any{"name": "Pepsi"}, tok)
	var v1 struct{ Variant Variant }
	_ = json.Unmarshal(rec.Body.Bytes(), &v1)
	rec = doReq(t, h, http.MethodPost, "/api/products/1/variants", map[string]any{"name": "Coke"}, tok)
	var v2 struct{ Variant Variant }
	_ = json.Unmarshal(rec.Body.Bytes(), &v2)

	// Add two items with no due date: first in Kitchen, second in Garage -> tie breaks to Kitchen (first entered)
	doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": 1, "location_id": kitchenID, "variant_id": v1.Variant.ID, "quantity": 1, "label_print_mode": "none",
	}, tok)
	doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": 1, "location_id": garageID, "variant_id": v1.Variant.ID, "quantity": 1, "label_print_mode": "none",
	}, tok)

	rec = doReq(t, h, http.MethodGet, "/api/products/1", nil, tok)
	var d1 struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &d1)
	if d1.Product.NextLocationName != "Kitchen" {
		t.Fatalf("expected tie-broken next_location_name=Kitchen, got %q", d1.Product.NextLocationName)
	}

	// Add third item in Fridge with a due date -> soonest due wins over unset due dates
	doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": 1, "location_id": fridgeID, "due_on_date": "2026-12-05", "quantity": 1, "label_print_mode": "none",
	}, tok)
	rec = doReq(t, h, http.MethodGet, "/api/products?status=in_stock", nil, tok)
	var listResp struct{ Products []Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &listResp)
	if len(listResp.Products) != 1 || listResp.Products[0].NextLocationName != "Fridge" {
		t.Fatalf("expected list next_location_name=Fridge, got %+v", listResp.Products)
	}

	// Bulk update_variant to v2 on items 1 and 2
	rec = doReq(t, h, http.MethodPost, "/api/items/bulk", map[string]any{
		"action": "update_variant", "item_ids": []int64{1, 2}, "variant_id": v2.Variant.ID,
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("bulk update_variant failed: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, "/api/products/1", nil, tok)
	var d2 struct{ Items []Item }
	_ = json.Unmarshal(rec.Body.Bytes(), &d2)
	for _, it := range d2.Items {
		if (it.ID == 1 || it.ID == 2) && (it.VariantID == nil || *it.VariantID != v2.Variant.ID) {
			t.Fatalf("expected item #%d updated to variant %d, got %+v", it.ID, v2.Variant.ID, it)
		}
	}
}

func TestCalculatedRollingAverageDueDays(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>itemized-spa</body></html>")},
	}
	srv := NewServer(conn, spaFS)
	h := srv.Handler()

	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{"email": "admin@home.local", "password": "password123"}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "admin@home.local", "password": "password123", "mode": "bearer"}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	tok := loginResp.Token

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Dairy"}, tok)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Fridge"}, tok)
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)

	// Product with rolling average enabled and no purchases -> calculated_due_days is nil
	doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Milk", "category_id": catResp.Category.ID, "default_location_id": locResp.Location.ID,
		"use_average_for_due_date": true, "label_print_mode": "none",
	}, tok)
	rec = doReq(t, h, http.MethodGet, "/api/products/1", nil, tok)
	var d0 struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &d0)
	if d0.Product.CalculatedDueDays != nil {
		t.Fatalf("expected nil calculated_due_days with no history, got %v", *d0.Product.CalculatedDueDays)
	}

	// Add 3 purchases with offsets 10, 12, 8 -> average = 10
	purchases := [][2]string{
		{"2026-10-01", "2026-10-11"}, // 10 days
		{"2026-10-15", "2026-10-27"}, // 12 days
		{"2026-11-01", "2026-11-09"}, // 8 days
	}
	for _, p := range purchases {
		doReq(t, h, http.MethodPost, "/api/items", map[string]any{
			"product_id": 1, "purchased_on_date": p[0], "due_on_date": p[1], "quantity": 1, "label_print_mode": "none",
		}, tok)
	}
	rec = doReq(t, h, http.MethodGet, "/api/products/1", nil, tok)
	var d1 struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &d1)
	if d1.Product.CalculatedDueDays == nil || *d1.Product.CalculatedDueDays != 10 {
		t.Fatalf("expected calculated_due_days=10, got %+v", d1.Product.CalculatedDueDays)
	}

	// Add 4th purchase with offset 20 -> last 3 are 12, 8, 20 -> round(40/3) = 13
	doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": 1, "purchased_on_date": "2026-11-15", "due_on_date": "2026-12-05", "quantity": 1, "label_print_mode": "none",
	}, tok)
	rec = doReq(t, h, http.MethodGet, "/api/products/1", nil, tok)
	var d2 struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &d2)
	if d2.Product.CalculatedDueDays == nil || *d2.Product.CalculatedDueDays != 13 {
		t.Fatalf("expected calculated_due_days=13, got %+v", d2.Product.CalculatedDueDays)
	}
}

func TestAutoReprintOnDueDateChangeAndInventoryAudit(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, nil)
	fake := &fakeDriver{}
	srv.Printer.RegisterDriver(printer.DriverRawTCPZPL, fake)
	h := srv.Handler()

	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{"email": "admin@home.local", "password": "password123"}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "admin@home.local", "password": "password123", "mode": "bearer"}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	tok := loginResp.Token

	// Configure an enabled raw TCP printer
	doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Test Zebra", "driver": "raw_tcp_zpl", "endpoint": "127.0.0.1:9100", "enabled": true,
	}, tok)

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Meat"}, tok)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Fridge", "is_freezer": false}, tok)
	var fridgeResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &fridgeResp)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Freezer", "is_freezer": true}, tok)
	var freezerResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &freezerResp)

	// Product 1: per_item with open=5, freeze=90, thaw=3
	doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Chicken", "category_id": catResp.Category.ID, "default_location_id": fridgeResp.Location.ID,
		"default_due_days": 30, "default_due_days_on_open": 5, "default_due_days_on_freeze": 90, "default_due_days_on_thaw": 3,
		"label_print_mode": "per_item",
	}, tok)
	// Create item 1 with label_print_mode="none" override so initial print count is 0
	doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": 1, "quantity": 1, "label_print_mode": "none",
	}, tok)

	// Open item 1 -> due date shortens from +30d to +5d -> triggers 1 print
	doReq(t, h, http.MethodPost, "/api/items/1/open", nil, tok)
	if len(fake.jobs) != 1 {
		t.Fatalf("expected 1 print after Open shortened due date, got %d", len(fake.jobs))
	}

	// Open item 1 again -> due date unchanged -> still 1 print
	doReq(t, h, http.MethodPost, "/api/items/1/open", nil, tok)
	if len(fake.jobs) != 1 {
		t.Fatalf("expected no reprint when due date unchanged on Open, got %d", len(fake.jobs))
	}

	// Transfer item 1 into Freezer -> due date changes to +90d -> triggers print #2
	doReq(t, h, http.MethodPost, "/api/items/1/transfer", map[string]any{"location_id": freezerResp.Location.ID}, tok)
	if len(fake.jobs) != 2 {
		t.Fatalf("expected 2 prints after Freeze transfer, got %d", len(fake.jobs))
	}

	// Transfer item 1 back to Fridge (Thaw) -> due date changes to +3d -> triggers print #3
	doReq(t, h, http.MethodPost, "/api/items/1/transfer", map[string]any{"location_id": fridgeResp.Location.ID}, tok)
	if len(fake.jobs) != 3 {
		t.Fatalf("expected 3 prints after Thaw transfer, got %d", len(fake.jobs))
	}

	// Inventory Audit transfer into Freezer -> updates due date to +90d and triggers print #4
	doReq(t, h, http.MethodPost, "/api/workflows/inventory/apply", map[string]any{
		"location_id":       freezerResp.Location.ID,
		"transfer_item_ids": []int64{1},
	}, tok)
	if len(fake.jobs) != 4 {
		t.Fatalf("expected 4 prints after Inventory Audit freeze transfer, got %d", len(fake.jobs))
	}

	// Product 2: single mode -> Open should NOT trigger a print
	doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Milk", "category_id": catResp.Category.ID, "default_location_id": fridgeResp.Location.ID,
		"default_due_days": 30, "default_due_days_on_open": 5, "label_print_mode": "single",
	}, tok)
	doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": 2, "quantity": 1, "label_print_mode": "none",
	}, tok)
	doReq(t, h, http.MethodPost, "/api/items/2/open", nil, tok)
	if len(fake.jobs) != 4 {
		t.Fatalf("expected no print for label_print_mode=single, got %d", len(fake.jobs))
	}
}

func TestSecurityAdminOnlyEndpointsAndMemberPrinting(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, nil)
	fake := &fakeDriver{}
	srv.Printer.RegisterDriver(printer.DriverIPPZPL, fake)
	h := srv.Handler()

	// Setup admin + create member
	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{"email": "admin@home.local", "password": "password123"}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "admin@home.local", "password": "password123", "mode": "bearer"}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	adminTok := loginResp.Token

	doReq(t, h, http.MethodPost, "/api/users", map[string]any{"email": "member@home.local", "password": "password123", "role": "member"}, adminTok)
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "member@home.local", "password": "password123", "mode": "bearer"}, "")
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	memberTok := loginResp.Token

	// Admin creates printer, category, location, product
	rec = doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Zebra", "driver": "ipp_zpl", "endpoint": "http://192.168.1.50:631/ipp/print", "enabled": true,
	}, adminTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("admin create printer expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var prResp struct{ Printer PrinterRecord }
	_ = json.Unmarshal(rec.Body.Bytes(), &prResp)

	// Member must get 403 on settings, printers, and label templates
	forbiddenChecks := []struct {
		method string
		path   string
		body   any
	}{
		{http.MethodGet, "/api/settings", nil},
		{http.MethodPatch, "/api/settings", map[string]any{"base_url": "https://evil.example"}},
		{http.MethodGet, "/api/printers", nil},
		{http.MethodPost, "/api/printers", map[string]any{"name": "Rogue", "driver": "ipp_zpl", "endpoint": "http://127.0.0.1:9999"}},
		{http.MethodPatch, "/api/printers/1", map[string]any{"name": "X", "driver": "ipp_zpl", "endpoint": "http://127.0.0.1:9999", "enabled": true}},
		{http.MethodDelete, "/api/printers/1", nil},
		{http.MethodPost, "/api/printers/1/test", nil},
		{http.MethodPost, "/api/printers/1/detect-media", nil},
		{http.MethodGet, "/api/label-templates", nil},
		{http.MethodPut, "/api/label-templates/item", map[string]any{"content": "^XA^XZ"}},
		{http.MethodDelete, "/api/label-templates/item", nil},
	}
	for _, tc := range forbiddenChecks {
		rec := doReq(t, h, tc.method, tc.path, tc.body, memberTok)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("member %s %s expected 403, got %d: %s", tc.method, tc.path, rec.Code, rec.Body.String())
		}
	}

	// Admin succeeds on settings, printer test, and label templates
	if rec := doReq(t, h, http.MethodGet, "/api/settings", nil, adminTok); rec.Code != http.StatusOK {
		t.Fatalf("admin GET /api/settings expected 200, got %d", rec.Code)
	}
	if rec := doReq(t, h, http.MethodPost, "/api/printers/1/test", nil, adminTok); rec.Code != http.StatusOK {
		t.Fatalf("admin test printer expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	// Member can still trigger normal inventory label printing
	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry"}, memberTok)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Shelf"}, memberTok)
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Beans", "category_id": catResp.Category.ID, "default_location_id": locResp.Location.ID, "label_print_mode": "per_item",
	}, memberTok)
	var prodResp struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)

	jobsBefore := len(fake.jobs)
	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{"product_id": prodResp.Product.ID, "quantity": 1}, memberTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("member create item expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	if len(fake.jobs) != jobsBefore+1 {
		t.Fatalf("expected member item creation to trigger label print, jobs before=%d after=%d", jobsBefore, len(fake.jobs))
	}
}

func TestSecuritySessionRevocationAndLoginRateLimiting(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, nil)
	srv.LoginLimiter = newLoginRateLimiter(3, 60*1e9) // 3 per minute for test
	h := srv.Handler()

	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{"email": "admin@home.local", "password": "password123"}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "admin@home.local", "password": "password123", "mode": "bearer"}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	adminTok1 := loginResp.Token

	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "admin@home.local", "password": "password123", "mode": "bearer"}, "")
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	adminTok2 := loginResp.Token

	// Change password via adminTok1 -> adminTok2 is revoked, adminTok1 remains valid
	rec = doReq(t, h, http.MethodPatch, "/api/auth/account", map[string]any{
		"current_password": "password123", "new_password": "newpassword456",
	}, adminTok1)
	if rec.Code != http.StatusOK {
		t.Fatalf("account password change expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := doReq(t, h, http.MethodGet, "/api/auth/me", nil, adminTok1); rec.Code != http.StatusOK {
		t.Fatalf("expected current session adminTok1 valid, got %d", rec.Code)
	}
	if rec := doReq(t, h, http.MethodGet, "/api/auth/me", nil, adminTok2); rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected other session adminTok2 revoked (401), got %d", rec.Code)
	}

	// Create member, log in, then admin resets member's password -> member token revoked
	rec = doReq(t, h, http.MethodPost, "/api/users", map[string]any{"email": "m@home.local", "password": "password123", "role": "member"}, adminTok1)
	var userResp struct {
		User struct {
			ID int64 `json:"id"`
		} `json:"user"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &userResp)

	// Fresh limiter for rate-limit subtests
	srv.LoginLimiter = newLoginRateLimiter(2, 60*1e9)
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "m@home.local", "password": "password123", "mode": "bearer"}, "")
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	memberTok := loginResp.Token

	if rec := doReq(t, h, http.MethodPost, "/api/users/2/reset-password", map[string]any{"password": "resetpass789"}, adminTok1); rec.Code != http.StatusOK {
		t.Fatalf("reset password expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := doReq(t, h, http.MethodGet, "/api/auth/me", nil, memberTok); rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected member token revoked after reset, got %d", rec.Code)
	}

	// Rate limiting: TrustProxy=false ignores spoofed X-Forwarded-For
	srv.TrustProxy = false
	srv.LoginLimiter = newLoginRateLimiter(2, 60*1e9)
	sendLogin := func(remoteAddr, xff, email string) int {
		body, _ := json.Marshal(map[string]any{"email": email, "password": "wrong"})
		req := httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewReader(body))
		req.RemoteAddr = remoteAddr
		if xff != "" {
			req.Header.Set("X-Forwarded-For", xff)
		}
		r := httptest.NewRecorder()
		h.ServeHTTP(r, req)
		return r.Code
	}
	if code := sendLogin("203.0.113.10:1234", "198.51.100.1", "a@home.local"); code != http.StatusUnauthorized {
		t.Fatalf("attempt 1 expected 401, got %d", code)
	}
	if code := sendLogin("203.0.113.10:1234", "198.51.100.2", "b@home.local"); code != http.StatusUnauthorized {
		t.Fatalf("attempt 2 expected 401, got %d", code)
	}
	if code := sendLogin("203.0.113.10:1234", "198.51.100.3", "c@home.local"); code != http.StatusTooManyRequests {
		t.Fatalf("attempt 3 with spoofed XFF expected 429, got %d", code)
	}

	// Rate limiting: TrustProxy=true uses rightmost non-private IP in X-Forwarded-For
	srv.TrustProxy = true
	srv.LoginLimiter = newLoginRateLimiter(2, 60*1e9)
	// Same proxy RemoteAddr (10.0.0.2), different real client IPs -> distinct IP buckets
	if code := sendLogin("10.0.0.2:443", "198.51.100.10", "u1@home.local"); code != http.StatusUnauthorized {
		t.Fatalf("proxy client 1 expected 401, got %d", code)
	}
	if code := sendLogin("10.0.0.2:443", "198.51.100.11", "u2@home.local"); code != http.StatusUnauthorized {
		t.Fatalf("proxy client 2 expected 401, got %d", code)
	}
	if code := sendLogin("10.0.0.2:443", "198.51.100.12", "u3@home.local"); code != http.StatusUnauthorized {
		t.Fatalf("proxy client 3 expected 401 (distinct XFF), got %d", code)
	}
	// Same email across different IPs -> throttled by email bucket on 3rd attempt
	if code := sendLogin("10.0.0.2:443", "198.51.100.20", "victim@home.local"); code != http.StatusUnauthorized {
		t.Fatalf("email attempt 1 expected 401, got %d", code)
	}
	if code := sendLogin("10.0.0.2:443", "198.51.100.21", "victim@home.local"); code != http.StatusUnauthorized {
		t.Fatalf("email attempt 2 expected 401, got %d", code)
	}
	if code := sendLogin("10.0.0.2:443", "198.51.100.22", "victim@home.local"); code != http.StatusTooManyRequests {
		t.Fatalf("email attempt 3 expected 429, got %d", code)
	}

	// LAN client behind a single appending proxy cannot spoof public XFF when TRUST_PROXY=true
	srv.LoginLimiter = newLoginRateLimiter(2, 60*1e9)
	if code := sendLogin("10.0.0.2:443", "198.51.100.1, 192.168.1.50", "lan1@home.local"); code != http.StatusUnauthorized {
		t.Fatalf("lan spoof 1 expected 401, got %d", code)
	}
	if code := sendLogin("10.0.0.2:443", "198.51.100.2, 192.168.1.50", "lan2@home.local"); code != http.StatusUnauthorized {
		t.Fatalf("lan spoof 2 expected 401, got %d", code)
	}
	if code := sendLogin("10.0.0.2:443", "198.51.100.3, 192.168.1.50", "lan3@home.local"); code != http.StatusTooManyRequests {
		t.Fatalf("lan spoof 3 expected 429, got %d", code)
	}

	// With TRUSTED_PROXIES set, an untrusted direct LAN peer cannot spoof XFF
	trusted, err := ParseOptionalTrustedProxies("172.18.0.2/32")
	if err != nil {
		t.Fatalf("parse trusted proxies: %v", err)
	}
	srv.TrustedProxies = trusted
	srv.LoginLimiter = newLoginRateLimiter(2, 60*1e9)
	if code := sendLogin("192.168.1.99:1234", "198.51.100.31", "d1@home.local"); code != http.StatusUnauthorized {
		t.Fatalf("untrusted lan 1 expected 401, got %d", code)
	}
	if code := sendLogin("192.168.1.99:1234", "198.51.100.32", "d2@home.local"); code != http.StatusUnauthorized {
		t.Fatalf("untrusted lan 2 expected 401, got %d", code)
	}
	if code := sendLogin("192.168.1.99:1234", "198.51.100.33", "d3@home.local"); code != http.StatusTooManyRequests {
		t.Fatalf("untrusted lan 3 expected 429, got %d", code)
	}
}

func TestSecurityHeadersAndSPACSP(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	spaHTML := `<!doctype html><html><head><script src="./theme-init.js"></script></head><body>itemized-spa</body></html>`
	srv := NewServer(conn, fstest.MapFS{
		"index.html":    {Data: []byte(spaHTML)},
		"theme-init.js": {Data: []byte("/* theme */")},
	})
	srv.BasePath = "/itemized"
	srv.TrustIngressHeader = true
	h := srv.Handler()

	checkBaseline := func(t *testing.T, rec *httptest.ResponseRecorder) {
		t.Helper()
		if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
			t.Errorf("X-Content-Type-Options = %q, want nosniff", got)
		}
		if got := rec.Header().Get("Referrer-Policy"); got != "strict-origin-when-cross-origin" {
			t.Errorf("Referrer-Policy = %q, want strict-origin-when-cross-origin", got)
		}
		if got := rec.Header().Get("X-Frame-Options"); got != "SAMEORIGIN" {
			t.Errorf("X-Frame-Options = %q, want SAMEORIGIN", got)
		}
	}

	// Health endpoint gets baseline headers
	upRec := httptest.NewRecorder()
	h.ServeHTTP(upRec, httptest.NewRequest(http.MethodGet, "/up", nil))
	checkBaseline(t, upRec)

	// Subpath SPA shell gets CSP (no script unsafe-inline) and rewritten theme-init.js
	spaRec := httptest.NewRecorder()
	h.ServeHTTP(spaRec, httptest.NewRequest(http.MethodGet, "/itemized/", nil))
	checkBaseline(t, spaRec)
	csp := spaRec.Header().Get("Content-Security-Policy")
	if !strings.Contains(csp, "frame-ancestors 'self'") || !strings.Contains(csp, "'wasm-unsafe-eval'") {
		t.Fatalf("unexpected SPA CSP: %q", csp)
	}
	if strings.Contains(csp, "script-src 'self' 'unsafe-inline'") || !strings.Contains(csp, "script-src 'self' 'wasm-unsafe-eval'") {
		t.Fatalf("script-src should allow wasm-unsafe-eval without unsafe-inline: %q", csp)
	}
	if !strings.Contains(spaRec.Body.String(), `src="/itemized/theme-init.js"`) {
		t.Fatalf("expected rewritten theme-init.js src, got: %s", spaRec.Body.String())
	}

	// Trusted ingress prefix rewrites theme-init.js and preserves CSP
	ingReq := httptest.NewRequest(http.MethodGet, "/", nil)
	ingReq.Header.Set("X-Ingress-Path", "/api/hassio_ingress/tok123")
	ingRec := httptest.NewRecorder()
	h.ServeHTTP(ingRec, ingReq)
	checkBaseline(t, ingRec)
	if !strings.Contains(ingRec.Body.String(), `src="/api/hassio_ingress/tok123/theme-init.js"`) {
		t.Fatalf("expected ingress-rewritten theme-init.js src, got: %s", ingRec.Body.String())
	}
}

func TestSecurityBodyLimitAndQuantityCaps(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>itemized-spa</body></html>")},
	}
	srv := NewServer(conn, spaFS)
	h := srv.Handler()

	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{"email": "admin@home.local", "password": "password123"}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "admin@home.local", "password": "password123", "mode": "bearer"}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	tok := loginResp.Token

	// Oversized JSON body (>1 MiB) -> 413
	huge := `{"name":"` + strings.Repeat("a", maxJSONBodyBytes+1024) + `"}`
	req := httptest.NewRequest(http.MethodPost, "/api/categories", strings.NewReader(huge))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+tok)
	bigRec := httptest.NewRecorder()
	h.ServeHTTP(bigRec, req)
	if bigRec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized JSON expected 413, got %d: %s", bigRec.Code, bigRec.Body.String())
	}

	// Quantity > 500 rejected with 422 on items, purchase, and inventory apply
	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Food"}, tok)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Pantry"}, tok)
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Rice", "category_id": catResp.Category.ID, "default_location_id": locResp.Location.ID,
	}, tok)
	var prodResp struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)

	if rec := doReq(t, h, http.MethodPost, "/api/items", map[string]any{"product_id": prodResp.Product.ID, "quantity": 501}, tok); rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("POST /api/items quantity=501 expected 422, got %d", rec.Code)
	}
	if rec := doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{"product_id": prodResp.Product.ID, "quantity": 501}, tok); rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("POST /api/workflows/purchase quantity=501 expected 422, got %d", rec.Code)
	}
	if rec := doReq(t, h, http.MethodPost, "/api/workflows/inventory/apply", map[string]any{
		"location_id": locResp.Location.ID,
		"create_items": []map[string]any{
			{"product_id": prodResp.Product.ID, "quantity": 501},
		},
	}, tok); rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("POST /api/workflows/inventory/apply quantity=501 expected 422, got %d", rec.Code)
	}
}

func TestSPAServesWasmContentType(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	staticFS := fstest.MapFS{
		"index.html":               {Data: []byte("<!doctype html><html></html>")},
		"assets/zxing_reader.wasm": {Data: []byte{0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00}},
	}
	srv := NewServer(conn, staticFS)
	h := srv.Handler()

	req := httptest.NewRequest(http.MethodGet, "/assets/zxing_reader.wasm", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for wasm asset, got %d", rec.Code)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "application/wasm") {
		t.Fatalf("expected Content-Type application/wasm, got %q", ct)
	}
}

func TestRawTCPPrinterEndpointNormalizationAndTestPrint(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>itemized-spa</body></html>")},
	}
	srv := NewServer(conn, spaFS)
	h := srv.Handler()

	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{"email": "admin@home.local", "password": "password123"}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "admin@home.local", "password": "password123", "mode": "bearer"}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	tok := loginResp.Token

	// POST normalizes URL-formatted raw_tcp_zpl endpoint
	rec = doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Zebra Raw", "driver": "raw_tcp_zpl", "endpoint": "http://192.168.1.102:9100", "enabled": true,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/printers expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var createResp struct{ Printer PrinterRecord }
	_ = json.Unmarshal(rec.Body.Bytes(), &createResp)
	if createResp.Printer.Endpoint != "192.168.1.102:9100" {
		t.Fatalf("expected normalized endpoint 192.168.1.102:9100, got %q", createResp.Printer.Endpoint)
	}

	// PATCH normalizes bare host to :9100
	rec = doReq(t, h, http.MethodPatch, "/api/printers/1", map[string]any{
		"name": "Zebra Raw", "driver": "raw_tcp_zpl", "endpoint": "http://192.168.1.105", "enabled": true,
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH /api/printers/1 expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var storedEndpoint string
	if err := conn.QueryRow(`SELECT endpoint FROM printers WHERE id = 1`).Scan(&storedEndpoint); err != nil {
		t.Fatalf("query stored endpoint: %v", err)
	}
	if storedEndpoint != "192.168.1.105:9100" {
		t.Fatalf("expected updated normalized endpoint 192.168.1.105:9100, got %q", storedEndpoint)
	}

	// POST and PATCH reject invalid raw_tcp_zpl endpoints with 422
	for _, bad := range []string{"http://", "192.168.1.102:99999", "192.168.1.102:abc"} {
		rec = doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
			"name": "Bad", "driver": "raw_tcp_zpl", "endpoint": bad, "enabled": true,
		}, tok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("POST invalid endpoint %q expected 422, got %d: %s", bad, rec.Code, rec.Body.String())
		}
		rec = doReq(t, h, http.MethodPatch, "/api/printers/1", map[string]any{
			"name": "Bad", "driver": "raw_tcp_zpl", "endpoint": bad, "enabled": true,
		}, tok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("PATCH invalid endpoint %q expected 422, got %d: %s", bad, rec.Code, rec.Body.String())
		}
	}

	// Existing legacy DB row with http://<host>:<port> succeeds on POST /api/printers/{id}/test
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen tcp: %v", err)
	}
	defer ln.Close()
	received := make(chan string, 1)
	go func() {
		c, err := ln.Accept()
		if err != nil {
			return
		}
		defer c.Close()
		b, _ := io.ReadAll(c)
		received <- string(b)
	}()

	now := db.NowUTC()
	_, err = conn.Exec(`INSERT INTO printers (name, driver, endpoint, enabled, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)`,
		"Legacy Raw", "raw_tcp_zpl", "http://"+ln.Addr().String(), now, now)
	if err != nil {
		t.Fatalf("insert legacy printer: %v", err)
	}
	rec = doReq(t, h, http.MethodPost, "/api/printers/2/test", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/printers/2/test expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if zpl := <-received; !strings.Contains(zpl, "^XA") {
		t.Fatalf("expected ZPL payload over raw TCP, got %q", zpl)
	}
}

func TestAdminUserRoleManagement(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>itemized-spa</body></html>")},
	}
	srv := NewServer(conn, spaFS)
	h := srv.Handler()

	// Setup initial admin
	rec := doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email": "admin@home.local", "password": "password123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup expected 201, got %d: %s", rec.Code, rec.Body.String())
	}

	// Login as admin
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	var loginResp struct {
		Token string `json:"token"`
		User  struct {
			ID int64 `json:"id"`
		} `json:"user"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	adminTok := loginResp.Token
	adminID := loginResp.User.ID

	// Create a member
	rec = doReq(t, h, http.MethodPost, "/api/users", map[string]any{
		"email": "member@home.local", "password": "password123", "role": "member",
	}, adminTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create member expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var createResp struct {
		User struct {
			ID   int64  `json:"id"`
			Role string `json:"role"`
		} `json:"user"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &createResp)
	memberID := createResp.User.ID

	// Login as member
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "member@home.local", "password": "password123", "mode": "bearer",
	}, "")
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	memberTok := loginResp.Token

	// Member cannot update user roles -> 403
	rec = doReq(t, h, http.MethodPatch, "/api/users/"+strconv.FormatInt(adminID, 10), map[string]any{
		"role": "member",
	}, memberTok)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("member PATCH /api/users expected 403, got %d", rec.Code)
	}

	// Admin cannot change own role -> 422
	rec = doReq(t, h, http.MethodPatch, "/api/users/"+strconv.FormatInt(adminID, 10), map[string]any{
		"role": "member",
	}, adminTok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("self role change expected 422, got %d: %s", rec.Code, rec.Body.String())
	}

	// Admin promotes member to admin -> 200
	rec = doReq(t, h, http.MethodPatch, "/api/users/"+strconv.FormatInt(memberID, 10), map[string]any{
		"role": "admin",
	}, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("promote member expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &createResp)
	if createResp.User.Role != "admin" {
		t.Fatalf("expected role admin, got %q", createResp.User.Role)
	}

	// Admin demotes other admin back to member -> 200
	rec = doReq(t, h, http.MethodPatch, "/api/users/"+strconv.FormatInt(memberID, 10), map[string]any{
		"role": "member",
	}, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("demote admin expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &createResp)
	if createResp.User.Role != "member" {
		t.Fatalf("expected role member, got %q", createResp.User.Role)
	}

	// Invalid role -> 422
	rec = doReq(t, h, http.MethodPatch, "/api/users/"+strconv.FormatInt(memberID, 10), map[string]any{
		"role": "superuser",
	}, adminTok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("invalid role expected 422, got %d", rec.Code)
	}
}

func TestForceOIDCSettingAndLoginEnforcement(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>itemized-spa</body></html>")},
	}
	srv := NewServer(conn, spaFS)
	h := srv.Handler()

	// Setup admin and get bearer token
	rec := doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email": "admin@home.local", "password": "password123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup expected 201, got %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	adminTok := loginResp.Token

	// Default status: oidc_enabled=false, oidc_force=false, pairing_enabled=true
	rec = doReq(t, h, http.MethodGet, "/api/auth/status", nil, "")
	var statusResp struct {
		Initialized    bool `json:"initialized"`
		OIDCEnabled    bool `json:"oidc_enabled"`
		OIDCForce      bool `json:"oidc_force"`
		PairingEnabled bool `json:"pairing_enabled"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &statusResp)
	if !statusResp.Initialized || statusResp.OIDCEnabled || statusResp.OIDCForce || !statusResp.PairingEnabled {
		t.Fatalf("unexpected initial auth status: %+v", statusResp)
	}

	// Enabling oidc_force without OIDC config fails with 422
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{
		"oidc_force": true,
	}, adminTok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("forcing OIDC without config expected 422, got %d: %s", rec.Code, rec.Body.String())
	}

	// Configure OIDC + enable oidc_force -> 200
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{
		"oidc_issuer":    "http://127.0.0.1:1/issuer",
		"oidc_client_id": "itemized-client",
		"oidc_force":     true,
	}, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("enable OIDC force expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var settingsResp struct {
		OIDCForce bool `json:"oidc_force"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &settingsResp)
	if !settingsResp.OIDCForce {
		t.Fatalf("expected settings oidc_force=true")
	}

	// Auth status advertises oidc_enabled=true and oidc_force=true
	rec = doReq(t, h, http.MethodGet, "/api/auth/status", nil, "")
	_ = json.Unmarshal(rec.Body.Bytes(), &statusResp)
	if !statusResp.OIDCEnabled || !statusResp.OIDCForce {
		t.Fatalf("expected oidc_enabled=true and oidc_force=true, got %+v", statusResp)
	}

	// Local login (cookie mode) rejected with 403
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123",
	}, "")
	if rec.Code != http.StatusForbidden {
		t.Fatalf("local cookie login when forced expected 403, got %d: %s", rec.Code, rec.Body.String())
	}

	// Local login (bearer mode) rejected with 403
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	if rec.Code != http.StatusForbidden {
		t.Fatalf("local bearer login when forced expected 403, got %d: %s", rec.Code, rec.Body.String())
	}

	// OIDC login endpoint remains enabled (not 403/404; fails discovery with 502 on unreachable issuer)
	rec = doReq(t, h, http.MethodGet, "/api/auth/oidc/login", nil, "")
	if rec.Code == http.StatusForbidden || rec.Code == http.StatusNotFound {
		t.Fatalf("expected OIDC login endpoint to remain enabled, got %d", rec.Code)
	}

	// Clearing oidc_issuer automatically resets oidc_force to false
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{
		"oidc_issuer": "",
	}, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("clearing oidc_issuer expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &settingsResp)
	if settingsResp.OIDCForce {
		t.Fatalf("expected oidc_force reset to false after clearing oidc_issuer")
	}

	// Local login works again
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("local login after disabling OIDC expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestOIDCScopesAndAdminGroupCallbackFlow(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("generate rsa key: %v", err)
	}
	const kid = "api-test-key"
	var currentSub, currentEmail string
	var currentGroups []string

	var idp *httptest.Server
	idp = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/.well-known/openid-configuration":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"issuer":                                idp.URL,
				"authorization_endpoint":                idp.URL + "/authorize",
				"token_endpoint":                        idp.URL + "/token",
				"userinfo_endpoint":                     idp.URL + "/userinfo",
				"jwks_uri":                              idp.URL + "/jwks",
				"id_token_signing_alg_values_supported": []string{"RS256"},
			})
		case "/jwks":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"keys": []map[string]any{
					{
						"kty": "RSA",
						"kid": kid,
						"use": "sig",
						"alg": "RS256",
						"n":   base64.RawURLEncoding.EncodeToString(key.N.Bytes()),
						"e":   base64.RawURLEncoding.EncodeToString(big.NewInt(int64(key.E)).Bytes()),
					},
				},
			})
		case "/token":
			now := time.Now().UTC()
			header, _ := json.Marshal(map[string]any{"alg": "RS256", "typ": "JWT", "kid": kid})
			payload, _ := json.Marshal(map[string]any{
				"iss":          idp.URL,
				"sub":          currentSub,
				"aud":          "itemized-client",
				"iat":          now.Unix(),
				"exp":          now.Add(10 * time.Minute).Unix(),
				"email":        currentEmail,
				"entitlements": currentGroups,
			})
			signingInput := base64.RawURLEncoding.EncodeToString(header) + "." + base64.RawURLEncoding.EncodeToString(payload)
			digest := sha256.Sum256([]byte(signingInput))
			sig, _ := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, digest[:])
			_ = json.NewEncoder(w).Encode(map[string]any{
				"access_token": "tok",
				"token_type":   "Bearer",
				"expires_in":   600,
				"id_token":     signingInput + "." + base64.RawURLEncoding.EncodeToString(sig),
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer idp.Close()

	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, fstest.MapFS{"index.html": {Data: []byte("spa")}})
	srv.OIDC.HTTPClient = idp.Client()
	h := srv.Handler()

	// Setup local admin so we can configure settings via API.
	rec := doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]string{
		"email": "admin@home.local", "password": "password123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]string{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	adminTok := loginResp.Token

	// PATCH normalizes whitespace and GET returns exact values.
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{
		"oidc_issuer":         idp.URL,
		"oidc_client_id":      "itemized-client",
		"oidc_scopes":         "  openid   entitlements  email ",
		"oidc_groups_claim":   " entitlements ",
		"oidc_admin_group":    " itemized-admins ",
		"oidc_auto_provision": "true",
	}, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH /api/settings expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var settings map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &settings)
	if settings["oidc_scopes"] != "openid entitlements email" || settings["oidc_groups_claim"] != "entitlements" || settings["oidc_admin_group"] != "itemized-admins" {
		t.Fatalf("unexpected normalized settings: %+v", settings)
	}

	runOIDCLogin := func(sub, email string, groups []string) (string, string) {
		currentSub = sub
		currentEmail = email
		currentGroups = groups
		loginRec := doReq(t, h, http.MethodGet, "/api/auth/oidc/login?mode=bearer", nil, "")
		if loginRec.Code != http.StatusFound {
			t.Fatalf("oidc login expected 302, got %d: %s", loginRec.Code, loginRec.Body.String())
		}
		loc, err := url.Parse(loginRec.Header().Get("Location"))
		if err != nil {
			t.Fatalf("parse location: %v", err)
		}
		cbRec := doReq(t, h, http.MethodGet, "/api/auth/oidc/callback?state="+url.QueryEscape(loc.Query().Get("state"))+"&code=ok", nil, "")
		if cbRec.Code != http.StatusOK {
			t.Fatalf("oidc callback expected 200, got %d: %s", cbRec.Code, cbRec.Body.String())
		}
		var cbResp struct {
			User struct {
				Role string `json:"role"`
			} `json:"user"`
		}
		_ = json.Unmarshal(cbRec.Body.Bytes(), &cbResp)
		return loc.Query().Get("scope"), cbResp.User.Role
	}

	// Non-admin user gets member and custom scopes are requested.
	scope, role := runOIDCLogin("sub-bob", "bob@home.local", []string{"itemized-users"})
	if scope != "openid entitlements email" {
		t.Fatalf("scope = %q, want %q", scope, "openid entitlements email")
	}
	if role != "member" {
		t.Fatalf("expected bob role=member, got %q", role)
	}

	// Existing member promoted to admin on next login.
	_, role = runOIDCLogin("sub-bob", "bob@home.local", []string{"itemized-admins"})
	if role != "admin" {
		t.Fatalf("expected bob promoted to admin, got %q", role)
	}

	// Demoted back to member when another admin (local admin) exists.
	_, role = runOIDCLogin("sub-bob", "bob@home.local", []string{"itemized-users"})
	if role != "member" {
		t.Fatalf("expected bob demoted to member, got %q", role)
	}

	// Last-admin protection logs warning and keeps role=admin.
	var logBuf bytes.Buffer
	origOut := log.Writer()
	log.SetOutput(&logBuf)
	defer log.SetOutput(origOut)

	_, role = runOIDCLogin("sub-admin", "admin@home.local", []string{"itemized-users"})
	if role != "admin" {
		t.Fatalf("expected last admin retained, got %q", role)
	}
	if !strings.Contains(logBuf.String(), "skipped demoting last admin") {
		t.Fatalf("expected warning log for skipped demotion, got %q", logBuf.String())
	}

	// Clearing fields via PATCH deletes settings so GET returns empty strings.
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{
		"oidc_scopes":       "   ",
		"oidc_groups_claim": "",
		"oidc_admin_group":  "",
	}, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("clearing settings expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &settings)
	if settings["oidc_scopes"] != "" || settings["oidc_groups_claim"] != "" || settings["oidc_admin_group"] != "" {
		t.Fatalf("expected cleared OIDC fields, got %+v", settings)
	}
}

func TestTaxonomyUpdateValidation(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>itemized-spa</body></html>")},
	}
	srv := NewServer(conn, spaFS)
	h := srv.Handler()

	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{"email": "admin@home.local", "password": "password123"}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "admin@home.local", "password": "password123", "mode": "bearer"}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	tok := loginResp.Token

	// --- Categories: Food -> Dairy -> Cheese, plus Beverages ---
	var catResp struct{ Category Category }
	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Food"}, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	foodID := catResp.Category.ID

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Dairy", "parent_id": foodID}, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	dairyID := catResp.Category.ID

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Cheese", "parent_id": dairyID}, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	cheeseID := catResp.Category.ID

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Beverages"}, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	bevID := catResp.Category.ID

	// Reject blank category name
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/categories/%d", dairyID), map[string]any{"name": "   ", "parent_id": foodID}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("blank category name expected 422, got %d: %s", rec.Code, rec.Body.String())
	}

	// Reject self-parenting
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/categories/%d", foodID), map[string]any{"name": "Food", "parent_id": foodID}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("self-parent category expected 422, got %d: %s", rec.Code, rec.Body.String())
	}

	// Reject child & grandchild cycle
	for _, descID := range []int64{dairyID, cheeseID} {
		rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/categories/%d", foodID), map[string]any{"name": "Food", "parent_id": descID}, tok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("descendant cycle category (parent=%d) expected 422, got %d: %s", descID, rec.Code, rec.Body.String())
		}
	}

	// Rename & reparent Cheese under Beverages
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/categories/%d", cheeseID), map[string]any{"name": "Milk Drinks", "parent_id": bevID}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("update category expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	if catResp.Category.Name != "Milk Drinks" || catResp.Category.ParentID == nil || *catResp.Category.ParentID != bevID || catResp.Category.HierarchyName != "Beverages > Milk Drinks" {
		t.Fatalf("unexpected updated category: %+v", catResp.Category)
	}

	// Promote Milk Drinks to top-level (parent_id: null)
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/categories/%d", cheeseID), map[string]any{"name": "Milk Drinks", "parent_id": nil}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("promote category to top-level expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	if catResp.Category.ParentID != nil || catResp.Category.HierarchyName != "Milk Drinks" {
		t.Fatalf("expected top-level category, got %+v", catResp.Category)
	}

	// --- Locations: Kitchen -> Fridge -> Top Shelf, plus Garage ---
	var locResp struct{ Location Location }
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Kitchen", "is_freezer": false}, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	kitchenID := locResp.Location.ID

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Fridge", "parent_id": kitchenID, "is_freezer": false}, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	fridgeID := locResp.Location.ID

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Top Shelf", "parent_id": fridgeID, "is_freezer": false}, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	shelfID := locResp.Location.ID

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Garage", "is_freezer": false}, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	garageID := locResp.Location.ID

	// Reject blank location name
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/locations/%d", fridgeID), map[string]any{"name": "  ", "parent_id": kitchenID, "is_freezer": false}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("blank location name expected 422, got %d: %s", rec.Code, rec.Body.String())
	}

	// Reject self-parenting and child/grandchild cycles
	for _, descID := range []int64{kitchenID, fridgeID, shelfID} {
		rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/locations/%d", kitchenID), map[string]any{"name": "Kitchen", "parent_id": descID, "is_freezer": false}, tok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("cycle location (parent=%d) expected 422, got %d: %s", descID, rec.Code, rec.Body.String())
		}
	}

	// Rename, reparent under Garage, and enable is_freezer
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/locations/%d", shelfID), map[string]any{"name": "Chest Freezer", "parent_id": garageID, "is_freezer": true}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("update location expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	if locResp.Location.Name != "Chest Freezer" || locResp.Location.ParentID == nil || *locResp.Location.ParentID != garageID || !locResp.Location.IsFreezer || locResp.Location.HierarchyName != "Garage > Chest Freezer" {
		t.Fatalf("unexpected updated location: %+v", locResp.Location)
	}

	// Promote to top-level and disable is_freezer
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/locations/%d", shelfID), map[string]any{"name": "Chest Freezer", "parent_id": nil, "is_freezer": false}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("promote location to top-level expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	if locResp.Location.ParentID != nil || locResp.Location.IsFreezer || locResp.Location.HierarchyName != "Chest Freezer" {
		t.Fatalf("expected top-level non-freezer location, got %+v", locResp.Location)
	}
}

func TestFuzzyProductSearch(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>itemized-spa</body></html>")},
	}
	srv := NewServer(conn, spaFS)
	h := srv.Handler()

	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{"email": "fuzzy@home.local", "password": "password123"}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "fuzzy@home.local", "password": "password123", "mode": "bearer"}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	tok := loginResp.Token

	var catResp struct{ Category Category }
	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Food"}, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	catID := catResp.Category.ID

	var locResp struct{ Location Location }
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Pantry"}, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	locID := locResp.Location.ID

	createProduct := func(name string) int64 {
		var pResp struct{ Product Product }
		r := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
			"name":                name,
			"category_id":         catID,
			"default_location_id": locID,
		}, tok)
		if r.Code != http.StatusCreated {
			t.Fatalf("create product %q failed: %d %s", name, r.Code, r.Body.String())
		}
		_ = json.Unmarshal(r.Body.Bytes(), &pResp)
		return pResp.Product.ID
	}

	chickenID := createProduct("Chicken, Popcorn, Fried")
	createProduct("Soup, Chicken Noodle")
	createProduct("Nuts, Cashews, Whole")
	createProduct("Cashews")
	milkID := createProduct("Milk")
	createProduct("Milk, Whole")
	almondMilkID := createProduct("Almond Milk, Unsweetened")
	createProduct("Buttermilk")

	// Add a variant and 12-digit UPC-A barcode to Chicken, Popcorn, Fried
	var varResp struct{ Variant Variant }
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", chickenID), map[string]any{"name": "Tyson"}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create variant failed: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &varResp)

	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/variants/%d/barcodes", varResp.Variant.ID), map[string]any{
		"barcode":          "012345678905",
		"default_quantity": 1,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create barcode failed: %d %s", rec.Code, rec.Body.String())
	}

	// Add stock & due dates to test explicit sort overrides
	doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id":  milkID,
		"location_id": locID,
		"due_on_date": "2026-12-20",
		"quantity":    1,
	}, tok)
	doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id":  almondMilkID,
		"location_id": locID,
		"due_on_date": "2026-12-05",
		"quantity":    3,
	}, tok)

	searchNames := func(q, sortParam string) []string {
		params := url.Values{}
		params.Set("status", "all")
		params.Set("q", q)
		if sortParam != "" {
			params.Set("sort", sortParam)
		}
		r := doReq(t, h, http.MethodGet, "/api/products?"+params.Encode(), nil, tok)
		if r.Code != http.StatusOK {
			t.Fatalf("search q=%q failed: %d %s", q, r.Code, r.Body.String())
		}
		var resp struct {
			Products []Product `json:"products"`
		}
		_ = json.Unmarshal(r.Body.Bytes(), &resp)
		names := make([]string, len(resp.Products))
		for i, p := range resp.Products {
			names[i] = p.Name
		}
		return names
	}

	contains := func(list []string, target string) bool {
		for _, s := range list {
			if s == target {
				return true
			}
		}
		return false
	}

	// 1. Reordered words & omitted punctuation
	if got := searchNames("Fried Chicken Popcorn", ""); !contains(got, "Chicken, Popcorn, Fried") {
		t.Fatalf("expected reordered words to match Chicken, Popcorn, Fried; got %v", got)
	}

	// 2. Extra descriptive words (LLM-classified style)
	if got := searchNames("Chicken, Popcorn, Fried, Original", ""); !contains(got, "Chicken, Popcorn, Fried") {
		t.Fatalf("expected extra descriptive words to match Chicken, Popcorn, Fried; got %v", got)
	}

	// 3. Multi-word order-independent keywords
	if got := searchNames("whole nuts", ""); !contains(got, "Nuts, Cashews, Whole") {
		t.Fatalf("expected multi-word keywords to match Nuts, Cashews, Whole; got %v", got)
	}

	// 4. Partial substring
	if got := searchNames("cash", ""); !contains(got, "Nuts, Cashews, Whole") {
		t.Fatalf("expected partial substring to match Nuts, Cashews, Whole; got %v", got)
	}

	// 5. Typo tolerance via trigram similarity (single-word and multi-word names)
	if got := searchNames("Cashewz", ""); !contains(got, "Cashews") {
		t.Fatalf("expected typo 'Cashewz' to match 'Cashews'; got %v", got)
	}
	if got := searchNames("chiken", ""); !contains(got, "Chicken, Popcorn, Fried") {
		t.Fatalf("expected typo 'chiken' to match 'Chicken, Popcorn, Fried'; got %v", got)
	}

	// 6. Tiered relevance ordering: Exact > Prefix > WholeWord > Substring
	if got := searchNames("Milk", ""); len(got) < 4 ||
		got[0] != "Milk" ||
		got[1] != "Milk, Whole" ||
		got[2] != "Almond Milk, Unsweetened" ||
		got[3] != "Buttermilk" {
		t.Fatalf("expected tiered order [Milk, Milk, Whole, Almond Milk, Unsweetened, Buttermilk], got %v", got)
	}
	if got := searchNames("chick", ""); len(got) < 2 || got[0] != "Chicken, Popcorn, Fried" {
		t.Fatalf("expected prefix match 'Chicken, Popcorn, Fried' before 'Soup, Chicken Noodle', got %v", got)
	}

	// 7. Explicit sort overrides (due_date and stock put Almond Milk first)
	if got := searchNames("Milk", "due_date"); len(got) < 2 || got[0] != "Almond Milk, Unsweetened" {
		t.Fatalf("expected sort=due_date to put Almond Milk first, got %v", got)
	}
	if got := searchNames("Milk", "stock"); len(got) < 2 || got[0] != "Almond Milk, Unsweetened" {
		t.Fatalf("expected sort=stock to put Almond Milk first, got %v", got)
	}

	// 8. Punctuation-only query returns empty
	if got := searchNames(",,,---", ""); len(got) != 0 {
		t.Fatalf("expected punctuation-only query to return empty, got %v", got)
	}

	// 9. 12-digit UPC-A and 13-digit leading-zero EAN-13 barcode queries
	for _, bc := range []string{"012345678905", "0012345678905"} {
		got := searchNames(bc, "")
		if len(got) != 1 || got[0] != "Chicken, Popcorn, Fried" {
			t.Fatalf("expected barcode query %q to return [Chicken, Popcorn, Fried], got %v", bc, got)
		}
	}
}

func TestMergeProductsAndAliasResolution(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>itemized-spa</body></html>")},
	}
	srv := NewServer(conn, spaFS)
	h := srv.Handler()

	// Setup admin + bearer token
	rec := doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email": "admin@home.local", "password": "password123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	tok := loginResp.Token

	// Create category & location
	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry"}, tok)
	var catResp struct {
		Category Category `json:"category"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Shelf"}, tok)
	var locResp struct {
		Location Location `json:"location"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)

	createProduct := func(name string) Product {
		rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
			"name":                name,
			"category_id":         catResp.Category.ID,
			"default_location_id": locResp.Location.ID,
		}, tok)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create product %q expected 201, got %d: %s", name, rec.Code, rec.Body.String())
		}
		var resp struct {
			Product Product `json:"product"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &resp)
		return resp.Product
	}

	prodA := createProduct("Olive Oil, Extra Virgin")
	prodB := createProduct("EVOO")
	prodC := createProduct("Extra Virgin Olive Oil")

	legacyUUIDB := "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee1"
	legacyUUIDC := "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee2"
	if _, err := conn.Exec(`UPDATE products SET legacy_uuid = ? WHERE id = ?`, legacyUUIDB, prodB.ID); err != nil {
		t.Fatalf("set legacy_uuid B: %v", err)
	}
	if _, err := conn.Exec(`UPDATE products SET legacy_uuid = ? WHERE id = ?`, legacyUUIDC, prodC.ID); err != nil {
		t.Fatalf("set legacy_uuid C: %v", err)
	}

	// Add variants, retail barcodes, and items (both unconsumed and consumed) to prodB and prodC
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", prodB.ID), map[string]any{"name": "500ml Bottle"}, tok)
	var varBResp struct {
		Variant Variant `json:"variant"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &varBResp)
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/variants/%d/barcodes", varBResp.Variant.ID), map[string]any{
		"barcode": "012345678905", "default_quantity": 1,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create barcode expected 201, got %d: %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": prodB.ID, "variant_id": varBResp.Variant.ID, "location_id": locResp.Location.ID, "quantity": 2,
	}, tok)
	var itemsBResp struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &itemsBResp)
	// Consume one of prodB's items to verify consumed history also moves
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/consume", itemsBResp.Items[0].ID), nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("consume item expected 200, got %d", rec.Code)
	}

	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": prodC.ID, "location_id": locResp.Location.ID, "quantity": 1,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create item C expected 201, got %d", rec.Code)
	}

	// Validation error cases
	rec = doReq(t, h, http.MethodPost, "/api/products/merge", map[string]any{
		"target_product_id": prodA.ID, "source_product_ids": []int64{},
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("empty sources expected 422, got %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodPost, "/api/products/merge", map[string]any{
		"target_product_id": prodA.ID, "source_product_ids": []int64{prodA.ID, prodB.ID},
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("self-merge expected 422, got %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodPost, "/api/products/merge", map[string]any{
		"target_product_id": 99999, "source_product_ids": []int64{prodB.ID},
	}, tok)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("missing target expected 404, got %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodPost, "/api/products/merge", map[string]any{
		"target_product_id": prodA.ID, "source_product_ids": []int64{prodB.ID, 99999},
	}, tok)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("missing source expected 404, got %d", rec.Code)
	}

	// Merge prodB and prodC into prodA
	highestMergedID := prodC.ID
	rec = doReq(t, h, http.MethodPost, "/api/products/merge", map[string]any{
		"target_product_id":  prodA.ID,
		"source_product_ids": []int64{prodB.ID, prodC.ID},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("merge expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var mergeResp struct {
		Product     Product `json:"product"`
		MergedCount int     `json:"merged_count"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &mergeResp)
	if mergeResp.Product.ID != prodA.ID || mergeResp.MergedCount != 2 {
		t.Fatalf("unexpected merge response: %+v", mergeResp)
	}
	if mergeResp.Product.InStockCount != 2 {
		t.Fatalf("expected 2 in-stock items after merge (1 unconsumed from B + 1 from C), got %d", mergeResp.Product.InStockCount)
	}

	// Source products are deleted
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", prodB.ID), nil, tok)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("merged source B expected 404 on GET /api/products/:id, got %d", rec.Code)
	}

	// Target product has all variants + all items (including consumed)
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d?include_consumed=true", prodA.ID), nil, tok)
	var detailResp struct {
		Product  Product   `json:"product"`
		Variants []Variant `json:"variants"`
		Items    []Item    `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &detailResp)
	if len(detailResp.Variants) != 1 || detailResp.Variants[0].ID != varBResp.Variant.ID {
		t.Fatalf("expected variant from B on A, got %+v", detailResp.Variants)
	}
	if len(detailResp.Items) != 3 {
		t.Fatalf("expected 3 total items (2 unconsumed + 1 consumed) on A, got %d", len(detailResp.Items))
	}

	// Newly created product must NOT reuse highestMergedID
	prodD := createProduct("Olive Oil, Cooking")
	if prodD.ID <= highestMergedID {
		t.Fatalf("expected new product ID > %d (merged highest ID), got %d", highestMergedID, prodD.ID)
	}

	// GET /go/p/<merged-id> and /go/p/<merged-legacy-uuid> serve the SPA directly for QR Quick Action
	for _, token := range []string{strconv.FormatInt(prodB.ID, 10), legacyUUIDB, strings.ToUpper(legacyUUIDC)} {
		rec := doReq(t, h, http.MethodGet, "/go/p/"+token, nil, tok)
		if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "itemized-spa") {
			t.Fatalf("GET /go/p/%s expected 200 SPA HTML, got %d -> %s", token, rec.Code, rec.Body.String())
		}
	}

	// POST /api/scan/resolve resolves merged product QR URLs, bare legacy UUID, and moved retail barcode
	for _, scanInput := range []string{
		fmt.Sprintf("https://itemized.local/go/p/%d", prodB.ID),
		fmt.Sprintf("https://old.itemizedapp.com/go/p/%s", legacyUUIDB),
		legacyUUIDC,
	} {
		rec := doReq(t, h, http.MethodPost, "/api/scan/resolve", map[string]any{"input": scanInput}, tok)
		if rec.Code != http.StatusOK {
			t.Fatalf("scan resolve %q expected 200, got %d", scanInput, rec.Code)
		}
		var scanResp struct {
			Kind    string  `json:"kind"`
			Product Product `json:"product"`
			Items   []Item  `json:"items"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &scanResp)
		if scanResp.Kind != "product" || scanResp.Product.ID != prodA.ID || len(scanResp.Items) != 2 {
			t.Fatalf("scan resolve %q expected kind=product id=%d items=2, got %+v", scanInput, prodA.ID, scanResp)
		}
	}

	// Retail barcode from moved variant resolves to prodA
	rec = doReq(t, h, http.MethodPost, "/api/scan/resolve", map[string]any{"input": "012345678905"}, tok)
	var bcScanResp struct {
		Kind    string  `json:"kind"`
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &bcScanResp)
	if bcScanResp.Kind != "barcode" || bcScanResp.Product.ID != prodA.ID {
		t.Fatalf("moved retail barcode expected kind=barcode product=%d, got %+v", prodA.ID, bcScanResp)
	}

	// Chained merge: merge prodA into prodD -> aliases from prodB and prodC must now resolve to prodD
	rec = doReq(t, h, http.MethodPost, "/api/products/merge", map[string]any{
		"target_product_id":  prodD.ID,
		"source_product_ids": []int64{prodA.ID},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("chained merge expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	for _, scanInput := range []string{
		fmt.Sprintf("https://itemized.local/go/p/%d", prodB.ID),
		fmt.Sprintf("https://itemized.local/go/p/%d", prodA.ID),
		legacyUUIDB,
		legacyUUIDC,
	} {
		rec := doReq(t, h, http.MethodPost, "/api/scan/resolve", map[string]any{"input": scanInput}, tok)
		var scanResp struct {
			Kind    string  `json:"kind"`
			Product Product `json:"product"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &scanResp)
		if scanResp.Kind != "product" || scanResp.Product.ID != prodD.ID {
			t.Fatalf("chained merge scan %q expected product %d, got %+v", scanInput, prodD.ID, scanResp)
		}
	}

	// Deleting destination prodD cascades and removes merge aliases cleanly
	rec = doReq(t, h, http.MethodDelete, fmt.Sprintf("/api/products/%d", prodD.ID), nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("delete prodD expected 200, got %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodPost, "/api/scan/resolve", map[string]any{
		"input": fmt.Sprintf("/go/p/%d", prodB.ID),
	}, tok)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"kind":"unknown"`) {
		t.Fatalf("expected kind=unknown after destination deleted, got %d %s", rec.Code, rec.Body.String())
	}
}

func TestScanResolveRetailBarcodeEquivalence(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>itemized-spa</body></html>")},
	}
	srv := NewServer(conn, spaFS)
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
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	tok := loginResp.Token

	// Create category + location
	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry"}, tok)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Shelf"}, tok)
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)

	createProductWithBarcode := func(prodName, varName, barcode string) (Product, Variant) {
		rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
			"name":                prodName,
			"category_id":         catResp.Category.ID,
			"default_location_id": locResp.Location.ID,
		}, tok)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create product %s failed: %d %s", prodName, rec.Code, rec.Body.String())
		}
		var pResp struct{ Product Product }
		_ = json.Unmarshal(rec.Body.Bytes(), &pResp)

		rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", pResp.Product.ID), map[string]any{
			"name": varName,
		}, tok)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create variant %s failed: %d %s", varName, rec.Code, rec.Body.String())
		}
		var vResp struct{ Variant Variant }
		_ = json.Unmarshal(rec.Body.Bytes(), &vResp)

		rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/variants/%d/barcodes", vResp.Variant.ID), map[string]any{
			"barcode":          barcode,
			"default_quantity": 2,
		}, tok)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create barcode %s failed: %d %s", barcode, rec.Code, rec.Body.String())
		}
		return pResp.Product, vResp.Variant
	}

	// Stored 12-digit UPC-A
	bagelProd, bagelVar := createProductWithBarcode("Bagel", "THOMAS' Plain Bagels", "048121277079")
	// Stored 13-digit leading-zero EAN-13
	pastaProd, pastaVar := createProductWithBarcode("Pasta", "Imported Rigatoni", "0810732022887")
	// Exact-match precedence pair: both 12-digit and 13-digit stored on distinct products
	exact12Prod, exact12Var := createProductWithBarcode("Exact 12", "12-digit variant", "012345678905")
	exact13Prod, exact13Var := createProductWithBarcode("Exact 13", "13-digit variant", "0012345678905")

	resolve := func(input string) struct {
		Kind        string  `json:"kind"`
		VariantID   int64   `json:"variant_id"`
		VariantName string  `json:"variant_name"`
		Product     Product `json:"product"`
		Barcode     any     `json:"barcode"`
	} {
		rec := doReq(t, h, http.MethodPost, "/api/scan/resolve", map[string]any{"input": input}, tok)
		if rec.Code != http.StatusOK {
			t.Fatalf("POST /api/scan/resolve %q expected 200, got %d: %s", input, rec.Code, rec.Body.String())
		}
		var out struct {
			Kind        string  `json:"kind"`
			VariantID   int64   `json:"variant_id"`
			VariantName string  `json:"variant_name"`
			Product     Product `json:"product"`
			Barcode     any     `json:"barcode"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out
	}

	// 13-digit EAN-13 scan matches stored 12-digit UPC-A
	if got := resolve("0048121277079"); got.Kind != "barcode" || got.Product.ID != bagelProd.ID || got.VariantID != bagelVar.ID {
		t.Fatalf("13-digit EAN-13 scan expected Bagel variant %d, got %+v", bagelVar.ID, got)
	}

	// 14-digit GTIN-14 scan matches stored 12-digit UPC-A
	if got := resolve("00048121277079"); got.Kind != "barcode" || got.Product.ID != bagelProd.ID || got.VariantID != bagelVar.ID {
		t.Fatalf("14-digit GTIN-14 scan expected Bagel variant %d, got %+v", bagelVar.ID, got)
	}

	// 11-digit leading-zero-stripped scan matches stored 12-digit UPC-A
	if got := resolve("48121277079"); got.Kind != "barcode" || got.Product.ID != bagelProd.ID || got.VariantID != bagelVar.ID {
		t.Fatalf("11-digit scan expected Bagel variant %d, got %+v", bagelVar.ID, got)
	}

	// 12-digit UPC-A scan matches stored 13-digit leading-zero EAN-13
	if got := resolve("810732022887"); got.Kind != "barcode" || got.Product.ID != pastaProd.ID || got.VariantID != pastaVar.ID {
		t.Fatalf("12-digit UPC-A scan expected Pasta variant %d, got %+v", pastaVar.ID, got)
	}

	// Exact match takes precedence when both 12-digit and 13-digit forms exist
	if got := resolve("012345678905"); got.Kind != "barcode" || got.Product.ID != exact12Prod.ID || got.VariantID != exact12Var.ID {
		t.Fatalf("exact 12-digit scan expected variant %d, got %+v", exact12Var.ID, got)
	}
	if got := resolve("0012345678905"); got.Kind != "barcode" || got.Product.ID != exact13Prod.ID || got.VariantID != exact13Var.ID {
		t.Fatalf("exact 13-digit scan expected variant %d, got %+v", exact13Var.ID, got)
	}

	// Unrecognized retail barcode still returns unknown
	if got := resolve("0999999999999"); got.Kind != "unknown" {
		t.Fatalf("unrecognized barcode expected kind=unknown, got %+v", got)
	}
}

func TestScanResolveIncludesVariantMeasurements(t *testing.T) {
	_, h, tok, catID, locID := setupCatalogTestServer(t)

	rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                  "Olive Oil",
		"category_id":           catID,
		"default_location_id":   locID,
		"use_item_measurements": true,
		"volume_unit":           "ml",
		"label_print_mode":      "none",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product failed: %d %s", rec.Code, rec.Body.String())
	}
	var pResp struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &pResp)

	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", pResp.Product.ID), map[string]any{
		"name":         "Bottle",
		"volume_value": 750,
		"volume_unit":  "ml",
		"barcodes": []map[string]any{
			{"barcode": "076543210987", "default_quantity": 1},
		},
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create variant failed: %d %s", rec.Code, rec.Body.String())
	}
	var vResp struct {
		Variant Variant `json:"variant"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &vResp)

	rec = doReq(t, h, http.MethodPost, "/api/scan/resolve", map[string]any{"input": "076543210987"}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/scan/resolve expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var out struct {
		Kind        string  `json:"kind"`
		VariantID   int64   `json:"variant_id"`
		VariantName string  `json:"variant_name"`
		Variant     struct {
			ID          int64    `json:"id"`
			ProductID   int64    `json:"product_id"`
			Name        string   `json:"name"`
			VolumeValue *float64 `json:"volume_value"`
			VolumeUnit  *string  `json:"volume_unit"`
			WeightValue *float64 `json:"weight_value"`
			WeightUnit  *string  `json:"weight_unit"`
			LengthValue *float64 `json:"length_value"`
			LengthUnit  *string  `json:"length_unit"`
			CountValue  *float64 `json:"count_value"`
			CountUnit   *string  `json:"count_unit"`
		} `json:"variant"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("unmarshal scan resolve: %v", err)
	}
	if out.Kind != "barcode" || out.VariantID != vResp.Variant.ID || out.VariantName != "Bottle" {
		t.Fatalf("unexpected top-level scan resolve fields: %+v", out)
	}
	if out.Variant.ID != vResp.Variant.ID || out.Variant.ProductID != pResp.Product.ID || out.Variant.Name != "Bottle" {
		t.Fatalf("unexpected nested variant identity: %+v", out.Variant)
	}
	if out.Variant.VolumeValue == nil || *out.Variant.VolumeValue != 750 || out.Variant.VolumeUnit == nil || *out.Variant.VolumeUnit != "ml" {
		t.Fatalf("expected 750 ml on variant, got %+v", out.Variant)
	}
	if out.Variant.WeightValue != nil || out.Variant.WeightUnit != nil || out.Variant.LengthValue != nil || out.Variant.LengthUnit != nil || out.Variant.CountValue != nil || out.Variant.CountUnit != nil {
		t.Fatalf("expected unset measurement fields to be nil, got %+v", out.Variant)
	}
}

func TestUpdateProductFixedToVariablePreservesExplicitUnitAndBackfills(t *testing.T) {
	_, h, tok, catID, locID := setupCatalogTestServer(t)

	// 1. Fixed 500 g -> variable with explicit new unit-only default "kg" preserves "kg" and backfills 500 g
	rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                  "Sugar",
		"category_id":           catID,
		"default_location_id":   locID,
		"use_item_measurements": false,
		"weight_value":          500,
		"weight_unit":           "g",
		"label_print_mode":      "none",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product sugar failed: %d %s", rec.Code, rec.Body.String())
	}
	var p1 struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &p1)

	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id":  p1.Product.ID,
		"location_id": locID,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create unmeasured item failed: %d %s", rec.Code, rec.Body.String())
	}
	var it1 struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &it1)
	if len(it1.Items) != 1 {
		t.Fatalf("expected 1 created item, got %+v", it1.Items)
	}

	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/products/%d", p1.Product.ID), map[string]any{
		"name":                  "Sugar",
		"category_id":           catID,
		"default_location_id":   locID,
		"use_item_measurements": true,
		"weight_value":          nil,
		"weight_unit":           "kg",
		"label_print_mode":      "none",
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch product sugar failed: %d %s", rec.Code, rec.Body.String())
	}
	var p1After struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &p1After)
	if !p1After.Product.UseItemMeasurements || p1After.Product.WeightValue != nil || p1After.Product.WeightUnit == nil || *p1After.Product.WeightUnit != "kg" {
		t.Fatalf("expected variable product with unit-only kg, got use=%v val=%v unit=%v", p1After.Product.UseItemMeasurements, p1After.Product.WeightValue, p1After.Product.WeightUnit)
	}

	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", p1.Product.ID), nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("get product sugar failed: %d %s", rec.Code, rec.Body.String())
	}
	var detail1 struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &detail1)
	if len(detail1.Items) != 1 || detail1.Items[0].ID != it1.Items[0].ID {
		t.Fatalf("unexpected items: %+v", detail1.Items)
	}
	if detail1.Items[0].WeightValue == nil || *detail1.Items[0].WeightValue != 500 || detail1.Items[0].WeightUnit == nil || *detail1.Items[0].WeightUnit != "g" {
		t.Fatalf("expected item backfilled with 500 g, got val=%v unit=%v", detail1.Items[0].WeightValue, detail1.Items[0].WeightUnit)
	}

	// 2. Fixed 500 g -> variable omitting measurement fields preserves prior "g" (value nil) and backfills 500 g
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                  "Salt",
		"category_id":           catID,
		"default_location_id":   locID,
		"use_item_measurements": false,
		"weight_value":          500,
		"weight_unit":           "g",
		"label_print_mode":      "none",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product salt failed: %d %s", rec.Code, rec.Body.String())
	}
	var p2 struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &p2)

	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id":  p2.Product.ID,
		"location_id": locID,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create unmeasured item salt failed: %d %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/products/%d", p2.Product.ID), map[string]any{
		"name":                  "Salt",
		"category_id":           catID,
		"default_location_id":   locID,
		"use_item_measurements": true,
		"label_print_mode":      "none",
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch product salt failed: %d %s", rec.Code, rec.Body.String())
	}
	var p2After struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &p2After)
	if !p2After.Product.UseItemMeasurements || p2After.Product.WeightValue != nil || p2After.Product.WeightUnit == nil || *p2After.Product.WeightUnit != "g" {
		t.Fatalf("expected variable product with preserved unit-only g, got use=%v val=%v unit=%v", p2After.Product.UseItemMeasurements, p2After.Product.WeightValue, p2After.Product.WeightUnit)
	}
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", p2.Product.ID), nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("get product salt failed: %d %s", rec.Code, rec.Body.String())
	}
	var detail2 struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &detail2)
	if len(detail2.Items) != 1 || detail2.Items[0].WeightValue == nil || *detail2.Items[0].WeightValue != 500 || detail2.Items[0].WeightUnit == nil || *detail2.Items[0].WeightUnit != "g" {
		t.Fatalf("expected salt item backfilled with 500 g, got %+v", detail2.Items)
	}
}

type apiRoundTripFunc func(*http.Request) (*http.Response, error)

func (f apiRoundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func setupCatalogTestServer(t *testing.T) (*Server, http.Handler, string, int64, int64) {
	t.Helper()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>itemized-spa</body></html>")},
	}
	srv := NewServer(conn, spaFS)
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
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Groceries"}, loginResp.Token)
	var catResp struct {
		Category Category `json:"category"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Pantry"}, loginResp.Token)
	var locResp struct {
		Location Location `json:"location"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)

	return srv, h, loginResp.Token, catResp.Category.ID, locResp.Location.ID
}

func TestCatalogAwareUPCClassifyAndAuthStatusLLMEnabled(t *testing.T) {
	srv, h, tok, catID, locID := setupCatalogTestServer(t)

	// Initially llm_enabled is false in /api/auth/status
	rec := doReq(t, h, http.MethodGet, "/api/auth/status", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/auth/status expected 200, got %d", rec.Code)
	}
	var statusResp struct {
		LLMEnabled bool `json:"llm_enabled"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &statusResp)
	if statusResp.LLMEnabled {
		t.Fatalf("expected llm_enabled=false by default")
	}

	// Create existing catalog products
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Mustard, Dijon", "category_id": catID, "default_location_id": locID,
	}, tok)
	var mustResp struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &mustResp)

	// Configure LLM
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{
		"llm_provider": "openai-compatible",
		"llm_model":    "llama3.2",
		"llm_base_url": "http://llm.test/v1",
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH /api/settings expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	// Now llm_enabled is true in /api/auth/status
	rec = doReq(t, h, http.MethodGet, "/api/auth/status", nil, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &statusResp)
	if !statusResp.LLMEnabled {
		t.Fatalf("expected llm_enabled=true after configuring LLM")
	}

	var capturedPrompt string
	srv.LLM.HTTPClient = &http.Client{
		Transport: apiRoundTripFunc(func(r *http.Request) (*http.Response, error) {
			b, _ := io.ReadAll(r.Body)
			capturedPrompt = string(b)
			content := fmt.Sprintf(`{"matched_product_id":%d,"product_name":"Mustard, Dijon","product_value":12,"product_unit_type":"weight","product_unit":"oz","category_id":%d}`, mustResp.Product.ID, catID)
			body := fmt.Sprintf(`{"choices":[{"message":{"content":%q}}]}`, content)
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(body)),
			}, nil
		}),
	}

	rec = doReq(t, h, http.MethodPost, "/api/upc/classify", map[string]any{
		"title":       "Burman's Organic Dijon Mustard",
		"description": "Tangy stone-ground dijon mustard",
		"quantity":    "12 oz",
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/upc/classify expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(capturedPrompt, "Mustard, Dijon") || !strings.Contains(capturedPrompt, "Tangy stone-ground dijon mustard") {
		t.Fatalf("expected LLM prompt to contain candidate product and description, got: %s", capturedPrompt)
	}

	var clsResp struct {
		Enabled        bool `json:"enabled"`
		Classification struct {
			ProductName      string `json:"product_name"`
			MatchedProductID *int64 `json:"matched_product_id"`
		} `json:"classification"`
		MatchedProduct *Product `json:"matched_product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &clsResp)
	if !clsResp.Enabled || clsResp.Classification.MatchedProductID == nil || *clsResp.Classification.MatchedProductID != mustResp.Product.ID {
		t.Fatalf("expected matched_product_id=%d, got %+v", mustResp.Product.ID, clsResp)
	}
	if clsResp.MatchedProduct == nil || clsResp.MatchedProduct.ID != mustResp.Product.ID {
		t.Fatalf("expected matched_product summary in response, got %+v", clsResp.MatchedProduct)
	}
}

func TestDuplicateProductNameGuard(t *testing.T) {
	srv, h, tok, catID, locID := setupCatalogTestServer(t)

	rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Mustard, Dijon", "category_id": catID, "default_location_id": locID,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product 1 expected 201, got %d", rec.Code)
	}
	var p1 struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &p1)

	// Exact case-insensitive duplicate on POST /api/products -> 409 with existing_product
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "  mustard, dijon  ", "category_id": catID, "default_location_id": locID,
	}, tok)
	if rec.Code != http.StatusConflict {
		t.Fatalf("duplicate create expected 409, got %d: %s", rec.Code, rec.Body.String())
	}
	var conflictResp struct {
		Error           string `json:"error"`
		ExistingProduct struct {
			ID   int64  `json:"id"`
			Name string `json:"name"`
		} `json:"existing_product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &conflictResp)
	if conflictResp.ExistingProduct.ID != p1.Product.ID || conflictResp.ExistingProduct.Name != "Mustard, Dijon" {
		t.Fatalf("unexpected conflict payload: %+v", conflictResp)
	}

	// Duplicate on POST /api/workflows/purchase (new_product) -> 409
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"new_product": map[string]any{
			"name": "MUSTARD, DIJON", "category_id": catID, "default_location_id": locID,
		},
		"quantity": 1,
	}, tok)
	if rec.Code != http.StatusConflict {
		t.Fatalf("duplicate purchase new_product expected 409, got %d: %s", rec.Code, rec.Body.String())
	}

	// Create second distinct product, then attempt renaming it to existing name -> 409
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Mustard, Yellow", "category_id": catID, "default_location_id": locID,
	}, tok)
	var p2 struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &p2)

	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/products/%d", p2.Product.ID), map[string]any{
		"name": "mustard, dijon", "category_id": catID, "default_location_id": locID,
	}, tok)
	if rec.Code != http.StatusConflict {
		t.Fatalf("duplicate rename expected 409, got %d: %s", rec.Code, rec.Body.String())
	}

	// Simulate pre-existing legacy duplicate directly in SQLite; editing non-name metadata without changing name still succeeds
	now := db.NowUTC()
	res, err := srv.DB.Exec(`
		INSERT INTO products (name, category_id, default_location_id, use_average_for_due_date, label_print_mode, manually_added_to_shopping_list, created_at, updated_at)
		VALUES ('Mustard, Dijon', ?, ?, 0, 'per_item', 0, ?, ?)
	`, catID, locID, now, now)
	if err != nil {
		t.Fatalf("insert legacy dup: %v", err)
	}
	legacyDupID, _ := res.LastInsertId()

	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/products/%d", legacyDupID), map[string]any{
		"name": "Mustard, Dijon", "category_id": catID, "default_location_id": locID, "minimum_value": 2,
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("metadata edit on legacy duplicate expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestBulkReclassifySuggestAndApply(t *testing.T) {
	srv, h, tok, catID, locID := setupCatalogTestServer(t)

	createProd := func(name string) Product {
		rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
			"name": name, "category_id": catID, "default_location_id": locID,
		}, tok)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create %q expected 201, got %d: %s", name, rec.Code, rec.Body.String())
		}
		var out struct {
			Product Product `json:"product"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.Product
	}

	existingChicken := createProd("Chicken, Breast")
	meatChicken := createProd("Meat, Chicken, Breast")
	appleA := createProd("Apple, Gala")
	appleB := createProd("Produce, Apples, Gala")
	beans := createProd("Canned Black Beans")

	// Give appleB more in-stock items than appleA so appleB must win as deterministic survivor
	doReq(t, h, http.MethodPost, "/api/items", map[string]any{"product_id": appleA.ID, "quantity": 1}, tok)
	doReq(t, h, http.MethodPost, "/api/items", map[string]any{"product_id": appleB.ID, "quantity": 3}, tok)
	doReq(t, h, http.MethodPost, "/api/items", map[string]any{"product_id": meatChicken.ID, "quantity": 2}, tok)

	// Suggest fails with 400 when LLM is disabled
	rec := doReq(t, h, http.MethodPost, "/api/products/reclassify/suggest", map[string]any{
		"product_ids": []int64{meatChicken.ID, appleA.ID},
	}, tok)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("suggest without LLM expected 400, got %d: %s", rec.Code, rec.Body.String())
	}

	// Configure LLM and test suggest
	doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{
		"llm_provider": "openai-compatible",
		"llm_model":    "llama3.2",
		"llm_base_url": "http://llm.test/v1",
	}, tok)

	srv.LLM.HTTPClient = &http.Client{
		Transport: apiRoundTripFunc(func(r *http.Request) (*http.Response, error) {
			content := fmt.Sprintf(`{"items":[{"product_id":%d,"suggested_name":"Chicken, Breast"},{"product_id":%d,"suggested_name":"Apples, Gala"}]}`, meatChicken.ID, appleA.ID)
			body := fmt.Sprintf(`{"choices":[{"message":{"content":%q}}]}`, content)
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(body)),
			}, nil
		}),
	}

	rec = doReq(t, h, http.MethodPost, "/api/products/reclassify/suggest", map[string]any{
		"product_ids": []int64{meatChicken.ID, appleA.ID},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("suggest with LLM expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var suggestResp struct {
		Suggestions []struct {
			ProductID     int64  `json:"product_id"`
			CurrentName   string `json:"current_name"`
			SuggestedName string `json:"suggested_name"`
		} `json:"suggestions"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &suggestResp)
	if len(suggestResp.Suggestions) != 2 || suggestResp.Suggestions[0].SuggestedName != "Chicken, Breast" || suggestResp.Suggestions[1].SuggestedName != "Apples, Gala" {
		t.Fatalf("unexpected suggest response: %+v", suggestResp)
	}

	// Invalid apply rolls back atomically
	rec = doReq(t, h, http.MethodPost, "/api/products/reclassify/apply", map[string]any{
		"items": []map[string]any{
			{"product_id": beans.ID, "new_name": "Beans, Black"},
			{"product_id": 999999, "new_name": "Ghost"},
		},
	}, tok)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("apply with missing product expected 404, got %d", rec.Code)
	}
	// Verify beans was NOT renamed (atomic rollback)
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", beans.ID), nil, tok)
	var beansCheck struct {
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &beansCheck)
	if beansCheck.Product.Name != "Canned Black Beans" {
		t.Fatalf("expected rollback to preserve %q, got %q", "Canned Black Beans", beansCheck.Product.Name)
	}

	// Apply rename + batch collision merge + merge into unselected existing product
	rec = doReq(t, h, http.MethodPost, "/api/products/reclassify/apply", map[string]any{
		"items": []map[string]any{
			{"product_id": meatChicken.ID, "new_name": "Chicken, Breast"}, // merges into unselected existingChicken
			{"product_id": appleA.ID, "new_name": "Apples, Gala"},         // merges into appleB (3 items > 1 item)
			{"product_id": appleB.ID, "new_name": "Apples, Gala"},         // survives & renamed
			{"product_id": beans.ID, "new_name": "Beans, Black"},          // renamed
		},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("apply expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var applyResp struct {
		Renamed int `json:"renamed"`
		Merged  int `json:"merged"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &applyResp)
	if applyResp.Renamed != 2 || applyResp.Merged != 2 {
		t.Fatalf("expected renamed=2 merged=2, got %+v", applyResp)
	}

	// Verify unselected existingChicken received meatChicken's 2 items & merge alias works
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", existingChicken.ID), nil, tok)
	var chickDetail struct {
		Product Product `json:"product"`
		Items   []Item  `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &chickDetail)
	if len(chickDetail.Items) != 2 {
		t.Fatalf("expected existingChicken to have 2 merged items, got %d", len(chickDetail.Items))
	}
	rec = doReq(t, h, http.MethodPost, "/api/scan/resolve", map[string]any{
		"input": fmt.Sprintf("https://itemized.local/go/p/%d", meatChicken.ID),
	}, tok)
	var resolveAlias struct {
		Kind    string  `json:"kind"`
		Product Product `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &resolveAlias)
	if resolveAlias.Kind != "product" || resolveAlias.Product.ID != existingChicken.ID {
		t.Fatalf("expected merged alias for meatChicken to resolve to existingChicken, got %+v", resolveAlias)
	}

	// Verify appleB survived, was renamed to "Apples, Gala", and now has 4 items (3 + 1 from appleA)
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", appleB.ID), nil, tok)
	var appleDetail struct {
		Product Product `json:"product"`
		Items   []Item  `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &appleDetail)
	if appleDetail.Product.Name != "Apples, Gala" || len(appleDetail.Items) != 4 {
		t.Fatalf("expected appleB to survive as 'Apples, Gala' with 4 items, got name=%q items=%d", appleDetail.Product.Name, len(appleDetail.Items))
	}
}

func TestReclassifySuggestPrefixAwareAndCategoryContext(t *testing.T) {
	srv, h, tok, _, locID := setupCatalogTestServer(t)

	rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Canned Goods & Soups"}, tok)
	var soupCat struct {
		Category Category `json:"category"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &soupCat)

	createProd := func(name string) Product {
		rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
			"name": name, "category_id": soupCat.Category.ID, "default_location_id": locID,
		}, tok)
		var out struct {
			Product Product `json:"product"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.Product
	}

	// Create 31 other prefixes with >=2 products each so "Soup" (only 2 products) would fall outside global top 30
	for i := 0; i < 31; i++ {
		prefix := fmt.Sprintf("Prefix%02d", i)
		createProd(prefix + ", One")
		createProd(prefix + ", Two")
	}
	createProd("Beans, Black")
	createProd("Beans, Pinto")
	createProd("Beans, Kidney")
	soupTarget := createProd("Soup, Italian Bean")
	createProd("Soup, Tomato")

	// Attach one redundant variant matching current name and one brand variant
	doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", soupTarget.ID), map[string]any{
		"name": "Soup, Italian Bean",
	}, tok)
	doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", soupTarget.ID), map[string]any{
		"name": "Progresso Italian Style Bean Soup",
	}, tok)

	// Verify loadCatalogNamingContext includes "Soup" in prefixes and ranks "Soup, Tomato" ahead of "Beans, ..."
	candidates, prefixes, err := srv.loadCatalogNamingContext(context.Background(), []string{"Soup, Italian Bean"}, map[int64]bool{soupTarget.ID: true})
	if err != nil {
		t.Fatalf("loadCatalogNamingContext failed: %v", err)
	}
	foundSoupPrefix := false
	for _, p := range prefixes {
		if p == "Soup" {
			foundSoupPrefix = true
			break
		}
	}
	if !foundSoupPrefix {
		t.Fatalf("expected 'Soup' to be guaranteed in common_prefixes, got %v", prefixes)
	}
	if len(candidates) == 0 || candidates[0].Name != "Soup, Tomato" {
		t.Fatalf("expected 'Soup, Tomato' to rank first ahead of Beans candidates, got %+v", candidates)
	}

	// Verify handleReclassifySuggest passes category_name and filters redundant variant name
	doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{
		"llm_provider": "openai-compatible",
		"llm_model":    "llama3.2",
		"llm_base_url": "http://llm.test/v1",
	}, tok)

	var capturedBody string
	srv.LLM.HTTPClient = &http.Client{
		Transport: apiRoundTripFunc(func(r *http.Request) (*http.Response, error) {
			b, _ := io.ReadAll(r.Body)
			capturedBody = string(b)
			content := fmt.Sprintf(`{"items":[{"product_id":%d,"suggested_name":"Soup, Italian Bean"}]}`, soupTarget.ID)
			body := fmt.Sprintf(`{"choices":[{"message":{"content":%q}}]}`, content)
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(body)),
			}, nil
		}),
	}

	rec = doReq(t, h, http.MethodPost, "/api/products/reclassify/suggest", map[string]any{
		"product_ids": []int64{soupTarget.ID},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("reclassify suggest expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var openAIReq struct {
		Messages []struct {
			Content string `json:"content"`
		} `json:"messages"`
	}
	if err := json.Unmarshal([]byte(capturedBody), &openAIReq); err != nil || len(openAIReq.Messages) < 2 {
		t.Fatalf("failed to decode captured OpenAI request: %v (%s)", err, capturedBody)
	}
	promptText := openAIReq.Messages[1].Content
	if !strings.Contains(promptText, "Canned Goods \\u0026 Soups") && !strings.Contains(promptText, "Canned Goods & Soups") {
		t.Fatalf("expected prompt to include category_name, got: %s", promptText)
	}
	if !strings.Contains(promptText, "Progresso Italian Style Bean Soup") {
		t.Fatalf("expected prompt to include non-redundant variant name, got: %s", promptText)
	}
	if strings.Contains(promptText, `"variant_names":["Soup, Italian Bean"`) {
		t.Fatalf("expected redundant variant name equal to current_name to be omitted, got: %s", promptText)
	}
}

func TestReclassifySuggestTimeoutSplitRecovery(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>itemized-spa</body></html>")},
	}
	srv := NewServer(conn, spaFS)
	h := srv.Handler()

	rec := doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]string{
		"email":    "admin@example.com",
		"password": "adminpassword123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup admin expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]string{
		"email":    "admin@example.com",
		"password": "adminpassword123",
		"mode":     "bearer",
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
	tok := loginResp.Token

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Pantry Shelf"}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create location expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var locOut struct {
		Location Location `json:"location"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &locOut); err != nil {
		t.Fatalf("decode location: %v", err)
	}

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry"}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create category expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var catOut struct {
		Category Category `json:"category"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &catOut); err != nil {
		t.Fatalf("decode category: %v", err)
	}

	names := []string{"Kirkland Gala Apples", "Bushs Black Beans", "Slow Stubborn Item", "Burmans Dijon Mustard"}
	var prodIDs []int64
	for _, n := range names {
		rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
			"name":                n,
			"category_id":         catOut.Category.ID,
			"default_location_id": locOut.Location.ID,
		}, tok)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create product %q expected 201, got %d: %s", n, rec.Code, rec.Body.String())
		}
		var pOut struct {
			Product Product `json:"product"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &pOut); err != nil {
			t.Fatalf("decode product: %v", err)
		}
		prodIDs = append(prodIDs, pOut.Product.ID)
	}

	doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{
		"llm_provider": "openai",
		"llm_model":    "openrouter/auto",
		"llm_base_url": "http://llm.test/v1",
		"llm_api_key":  "test-key",
	}, tok)

	slowID := prodIDs[2]
	srv.LLM.HTTPClient = &http.Client{
		Transport: apiRoundTripFunc(func(r *http.Request) (*http.Response, error) {
			var openAIReq struct {
				Messages []struct {
					Content string `json:"content"`
				} `json:"messages"`
			}
			if err := json.NewDecoder(r.Body).Decode(&openAIReq); err != nil || len(openAIReq.Messages) < 2 {
				return nil, fmt.Errorf("bad request")
			}
			const marker = "Products to standardize: "
			content := openAIReq.Messages[1].Content
			idx := strings.Index(content, marker)
			if idx < 0 {
				return nil, fmt.Errorf("missing marker")
			}
			var items []struct {
				ProductID   int64  `json:"product_id"`
				CurrentName string `json:"current_name"`
			}
			if err := json.Unmarshal([]byte(content[idx+len(marker):]), &items); err != nil {
				return nil, err
			}
			// Simulate client timeout on multi-item batches > 2 or whenever slowID is present.
			if len(items) > 2 {
				return nil, context.DeadlineExceeded
			}
			for _, it := range items {
				if it.ProductID == slowID {
					return nil, context.DeadlineExceeded
				}
			}
			type sug struct {
				ProductID     int64  `json:"product_id"`
				SuggestedName string `json:"suggested_name"`
			}
			var out []sug
			for _, it := range items {
				out = append(out, sug{ProductID: it.ProductID, SuggestedName: "Standard, " + it.CurrentName})
			}
			inner, _ := json.Marshal(map[string]any{"items": out})
			body, _ := json.Marshal(map[string]any{
				"choices": []map[string]any{
					{"message": map[string]string{"content": string(inner)}},
				},
			})
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(string(body))),
			}, nil
		}),
	}

	rec = doReq(t, h, http.MethodPost, "/api/products/reclassify/suggest", map[string]any{
		"product_ids": prodIDs,
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("reclassify suggest expected 200 on split recovery, got %d: %s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Suggestions []struct {
			ProductID     int64  `json:"product_id"`
			CurrentName   string `json:"current_name"`
			SuggestedName string `json:"suggested_name"`
			Error         string `json:"error"`
		} `json:"suggestions"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode suggestions: %v", err)
	}
	if len(resp.Suggestions) != 4 {
		t.Fatalf("expected 4 suggestions, got %d", len(resp.Suggestions))
	}
	for i, s := range resp.Suggestions {
		if s.ProductID != prodIDs[i] {
			t.Fatalf("suggestion[%d] expected product_id %d, got %d", i, prodIDs[i], s.ProductID)
		}
		if s.ProductID == slowID {
			if s.SuggestedName != names[i] || s.Error != "classification timed out" {
				t.Fatalf("expected slow item per-item timeout fallback, got %+v", s)
			}
		} else {
			if s.SuggestedName != "Standard, "+names[i] || s.Error != "" {
				t.Fatalf("expected recovered suggestion for item %d, got %+v", i, s)
			}
		}
	}
}

func TestAuthStatusPrintersEnabled(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>itemized-spa</body></html>")},
	}
	srv := NewServer(conn, spaFS)
	h := srv.Handler()

	rec := doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]string{
		"email":    "admin@example.com",
		"password": "adminpassword123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup admin expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]string{
		"email":    "admin@example.com",
		"password": "adminpassword123",
		"mode":     "bearer",
	}, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("admin login expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&loginResp)
	adminTok := loginResp.Token

	// Create a non-admin member user.
	rec = doReq(t, h, http.MethodPost, "/api/users", map[string]string{
		"email":    "member@example.com",
		"password": "memberpassword123",
		"role":     "member",
	}, adminTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create member expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]string{
		"email":    "member@example.com",
		"password": "memberpassword123",
		"mode":     "bearer",
	}, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("member login expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	_ = json.NewDecoder(rec.Body).Decode(&loginResp)
	memberTok := loginResp.Token

	checkPrintersEnabled := func(tok string, want bool) {
		t.Helper()
		r := doReq(t, h, http.MethodGet, "/api/auth/status", nil, tok)
		if r.Code != http.StatusOK {
			t.Fatalf("GET /api/auth/status expected 200, got %d: %s", r.Code, r.Body.String())
		}
		var resp struct {
			PrintersEnabled bool `json:"printers_enabled"`
		}
		if err := json.NewDecoder(r.Body).Decode(&resp); err != nil {
			t.Fatalf("decode auth status: %v", err)
		}
		if resp.PrintersEnabled != want {
			t.Fatalf("printers_enabled = %v, want %v", resp.PrintersEnabled, want)
		}
	}

	// 1. No printers configured -> false for both admin and member.
	checkPrintersEnabled(adminTok, false)
	checkPrintersEnabled(memberTok, false)

	// 2. Disabled printer only -> still false in standard mode.
	disabled := false
	rec = doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name":     "Disabled Printer",
		"driver":   "raw_tcp_zpl",
		"endpoint": "192.168.1.50:9100",
		"enabled":  disabled,
	}, adminTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create disabled printer expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	checkPrintersEnabled(adminTok, false)
	checkPrintersEnabled(memberTok, false)

	// 3. Enabled printer added -> true for both admin and member.
	rec = doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name":     "Kitchen Zebra",
		"driver":   "raw_tcp_zpl",
		"endpoint": "192.168.1.51:9100",
		"enabled":  true,
	}, adminTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create enabled printer expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var created struct {
		Printer PrinterRecord `json:"printer"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&created)
	checkPrintersEnabled(adminTok, true)
	checkPrintersEnabled(memberTok, true)

	// 4. Delete enabled printer -> false again.
	rec = doReq(t, h, http.MethodDelete, fmt.Sprintf("/api/printers/%d", created.Printer.ID), nil, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("delete printer expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	checkPrintersEnabled(adminTok, false)
	checkPrintersEnabled(memberTok, false)
}

func TestVariantZeroBarcodesSerializesEmptyArray(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, fstest.MapFS{"index.html": {Data: []byte("<html></html>")}})
	h := srv.Handler()

	rec := doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]string{
		"email":    "admin@example.com",
		"password": "adminpassword123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]string{
		"email":    "admin@example.com",
		"password": "adminpassword123",
		"mode":     "bearer",
	}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&loginResp)
	tok := loginResp.Token

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry"}, tok)
	var catResp struct {
		Category struct {
			ID int64 `json:"id"`
		} `json:"category"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&catResp)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Shelf"}, tok)
	var locResp struct {
		Location struct {
			ID int64 `json:"id"`
		} `json:"location"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&locResp)

	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                "Tomato Paste",
		"category_id":         catResp.Category.ID,
		"default_location_id": locResp.Location.ID,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var prodResp struct {
		Product struct {
			ID int64 `json:"id"`
		} `json:"product"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&prodResp)

	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", prodResp.Product.ID), map[string]any{
		"name": "6 oz Can",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create variant expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var createVarRaw map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &createVarRaw); err != nil {
		t.Fatalf("unmarshal create variant: %v", err)
	}
	vMap, ok := createVarRaw["variant"].(map[string]any)
	if !ok {
		t.Fatalf("expected variant object, got %T", createVarRaw["variant"])
	}
	bVal, exists := vMap["barcodes"]
	if !exists {
		t.Fatalf("create variant response omitted barcodes key: %s", rec.Body.String())
	}
	bSlice, ok := bVal.([]any)
	if !ok || len(bSlice) != 0 {
		t.Fatalf("create variant barcodes = %#v, want empty array", bVal)
	}

	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", prodResp.Product.ID), nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("get product expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var getProdRaw map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &getProdRaw); err != nil {
		t.Fatalf("unmarshal get product: %v", err)
	}
	variants, ok := getProdRaw["variants"].([]any)
	if !ok || len(variants) != 1 {
		t.Fatalf("expected 1 variant, got %#v", getProdRaw["variants"])
	}
	firstVar, ok := variants[0].(map[string]any)
	if !ok {
		t.Fatalf("expected variant map, got %T", variants[0])
	}
	gbVal, exists := firstVar["barcodes"]
	if !exists {
		t.Fatalf("GET /api/products/:id omitted barcodes key: %s", rec.Body.String())
	}
	gbSlice, ok := gbVal.([]any)
	if !ok || len(gbSlice) != 0 {
		t.Fatalf("GET /api/products/:id barcodes = %#v, want empty array", gbVal)
	}
}

func TestUpdateItemNotesTrimAndClear(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, fstest.MapFS{"index.html": {Data: []byte("<html></html>")}})
	h := srv.Handler()

	rec := doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]string{
		"email":    "admin@example.com",
		"password": "adminpassword123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]string{
		"email":    "admin@example.com",
		"password": "adminpassword123",
		"mode":     "bearer",
	}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&loginResp)
	tok := loginResp.Token

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Soups"}, tok)
	var catResp struct {
		Category struct {
			ID int64 `json:"id"`
		} `json:"category"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&catResp)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Fridge"}, tok)
	var locResp struct {
		Location struct {
			ID int64 `json:"id"`
		} `json:"location"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&locResp)

	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                "Chicken Stock",
		"category_id":         catResp.Category.ID,
		"default_location_id": locResp.Location.ID,
	}, tok)
	var prodResp struct {
		Product struct {
			ID int64 `json:"id"`
		} `json:"product"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&prodResp)

	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": prodResp.Product.ID,
		"quantity":   1,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create item expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var createItemResp struct {
		Items []Item `json:"items"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&createItemResp)
	itemID := createItemResp.Items[0].ID

	// 1. Set note with leading/trailing whitespace -> stored trimmed.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", itemID), map[string]any{
		"notes": "  Opened for soup  ",
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch note expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var patchResp struct {
		Item Item `json:"item"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&patchResp)
	if patchResp.Item.Notes == nil || *patchResp.Item.Notes != "Opened for soup" {
		t.Fatalf("notes = %v, want %q", patchResp.Item.Notes, "Opened for soup")
	}

	// 2. Whitespace-only string clears note to nil.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", itemID), map[string]any{
		"notes": "   ",
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("clear note with whitespace expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	patchResp = struct {
		Item Item `json:"item"`
	}{}
	_ = json.NewDecoder(rec.Body).Decode(&patchResp)
	if patchResp.Item.Notes != nil {
		t.Fatalf("notes = %q, want nil", *patchResp.Item.Notes)
	}

	// 3. Set note again, then clear with explicit null.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", itemID), map[string]any{
		"notes": "Half carton left",
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("set note expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", itemID), map[string]any{
		"notes": nil,
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("clear note with null expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	patchResp = struct {
		Item Item `json:"item"`
	}{}
	_ = json.NewDecoder(rec.Body).Decode(&patchResp)
	if patchResp.Item.Notes != nil {
		t.Fatalf("notes after null patch = %q, want nil", *patchResp.Item.Notes)
	}
}

func TestOpenItemAlreadyOpenedAndBulkOpen(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, nil)
	fake := &fakeDriver{}
	srv.Printer.RegisterDriver(printer.DriverRawTCPZPL, fake)
	h := srv.Handler()

	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]string{
		"email":    "admin@example.com",
		"password": "adminpassword123",
	}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]string{
		"email":    "admin@example.com",
		"password": "adminpassword123",
		"mode":     "bearer",
	}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&loginResp)
	tok := loginResp.Token

	// Configure an enabled printer so we can assert zero reprints on already-opened items.
	doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Zebra", "driver": "raw_tcp_zpl", "endpoint": "127.0.0.1:9100", "enabled": true,
	}, tok)

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry Staples"}, tok)
	var catResp struct{ Category struct{ ID int64 } }
	_ = json.NewDecoder(rec.Body).Decode(&catResp)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Pantry"}, tok)
	var locResp struct{ Location struct{ ID int64 } }
	_ = json.NewDecoder(rec.Body).Decode(&locResp)

	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name":                     "Beans, Black",
		"category_id":              catResp.Category.ID,
		"default_location_id":      locResp.Location.ID,
		"default_due_days":         730,
		"default_due_days_on_open": 4,
		"label_print_mode":         "per_item",
	}, tok)
	var prodResp struct{ Product struct{ ID int64 } }
	_ = json.NewDecoder(rec.Body).Decode(&prodResp)

	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id":       prodResp.Product.ID,
		"quantity":         3,
		"label_print_mode": "none",
	}, tok)
	var createResp struct {
		Items []Item `json:"items"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&createResp)
	if len(createResp.Items) != 3 {
		t.Fatalf("expected 3 items, got %d", len(createResp.Items))
	}
	item1, item2, item3 := createResp.Items[0].ID, createResp.Items[1].ID, createResp.Items[2].ID

	// 1. Fresh open on item1 -> already_opened: false, triggers 1 reprint because due date shortened.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/open", item1), nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("fresh open expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var openResp struct {
		Item          Item `json:"item"`
		Previous      Item `json:"previous"`
		AlreadyOpened bool `json:"already_opened"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&openResp)
	if openResp.AlreadyOpened {
		t.Fatalf("expected already_opened=false on fresh open")
	}
	if openResp.Item.OpenedOnDate == nil {
		t.Fatalf("expected opened_on_date to be set")
	}
	if len(fake.jobs) != 1 {
		t.Fatalf("expected 1 print job after fresh open, got %d", len(fake.jobs))
	}

	// Backdate item1's opened_on_date and due_on_date to verify repeat open does not overwrite them.
	if _, err := conn.Exec(`UPDATE items SET opened_on_date = '2026-10-01', due_on_date = '2026-10-05' WHERE id = ?`, item1); err != nil {
		t.Fatalf("backdate item1: %v", err)
	}

	// 2. Repeat open on item1 -> already_opened: true, dates preserved, no reprint.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/open", item1), nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("repeat open expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	openResp = struct {
		Item          Item `json:"item"`
		Previous      Item `json:"previous"`
		AlreadyOpened bool `json:"already_opened"`
	}{}
	_ = json.NewDecoder(rec.Body).Decode(&openResp)
	if !openResp.AlreadyOpened {
		t.Fatalf("expected already_opened=true on repeat open")
	}
	if openResp.Item.OpenedOnDate == nil || *openResp.Item.OpenedOnDate != "2026-10-01" {
		t.Fatalf("opened_on_date overwritten: got %v, want 2026-10-01", openResp.Item.OpenedOnDate)
	}
	if openResp.Item.DueOnDate == nil || *openResp.Item.DueOnDate != "2026-10-05" {
		t.Fatalf("due_on_date overwritten: got %v, want 2026-10-05", openResp.Item.DueOnDate)
	}
	if len(fake.jobs) != 1 {
		t.Fatalf("expected no reprint on repeat open, got %d jobs", len(fake.jobs))
	}

	// 3. Consume item3, then bulk open [item1 (already opened), item2 (unopened), item3 (consumed)].
	doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/consume", item3), nil, tok)
	rec = doReq(t, h, http.MethodPost, "/api/items/bulk", map[string]any{
		"action":   "open",
		"item_ids": []int64{item1, item2, item3},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("bulk open expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var bulkResp struct {
		Processed int `json:"processed"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&bulkResp)
	if bulkResp.Processed != 1 {
		t.Fatalf("bulk open processed = %d, want 1", bulkResp.Processed)
	}
	got1, _ := srv.getItemByID(t.Context(), item1)
	if got1.OpenedOnDate == nil || *got1.OpenedOnDate != "2026-10-01" {
		t.Fatalf("bulk open modified already-opened item1: %v", got1.OpenedOnDate)
	}
	got2, _ := srv.getItemByID(t.Context(), item2)
	if got2.OpenedOnDate == nil {
		t.Fatalf("bulk open did not open unopened item2")
	}
	got3, _ := srv.getItemByID(t.Context(), item3)
	if got3.OpenedOnDate != nil {
		t.Fatalf("bulk open modified consumed item3: %v", *got3.OpenedOnDate)
	}
	if len(fake.jobs) != 2 {
		t.Fatalf("expected 2 total print jobs (only item2 reprinted), got %d", len(fake.jobs))
	}
}

func TestProductListSortingAllColumns(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, nil)
	h := srv.Handler()

	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]string{
		"email":    "admin@example.com",
		"password": "adminpassword123",
	}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]string{
		"email":    "admin@example.com",
		"password": "adminpassword123",
		"mode":     "bearer",
	}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&loginResp)
	tok := loginResp.Token

	createCat := func(name string) int64 {
		r := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": name}, tok)
		var out struct{ Category struct{ ID int64 } }
		_ = json.NewDecoder(r.Body).Decode(&out)
		return out.Category.ID
	}
	createLoc := func(name string) int64 {
		r := doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": name}, tok)
		var out struct{ Location struct{ ID int64 } }
		_ = json.NewDecoder(r.Body).Decode(&out)
		return out.Location.ID
	}

	catBeverages := createCat("Beverages")
	catDairy := createCat("Dairy")
	catPantry := createCat("Pantry")

	locFridge := createLoc("Fridge")
	locGarage := createLoc("Garage")
	locPantry := createLoc("Pantry")

	createProd := func(body map[string]any) int64 {
		r := doReq(t, h, http.MethodPost, "/api/products", body, tok)
		if r.Code != http.StatusCreated {
			t.Fatalf("create product %v: %d %s", body["name"], r.Code, r.Body.String())
		}
		var out struct{ Product struct{ ID int64 } }
		_ = json.NewDecoder(r.Body).Decode(&out)
		return out.Product.ID
	}

	// 1. Yogurt: Dairy, 3 in Fridge, due 2026-12-20, not on shopping list
	pYogurt := createProd(map[string]any{
		"name": "Yogurt", "category_id": catDairy, "default_location_id": locFridge,
	})
	doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": pYogurt, "location_id": locFridge, "quantity": 3, "due_on_date": "2026-12-20", "label_print_mode": "none",
	}, tok)

	// 2. Milk: Dairy, 1 in Garage, due 2026-12-05, low stock (min 4 -> shortage 3)
	pMilk := createProd(map[string]any{
		"name": "Milk", "category_id": catDairy, "default_location_id": locFridge, "minimum_value": 4,
	})
	doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": pMilk, "location_id": locGarage, "quantity": 1, "due_on_date": "2026-12-05", "label_print_mode": "none",
	}, tok)

	// 3. Coffee: Beverages, 2 in Pantry, no due date, manually added to shopping list
	pCoffee := createProd(map[string]any{
		"name": "Coffee", "category_id": catBeverages, "default_location_id": locPantry, "manually_added_to_shopping_list": true,
	})
	doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": pCoffee, "location_id": locPantry, "quantity": 2, "label_print_mode": "none",
	}, tok)

	// 4. Beans: Pantry, 0 in stock (no next_location_name, no due date), low stock (min 1 -> shortage 1)
	createProd(map[string]any{
		"name": "Beans", "category_id": catPantry, "default_location_id": locPantry, "minimum_value": 1,
	})

	fetchNames := func(sortKey string) []string {
		r := doReq(t, h, http.MethodGet, "/api/products?status=all&sort="+sortKey, nil, tok)
		if r.Code != http.StatusOK {
			t.Fatalf("GET /api/products?sort=%s: %d %s", sortKey, r.Code, r.Body.String())
		}
		var out struct {
			Products []Product `json:"products"`
		}
		_ = json.NewDecoder(r.Body).Decode(&out)
		names := make([]string, len(out.Products))
		for i, p := range out.Products {
			names[i] = p.Name
		}
		return names
	}

	assertOrder := func(sortKey string, want []string) {
		t.Helper()
		got := fetchNames(sortKey)
		if strings.Join(got, ",") != strings.Join(want, ",") {
			t.Fatalf("sort=%s: got %v, want %v", sortKey, got, want)
		}
	}

	// Default / name: Beans, Coffee, Milk, Yogurt
	assertOrder("name", []string{"Beans", "Coffee", "Milk", "Yogurt"})
	// Category: Beverages (Coffee), Dairy (Milk, Yogurt - tie-broken by name), Pantry (Beans)
	assertOrder("category", []string{"Coffee", "Milk", "Yogurt", "Beans"})
	// Location (next_location_name asc, empty last): Fridge (Yogurt), Garage (Milk), Pantry (Coffee), "" (Beans)
	assertOrder("location", []string{"Yogurt", "Milk", "Coffee", "Beans"})
	// Stock (desc): Yogurt (3), Coffee (2), Milk (1), Beans (0)
	assertOrder("stock", []string{"Yogurt", "Coffee", "Milk", "Beans"})
	// Due date (asc, unset last, tie-broken by name): Milk (2026-12-05), Yogurt (2026-12-20), Beans (nil), Coffee (nil)
	assertOrder("due_date", []string{"Milk", "Yogurt", "Beans", "Coffee"})
	// Shopping list (on list first, higher shortage first, manually added after, off-list last):
	// Milk (need 3), Beans (need 1), Coffee (manual, need 0), Yogurt (off list)
	assertOrder("shopping_list", []string{"Milk", "Beans", "Coffee", "Yogurt"})
}

func TestUserThemeAPI(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, nil)
	h := srv.Handler()

	// Setup admin -> defaults to "system"
	rec := doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email":    "admin@home.local",
		"password": "password123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var setupResp struct {
		User struct {
			Email string `json:"email"`
			Theme string `json:"theme"`
		} `json:"user"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &setupResp)
	if setupResp.User.Theme != "system" {
		t.Fatalf("expected setup user theme 'system', got %q", setupResp.User.Theme)
	}

	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email":    "admin@home.local",
		"password": "password123",
		"mode":     "bearer",
	}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	tok := loginResp.Token

	// Theme-only update via PATCH /api/auth/account
	rec = doReq(t, h, http.MethodPatch, "/api/auth/account", map[string]any{
		"theme": "light",
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("theme update expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &setupResp)
	if setupResp.User.Theme != "light" || setupResp.User.Email != "admin@home.local" {
		t.Fatalf("unexpected PATCH /api/auth/account response: %+v", setupResp.User)
	}

	// Persists across /api/auth/status and /api/auth/me
	for _, path := range []string{"/api/auth/status", "/api/auth/me"} {
		rec = doReq(t, h, http.MethodGet, path, nil, tok)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s expected 200, got %d", path, rec.Code)
		}
		var resp struct {
			User struct {
				Theme string `json:"theme"`
			} `json:"user"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &resp)
		if resp.User.Theme != "light" {
			t.Fatalf("GET %s expected theme 'light', got %q", path, resp.User.Theme)
		}
	}

	// Invalid theme returns HTTP 422 without modifying stored theme
	rec = doReq(t, h, http.MethodPatch, "/api/auth/account", map[string]any{
		"theme": "sepia",
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("invalid theme expected 422, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, "/api/auth/me", nil, tok)
	var meResp struct {
		User struct {
			Theme string `json:"theme"`
		} `json:"user"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &meResp)
	if meResp.User.Theme != "light" {
		t.Fatalf("expected stored theme to remain 'light', got %q", meResp.User.Theme)
	}
}

func TestIndependentClassificationAndReceiptScanningConfiguration(t *testing.T) {
	_, h, tok, _, _ := setupCatalogTestServer(t)

	type statusFlags struct {
		LLMEnabled         bool `json:"llm_enabled"`
		ReceiptScanEnabled bool `json:"receipt_scan_enabled"`
	}
	getStatus := func() statusFlags {
		rec := doReq(t, h, http.MethodGet, "/api/auth/status", nil, tok)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET /api/auth/status expected 200, got %d: %s", rec.Code, rec.Body.String())
		}
		var out statusFlags
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatalf("decode auth status: %v", err)
		}
		return out
	}

	if got := getStatus(); got.LLMEnabled || got.ReceiptScanEnabled {
		t.Fatalf("expected both features disabled by default, got %+v", got)
	}

	// Receipt-only configuration: receipt scanning works while classification stays off.
	rec := doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{
		"llm_provider":      "openai",
		"llm_receipt_model": "gpt-4o",
		"llm_base_url":      "http://llm.test/v1",
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH /api/settings expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var settings struct {
		LLMModel        string `json:"llm_model"`
		LLMReceiptModel string `json:"llm_receipt_model"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &settings)
	if settings.LLMReceiptModel != "gpt-4o" || settings.LLMModel != "" {
		t.Fatalf("unexpected settings response: %+v", settings)
	}
	if got := getStatus(); got.LLMEnabled || !got.ReceiptScanEnabled {
		t.Fatalf("expected classification off and receipt on, got %+v", got)
	}

	// Add a classification model: both features enabled.
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"llm_model": "gpt-4o-mini"}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH classification model expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if got := getStatus(); !got.LLMEnabled || !got.ReceiptScanEnabled {
		t.Fatalf("expected both features enabled, got %+v", got)
	}

	// Clear receipt model: classification remains enabled.
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"llm_receipt_model": ""}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH clearing receipt model expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if got := getStatus(); !got.LLMEnabled || got.ReceiptScanEnabled {
		t.Fatalf("expected classification on and receipt off, got %+v", got)
	}

	// Set receipt model again then clear the shared provider: both disabled.
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{
		"llm_receipt_model": "gpt-4o",
		"llm_provider":      "",
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH clearing provider expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if got := getStatus(); got.LLMEnabled || got.ReceiptScanEnabled {
		t.Fatalf("expected both features disabled without provider, got %+v", got)
	}
}

func TestSettingsBaseURLPrecedenceAndGuards(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	spaFS := fstest.MapFS{"index.html": {Data: []byte("<!doctype html><html><body>spa</body></html>")}}
	srv := NewServer(conn, spaFS)
	h := srv.Handler()

	rec := doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email": "admin@home.local", "password": "password123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup status=%d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	var login struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &login)
	tok := login.Token

	getSettings := func() map[string]any {
		rec := doReq(t, h, http.MethodGet, "/api/settings", nil, tok)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET /api/settings status=%d: %s", rec.Code, rec.Body.String())
		}
		var body map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatalf("decode settings: %v", err)
		}
		return body
	}

	ctx := context.Background()
	t.Setenv("BASE_URL", "")
	if err := srv.setSetting(ctx, "base_url", "https://db.example.com/"); err != nil {
		t.Fatalf("seed base_url: %v", err)
	}
	body := getSettings()
	if body["base_url"] != "https://db.example.com" || body["base_url_source"] != "db" || body["base_url_configured"] != "https://db.example.com" {
		t.Fatalf("db-backed settings = %+v", body)
	}

	t.Setenv("BASE_URL", "https://env.example.com/")
	body = getSettings()
	if body["base_url"] != "https://env.example.com" || body["base_url_source"] != "env" || body["base_url_configured"] != "https://db.example.com" {
		t.Fatalf("env-backed settings = %+v", body)
	}

	// A conflicting env-managed edit is rejected.
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"base_url": "https://other.example.com"}, tok)
	if rec.Code != http.StatusConflict {
		t.Fatalf("conflicting base_url expected 409, got %d: %s", rec.Code, rec.Body.String())
	}

	// An ingress URL is rejected even when it matches no env value.
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{
		"base_url": "http://homeassistant.local/api/hassio_ingress/token123",
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("ingress base_url expected 422, got %d: %s", rec.Code, rec.Body.String())
	}

	// Unrelated edits and an identical env value are accepted without persisting.
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{
		"base_url": "https://env.example.com", "currency_code": "EUR",
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("env-managed unrelated edit expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if got := srv.storedBaseURL(ctx); got != "https://db.example.com" {
		t.Fatalf("stored base_url = %q, env-managed edit must not overwrite it", got)
	}

	// Clearing the override when unmanaged deletes the row and reverts to request.
	t.Setenv("BASE_URL", "")
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"base_url": ""}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("clearing base_url expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	body = getSettings()
	if body["base_url_source"] != "request" || body["base_url_configured"] != "" {
		t.Fatalf("cleared settings = %+v", body)
	}
	if got := srv.storedBaseURL(ctx); got != "" {
		t.Fatalf("stored base_url = %q, want cleared", got)
	}

	// Unrelated edits when unmanaged never persist a derived URL.
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"currency_code": "USD"}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("unmanaged unrelated edit expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if got := srv.storedBaseURL(ctx); got != "" {
		t.Fatalf("stored base_url = %q, unrelated edit must not persist a derived URL", got)
	}
}

func TestWarnShadowedBaseURL(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()
	srv := NewServer(conn, fstest.MapFS{})
	ctx := context.Background()

	if err := srv.setSetting(ctx, "base_url", "https://old.example.com"); err != nil {
		t.Fatalf("seed base_url: %v", err)
	}

	var buf bytes.Buffer
	origWriter := log.Writer()
	log.SetOutput(&buf)
	defer log.SetOutput(origWriter)

	t.Setenv("BASE_URL", "https://new.example.com/")
	srv.WarnShadowedBaseURL(ctx)
	out := buf.String()
	if !strings.Contains(out, "BASE_URL") || !strings.Contains(out, "https://old.example.com") {
		t.Fatalf("expected shadowed base_url notice, got %q", out)
	}

	buf.Reset()
	t.Setenv("BASE_URL", "https://old.example.com")
	srv.WarnShadowedBaseURL(ctx)
	if buf.Len() != 0 {
		t.Fatalf("expected no notice when values match, got %q", buf.String())
	}
}

func TestShoppingListQuantityClearedOnPurchaseWorkflows(t *testing.T) {
	e := newShoppingListTestEnv(t)

	quantityOf := func(productID int64) int {
		t.Helper()
		var q int
		if err := e.conn.QueryRow(`SELECT COALESCE(shopping_list_quantity, -1) FROM products WHERE id = ?`, productID).Scan(&q); err != nil {
			t.Fatalf("load quantity for %d: %v", productID, err)
		}
		return q
	}
	setQuantity := func(productID int64, q int) {
		t.Helper()
		if _, err := e.conn.Exec(`UPDATE products SET shopping_list_quantity = ? WHERE id = ?`, q, productID); err != nil {
			t.Fatalf("seed quantity for %d: %v", productID, err)
		}
	}

	// Direct item creation clears the override.
	direct := e.createProduct(t, map[string]any{"name": "Direct Override"})
	setQuantity(direct.ID, 4)
	rec := doReq(t, e.h, http.MethodPost, "/api/items", map[string]any{
		"product_id": direct.ID, "quantity": 1, "label_print_mode": "none",
	}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("direct item creation expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	if got := quantityOf(direct.ID); got != -1 {
		t.Fatalf("expected direct purchase to clear quantity, got %d", got)
	}

	// Purchase workflow clears the override.
	workflow := e.createProduct(t, map[string]any{"name": "Workflow Override"})
	setQuantity(workflow.ID, 4)
	rec = doReq(t, e.h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"product_id": workflow.ID, "quantity": 1, "label_print_mode": "none",
	}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("purchase workflow expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	if got := quantityOf(workflow.ID); got != -1 {
		t.Fatalf("expected purchase workflow to clear quantity, got %d", got)
	}

	// Shopping cart commit clears a bumped low-stock override and leaves the item off the list.
	committed := e.createProduct(t, map[string]any{"name": "Commit Override", "minimum_value": 3})
	e.addStock(t, committed.ID, 1)
	setQuantity(committed.ID, 4)
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"product_id": committed.ID, "quantity": 2, "label_print_mode": "none",
	}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("stage cart expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping/cart/commit", nil, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("commit expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if got := quantityOf(committed.ID); got != -1 {
		t.Fatalf("expected commit to clear quantity, got %d", got)
	}
	var manual int
	if err := e.conn.QueryRow(`SELECT manually_added_to_shopping_list FROM products WHERE id = ?`, committed.ID).Scan(&manual); err != nil {
		t.Fatalf("load manual flag: %v", err)
	}
	if manual != 0 {
		t.Fatalf("expected manual flag cleared after commit, got %d", manual)
	}
	rec = doReq(t, e.h, http.MethodGet, "/api/shopping", nil, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/shopping expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var shoppingResp struct {
		Shopping ShoppingState `json:"shopping"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &shoppingResp)
	for _, g := range shoppingResp.Shopping.Groups {
		for _, it := range g.Items {
			if it.ProductID == committed.ID {
				t.Fatalf("expected committed product off the shopping list, got %+v", it)
			}
		}
	}
}

func TestBulkUpdateItems(t *testing.T) {
	e := newShoppingListTestEnv(t)

	rec := doReq(t, e.h, http.MethodPost, "/api/locations", map[string]any{"name": "Chest Freezer", "is_freezer": true}, e.tok)
	var freezerResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &freezerResp)

	rec = doReq(t, e.h, http.MethodPost, "/api/store-layouts", map[string]any{"name": "Trader Joe's"}, e.tok)
	var storeResp struct {
		StoreLayout StoreLayout `json:"store_layout"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &storeResp)

	prod := e.createProduct(t, map[string]any{
		"name":                       "Bulk Edit Soup",
		"default_due_days":           14,
		"default_due_days_on_freeze": 90,
		"default_due_days_on_thaw":   5,
	})
	otherProd := e.createProduct(t, map[string]any{"name": "Other Soup"})

	rec = doReq(t, e.h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", prod.ID), map[string]any{"name": "16 oz"}, e.tok)
	var v1Resp struct{ Variant Variant }
	_ = json.Unmarshal(rec.Body.Bytes(), &v1Resp)

	rec = doReq(t, e.h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", otherProd.ID), map[string]any{"name": "Other Variant"}, e.tok)
	var otherVarResp struct{ Variant Variant }
	_ = json.Unmarshal(rec.Body.Bytes(), &otherVarResp)

	rec = doReq(t, e.h, http.MethodPost, "/api/items", map[string]any{
		"product_id":        prod.ID,
		"quantity":          2,
		"purchased_on_date": "2026-12-01",
		"due_on_date":       "2026-12-15",
		"notes":             "Original note",
		"label_print_mode":  "none",
	}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("seed items failed: %d %s", rec.Code, rec.Body.String())
	}
	var seedResp struct{ Items []Item }
	_ = json.Unmarshal(rec.Body.Bytes(), &seedResp)
	if len(seedResp.Items) != 2 {
		t.Fatalf("expected 2 items, got %d", len(seedResp.Items))
	}
	id1, id2 := seedResp.Items[0].ID, seedResp.Items[1].ID

	// Partial update: sets variant, store, price, trimmed notes while preserving omitted dates and location.
	rec = doReq(t, e.h, http.MethodPost, "/api/items/bulk", map[string]any{
		"action":   "update",
		"item_ids": []int64{id1, id2},
		"fields": map[string]any{
			"variant_id":  v1Resp.Variant.ID,
			"store_id":    storeResp.StoreLayout.ID,
			"price_cents": 499,
			"notes":       "  Updated batch  ",
		},
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("bulk update expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var bulkResp struct {
		Processed int `json:"processed"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &bulkResp)
	if bulkResp.Processed != 2 {
		t.Fatalf("expected processed=2, got %d", bulkResp.Processed)
	}

	rec = doReq(t, e.h, http.MethodGet, fmt.Sprintf("/api/products/%d", prod.ID), nil, e.tok)
	var detail struct{ Items []Item }
	_ = json.Unmarshal(rec.Body.Bytes(), &detail)
	for _, it := range detail.Items {
		if it.VariantID == nil || *it.VariantID != v1Resp.Variant.ID {
			t.Fatalf("expected variant_id=%d, got %+v", v1Resp.Variant.ID, it.VariantID)
		}
		if it.StoreID == nil || *it.StoreID != storeResp.StoreLayout.ID {
			t.Fatalf("expected store_id=%d, got %+v", storeResp.StoreLayout.ID, it.StoreID)
		}
		if it.PriceCents == nil || *it.PriceCents != 499 {
			t.Fatalf("expected price_cents=499, got %+v", it.PriceCents)
		}
		if it.Notes == nil || *it.Notes != "Updated batch" {
			t.Fatalf("expected trimmed note, got %+v", it.Notes)
		}
		if it.DueOnDate == nil || *it.DueOnDate != "2026-12-15" {
			t.Fatalf("expected omitted due_on_date preserved, got %+v", it.DueOnDate)
		}
	}

	// Explicit null clears and whitespace notes clearing.
	rec = doReq(t, e.h, http.MethodPost, "/api/items/bulk", map[string]any{
		"action":   "update",
		"item_ids": []int64{id1},
		"fields": map[string]any{
			"store_id":    nil,
			"price_cents": nil,
			"variant_id":  nil,
			"notes":       "   ",
		},
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("bulk clear expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, e.h, http.MethodGet, fmt.Sprintf("/api/products/%d", prod.ID), nil, e.tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &detail)
	for _, it := range detail.Items {
		if it.ID == id1 {
			if it.StoreID != nil || it.PriceCents != nil || it.VariantID != nil || it.Notes != nil {
				t.Fatalf("expected item %d cleared, got %+v", id1, it)
			}
		} else if it.ID == id2 {
			if it.StoreID == nil || it.PriceCents == nil || it.Notes == nil {
				t.Fatalf("expected item %d untouched, got %+v", id2, it)
			}
		}
	}

	// Location change into freezer without due_on_date applies freeze rules; with explicit due_on_date keeps explicit date.
	rec = doReq(t, e.h, http.MethodPost, "/api/items/bulk", map[string]any{
		"action":   "update",
		"item_ids": []int64{id1},
		"fields": map[string]any{
			"location_id": freezerResp.Location.ID,
		},
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("bulk freeze move expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, e.h, http.MethodGet, fmt.Sprintf("/api/products/%d", prod.ID), nil, e.tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &detail)
	var frozenDue string
	for _, it := range detail.Items {
		if it.ID == id1 && it.DueOnDate != nil {
			frozenDue = *it.DueOnDate
		}
	}
	if frozenDue == "" || frozenDue == "2026-12-15" {
		t.Fatalf("expected freeze rule to update due_on_date from 2026-12-15, got %q", frozenDue)
	}

	rec = doReq(t, e.h, http.MethodPost, "/api/items/bulk", map[string]any{
		"action":   "update",
		"item_ids": []int64{id2},
		"fields": map[string]any{
			"location_id": freezerResp.Location.ID,
			"due_on_date": "2027-01-20",
		},
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("bulk move with explicit due_on_date expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, e.h, http.MethodGet, fmt.Sprintf("/api/products/%d", prod.ID), nil, e.tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &detail)
	for _, it := range detail.Items {
		if it.ID == id2 {
			if it.DueOnDate == nil || *it.DueOnDate != "2027-01-20" {
				t.Fatalf("expected explicit due_on_date=2027-01-20 preserved, got %+v", it.DueOnDate)
			}
		}
	}

	// Validation failures return 422 and leave items untouched.
	badCases := []map[string]any{
		{"action": "update", "item_ids": []int64{id1}, "fields": map[string]any{}},
		{"action": "update", "item_ids": []int64{id1}, "fields": map[string]any{"unknown_col": "x"}},
		{"action": "update", "item_ids": []int64{id1}, "fields": map[string]any{"store_id": 99999}},
		{"action": "update", "item_ids": []int64{id1}, "fields": map[string]any{"location_id": 99999}},
		{"action": "update", "item_ids": []int64{id1}, "fields": map[string]any{"variant_id": otherVarResp.Variant.ID}},
		{"action": "update", "item_ids": []int64{id1}, "fields": map[string]any{"price_cents": -10, "notes": "Should rollback"}},
		{"action": "update", "item_ids": []int64{id1}, "fields": map[string]any{"due_on_date": "not-a-date"}},
	}
	for i, body := range badCases {
		rec = doReq(t, e.h, http.MethodPost, "/api/items/bulk", body, e.tok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("case %d expected 422, got %d: %s", i, rec.Code, rec.Body.String())
		}
	}
	rec = doReq(t, e.h, http.MethodGet, fmt.Sprintf("/api/products/%d", prod.ID), nil, e.tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &detail)
	for _, it := range detail.Items {
		if it.ID == id1 && it.Notes != nil {
			t.Fatalf("expected item %d notes to stay nil after 422s, got %q", id1, *it.Notes)
		}
	}
}

func TestCreateVariantWithBarcodesAtomic(t *testing.T) {
	e := newShoppingListTestEnv(t)
	prod := e.createProduct(t, map[string]any{"name": "Soda, Cola"})

	// Creating a variant with multiple barcodes persists all of them atomically.
	rec := doReq(t, e.h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", prod.ID), map[string]any{
		"name":         "12-Pack",
		"volume_value": 12,
		"volume_unit":  "fl_oz",
		"barcodes": []map[string]any{
			{"barcode": " 049000028904 ", "default_quantity": 0},
			{"barcode": "049000028911", "default_quantity": 12},
		},
	}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var createResp struct {
		Variant Variant `json:"variant"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &createResp)
	if len(createResp.Variant.Barcodes) != 2 {
		t.Fatalf("expected 2 barcodes in response, got %+v", createResp.Variant.Barcodes)
	}
	if createResp.Variant.Barcodes[0].Barcode != "049000028904" || createResp.Variant.Barcodes[0].DefaultQuantity != 1 {
		t.Fatalf("expected trimmed barcode and default_quantity=1, got %+v", createResp.Variant.Barcodes[0])
	}
	if createResp.Variant.Barcodes[1].Barcode != "049000028911" || createResp.Variant.Barcodes[1].DefaultQuantity != 12 {
		t.Fatalf("expected second barcode qty=12, got %+v", createResp.Variant.Barcodes[1])
	}

	// Duplicate barcode on the second entry rolls back both the new variant and the first barcode.
	rec = doReq(t, e.h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", prod.ID), map[string]any{
		"name": "Should Rollback",
		"barcodes": []map[string]any{
			{"barcode": "999999999999", "default_quantity": 1},
			{"barcode": "049000028911", "default_quantity": 6},
		},
	}, e.tok)
	if rec.Code != http.StatusConflict {
		t.Fatalf("expected 409 conflict on duplicate barcode, got %d: %s", rec.Code, rec.Body.String())
	}

	// Blank barcode returns 422 and rolls back cleanly.
	rec = doReq(t, e.h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", prod.ID), map[string]any{
		"name": "Blank Barcode Variant",
		"barcodes": []map[string]any{
			{"barcode": "   ", "default_quantity": 1},
		},
	}, e.tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on blank barcode, got %d: %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, e.h, http.MethodGet, fmt.Sprintf("/api/products/%d", prod.ID), nil, e.tok)
	var detail struct {
		Variants []Variant `json:"variants"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &detail)
	for _, v := range detail.Variants {
		if v.Name == "Should Rollback" || v.Name == "Blank Barcode Variant" {
			t.Fatalf("expected rolled-back variant %q not to exist", v.Name)
		}
	}
	var count int
	if err := e.conn.QueryRow(`SELECT COUNT(*) FROM barcodes WHERE barcode = '999999999999'`).Scan(&count); err != nil {
		t.Fatalf("count barcode: %v", err)
	}
	if count != 0 {
		t.Fatalf("expected first barcode rolled back, count=%d", count)
	}
}

func TestSettingsLLMConnectionTestEndpoint(t *testing.T) {
	e := newShoppingListTestEnv(t)

	// Unauthenticated -> 401
	rec := doReq(t, e.h, http.MethodPost, "/api/settings/llm/test", map[string]any{
		"llm_provider": "gemini",
		"llm_model":    "gemini-flash-lite-latest",
	}, "")
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 unauthenticated, got %d", rec.Code)
	}

	// Non-admin member -> 403
	rec = doReq(t, e.h, http.MethodPost, "/api/users", map[string]any{
		"email":    "member@home.local",
		"password": "password123",
		"role":     "member",
	}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create member expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, e.h, http.MethodPost, "/api/auth/login", map[string]any{
		"email":    "member@home.local",
		"password": "password123",
		"mode":     "bearer",
	}, "")
	var memberLogin struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &memberLogin)

	rec = doReq(t, e.h, http.MethodPost, "/api/settings/llm/test", map[string]any{
		"llm_provider": "gemini",
		"llm_model":    "gemini-flash-lite-latest",
	}, memberLogin.Token)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for member, got %d: %s", rec.Code, rec.Body.String())
	}

	// Validation: unsupported provider or both models empty -> 422
	for _, bad := range []map[string]any{
		{"llm_provider": "", "llm_model": "m"},
		{"llm_provider": "bogus", "llm_model": "m"},
		{"llm_provider": "gemini", "llm_model": "", "llm_receipt_model": ""},
	} {
		rec = doReq(t, e.h, http.MethodPost, "/api/settings/llm/test", bad, e.tok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("expected 422 for %+v, got %d: %s", bad, rec.Code, rec.Body.String())
		}
	}

	// Mixed pass/fail: classification succeeds while vision model rejects image input; error is sanitized.
	var capturedAuthA []string
	serverA := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		capturedAuthA = append(capturedAuthA, r.Header.Get("Authorization"))
		bodyBytes, _ := io.ReadAll(r.Body)
		bodyStr := string(bodyBytes)
		if strings.Contains(bodyStr, `"model":"vision-bad"`) {
			w.WriteHeader(http.StatusBadRequest)
			_, _ = w.Write([]byte(`{"error":"image_url unsupported secret-draft-key https://private-host.internal"}`))
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"{\"ok\":true}"}}]}`))
	}))
	defer serverA.Close()

	rec = doReq(t, e.h, http.MethodPost, "/api/settings/llm/test", map[string]any{
		"llm_provider":      "openai-compatible",
		"llm_model":         "text-good",
		"llm_receipt_model": "vision-bad",
		"llm_base_url":      serverA.URL,
		"llm_api_key":       "secret-draft-key",
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 on mixed probe, got %d: %s", rec.Code, rec.Body.String())
	}
	if strings.Contains(rec.Body.String(), "secret-draft-key") || strings.Contains(rec.Body.String(), "private-host.internal") {
		t.Fatalf("response leaked sensitive details: %s", rec.Body.String())
	}
	var mixedResp struct {
		OK             bool `json:"ok"`
		Classification struct {
			Tested bool   `json:"tested"`
			OK     bool   `json:"ok"`
			Error  string `json:"error"`
		} `json:"classification"`
		Receipt struct {
			Tested bool   `json:"tested"`
			OK     bool   `json:"ok"`
			Error  string `json:"error"`
		} `json:"receipt"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &mixedResp); err != nil {
		t.Fatalf("decode mixed response: %v", err)
	}
	if mixedResp.OK || !mixedResp.Classification.Tested || !mixedResp.Classification.OK || !mixedResp.Receipt.Tested || mixedResp.Receipt.OK || mixedResp.Receipt.Error == "" {
		t.Fatalf("unexpected mixed probe response: %+v", mixedResp)
	}

	// Save settings with stored API key, then test stored-key reuse on matching target
	// and non-forwarding when base_url or provider differs.
	rec = doReq(t, e.h, http.MethodPatch, "/api/settings", map[string]any{
		"llm_provider": "openai-compatible",
		"llm_model":    "text-good",
		"llm_base_url": serverA.URL,
		"llm_api_key":  "saved-secret-key",
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("save settings expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	capturedAuthA = nil
	rec = doReq(t, e.h, http.MethodPost, "/api/settings/llm/test", map[string]any{
		"llm_provider": "openai-compatible",
		"llm_model":    "text-good",
		"llm_base_url": serverA.URL + "/",
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("matching target test expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if len(capturedAuthA) != 1 || capturedAuthA[0] != "Bearer saved-secret-key" {
		t.Fatalf("expected stored API key reused on matching provider+base_url, got %v", capturedAuthA)
	}

	var capturedAuthB []string
	serverB := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		capturedAuthB = append(capturedAuthB, r.Header.Get("Authorization"))
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"{\"ok\":true}"}}]}`))
	}))
	defer serverB.Close()

	rec = doReq(t, e.h, http.MethodPost, "/api/settings/llm/test", map[string]any{
		"llm_provider": "openai-compatible",
		"llm_model":    "text-good",
		"llm_base_url": serverB.URL,
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("changed base_url test expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if len(capturedAuthB) != 1 || capturedAuthB[0] != "" {
		t.Fatalf("stored API key MUST NOT be sent to changed base_url, got %v", capturedAuthB)
	}

	// Changed provider to "openai" with matching empty/other base_url also must not reuse stored key.
	capturedAuthB = nil
	rec = doReq(t, e.h, http.MethodPost, "/api/settings/llm/test", map[string]any{
		"llm_provider": "openai",
		"llm_model":    "text-good",
		"llm_base_url": serverB.URL,
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("changed provider test expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if len(capturedAuthB) != 1 || capturedAuthB[0] != "" {
		t.Fatalf("stored API key MUST NOT be sent when provider changes, got %v", capturedAuthB)
	}

	// Demo mode rejects /api/settings/llm/test with 403.
	_, demoHandler := newDemoEnvLLMServer(t)
	rec = doReq(t, demoHandler, http.MethodPost, "/api/settings/llm/test", map[string]any{
		"llm_provider": "gemini",
		"llm_model":    "gemini-flash-lite-latest",
		"llm_api_key":  "k",
	}, "")
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 in DemoMode, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestCountMeasurementProductVariantPurchaseAndCart(t *testing.T) {
	e := newShoppingListTestEnv(t)

	baseProduct := func(name string) map[string]any {
		return map[string]any{
			"name":                name,
			"category_id":         e.catID,
			"default_location_id": e.locID,
			"label_print_mode":    "none",
		}
	}

	// Invalid unit, incomplete pair, and multi-dimension payloads are rejected.
	badCases := []map[string]any{
		{"count_value": 12, "count_unit": "dozen"},
		{"count_value": 12},
		{"count_unit": "ct"},
		{"count_value": 12, "count_unit": "ct", "weight_value": 1, "weight_unit": "lb"},
	}
	for i, extra := range badCases {
		body := baseProduct("Eggs")
		for k, v := range extra {
			body[k] = v
		}
		rec := doReq(t, e.h, http.MethodPost, "/api/products", body, e.tok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("case %d expected 422, got %d: %s", i, rec.Code, rec.Body.String())
		}
	}

	// Create a product with a count measurement.
	prod := e.createProduct(t, map[string]any{
		"name":        "Eggs",
		"count_value": 12,
		"count_unit":  "ct",
	})
	if prod.CountValue == nil || *prod.CountValue != 12 || prod.CountUnit == nil || *prod.CountUnit != "ct" {
		t.Fatalf("expected product 12 ct, got %+v", prod)
	}

	// Update the product count measurement.
	updateBody := baseProduct("Eggs")
	updateBody["count_value"] = 18
	updateBody["count_unit"] = "ct"
	rec := doReq(t, e.h, http.MethodPatch, fmt.Sprintf("/api/products/%d", prod.ID), updateBody, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("update product expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var prodUpdate struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &prodUpdate)
	if prodUpdate.Product.CountValue == nil || *prodUpdate.Product.CountValue != 18 {
		t.Fatalf("expected updated product 18 ct, got %+v", prodUpdate.Product)
	}

	// Create a variant with a count measurement.
	rec = doReq(t, e.h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", prod.ID), map[string]any{
		"name":        "Large Carton",
		"count_value": 18,
		"count_unit":  "ct",
	}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create variant expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var variantCreate struct{ Variant Variant }
	_ = json.Unmarshal(rec.Body.Bytes(), &variantCreate)
	if variantCreate.Variant.CountValue == nil || *variantCreate.Variant.CountValue != 18 || variantCreate.Variant.CountUnit == nil || *variantCreate.Variant.CountUnit != "ct" {
		t.Fatalf("expected variant 18 ct, got %+v", variantCreate.Variant)
	}

	// Update the variant count measurement.
	rec = doReq(t, e.h, http.MethodPatch, fmt.Sprintf("/api/variants/%d", variantCreate.Variant.ID), map[string]any{
		"name":        "Large Carton",
		"count_value": 24,
		"count_unit":  "ct",
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("update variant expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, e.h, http.MethodGet, fmt.Sprintf("/api/products/%d", prod.ID), nil, e.tok)
	var detail struct{ Variants []Variant }
	_ = json.Unmarshal(rec.Body.Bytes(), &detail)
	if len(detail.Variants) != 1 || detail.Variants[0].CountValue == nil || *detail.Variants[0].CountValue != 24 || *detail.Variants[0].CountUnit != "ct" {
		t.Fatalf("expected persisted variant 24 ct, got %+v", detail.Variants)
	}

	// Purchase workflow creates a product and variant with count measurements.
	rec = doReq(t, e.h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"new_product": map[string]any{
			"name":                "Dishwasher Pods",
			"category_id":         e.catID,
			"default_location_id": e.locID,
			"count_value":         36,
			"count_unit":          "ct",
			"label_print_mode":    "none",
		},
		"variant_name":        "Tub",
		"variant_count_value": 36,
		"variant_count_unit":  "ct",
		"quantity":            1,
		"label_print_mode":    "none",
	}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("purchase expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var purch struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &purch)
	if purch.Product.CountValue == nil || *purch.Product.CountValue != 36 || purch.Product.CountUnit == nil || *purch.Product.CountUnit != "ct" {
		t.Fatalf("expected purchased product 36 ct, got %+v", purch.Product)
	}

	// Purchase workflow rejects invalid/incomplete/multi count measurements.
	for i, body := range []map[string]any{
		{"product_id": prod.ID, "variant_count_value": 12, "variant_count_unit": "dozen", "quantity": 1},
		{"product_id": prod.ID, "variant_count_value": 12, "quantity": 1},
		{"product_id": prod.ID, "variant_count_value": 12, "variant_count_unit": "ct", "variant_weight_value": 1, "variant_weight_unit": "lb", "quantity": 1},
	} {
		rec := doReq(t, e.h, http.MethodPost, "/api/workflows/purchase", body, e.tok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("purchase case %d expected 422, got %d: %s", i, rec.Code, rec.Body.String())
		}
	}

	// Shopping cart accepts and updates count variant measurements.
	rec = doReq(t, e.h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"product_id":          prod.ID,
		"variant_name":        "Cart Count",
		"variant_count_value": 12,
		"variant_count_unit":  "ct",
		"quantity":            1,
	}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("add cart expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var cartOut struct{ Shopping ShoppingState }
	_ = json.Unmarshal(rec.Body.Bytes(), &cartOut)
	if len(cartOut.Shopping.CartItems) != 1 || cartOut.Shopping.CartItems[0].VariantID == nil {
		t.Fatalf("expected cart item with variant, got %+v", cartOut.Shopping.CartItems)
	}
	cartItemID := cartOut.Shopping.CartItems[0].ID

	rec = doReq(t, e.h, http.MethodPatch, fmt.Sprintf("/api/shopping/cart/%d", cartItemID), map[string]any{
		"variant_count_value": 18,
		"variant_count_unit":  "ct",
	}, e.tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("update cart expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	for i, body := range []map[string]any{
		{"variant_count_value": 12, "variant_count_unit": "dozen"},
		{"variant_count_value": 12},
		{"variant_count_value": 12, "variant_count_unit": "ct", "variant_weight_value": 1, "variant_weight_unit": "lb"},
	} {
		rec := doReq(t, e.h, http.MethodPatch, fmt.Sprintf("/api/shopping/cart/%d", cartItemID), body, e.tok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("cart case %d expected 422, got %d: %s", i, rec.Code, rec.Body.String())
		}
	}
}

func TestPurchaseAndCreateItemsSetAsDefaultLocation(t *testing.T) {
	e := newShoppingListTestEnv(t)

	rec := doReq(t, e.h, http.MethodPost, "/api/locations", map[string]any{"name": "Deep Freezer", "is_freezer": true}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create alt location expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var locOut struct {
		Location struct{ ID int64 } `json:"location"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &locOut)
	altLocID := locOut.Location.ID

	prod := e.createProduct(t, map[string]any{"name": "Sausage Links"})

	// 1. Purchase workflow without opt-in leaves default unchanged.
	rec = doReq(t, e.h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"product_id":              prod.ID,
		"location_id":             altLocID,
		"set_as_default_location": false,
		"quantity":                1,
		"label_print_mode":        "none",
	}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("purchase false expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var purchResp struct {
		Product Product `json:"product"`
		Items   []Item  `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &purchResp)
	if purchResp.Product.DefaultLocationID != e.locID {
		t.Fatalf("expected product default unchanged (%d), got %d", e.locID, purchResp.Product.DefaultLocationID)
	}
	if len(purchResp.Items) != 1 || purchResp.Items[0].LocationID == nil || *purchResp.Items[0].LocationID != altLocID {
		t.Fatalf("expected created item at %d, got %+v", altLocID, purchResp.Items)
	}

	// 2. Purchase workflow with invalid location_id returns 422 without updating default.
	rec = doReq(t, e.h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"product_id":              prod.ID,
		"location_id":             99999,
		"set_as_default_location": true,
		"quantity":                1,
		"label_print_mode":        "none",
	}, e.tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("invalid location purchase expected 422, got %d: %s", rec.Code, rec.Body.String())
	}

	// 3. Purchase workflow with set_as_default_location=true updates default atomically and returns updated product.
	rec = doReq(t, e.h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"product_id":              prod.ID,
		"location_id":             altLocID,
		"set_as_default_location": true,
		"quantity":                1,
		"label_print_mode":        "none",
	}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("purchase true expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &purchResp)
	if purchResp.Product.DefaultLocationID != altLocID {
		t.Fatalf("expected product default updated to %d, got %d", altLocID, purchResp.Product.DefaultLocationID)
	}

	// 4. Direct POST /api/items respects set_as_default_location=false vs true and rejects invalid locations cleanly.
	prod2 := e.createProduct(t, map[string]any{"name": "Burger Patties"})
	rec = doReq(t, e.h, http.MethodPost, "/api/items", map[string]any{
		"product_id":              prod2.ID,
		"location_id":             altLocID,
		"set_as_default_location": false,
		"quantity":                1,
		"label_print_mode":        "none",
	}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create items false expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var gotDef int64
	_ = e.conn.QueryRow(`SELECT default_location_id FROM products WHERE id = ?`, prod2.ID).Scan(&gotDef)
	if gotDef != e.locID {
		t.Fatalf("expected prod2 default unchanged (%d), got %d", e.locID, gotDef)
	}

	rec = doReq(t, e.h, http.MethodPost, "/api/items", map[string]any{
		"product_id":              prod2.ID,
		"location_id":             99999,
		"set_as_default_location": true,
		"quantity":                1,
		"label_print_mode":        "none",
	}, e.tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("invalid location create items expected 422, got %d: %s", rec.Code, rec.Body.String())
	}
	_ = e.conn.QueryRow(`SELECT default_location_id FROM products WHERE id = ?`, prod2.ID).Scan(&gotDef)
	if gotDef != e.locID {
		t.Fatalf("expected prod2 default unchanged (%d) after 422, got %d", e.locID, gotDef)
	}

	rec = doReq(t, e.h, http.MethodPost, "/api/items", map[string]any{
		"product_id":              prod2.ID,
		"location_id":             altLocID,
		"set_as_default_location": true,
		"quantity":                1,
		"label_print_mode":        "none",
	}, e.tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create items true expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	_ = e.conn.QueryRow(`SELECT default_location_id FROM products WHERE id = ?`, prod2.ID).Scan(&gotDef)
	if gotDef != altLocID {
		t.Fatalf("expected prod2 default updated to %d, got %d", altLocID, gotDef)
	}
}
