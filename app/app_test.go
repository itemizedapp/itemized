package app

import (
	"bytes"
	"context"
	"encoding/json"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"reflect"
	"testing"
	"testing/fstest"
	"time"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

type countingTransport struct {
	calls int
}

func (c *countingTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	c.calls++
	return &http.Response{
		StatusCode: http.StatusNotFound,
		Status:     "404 Not Found",
		Header:     make(http.Header),
		Body:       http.NoBody,
		Request:    r,
	}, nil
}

func testFS() fs.FS {
	return fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>spa</body></html>")},
	}
}

func doJSON(t *testing.T, h http.Handler, method, path string, body any, token string) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode: %v", err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func setupAdmin(t *testing.T, h http.Handler) string {
	t.Helper()
	if rec := doJSON(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email": "admin@home.local", "password": "password123",
	}, ""); rec.Code != http.StatusCreated {
		t.Fatalf("setup = %d: %s", rec.Code, rec.Body.String())
	}
	rec := doJSON(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("login = %d: %s", rec.Code, rec.Body.String())
	}
	var out struct{ Token string }
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return out.Token
}

func decode(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("decode: %v (%s)", err, rec.Body.String())
	}
	return out
}

func TestOpenCheckpointAndUserCount(t *testing.T) {
	path := filepath.Join(t.TempDir(), "app.db")
	conn, err := OpenDB(path)
	if err != nil {
		t.Fatalf("OpenDB: %v", err)
	}

	inst, err := New(Config{DB: conn, StaticFS: testFS()})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	tok := setupAdmin(t, inst.Handler())

	count, err := inst.UserCount(context.Background())
	if err != nil {
		t.Fatalf("UserCount: %v", err)
	}
	if count != 1 {
		t.Fatalf("UserCount = %d, want 1", count)
	}
	if rec := doJSON(t, inst.Handler(), http.MethodGet, "/api/auth/me", nil, tok); rec.Code != http.StatusOK {
		t.Fatalf("GET me = %d", rec.Code)
	}

	if err := CheckpointAndClose(conn); err != nil {
		t.Fatalf("CheckpointAndClose: %v", err)
	}

	// Reopen to prove the checkpoint left a usable database.
	reopened, err := OpenDB(path)
	if err != nil {
		t.Fatalf("reopen: %v", err)
	}
	if err := reopened.Close(); err != nil {
		t.Fatalf("close reopened: %v", err)
	}
}

func TestHandlerIsCached(t *testing.T) {
	conn, err := OpenDB(":memory:")
	if err != nil {
		t.Fatalf("OpenDB: %v", err)
	}
	defer conn.Close()
	inst, err := New(Config{DB: conn, StaticFS: testFS()})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	h1, h2 := inst.Handler(), inst.Handler()
	if reflect.ValueOf(h1).Pointer() != reflect.ValueOf(h2).Pointer() {
		t.Fatalf("Handler() rebuilt the handler per call")
	}
}

func TestEmbeddedIsolationAndPolicies(t *testing.T) {
	t.Setenv("BASE_URL", "https://env.example.com")
	t.Setenv("OIDC_ISSUER", "https://oidc.env.example.com")
	t.Setenv("LLM_API_KEY", "env-secret")
	t.Setenv("TRUST_PROXY", "true")

	conn, err := OpenDB(":memory:")
	if err != nil {
		t.Fatalf("OpenDB: %v", err)
	}
	defer conn.Close()

	var snaps []NotificationScheduleSnapshot
	inst, err := New(Config{
		DB:                 conn,
		StaticFS:           testFS(),
		BaseURL:            "https://managed.example.com",
		DisableEnvFallback: true,
		TrustProxy:         false,
		Timezone:           time.UTC,
		LLMOverride: &LLMConfig{
			Provider:     "openai",
			Model:        "gpt-4o-mini",
			ReceiptModel: "gpt-4o",
			APIKey:       "managed-key",
		},
		DisableNetworkPrinters: true,
		OnNotificationPrefsChanged: func(_ context.Context, snap NotificationScheduleSnapshot) {
			snaps = append(snaps, snap)
		},
	})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	h := inst.Handler()
	tok := setupAdmin(t, h)

	rec := doJSON(t, h, http.MethodGet, "/api/settings", nil, tok)
	settings := decode(t, rec)
	if settings["base_url"] != "https://managed.example.com" || settings["base_url_source"] != "managed" {
		t.Fatalf("base URL isolation failed: %v", settings)
	}
	if settings["llm_managed"] != true || settings["llm_provider"] != "" || settings["llm_model"] != "" {
		t.Fatalf("LLM override not hidden: %v", settings)
	}

	rec = doJSON(t, h, http.MethodGet, "/api/auth/status", nil, tok)
	status := decode(t, rec)
	if status["llm_enabled"] != true || status["receipt_scan_enabled"] != true {
		t.Fatalf("managed LLM not active: %v", status)
	}
	if status["network_printers_enabled"] != false {
		t.Fatalf("network printers not disabled: %v", status)
	}

	rec = doJSON(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Legacy", "driver": "ipp_zpl", "endpoint": "http://192.168.1.50:631/ipp/print",
	}, tok)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("create network printer = %d, want 403", rec.Code)
	}

	rec = doJSON(t, h, http.MethodPatch, "/api/settings", map[string]any{"timezone": "America/Chicago"}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH timezone = %d: %s", rec.Code, rec.Body.String())
	}
	if len(snaps) != 1 || snaps[0].Timezone != "America/Chicago" {
		t.Fatalf("OnNotificationPrefsChanged snapshots = %+v", snaps)
	}

	schedule, err := inst.NotificationSchedule(context.Background())
	if err != nil {
		t.Fatalf("NotificationSchedule: %v", err)
	}
	if schedule.Timezone != "America/Chicago" {
		t.Fatalf("schedule timezone = %q", schedule.Timezone)
	}

	inst.RunNotifications(context.Background(), time.Now())
}

func TestHTTPClientInjection(t *testing.T) {
	conn, err := OpenDB(":memory:")
	if err != nil {
		t.Fatalf("OpenDB: %v", err)
	}
	defer conn.Close()

	base := &countingTransport{}
	llmTransport := &countingTransport{}
	inst, err := New(Config{
		DB:            conn,
		StaticFS:      testFS(),
		HTTPClient:    &http.Client{Transport: base},
		LLMHTTPClient: &http.Client{Transport: llmTransport},
	})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	h := inst.Handler()
	tok := setupAdmin(t, h)

	// UPC lookups must route through the injected base client.
	rec := doJSON(t, h, http.MethodPost, "/api/upc/lookup", map[string]any{"barcode": "012345678905"}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("upc lookup = %d: %s", rec.Code, rec.Body.String())
	}
	if base.calls == 0 {
		t.Fatalf("expected UPC lookup to use injected HTTPClient")
	}

	if inst.server.OIDC.HTTPClient == nil || inst.server.LLM.HTTPClient == nil {
		t.Fatalf("expected HTTPClient/LLMHTTPClient to be wired to OIDC and LLM")
	}
	if inst.server.LLM.HTTPClient.Transport != llmTransport {
		t.Fatalf("LLM client did not use LLMHTTPClient")
	}

	// The LLM client falls back to HTTPClient when LLMHTTPClient is nil.
	conn2, err := OpenDB(":memory:")
	if err != nil {
		t.Fatalf("OpenDB 2: %v", err)
	}
	defer conn2.Close()
	fallbackClient := &http.Client{Transport: &countingTransport{}}
	inst2, err := New(Config{DB: conn2, StaticFS: testFS(), HTTPClient: fallbackClient})
	if err != nil {
		t.Fatalf("New 2: %v", err)
	}
	if inst2.server.LLM.HTTPClient != fallbackClient {
		t.Fatalf("LLM client did not fall back to HTTPClient")
	}
	if inst2.server.OIDC.HTTPClient != fallbackClient {
		t.Fatalf("OIDC client not wired")
	}
	if inst2.server.UPC.HTTPClient != fallbackClient {
		t.Fatalf("UPC client not wired to injected client")
	}
}
