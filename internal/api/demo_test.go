package api

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"

	"itemized/internal/db"
	"itemized/internal/demo"
	"itemized/internal/printer"
	"itemized/internal/upc"
)

func clearDemoLLMEnv(t *testing.T) {
	t.Helper()
	for _, key := range []string{"LLM_PROVIDER", "LLM_MODEL", "LLM_RECEIPT_MODEL", "LLM_BASE_URL", "LLM_API_KEY"} {
		t.Setenv(key, "")
	}
}

func configureDemoEnvLLM(t *testing.T) {
	t.Helper()
	t.Setenv("LLM_PROVIDER", "openai")
	t.Setenv("LLM_MODEL", "gpt-4o-mini")
	t.Setenv("LLM_RECEIPT_MODEL", "gpt-4o")
	t.Setenv("LLM_BASE_URL", "https://internal-llm.local/v1")
	t.Setenv("LLM_API_KEY", "demo-secret-key")
}

// newDemoEnvLLMServer builds a demo-mode server with env-configured LLM and a
// mock provider that answers classification, reclassification, and receipt calls.
func newDemoEnvLLMServer(t *testing.T) (*Server, http.Handler) {
	t.Helper()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	mgr, err := demo.NewManagerWithClock(conn, time.Hour, func() time.Time {
		return time.Date(2026, 11, 25, 17, 15, 0, 0, time.UTC)
	})
	if err != nil {
		t.Fatalf("new demo manager: %v", err)
	}

	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>itemized-spa</body></html>")},
	}
	srv := NewServer(conn, spaFS)
	srv.EnableDemoMode(mgr)

	// SQLite LLM rows must be ignored in favor of the environment.
	for key, value := range map[string]string{
		"llm_provider":      "anthropic",
		"llm_model":         "claude-from-db",
		"llm_receipt_model": "claude-receipt-from-db",
		"llm_base_url":      "http://db-llm.local/v1",
		"llm_api_key":       "db-secret-key",
	} {
		if err := srv.setSetting(context.Background(), key, value); err != nil {
			t.Fatalf("seed setting %s: %v", key, err)
		}
	}

	upcStub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":0}`))
	}))
	t.Cleanup(upcStub.Close)
	srv.UPC = &upc.Client{BaseURL: upcStub.URL, HTTPClient: upcStub.Client()}

	srv.LLM.HTTPClient = &http.Client{
		Transport: apiRoundTripFunc(func(r *http.Request) (*http.Response, error) {
			b, _ := io.ReadAll(r.Body)
			body := string(b)
			var content string
			switch {
			case strings.Contains(body, "grocery receipt parser"):
				content = `{"matched_store_id":null,"store_name":"","receipt_date":null,"lines":[]}`
			case strings.Contains(body, "standardizing product names"):
				content = `{"items":[]}`
			default:
				content = `{"matched_product_id":null,"product_name":"Milk, Whole","product_value":1,"product_unit_type":"volume","product_unit":"gal","category_id":null}`
			}
			payload := fmt.Sprintf(`{"choices":[{"message":{"content":%q}}]}`, content)
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(payload)),
			}, nil
		}),
	}

	return srv, srv.Handler()
}

func TestDemoModeEnvConfiguredLLM(t *testing.T) {
	configureDemoEnvLLM(t)
	srv, h := newDemoEnvLLMServer(t)

	// 1. Auth status reflects env config, not hardcoded false.
	rec := doReq(t, h, http.MethodGet, "/api/auth/status", nil, "")
	var status struct {
		LLMEnabled         bool `json:"llm_enabled"`
		ReceiptScanEnabled bool `json:"receipt_scan_enabled"`
	}
	if err := json.NewDecoder(rec.Body).Decode(&status); err != nil {
		t.Fatalf("decode status: %v", err)
	}
	if !status.LLMEnabled || !status.ReceiptScanEnabled {
		t.Fatalf("expected env LLM enabled in demo mode, got %+v", status)
	}

	// 2. Settings expose env values, redact base URL and API key.
	rec = doReq(t, h, http.MethodGet, "/api/settings", nil, "")
	var settings map[string]any
	if err := json.NewDecoder(rec.Body).Decode(&settings); err != nil {
		t.Fatalf("decode settings: %v", err)
	}
	if settings["llm_provider"] != "openai" || settings["llm_model"] != "gpt-4o-mini" || settings["llm_receipt_model"] != "gpt-4o" {
		t.Fatalf("expected env LLM config in settings, got %+v", settings)
	}
	if settings["llm_base_url"] != "" {
		t.Fatalf("expected llm_base_url redacted in demo mode, got %q", settings["llm_base_url"])
	}
	if settings["llm_has_api_key"] != true {
		t.Fatalf("expected llm_has_api_key true, got %v", settings["llm_has_api_key"])
	}
	if _, ok := settings["llm_api_key"]; ok {
		t.Fatalf("expected no llm_api_key field, got %+v", settings)
	}

	// 3. PATCH cannot override env values; SQLite rows stay untouched.
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{
		"llm_provider":      "gemini",
		"llm_model":         "attacker-model",
		"llm_receipt_model": "attacker-receipt",
		"llm_base_url":      "http://attacker.example/v1",
		"llm_api_key":       "attacker-key",
	}, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH settings expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var after map[string]any
	_ = json.NewDecoder(rec.Body).Decode(&after)
	if after["llm_provider"] != "openai" || after["llm_model"] != "gpt-4o-mini" || after["llm_base_url"] != "" {
		t.Fatalf("expected env LLM config immutable, got %+v", after)
	}
	var dbProvider string
	if err := srv.DB.QueryRow(`SELECT value FROM settings WHERE key = 'llm_provider'`).Scan(&dbProvider); err != nil {
		t.Fatalf("load db llm_provider: %v", err)
	}
	if dbProvider != "anthropic" {
		t.Fatalf("expected SQLite llm_provider untouched, got %q", dbProvider)
	}

	// 4. Classification uses the env-configured provider.
	rec = doReq(t, h, http.MethodPost, "/api/upc/classify", map[string]string{"title": "Horizon Whole Milk", "quantity": "1 gal"}, "")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"enabled":true`) || !strings.Contains(rec.Body.String(), "Milk, Whole") {
		t.Fatalf("POST /api/upc/classify expected env classification, got %d: %s", rec.Code, rec.Body.String())
	}

	// 5. Bulk reclassification works.
	var products struct {
		Products []Product `json:"products"`
	}
	rec = doReq(t, h, http.MethodGet, "/api/products?status=all", nil, "")
	_ = json.NewDecoder(rec.Body).Decode(&products)
	if len(products.Products) == 0 {
		t.Fatalf("expected seeded products")
	}
	rec = doReq(t, h, http.MethodPost, "/api/products/reclassify/suggest", map[string]any{
		"product_ids": []int64{products.Products[0].ID},
	}, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/products/reclassify/suggest expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	// 6. Receipt matching and apply work when env-configured.
	cart := addReceiptCartItem(t, h, "", products.Products[0].ID, 1, false)
	rec = doReceiptUpload(t, h, "", []receiptTestFile{{name: "r.jpg", data: receiptJPEG}})
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"lines":[]`) {
		t.Fatalf("POST match-receipt expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart/apply-receipt", map[string]any{
		"updates": []map[string]any{{"cart_item_id": cart, "item_price_cents": 399}},
	}, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("POST apply-receipt expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestDemoModeEnvLLMUnconfiguredReceiptReturns403(t *testing.T) {
	clearDemoLLMEnv(t)
	_, h := newDemoEnvLLMServer(t)
	rec := doReceiptUpload(t, h, "", []receiptTestFile{{name: "r.jpg", data: receiptJPEG}})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for unconfigured receipt in demo mode, got %d: %s", rec.Code, rec.Body.String())
	}
	// Classification reports enabled:false without calling upstream.
	rec = doReq(t, h, http.MethodPost, "/api/upc/classify", map[string]string{"title": "Milk"}, "")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"enabled":false`) {
		t.Fatalf("expected enabled:false for unconfigured classify, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestDemoModeLLMSanitizedErrors(t *testing.T) {
	configureDemoEnvLLM(t)
	srv, h := newDemoEnvLLMServer(t)
	srv.LLM.HTTPClient = &http.Client{
		Transport: apiRoundTripFunc(func(r *http.Request) (*http.Response, error) {
			return &http.Response{
				StatusCode: http.StatusInternalServerError,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader("upstream failure at internal-llm.local using demo-secret-key")),
			}, nil
		}),
	}

	rec := doReq(t, h, http.MethodPost, "/api/upc/classify", map[string]string{"title": "Horizon Whole Milk"}, "")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "classification unavailable") {
		t.Fatalf("expected sanitized classification warning, got %d: %s", rec.Code, rec.Body.String())
	}
	if strings.Contains(rec.Body.String(), "demo-secret-key") || strings.Contains(rec.Body.String(), "internal-llm.local") {
		t.Fatalf("classification response leaked upstream details: %s", rec.Body.String())
	}

	products := struct {
		Products []Product `json:"products"`
	}{}
	rec = doReq(t, h, http.MethodGet, "/api/products?status=all", nil, "")
	_ = json.NewDecoder(rec.Body).Decode(&products)
	addReceiptCartItem(t, h, "", products.Products[0].ID, 1, false)
	rec = doReceiptUpload(t, h, "", []receiptTestFile{{name: "r.jpg", data: receiptJPEG}})
	if rec.Code != http.StatusBadGateway || !strings.Contains(rec.Body.String(), "receipt matching failed") {
		t.Fatalf("expected sanitized receipt error, got %d: %s", rec.Code, rec.Body.String())
	}
	if strings.Contains(rec.Body.String(), "demo-secret-key") || strings.Contains(rec.Body.String(), "internal-llm.local") {
		t.Fatalf("receipt response leaked upstream details: %s", rec.Body.String())
	}
}

func TestDemoModeReclassifyBatchCap(t *testing.T) {
	configureDemoEnvLLM(t)
	_, h := newDemoEnvLLMServer(t)

	// A single request may not fan out into more than one provider batch.
	rec := doReq(t, h, http.MethodPost, "/api/products/reclassify/suggest", map[string]any{
		"product_ids": []int64{1, 2, 3, 4, 5, 6},
	}, "")
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("oversized demo batch expected 422, got %d: %s", rec.Code, rec.Body.String())
	}

	// Rejected batches do not consume the shared LLM allowance.
	rec = doReq(t, h, http.MethodPost, "/api/products/reclassify/suggest", map[string]any{
		"product_ids": []int64{1},
	}, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("valid demo batch expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestDemoModeLLMRateLimitIndependentOfUPCLimiter(t *testing.T) {
	configureDemoEnvLLM(t)
	_, h := newDemoEnvLLMServer(t)

	for i := 1; i <= 5; i++ {
		rec := doReq(t, h, http.MethodPost, "/api/upc/classify", map[string]string{"title": "Horizon Whole Milk"}, "")
		if rec.Code != http.StatusOK {
			t.Fatalf("classify #%d expected 200, got %d: %s", i, rec.Code, rec.Body.String())
		}
	}
	rec := doReq(t, h, http.MethodPost, "/api/upc/classify", map[string]string{"title": "Horizon Whole Milk"}, "")
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("6th classify expected 429, got %d: %s", rec.Code, rec.Body.String())
	}
	// Limit is shared across LLM endpoints.
	rec = doReq(t, h, http.MethodPost, "/api/products/reclassify/suggest", map[string]any{"product_ids": []int64{1}}, "")
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("reclassify expected shared 429, got %d: %s", rec.Code, rec.Body.String())
	}
	// UPC lookup limiter is independent: its allowance is untouched.
	for i := 1; i <= 5; i++ {
		rec = doReq(t, h, http.MethodPost, "/api/upc/lookup", map[string]string{"barcode": "004190007561"}, "")
		if rec.Code != http.StatusOK {
			t.Fatalf("UPC lookup #%d expected 200, got %d: %s", i, rec.Code, rec.Body.String())
		}
	}
	rec = doReq(t, h, http.MethodPost, "/api/upc/lookup", map[string]string{"barcode": "004190007561"}, "")
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("6th UPC lookup expected 429, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestDemoModeAuthBypassSandboxingAndReset(t *testing.T) {
	clearDemoLLMEnv(t)
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	var clockMu sync.Mutex
	cur := time.Date(2026, 11, 25, 17, 15, 0, 0, time.UTC)
	nowFn := func() time.Time {
		clockMu.Lock()
		defer clockMu.Unlock()
		return cur
	}

	mgr, err := demo.NewManagerWithClock(conn, time.Hour, nowFn)
	if err != nil {
		t.Fatalf("new demo manager: %v", err)
	}

	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>itemized-spa</body></html>")},
	}
	srv := NewServer(conn, spaFS)
	srv.EnableDemoMode(mgr)
	drv := &fakeDriver{}
	srv.Printer.RegisterDriver(printer.DriverIPPZPL, drv)

	// Stub UPC external HTTP calls to a fast local test server so tests are offline & deterministic.
	upcStub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":0}`))
	}))
	defer upcStub.Close()
	srv.UPC = &upc.Client{
		BaseURL:    upcStub.URL,
		HTTPClient: upcStub.Client(),
	}

	h := srv.Handler()

	// 1. /api/auth/status reports demo mode, reset time, and demo admin user with no cookie.
	rec := doReq(t, h, http.MethodGet, "/api/auth/status", nil, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/auth/status expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var statusResp struct {
		Initialized        bool    `json:"initialized"`
		DemoMode           bool    `json:"demo_mode"`
		DemoResetAt        string  `json:"demo_reset_at"`
		OIDCEnabled        bool    `json:"oidc_enabled"`
		OIDCForce          bool    `json:"oidc_force"`
		LLMEnabled         bool    `json:"llm_enabled"`
		ReceiptScanEnabled bool    `json:"receipt_scan_enabled"`
		PrintersEnabled    bool    `json:"printers_enabled"`
		PairingEnabled     bool    `json:"pairing_enabled"`
		HAAppSlug          *string `json:"ha_app_slug"`
		User               *struct {
			ID    int64  `json:"id"`
			Email string `json:"email"`
			Role  string `json:"role"`
		} `json:"user"`
	}
	if err := json.NewDecoder(rec.Body).Decode(&statusResp); err != nil {
		t.Fatalf("decode status: %v", err)
	}
	if !statusResp.DemoMode || !statusResp.Initialized || statusResp.OIDCEnabled || statusResp.OIDCForce || statusResp.LLMEnabled || statusResp.ReceiptScanEnabled || !statusResp.PrintersEnabled || statusResp.PairingEnabled || statusResp.HAAppSlug != nil {
		t.Fatalf("unexpected demo status flags: %+v", statusResp)
	}
	if statusResp.DemoResetAt != "2026-11-25T18:00:00Z" {
		t.Fatalf("demo_reset_at = %q, want 2026-11-25T18:00:00Z", statusResp.DemoResetAt)
	}
	if statusResp.User == nil || statusResp.User.Email != demo.DemoAdminEmail || statusResp.User.Role != "admin" {
		t.Fatalf("unexpected demo user: %+v", statusResp.User)
	}
	demoAdminID := statusResp.User.ID

	// 2. Unauthenticated protected API calls succeed as demo admin.
	rec = doReq(t, h, http.MethodGet, "/api/products?status=all", nil, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/products expected 200, got %d", rec.Code)
	}
	var prodResp struct {
		Products []Product `json:"products"`
	}
	if err := json.NewDecoder(rec.Body).Decode(&prodResp); err != nil || len(prodResp.Products) < 5 {
		t.Fatalf("expected seeded products, got %d (err=%v)", len(prodResp.Products), err)
	}
	firstProductID := prodResp.Products[0].ID

	// 3. Unauthenticated QR link serves the SPA directly for the QR Quick Action screen (no /login redirect).
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/go/p/%d", firstProductID), nil, "")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "itemized-spa") {
		t.Fatalf("GET /go/p/%d expected 200 SPA HTML, got %d -> %q", firstProductID, rec.Code, rec.Body.String())
	}

	// 4. Auth mutation endpoints are rejected with 403.
	for _, tc := range []struct {
		method string
		path   string
		body   any
	}{
		{http.MethodPost, "/api/auth/setup", map[string]string{"email": "x@y.com", "password": "password123"}},
		{http.MethodPost, "/api/auth/login", map[string]string{"email": "x@y.com", "password": "password123"}},
		{http.MethodPost, "/api/auth/logout", nil},
		{http.MethodGet, "/api/auth/oidc/login", nil},
		{http.MethodGet, "/api/auth/oidc/callback?code=abc&state=xyz", nil},
		{http.MethodPatch, "/api/auth/account", map[string]string{"email": "other@example.com"}},
	} {
		rec = doReq(t, h, tc.method, tc.path, tc.body, "")
		if rec.Code != http.StatusForbidden {
			t.Fatalf("%s %s expected 403 in demo mode, got %d: %s", tc.method, tc.path, rec.Code, rec.Body.String())
		}
	}

	// 5. Demo admin account is protected from role change, password reset, and deletion.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/users/%d", demoAdminID), map[string]string{"role": "member"}, "")
	if rec.Code != http.StatusForbidden {
		t.Fatalf("PATCH demo admin expected 403, got %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/users/%d/reset-password", demoAdminID), map[string]string{"password": "newpassword123"}, "")
	if rec.Code != http.StatusForbidden {
		t.Fatalf("reset-password demo admin expected 403, got %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodDelete, fmt.Sprintf("/api/users/%d", demoAdminID), nil, "")
	if rec.Code != http.StatusForbidden {
		t.Fatalf("DELETE demo admin expected 403, got %d", rec.Code)
	}

	// 6. Printer sandboxing: test print returns 403 and print-label returns warning, zero driver calls.
	rec = doReq(t, h, http.MethodGet, "/api/printers", nil, "")
	var printersResp struct {
		Printers []PrinterRecord `json:"printers"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&printersResp)
	if len(printersResp.Printers) == 0 {
		t.Fatalf("expected seeded sample printer")
	}
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/printers/%d/test", printersResp.Printers[0].ID), nil, "")
	if rec.Code != http.StatusForbidden {
		t.Fatalf("POST /api/printers/{id}/test expected 403 in demo mode, got %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/printers/%d/detect-media", printersResp.Printers[0].ID), nil, "")
	if rec.Code != http.StatusForbidden {
		t.Fatalf("POST /api/printers/{id}/detect-media expected 403 in demo mode, got %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/print-label", firstProductID), nil, "")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "disabled in demo mode") {
		t.Fatalf("print-label expected 200 with demo notice, got %d: %s", rec.Code, rec.Body.String())
	}
	if len(drv.jobs) != 0 {
		t.Fatalf("expected 0 printer driver jobs in demo mode, got %d", len(drv.jobs))
	}

	// Deleting the sample printer flips printers_enabled to false until reset.
	rec = doReq(t, h, http.MethodDelete, fmt.Sprintf("/api/printers/%d", printersResp.Printers[0].ID), nil, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("DELETE sample printer expected 200 in demo mode, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, "/api/auth/status", nil, "")
	if !strings.Contains(rec.Body.String(), `"printers_enabled":false`) {
		t.Fatalf("expected printers_enabled:false after deleting sample printer, got %s", rec.Body.String())
	}

	// Label templates remain editable in demo mode.
	rec = doReq(t, h, http.MethodPut, "/api/label-templates/item", map[string]string{
		"content": `{"version":1,"padding_mm":2,"qr":{"enabled":true,"position":"middle_left","size":"md"},"fields":[{"field":"product_name","enabled":true,"position":"top_right","align":"left","size":"lg","bold":true,"max_lines":2}]}`,
	}, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT /api/label-templates/item expected 200 in demo mode, got %d: %s", rec.Code, rec.Body.String())
	}

	// 7. OIDC and LLM settings are locked/ignored in demo mode.
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{
		"due_date_average_count": 5,
		"oidc_issuer":            "http://169.254.169.254/latest",
		"oidc_client_id":         "evil",
		"oidc_force":             "true",
		"llm_provider":           "openai-compatible",
		"llm_model":              "llama3",
		"llm_receipt_model":      "gpt-4o",
		"llm_base_url":           "http://169.254.169.254/v1",
		"llm_api_key":            "secret",
	}, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH /api/settings expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var settingsResp map[string]any
	_ = json.NewDecoder(rec.Body).Decode(&settingsResp)
	if settingsResp["oidc_issuer"] != "" || settingsResp["llm_provider"] != "" || settingsResp["llm_base_url"] != "" || settingsResp["llm_receipt_model"] != "" {
		t.Fatalf("expected OIDC/LLM settings to remain empty in demo mode, got %+v", settingsResp)
	}
	rec = doReq(t, h, http.MethodPost, "/api/upc/classify", map[string]string{"title": "Milk"}, "")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"enabled":false`) {
		t.Fatalf("POST /api/upc/classify expected enabled:false in demo mode, got %d: %s", rec.Code, rec.Body.String())
	}

	// 8. UPC lookup rate limited to 5 per minute in demo mode.
	for i := 1; i <= 5; i++ {
		rec = doReq(t, h, http.MethodPost, "/api/upc/lookup", map[string]string{"barcode": "004190007561"}, "")
		if rec.Code != http.StatusOK {
			t.Fatalf("UPC lookup #%d expected 200, got %d: %s", i, rec.Code, rec.Body.String())
		}
	}
	rec = doReq(t, h, http.MethodPost, "/api/upc/lookup", map[string]string{"barcode": "004190007561"}, "")
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("6th UPC lookup expected 429, got %d: %s", rec.Code, rec.Body.String())
	}

	// 9. Lazy reset middleware wipes mutations after interval boundary.
	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]string{"name": "Ephemeral Demo Category"}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("create category expected 201, got %d", rec.Code)
	}

	clockMu.Lock()
	cur = time.Date(2026, 11, 25, 18, 0, 1, 0, time.UTC)
	clockMu.Unlock()

	rec = doReq(t, h, http.MethodGet, "/api/categories", nil, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/categories after reset expected 200, got %d", rec.Code)
	}
	if strings.Contains(rec.Body.String(), "Ephemeral Demo Category") {
		t.Fatalf("expected Ephemeral Demo Category to be wiped on lazy reset")
	}

	rec = doReq(t, h, http.MethodGet, "/api/auth/status", nil, "")
	if !strings.Contains(rec.Body.String(), `"demo_reset_at":"2026-11-25T19:00:00Z"`) {
		t.Fatalf("expected demo_reset_at advanced to 19:00:00Z, got %s", rec.Body.String())
	}
}

func TestDemoModeLeftoversNamedItemsSearchAndDetail(t *testing.T) {
	clearDemoLLMEnv(t)
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	mgr, err := demo.NewManagerWithClock(conn, time.Hour, func() time.Time {
		return time.Date(2026, 11, 25, 17, 15, 0, 0, time.UTC)
	})
	if err != nil {
		t.Fatalf("new demo manager: %v", err)
	}
	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>itemized-spa</body></html>")},
	}
	srv := NewServer(conn, spaFS)
	srv.EnableDemoMode(mgr)
	h := srv.Handler()

	// Active item-name search returns the Leftovers product with its name unchanged.
	rec := doReq(t, h, http.MethodGet, "/api/products?q=Tortilla+Soup&status=all", nil, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/products?q=Tortilla+Soup expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var searchResp struct {
		Products []Product `json:"products"`
	}
	if err := json.NewDecoder(rec.Body).Decode(&searchResp); err != nil {
		t.Fatalf("decode Leftovers search: %v", err)
	}
	var leftovers *Product
	for i := range searchResp.Products {
		if searchResp.Products[i].Name == "Leftovers" {
			leftovers = &searchResp.Products[i]
		}
	}
	if leftovers == nil {
		t.Fatalf("expected Tortilla Soup search to return Leftovers, got %+v", searchResp.Products)
	}
	if !leftovers.UseItemNames {
		t.Fatalf("expected Leftovers use_item_names true, got %+v", leftovers)
	}

	// Consumed item names are not searched.
	rec = doReq(t, h, http.MethodGet, "/api/products?q=Lasagna&status=all", nil, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/products?q=Lasagna expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var consumedSearch struct {
		Products []Product `json:"products"`
	}
	if err := json.NewDecoder(rec.Body).Decode(&consumedSearch); err != nil {
		t.Fatalf("decode Lasagna search: %v", err)
	}
	for _, p := range consumedSearch.Products {
		if p.Name == "Leftovers" {
			t.Fatalf("expected consumed Lasagna search not to match Leftovers, got %+v", p)
		}
	}

	// Product detail exposes active named items and consumed history.
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", leftovers.ID), nil, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/products/%d expected 200, got %d: %s", leftovers.ID, rec.Code, rec.Body.String())
	}
	var detail struct {
		Items          []Item `json:"items"`
		RecentConsumed []Item `json:"recent_consumed"`
	}
	if err := json.NewDecoder(rec.Body).Decode(&detail); err != nil {
		t.Fatalf("decode Leftovers detail: %v", err)
	}
	activeNames := map[string]bool{}
	for _, it := range detail.Items {
		if it.Name != nil {
			activeNames[*it.Name] = true
		}
	}
	if !activeNames["Chicken Tortilla Soup"] || !activeNames["Beef Chili"] {
		t.Fatalf("expected active named Leftovers items, got %+v", detail.Items)
	}
	consumedNames := map[string]bool{}
	for _, it := range detail.RecentConsumed {
		if it.Name != nil {
			consumedNames[*it.Name] = true
		}
	}
	if !consumedNames["Roasted Vegetable Lasagna"] {
		t.Fatalf("expected recent_consumed to include Roasted Vegetable Lasagna, got %+v", detail.RecentConsumed)
	}

	// Items endpoint exposes the product name alongside the custom item name.
	rec = doReq(t, h, http.MethodGet, "/api/items", nil, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/items expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var itemsResp struct {
		Items []Item `json:"items"`
	}
	if err := json.NewDecoder(rec.Body).Decode(&itemsResp); err != nil {
		t.Fatalf("decode items: %v", err)
	}
	foundNamed := false
	for _, it := range itemsResp.Items {
		if it.ProductName == "Leftovers" && it.Name != nil && *it.Name != "" {
			foundNamed = true
			break
		}
	}
	if !foundNamed {
		t.Fatalf("expected GET /api/items to expose a named Leftovers item, got %+v", itemsResp.Items)
	}
}
