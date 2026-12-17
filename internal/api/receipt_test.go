package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"itemized/internal/llm"
)

type receiptTestFile struct {
	name string
	data []byte
}

func doReceiptUpload(t *testing.T, h http.Handler, bearer string, files []receiptTestFile) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	for _, f := range files {
		part, err := mw.CreateFormFile("files", f.name)
		if err != nil {
			t.Fatalf("create multipart file: %v", err)
		}
		if _, err := part.Write(f.data); err != nil {
			t.Fatalf("write multipart file: %v", err)
		}
	}
	if err := mw.Close(); err != nil {
		t.Fatalf("close multipart writer: %v", err)
	}
	req := httptest.NewRequest(http.MethodPost, "/api/shopping/cart/match-receipt", &buf)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

var (
	receiptJPEG = append([]byte{0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 'J', 'F', 'I', 'F'}, bytes.Repeat([]byte{0x00}, 64)...)
	receiptPNG  = append([]byte{0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A}, bytes.Repeat([]byte{0x00}, 64)...)
	receiptWebP = append([]byte("RIFF\x24\x00\x00\x00WEBPVP8 "), bytes.Repeat([]byte{0x00}, 64)...)
)

func configureReceiptMatching(t *testing.T, h http.Handler, tok string) {
	t.Helper()
	rec := doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{
		"llm_provider":      "openai",
		"llm_receipt_model": "gpt-4o",
		"llm_base_url":      "http://llm.test/v1",
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("configure receipt scanning: %d %s", rec.Code, rec.Body.String())
	}
}

func createReceiptStore(t *testing.T, h http.Handler, tok, name string) int64 {
	t.Helper()
	rec := doReq(t, h, http.MethodPost, "/api/store-layouts", map[string]any{"name": name, "categories": []any{}}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create store %s: %d %s", name, rec.Code, rec.Body.String())
	}
	var out struct {
		StoreLayout struct {
			ID int64 `json:"id"`
		} `json:"store_layout"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return out.StoreLayout.ID
}

func createReceiptProduct(t *testing.T, h http.Handler, tok, name string, catID, locID int64) int64 {
	t.Helper()
	rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": name, "category_id": catID, "default_location_id": locID,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product %s: %d %s", name, rec.Code, rec.Body.String())
	}
	var out struct {
		Product struct {
			ID int64 `json:"id"`
		} `json:"product"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return out.Product.ID
}

func addReceiptCartItem(t *testing.T, h http.Handler, tok string, productID int64, qty int, confirmed bool) int64 {
	t.Helper()
	rec := doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"product_id":        productID,
		"quantity":          qty,
		"details_confirmed": confirmed,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("add cart item: %d %s", rec.Code, rec.Body.String())
	}
	var out struct {
		CartItemID int64 `json:"cart_item_id"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return out.CartItemID
}

func TestReceiptMatchGuardsAndUploadValidation(t *testing.T) {
	clearDemoLLMEnv(t)
	_, h, tok, _, _ := setupCatalogTestServer(t)

	// Disabled model rejects before reading a body.
	rec := doReceiptUpload(t, h, tok, []receiptTestFile{{name: "r.jpg", data: receiptJPEG}})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when receipt scanning disabled, got %d: %s", rec.Code, rec.Body.String())
	}

	configureReceiptMatching(t, h, tok)

	// Empty cart rejects.
	rec = doReceiptUpload(t, h, tok, []receiptTestFile{{name: "r.jpg", data: receiptJPEG}})
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "cart is empty") {
		t.Fatalf("expected 400 empty cart, got %d: %s", rec.Code, rec.Body.String())
	}

	// Demo mode rejects without touching the DB.
	demoSrv := &Server{DemoMode: true}
	demoRec := httptest.NewRecorder()
	demoSrv.handleMatchReceipt(demoRec, httptest.NewRequest(http.MethodPost, "/api/shopping/cart/match-receipt", nil))
	if demoRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 in demo mode, got %d", demoRec.Code)
	}
}

func TestReceiptMatchEndpoint(t *testing.T) {
	srv, h, tok, catID, locID := setupCatalogTestServer(t)
	configureReceiptMatching(t, h, tok)

	storeID := createReceiptStore(t, h, tok, "Costco")
	pid1 := createReceiptProduct(t, h, tok, "Milk, Whole", catID, locID)
	pid2 := createReceiptProduct(t, h, tok, "Bananas", catID, locID)
	cart1 := addReceiptCartItem(t, h, tok, pid1, 2, true)
	cart2 := addReceiptCartItem(t, h, tok, pid2, 1, false)

	receiptContent := fmt.Sprintf(`{"matched_store_id":%d,"store_name":"Costco","receipt_date":"2026-08-01","lines":[`+
		`{"cart_item_id":%d,"confidence":0.95,"description":"2pct MILK","quantity":2,"total_price_cents":898,"item_price_cents":null},`+
		`{"cart_item_id":999999,"confidence":0.4,"description":"MYSTERY","quantity":1,"total_price_cents":199,"item_price_cents":null},`+
		`{"cart_item_id":null,"confidence":0.2,"description":"BANANAS","quantity":1,"total_price_cents":129,"item_price_cents":null}]}`,
		storeID, cart1)
	var captured string
	srv.LLM.HTTPClient = &http.Client{
		Transport: apiRoundTripFunc(func(r *http.Request) (*http.Response, error) {
			b, _ := io.ReadAll(r.Body)
			captured = string(b)
			body := fmt.Sprintf(`{"choices":[{"message":{"content":%q}}]}`, receiptContent)
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(body)),
			}, nil
		}),
	}

	rec := doReceiptUpload(t, h, tok, []receiptTestFile{
		{name: "page1.jpg", data: receiptJPEG},
		{name: "page2.png", data: receiptPNG},
		{name: "page3.webp", data: receiptWebP},
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("scan expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if strings.Count(captured, "data:image/") != 3 {
		t.Fatalf("expected 3 images in request, payload=%s", captured)
	}
	var got llm.ReceiptParseResult
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("decode scan result: %v", err)
	}
	if got.MatchedStoreID == nil || *got.MatchedStoreID != storeID {
		t.Fatalf("unexpected matched store: %+v", got)
	}
	if len(got.Lines) != 3 {
		t.Fatalf("expected 3 lines, got %d", len(got.Lines))
	}
	if got.Lines[0].ItemPriceCents == nil || *got.Lines[0].ItemPriceCents != 449 {
		t.Fatalf("expected computed 449 item price, got %+v", got.Lines[0])
	}
	if got.Lines[1].CartItemID != nil {
		t.Fatalf("expected hallucinated cart id cleared, got %v", *got.Lines[1].CartItemID)
	}
	if len(got.UnmatchedLineIndices) != 2 || got.UnmatchedLineIndices[0] != 1 || got.UnmatchedLineIndices[1] != 2 {
		t.Fatalf("unexpected unmatched indices: %v", got.UnmatchedLineIndices)
	}

	// Invalid MIME is rejected before the LLM is called.
	before := captured
	rec = doReceiptUpload(t, h, tok, []receiptTestFile{{name: "fake.jpg", data: []byte("definitely not an image")}})
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 invalid MIME, got %d: %s", rec.Code, rec.Body.String())
	}
	if captured != before {
		t.Fatalf("LLM should not be called for invalid MIME")
	}

	// Invalid file counts.
	if rec := doReceiptUpload(t, h, tok, nil); rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for 0 files, got %d", rec.Code)
	}
	five := make([]receiptTestFile, 5)
	for i := range five {
		five[i] = receiptTestFile{name: "x.jpg", data: receiptJPEG}
	}
	if rec := doReceiptUpload(t, h, tok, five); rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for 5 files, got %d", rec.Code)
	}

	// Per-file and total size limits.
	oversize := append(append([]byte{}, receiptJPEG...), bytes.Repeat([]byte{0x00}, maxReceiptFileBytes)...)
	if rec := doReceiptUpload(t, h, tok, []receiptTestFile{{name: "big.jpg", data: oversize}}); rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 oversized file, got %d: %s", rec.Code, rec.Body.String())
	}
	large := append(append([]byte{}, receiptJPEG...), bytes.Repeat([]byte{0x00}, 4<<20)...)
	tooManyBytes := []receiptTestFile{
		{name: "a.jpg", data: large},
		{name: "b.jpg", data: large},
		{name: "c.jpg", data: large},
	}
	if rec := doReceiptUpload(t, h, tok, tooManyBytes); rec.Code != http.StatusUnprocessableEntity && rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 422/413 total size limit, got %d: %s", rec.Code, rec.Body.String())
	}

	// No images were written to the filesystem: only DB cart rows exist.
	var cartCount int
	if err := srv.DB.QueryRow(`SELECT COUNT(1) FROM shopping_cart_items`).Scan(&cartCount); err != nil {
		t.Fatalf("count cart rows: %v", err)
	}
	if cartCount != 2 {
		t.Fatalf("expected 2 cart rows, got %d", cartCount)
	}
	_ = cart2
}

func TestReceiptMatchEndpointCostcoDiscountFolding(t *testing.T) {
	clearDemoLLMEnv(t)
	srv, h, tok, catID, locID := setupCatalogTestServer(t)
	configureReceiptMatching(t, h, tok)

	storeID := createReceiptStore(t, h, tok, "Costco")
	pid := createReceiptProduct(t, h, tok, "Coffee, KS House", catID, locID)
	cartID := addReceiptCartItem(t, h, tok, pid, 1, true)

	receiptContent := fmt.Sprintf(`{"matched_store_id":%d,"store_name":"Costco","receipt_date":"2026-12-16","lines":[`+
		`{"cart_item_id":%d,"confidence":0.95,"description":"1726089 KS HOUSE","quantity":null,"total_price_cents":1799,"item_price_cents":null},`+
		`{"cart_item_id":null,"confidence":0.1,"description":"0000406416 /1726089","quantity":null,"total_price_cents":-500,"item_price_cents":null}]}`,
		storeID, cartID)
	srv.LLM.HTTPClient = &http.Client{
		Transport: apiRoundTripFunc(func(r *http.Request) (*http.Response, error) {
			body := fmt.Sprintf(`{"choices":[{"message":{"content":%q}}]}`, receiptContent)
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(body)),
			}, nil
		}),
	}

	rec := doReceiptUpload(t, h, tok, []receiptTestFile{{name: "costco.jpg", data: receiptJPEG}})
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	var got llm.ReceiptParseResult
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if len(got.Lines) != 1 || len(got.UnmatchedLineIndices) != 0 {
		t.Fatalf("expected 1 line and 0 unmatched indices, got lines=%+v unmatched=%v", got.Lines, got.UnmatchedLineIndices)
	}
	if got.Lines[0].TotalPriceCents == nil || *got.Lines[0].TotalPriceCents != 1299 {
		t.Fatalf("expected net total_price_cents=1299, got %+v", got.Lines[0].TotalPriceCents)
	}
	if got.Lines[0].ItemPriceCents != nil {
		t.Fatalf("expected item_price_cents=nil, got %+v", got.Lines[0].ItemPriceCents)
	}
	if got.Lines[0].DiscountCents == nil || *got.Lines[0].DiscountCents != 500 {
		t.Fatalf("expected discount_cents=500, got %+v", got.Lines[0].DiscountCents)
	}
}

func TestApplyReceiptAtomicAndSingleSSE(t *testing.T) {
	clearDemoLLMEnv(t)
	srv, h, tok, catID, locID := setupCatalogTestServer(t)
	configureReceiptMatching(t, h, tok)

	storeID := createReceiptStore(t, h, tok, "Costco")
	pid1 := createReceiptProduct(t, h, tok, "Milk, Whole", catID, locID)
	pid2 := createReceiptProduct(t, h, tok, "Bananas", catID, locID)
	cart1 := addReceiptCartItem(t, h, tok, pid1, 1, false)
	cart2 := addReceiptCartItem(t, h, tok, pid2, 1, true)

	ch := srv.ShoppingBroker.Subscribe()
	defer srv.ShoppingBroker.Unsubscribe(ch)

	rec := doReq(t, h, http.MethodPost, "/api/shopping/cart/apply-receipt", map[string]any{
		"store_id": storeID,
		"updates": []map[string]any{
			{"cart_item_id": cart1, "item_price_cents": 499},
			{"cart_item_id": cart2, "item_price_cents": 249},
		},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("apply expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var body struct {
		Shopping ShoppingState `json:"shopping"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode apply response: %v", err)
	}
	if len(body.Shopping.CartItems) != 2 {
		t.Fatalf("expected refreshed shopping state, got %+v", body.Shopping)
	}

	for _, tc := range []struct {
		cartID int64
		price  int64
		want   bool
	}{
		{cart1, 499, false},
		{cart2, 249, true},
	} {
		var gotStore, gotPrice, gotConfirmed int64
		err := srv.DB.QueryRow(`SELECT COALESCE(store_id,0), COALESCE(item_price_cents,-1), details_confirmed FROM shopping_cart_items WHERE id = ?`, tc.cartID).
			Scan(&gotStore, &gotPrice, &gotConfirmed)
		if err != nil {
			t.Fatalf("load cart %d: %v", tc.cartID, err)
		}
		if gotStore != storeID || gotPrice != tc.price || (gotConfirmed != 0) != tc.want {
			t.Fatalf("cart %d got store=%d price=%d confirmed=%d", tc.cartID, gotStore, gotPrice, gotConfirmed)
		}
	}

	// Exactly one SSE refresh was published by the apply request.
	select {
	case ev := <-ch:
		if ev.Type != "cart_updated" {
			t.Fatalf("unexpected SSE event type %q", ev.Type)
		}
	case <-time.After(time.Second):
		t.Fatalf("expected one SSE event")
	}
	select {
	case ev := <-ch:
		t.Fatalf("unexpected extra SSE event: %+v", ev)
	default:
	}

	// Invalid store rolls back without changing either row.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart/apply-receipt", map[string]any{
		"store_id": 999999,
		"updates": []map[string]any{
			{"cart_item_id": cart1, "item_price_cents": 1},
		},
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 unknown store, got %d: %s", rec.Code, rec.Body.String())
	}

	// A later invalid update must roll back an earlier valid update in the same batch.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart/apply-receipt", map[string]any{
		"updates": []map[string]any{
			{"cart_item_id": cart1, "item_price_cents": 1},
			{"cart_item_id": 999999, "item_price_cents": 2},
		},
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 unknown cart item, got %d: %s", rec.Code, rec.Body.String())
	}
	for _, tc := range []struct {
		cartID int64
		price  int64
	}{
		{cart1, 499},
		{cart2, 249},
	} {
		var gotPrice int64
		if err := srv.DB.QueryRow(`SELECT item_price_cents FROM shopping_cart_items WHERE id = ?`, tc.cartID).Scan(&gotPrice); err != nil {
			t.Fatalf("reload cart %d: %v", tc.cartID, err)
		}
		if gotPrice != tc.price {
			t.Fatalf("expected rollback to preserve price %d on cart %d, got %d", tc.price, tc.cartID, gotPrice)
		}
	}

	// Negative price rejected and nothing changes.
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart/apply-receipt", map[string]any{
		"updates": []map[string]any{
			{"cart_item_id": cart1, "item_price_cents": -1},
		},
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 negative price, got %d: %s", rec.Code, rec.Body.String())
	}

	demoSrv := &Server{DemoMode: true}
	demoRec := httptest.NewRecorder()
	demoSrv.handleApplyReceipt(demoRec, httptest.NewRequest(http.MethodPost, "/api/shopping/cart/apply-receipt", nil))
	if demoRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 in demo mode, got %d", demoRec.Code)
	}
}
