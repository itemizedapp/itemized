package api

import (
	"encoding/json"
	"net/http"
	"reflect"
	"strings"
	"testing"

	"itemized/internal/db"
)

func TestVariantSearch(t *testing.T) {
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
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	tok := loginResp.Token

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry"}, tok)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Kitchen"}, tok)
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)

	createProduct := func(name string) Product {
		r := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
			"name": name, "category_id": catResp.Category.ID,
			"default_location_id": locResp.Location.ID, "label_print_mode": "none",
		}, tok)
		if r.Code != http.StatusCreated {
			t.Fatalf("create product %q: %d %s", name, r.Code, r.Body.String())
		}
		var resp struct{ Product Product }
		_ = json.Unmarshal(r.Body.Bytes(), &resp)
		return resp.Product
	}
	createVariant := func(productID int64, name string, barcodes ...string) Variant {
		body := map[string]any{"name": name}
		if len(barcodes) > 0 {
			bcs := make([]map[string]any, 0, len(barcodes))
			for _, bc := range barcodes {
				bcs = append(bcs, map[string]any{"barcode": bc, "default_quantity": 1})
			}
			body["barcodes"] = bcs
		}
		r := doReq(t, h, http.MethodPost, "/api/products/"+itoa(productID)+"/variants", body, tok)
		if r.Code != http.StatusCreated {
			t.Fatalf("create variant %q: %d %s", name, r.Code, r.Body.String())
		}
		var resp struct{ Variant Variant }
		_ = json.Unmarshal(r.Body.Bytes(), &resp)
		return resp.Variant
	}

	pasta := createProduct("Pasta")
	spaghettiVar := createVariant(pasta.ID, "Spaghetti 16 oz Box", "012345678905")
	_ = createVariant(pasta.ID, "spaghetti 16 oz box")
	_ = createVariant(pasta.ID, "Organic Spaghetti 12 oz")
	penneVar := createVariant(pasta.ID, "Penne 16 oz Box")

	water := createProduct("Sparkling Water")
	_ = createVariant(water.ID, "Lime 12-Pack")
	_ = createVariant(water.ID, "Grapefruit 16 fl_oz Can")

	var prodSearch struct{ Products []Product }

	// 1. Standalone variant match works even with zero unconsumed items under status=all,
	//    deduplicates case-insensitively, and orders by relevance (prefix before whole-word).
	rec = doReq(t, h, http.MethodGet, "/api/products?status=all&q=spaghetti", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("search spaghetti status=all: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodSearch)
	if len(prodSearch.Products) != 1 || prodSearch.Products[0].ID != pasta.ID || prodSearch.Products[0].Name != "Pasta" {
		t.Fatalf("expected Pasta for spaghetti search, got %+v", prodSearch.Products)
	}
	wantVariants := []string{"Spaghetti 16 oz Box", "Organic Spaghetti 12 oz"}
	if !reflect.DeepEqual(prodSearch.Products[0].MatchedVariantNames, wantVariants) {
		t.Fatalf("expected matched_variant_names %v, got %v", wantVariants, prodSearch.Products[0].MatchedVariantNames)
	}

	// 2. Product-level status=in_stock omits product with zero items overall...
	rec = doReq(t, h, http.MethodGet, "/api/products?status=in_stock&q=spaghetti", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("search spaghetti status=in_stock (empty): %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodSearch)
	if len(prodSearch.Products) != 0 {
		t.Fatalf("expected no in-stock products for Pasta before stock exists, got %+v", prodSearch.Products)
	}

	// ...and includes product once another variant has stock (even while matched variant stays out of stock).
	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": pasta.ID, "variant_id": penneVar.ID, "quantity": 1,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create penne item: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, "/api/products?status=in_stock&q=spaghetti", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("search spaghetti status=in_stock (with penne in stock): %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodSearch)
	if len(prodSearch.Products) != 1 || prodSearch.Products[0].ID != pasta.ID {
		t.Fatalf("expected Pasta with in-stock Penne variant, got %+v", prodSearch.Products)
	}
	if !reflect.DeepEqual(prodSearch.Products[0].MatchedVariantNames, wantVariants) {
		t.Fatalf("expected matched_variant_names %v, got %v", wantVariants, prodSearch.Products[0].MatchedVariantNames)
	}

	// 3. Multi-word cross-field product + variant searches return only matching variant(s).
	rec = doReq(t, h, http.MethodGet, "/api/products?status=all&q=pasta+penne", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("search pasta penne: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodSearch)
	if len(prodSearch.Products) != 1 || prodSearch.Products[0].ID != pasta.ID {
		t.Fatalf("expected Pasta for pasta+penne, got %+v", prodSearch.Products)
	}
	if !reflect.DeepEqual(prodSearch.Products[0].MatchedVariantNames, []string{"Penne 16 oz Box"}) {
		t.Fatalf("expected [Penne 16 oz Box], got %v", prodSearch.Products[0].MatchedVariantNames)
	}

	rec = doReq(t, h, http.MethodGet, "/api/products?status=all&q=lime+water", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("search lime water: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &prodSearch)
	if len(prodSearch.Products) != 1 || prodSearch.Products[0].ID != water.ID {
		t.Fatalf("expected Sparkling Water for lime+water, got %+v", prodSearch.Products)
	}
	if !reflect.DeepEqual(prodSearch.Products[0].MatchedVariantNames, []string{"Lime 12-Pack"}) {
		t.Fatalf("expected [Lime 12-Pack], got %v", prodSearch.Products[0].MatchedVariantNames)
	}

	// 4. Empty query, product-only queries, and barcode queries omit matched_variant_names.
	for _, path := range []string{
		"/api/products?status=all",
		"/api/products?status=all&q=pasta",
		"/api/products?status=all&q=water",
		"/api/products?status=all&q=sparkling+water",
		"/api/products?status=all&q=012345678905",
	} {
		rec = doReq(t, h, http.MethodGet, path, nil, tok)
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: %d %s", path, rec.Code, rec.Body.String())
		}
		if strings.Contains(rec.Body.String(), "matched_variant_names") {
			t.Fatalf("expected %s to omit matched_variant_names, got %s", path, rec.Body.String())
		}
	}

	// Keep unused variable check happy while verifying barcode matched Pasta.
	_ = spaghettiVar
	rec = doReq(t, h, http.MethodGet, "/api/products?status=all&q=012345678905", nil, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &prodSearch)
	if len(prodSearch.Products) != 1 || prodSearch.Products[0].ID != pasta.ID {
		t.Fatalf("expected Pasta for barcode query, got %+v", prodSearch.Products)
	}

	// 5. GET /api/resolve remains product-name-only.
	rec = doReq(t, h, http.MethodGet, "/api/resolve?q=spaghetti", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("resolve spaghetti: %d %s", rec.Code, rec.Body.String())
	}
	var resolveResp ResolveResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &resolveResp)
	if len(resolveResp.Candidates) != 0 {
		t.Fatalf("expected /api/resolve to stay product-name-only, got %+v", resolveResp.Candidates)
	}
}

func TestExactCustomBarcodeSearch(t *testing.T) {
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
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	tok := loginResp.Token

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry"}, tok)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Kitchen"}, tok)
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)

	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Coffee Beans", "category_id": catResp.Category.ID,
		"default_location_id": locResp.Location.ID, "label_print_mode": "none",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product: %d %s", rec.Code, rec.Body.String())
	}
	var prodResp struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	coffee := prodResp.Product

	rec = doReq(t, h, http.MethodPost, "/api/products/"+itoa(coffee.ID)+"/variants", map[string]any{
		"name": "Whole Bean 1 lb",
		"barcodes": []map[string]any{
			{"barcode": "SKU-ABC-123", "default_quantity": 1},
			{"barcode": "123456", "default_quantity": 1},
		},
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create variant: %d %s", rec.Code, rec.Body.String())
	}

	// Exact custom alphanumeric and short numeric barcodes match without child-match metadata.
	for _, code := range []string{"SKU-ABC-123", "123456"} {
		rec = doReq(t, h, http.MethodGet, "/api/products?status=all&q="+code, nil, tok)
		if rec.Code != http.StatusOK {
			t.Fatalf("search %q: %d %s", code, rec.Code, rec.Body.String())
		}
		body := rec.Body.String()
		if strings.Contains(body, "matched_variant_names") || strings.Contains(body, "matched_item_names") {
			t.Fatalf("expected barcode query %q to omit matched_*_names, got %s", code, body)
		}
		var resp struct{ Products []Product }
		_ = json.Unmarshal(rec.Body.Bytes(), &resp)
		if len(resp.Products) != 1 || resp.Products[0].ID != coffee.ID {
			t.Fatalf("expected Coffee Beans for barcode %q, got %+v", code, resp.Products)
		}
	}

	// Unmatched non-8-14-digit queries still fall through to fuzzy search.
	rec = doReq(t, h, http.MethodGet, "/api/products?status=all&q=cofee", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("fuzzy search: %d %s", rec.Code, rec.Body.String())
	}
	var fuzzyResp struct{ Products []Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &fuzzyResp)
	if len(fuzzyResp.Products) != 1 || fuzzyResp.Products[0].ID != coffee.ID {
		t.Fatalf("expected Coffee Beans for fuzzy query, got %+v", fuzzyResp.Products)
	}
}
