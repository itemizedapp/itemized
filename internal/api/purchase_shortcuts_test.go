package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"itemized/internal/db"
)

func TestPurchaseShortcuts(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, nil)
	h := srv.Handler()

	rec := doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email": "admin@home.local", "password": "password123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &loginResp); err != nil {
		t.Fatalf("decode login: %v", err)
	}
	tok := loginResp.Token

	// 1. Unauthenticated request returns 401.
	if rec := doReq(t, h, http.MethodGet, "/api/workflows/purchase/shortcuts", nil, ""); rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated shortcuts expected 401, got %d", rec.Code)
	}

	// Seed category & location.
	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Produce"}, tok)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Pantry"}, tok)
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)

	createProd := func(name string, useItemNames, useAvg bool) Product {
		rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
			"name":                     name,
			"category_id":              catResp.Category.ID,
			"default_location_id":      locResp.Location.ID,
			"use_item_names":           useItemNames,
			"use_average_for_due_date": useAvg,
			"label_print_mode":         "none",
		}, tok)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create product %s: %d %s", name, rec.Code, rec.Body.String())
		}
		var out struct{ Product Product }
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.Product
	}

	createVariant := func(productID int64, name string) Variant {
		rec := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/variants", productID), map[string]any{
			"name": name,
		}, tok)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create variant %s: %d %s", name, rec.Code, rec.Body.String())
		}
		var out struct{ Variant Variant }
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.Variant
	}

	attachBarcode := func(variantID int64, barcode string) {
		rec := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/variants/%d/barcodes", variantID), map[string]any{
			"barcode":          barcode,
			"default_quantity": 1,
		}, tok)
		if rec.Code != http.StatusCreated {
			t.Fatalf("attach barcode %s: %d %s", barcode, rec.Code, rec.Body.String())
		}
	}

	// 2. Empty shortcut set when all products have barcodes.
	barcodedSingle := createProd("Milk, Whole", false, false)
	barcodedVar := createVariant(barcodedSingle.ID, "1 gal")
	attachBarcode(barcodedVar.ID, "012345678905")

	rec = doReq(t, h, http.MethodGet, "/api/workflows/purchase/shortcuts", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("empty shortcuts expected 200, got %d %s", rec.Code, rec.Body.String())
	}
	var emptyResp struct {
		Products []Product `json:"products"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &emptyResp); err != nil {
		t.Fatalf("decode empty shortcuts: %v", err)
	}
	if len(emptyResp.Products) != 0 {
		t.Fatalf("expected 0 shortcuts when only barcoded products exist, got %d", len(emptyResp.Products))
	}

	// 3. Invalid limit query parameter returns 400.
	for _, bad := range []string{"0", "-1", "21", "abc"} {
		rec = doReq(t, h, http.MethodGet, "/api/workflows/purchase/shortcuts?limit="+bad, nil, tok)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("limit=%s expected 400, got %d %s", bad, rec.Code, rec.Body.String())
		}
	}

	// 4. Multi-variant product where ONE variant has a barcode and another does not MUST be excluded.
	multiVariantMixed := createProd("Pasta, Whole Grain", false, false)
	_ = createVariant(multiVariantMixed.ID, "Bulk Box")
	pastaBarcodedVar := createVariant(multiVariantMixed.ID, "16 oz")
	attachBarcode(pastaBarcodedVar.ID, "099887766554")

	// 5. Barcode-less products: zero-variant and zero-barcode-variant products.
	// Create zero-history products first with explicit created_at timestamps to test sparse fallback.
	sparseOlder := createProd("Apples, Honeycrisp", false, false)
	sparseNewer := createProd("Avocados", false, false)
	sparseNamed := createProd("Leftovers", true, false)

	// Force deterministic created_at order for sparse fallback assertions.
	if _, err := conn.Exec(`UPDATE products SET created_at = '2026-12-01T10:00:00Z' WHERE id = ?`, sparseOlder.ID); err != nil {
		t.Fatalf("update sparseOlder created_at: %v", err)
	}
	if _, err := conn.Exec(`UPDATE products SET created_at = '2026-12-02T10:00:00Z' WHERE id = ?`, sparseNewer.ID); err != nil {
		t.Fatalf("update sparseNewer created_at: %v", err)
	}
	if _, err := conn.Exec(`UPDATE products SET created_at = '2026-11-30T10:00:00Z' WHERE id = ?`, sparseNamed.ID); err != nil {
		t.Fatalf("update sparseNamed created_at: %v", err)
	}

	// Active/consumed purchase history products:
	bananas := createProd("Bananas", false, true)
	// Variant without barcodes should still keep product eligible.
	_ = createVariant(bananas.ID, "Organic")

	oats := createProd("Oats, Rolled", false, false)
	almonds := createProd("Almonds, Raw", false, false)
	spinach := createProd("Spinach, Fresh", false, false)

	// Bananas: 1 consumed item purchased on 2026-12-10, due 2026-12-15 (calculated_due_days = 5).
	if _, err := conn.Exec(`
		INSERT INTO items (product_id, location_id, purchased_on_date, due_on_date, consumed_on_date, consumed_reason, created_at, updated_at)
		VALUES (?, ?, '2026-12-10', '2026-12-15', '2026-12-13', 'used', '2026-12-10T12:00:00Z', '2026-12-13T12:00:00Z')
	`, bananas.ID, locResp.Location.ID); err != nil {
		t.Fatalf("insert bananas item: %v", err)
	}

	// Oats: 2 items purchased on 2026-12-09 (higher count beats Spinach on same date).
	for i := 0; i < 2; i++ {
		if _, err := conn.Exec(`
			INSERT INTO items (product_id, location_id, purchased_on_date, created_at, updated_at)
			VALUES (?, ?, '2026-12-09', '2026-12-09T10:00:00Z', '2026-12-09T10:00:00Z')
		`, oats.ID, locResp.Location.ID); err != nil {
			t.Fatalf("insert oats item %d: %v", i, err)
		}
	}

	// Spinach: 1 item purchased on 2026-12-09 (same date as Oats, fewer items).
	if _, err := conn.Exec(`
		INSERT INTO items (product_id, location_id, purchased_on_date, created_at, updated_at)
		VALUES (?, ?, '2026-12-09', '2026-12-09T11:00:00Z', '2026-12-09T11:00:00Z')
	`, spinach.ID, locResp.Location.ID); err != nil {
		t.Fatalf("insert spinach item: %v", err)
	}

	// Almonds: 1 item purchased on 2026-12-09 with later created_at than Spinach -> beats Spinach on tie-break!
	if _, err := conn.Exec(`
		INSERT INTO items (product_id, location_id, purchased_on_date, created_at, updated_at)
		VALUES (?, ?, '2026-12-09', '2026-12-09T15:00:00Z', '2026-12-09T15:00:00Z')
	`, almonds.ID, locResp.Location.ID); err != nil {
		t.Fatalf("insert almonds item: %v", err)
	}

	// Extra barcode-less products to exceed default limit=8.
	extra1 := createProd("Cilantro", false, false)
	extra2 := createProd("Parsley", false, false)
	_, _ = conn.Exec(`UPDATE products SET created_at = '2026-11-28T10:00:00Z' WHERE id = ?`, extra1.ID)
	_, _ = conn.Exec(`UPDATE products SET created_at = '2026-11-29T10:00:00Z' WHERE id = ?`, extra2.ID)

	rec = doReq(t, h, http.MethodGet, "/api/workflows/purchase/shortcuts", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET shortcuts: %d %s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Products []Product `json:"products"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode shortcuts: %v", err)
	}

	// Expected order (8 items max by default):
	// 1. Bananas (purchased 2026-12-10, even though consumed!)
	// 2. Oats, Rolled (purchased 2026-12-09, count=2)
	// 3. Almonds, Raw (purchased 2026-12-09, count=1, created 15:00)
	// 4. Spinach, Fresh (purchased 2026-12-09, count=1, created 11:00)
	// 5. Leftovers (0 items, use_item_names=true)
	// 6. Avocados (0 items, use_item_names=false, created 2026-12-02)
	// 7. Apples, Honeycrisp (0 items, use_item_names=false, created 2026-12-01)
	// 8. Parsley (0 items, use_item_names=false, created 2026-11-29)
	// Excluded: Milk, Whole; Pasta, Whole Grain (mixed variants); Cilantro (9th item, truncated by default limit=8).
	wantNames := []string{
		"Bananas",
		"Oats, Rolled",
		"Almonds, Raw",
		"Spinach, Fresh",
		"Leftovers",
		"Avocados",
		"Apples, Honeycrisp",
		"Parsley",
	}
	if len(resp.Products) != len(wantNames) {
		t.Fatalf("expected %d shortcuts, got %d: %+v", len(wantNames), len(resp.Products), resp.Products)
	}
	for i, want := range wantNames {
		if resp.Products[i].Name != want {
			t.Fatalf("shortcut[%d] expected %q, got %q", i, want, resp.Products[i].Name)
		}
	}

	// Verify hydrated fields on Bananas and Leftovers.
	if resp.Products[0].CategoryName != "Produce" || resp.Products[0].DefaultLocationName != "Pantry" {
		t.Fatalf("expected hydrated category/location on Bananas, got %+v", resp.Products[0])
	}
	if resp.Products[0].CalculatedDueDays == nil || *resp.Products[0].CalculatedDueDays != 5 {
		t.Fatalf("expected Bananas calculated_due_days=5, got %v", resp.Products[0].CalculatedDueDays)
	}
	if !resp.Products[4].UseItemNames {
		t.Fatalf("expected Leftovers use_item_names=true")
	}

	// 6. Custom limit=2 returns top 2 in exact order.
	rec = doReq(t, h, http.MethodGet, "/api/workflows/purchase/shortcuts?limit=2", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET shortcuts limit=2: %d %s", rec.Code, rec.Body.String())
	}
	var limit2Resp struct {
		Products []Product `json:"products"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &limit2Resp)
	if len(limit2Resp.Products) != 2 || limit2Resp.Products[0].Name != "Bananas" || limit2Resp.Products[1].Name != "Oats, Rolled" {
		t.Fatalf("unexpected limit=2 products: %+v", limit2Resp.Products)
	}
}
