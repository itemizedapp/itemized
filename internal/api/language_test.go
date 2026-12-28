package api

import (
	"bytes"
	"encoding/json"
	"log"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"itemized/internal/db"
	"itemized/internal/demo"
)

func setupLanguageTestServer(t *testing.T) (*Server, string, string) {
	t.Helper()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	srv := NewServer(conn, nil)
	h := srv.Handler()

	req := httptest.NewRequest(http.MethodPost, "/api/auth/setup", bytes.NewBufferString(`{"email":"admin@example.com","password":"password123"}`))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup admin = %d: %s", rec.Code, rec.Body.String())
	}
	adminTok := loginBearer(t, h, "admin@example.com", "password123")

	req = httptest.NewRequest(http.MethodPost, "/api/users", bytes.NewBufferString(`{"email":"member@example.com","password":"password123","role":"member"}`))
	req.Header.Set("Authorization", "Bearer "+adminTok)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create member = %d: %s", rec.Code, rec.Body.String())
	}
	memberTok := loginBearer(t, h, "member@example.com", "password123")

	return srv, adminTok, memberTok
}

func doAPICall(t *testing.T, h http.Handler, method, path string, body any, token string) *httptest.ResponseRecorder {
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

func TestDefaultLanguageSettingsAndEnvPrecedence(t *testing.T) {
	t.Setenv("DEFAULT_LANGUAGE", "")
	srv, adminTok, _ := setupLanguageTestServer(t)
	h := srv.Handler()

	// Unset initially -> auto.
	settings := decodeMap(t, doAPICall(t, h, http.MethodGet, "/api/settings", nil, adminTok))
	if settings["default_language"] != "" || settings["default_language_source"] != "auto" || settings["default_language_configured"] != "" {
		t.Fatalf("initial settings = %+v", settings)
	}
	status := decodeMap(t, doAPICall(t, h, http.MethodGet, "/api/auth/status", nil, ""))
	if status["default_language"] != "" {
		t.Fatalf("initial auth status default_language = %v, want empty", status["default_language"])
	}

	// Reject unsupported value on PATCH with 422 and dynamic language list.
	rec := doAPICall(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_language": "zz"}, adminTok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("PATCH invalid default_language = %d, want 422: %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "pt-BR") || !strings.Contains(rec.Body.String(), "zh-TW") {
		t.Fatalf("422 error missing expanded locales: %s", rec.Body.String())
	}

	// Regional/script/alias tags normalize canonically on PATCH /api/settings.
	for _, tc := range []struct{ in, want string }{
		{"zh-Hant-HK", "zh-TW"},
		{"no-NO", "nb"},
		{"pt-PT", "pt-BR"},
	} {
		rec = doAPICall(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_language": tc.in}, adminTok)
		if rec.Code != http.StatusOK {
			t.Fatalf("PATCH %s = %d: %s", tc.in, rec.Code, rec.Body.String())
		}
		got := decodeMap(t, rec)["default_language"]
		if got != tc.want {
			t.Fatalf("PATCH %s normalized to %v, want %q", tc.in, got, tc.want)
		}
	}

	// Save valid BCP-47 tag -> normalized "fr", source "db".
	rec = doAPICall(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_language": "fr-CA"}, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH fr-CA = %d: %s", rec.Code, rec.Body.String())
	}
	settings = decodeMap(t, rec)
	if settings["default_language"] != "fr" || settings["default_language_source"] != "db" || settings["default_language_configured"] != "fr" {
		t.Fatalf("db settings = %+v", settings)
	}
	status = decodeMap(t, doAPICall(t, h, http.MethodGet, "/api/auth/status", nil, ""))
	if status["default_language"] != "fr" {
		t.Fatalf("auth status default_language = %v, want fr", status["default_language"])
	}

	// Set authoritative DEFAULT_LANGUAGE=de-DE -> overrides DB "fr", locks PATCH.
	t.Setenv("DEFAULT_LANGUAGE", "de-DE")
	settings = decodeMap(t, doAPICall(t, h, http.MethodGet, "/api/settings", nil, adminTok))
	if settings["default_language"] != "de" || settings["default_language_source"] != "env" || settings["default_language_configured"] != "fr" {
		t.Fatalf("env settings = %+v", settings)
	}
	status = decodeMap(t, doAPICall(t, h, http.MethodGet, "/api/auth/status", nil, ""))
	if status["default_language"] != "de" {
		t.Fatalf("env auth status default_language = %v, want de", status["default_language"])
	}

	// Conflicting PATCH returns 409 Conflict.
	rec = doAPICall(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_language": "es"}, adminTok)
	if rec.Code != http.StatusConflict {
		t.Fatalf("conflicting PATCH default_language = %d, want 409: %s", rec.Code, rec.Body.String())
	}

	// Matching normalized value succeeds without overwriting configured DB value.
	rec = doAPICall(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_language": "de"}, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("matching PATCH default_language = %d: %s", rec.Code, rec.Body.String())
	}
	settings = decodeMap(t, rec)
	if settings["default_language_configured"] != "fr" {
		t.Fatalf("matching PATCH overwrote configured DB value: %+v", settings)
	}

	// Explicit DEFAULT_LANGUAGE=AUTO overrides DB "fr", resolves to "", and locks PATCH.
	t.Setenv("DEFAULT_LANGUAGE", "AUTO")
	settings = decodeMap(t, doAPICall(t, h, http.MethodGet, "/api/settings", nil, adminTok))
	if settings["default_language"] != "" || settings["default_language_source"] != "env" || settings["default_language_configured"] != "fr" {
		t.Fatalf("auto env settings = %+v", settings)
	}
	status = decodeMap(t, doAPICall(t, h, http.MethodGet, "/api/auth/status", nil, ""))
	if status["default_language"] != "" {
		t.Fatalf("auto env auth status default_language = %v, want empty", status["default_language"])
	}
	rec = doAPICall(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_language": "de"}, adminTok)
	if rec.Code != http.StatusConflict {
		t.Fatalf("conflicting PATCH under DEFAULT_LANGUAGE=AUTO = %d, want 409: %s", rec.Code, rec.Body.String())
	}
	rec = doAPICall(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_language": ""}, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("matching empty PATCH under DEFAULT_LANGUAGE=AUTO = %d: %s", rec.Code, rec.Body.String())
	}
	settings = decodeMap(t, rec)
	if settings["default_language_configured"] != "fr" {
		t.Fatalf("matching empty PATCH overwrote configured DB value: %+v", settings)
	}

	// Invalid DEFAULT_LANGUAGE logs warning and falls back to DB ("fr").
	var logBuf bytes.Buffer
	origOut := log.Writer()
	log.SetOutput(&logBuf)
	defer log.SetOutput(origOut)

	t.Setenv("DEFAULT_LANGUAGE", "klingon")
	settings = decodeMap(t, doAPICall(t, h, http.MethodGet, "/api/settings", nil, adminTok))
	if settings["default_language"] != "fr" || settings["default_language_source"] != "db" {
		t.Fatalf("invalid env fallback settings = %+v", settings)
	}
	if !strings.Contains(logBuf.String(), "DEFAULT_LANGUAGE") {
		t.Fatalf("expected warning mentioning DEFAULT_LANGUAGE, got logs: %q", logBuf.String())
	}
}

func TestAccountLanguageAPIAndDemoMode(t *testing.T) {
	t.Setenv("DEFAULT_LANGUAGE", "de")
	srv, _, memberTok := setupLanguageTestServer(t)
	h := srv.Handler()

	// Set BCP-47 tag -> normalized "es".
	rec := doAPICall(t, h, http.MethodPatch, "/api/auth/account", map[string]any{"language": "es-MX"}, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH account language = %d: %s", rec.Code, rec.Body.String())
	}
	u := decodeMap(t, rec)["user"].(map[string]any)
	if u["language"] != "es" {
		t.Fatalf("user.language = %v, want es", u["language"])
	}

	// Omitting language leaves it intact.
	rec = doAPICall(t, h, http.MethodPatch, "/api/auth/account", map[string]any{"theme": "dark"}, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH account theme = %d: %s", rec.Code, rec.Body.String())
	}
	u = decodeMap(t, rec)["user"].(map[string]any)
	if u["language"] != "es" || u["theme"] != "dark" {
		t.Fatalf("omitted language changed: %+v", u)
	}

	// Invalid language returns 422.
	rec = doAPICall(t, h, http.MethodPatch, "/api/auth/account", map[string]any{"language": "xx"}, memberTok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("invalid language = %d, want 422", rec.Code)
	}

	// Empty string resets to inherit default.
	rec = doAPICall(t, h, http.MethodPatch, "/api/auth/account", map[string]any{"language": ""}, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("reset language = %d: %s", rec.Code, rec.Body.String())
	}
	u = decodeMap(t, rec)["user"].(map[string]any)
	if u["language"] != "" {
		t.Fatalf("reset user.language = %v, want empty", u["language"])
	}

	// Demo mode exposes default_language on /api/auth/status.
	demoConn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open demo db: %v", err)
	}
	defer demoConn.Close()
	demoSrv := NewServer(demoConn, nil)
	mgr, err := demo.NewManager(demoConn, time.Hour)
	if err != nil {
		t.Fatalf("demo manager: %v", err)
	}
	demoSrv.EnableDemoMode(mgr)
	demoStatus := decodeMap(t, doAPICall(t, demoSrv.Handler(), http.MethodGet, "/api/auth/status", nil, ""))
	if demoStatus["default_language"] != "de" {
		t.Fatalf("demo auth status default_language = %v, want de", demoStatus["default_language"])
	}
}

func TestHomeAssistantModeAccountLanguageUpdate(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, nil)
	haCfg, err := ParseHAConfig("home_assistant", "127.0.0.1/32", "test_slug")
	if err != nil {
		t.Fatalf("ParseHAConfig: %v", err)
	}
	srv.AuthMode = haCfg.AuthMode
	srv.HATrustedProxies = haCfg.TrustedProxies
	srv.HAAppSlug = haCfg.AppSlug
	h := srv.Handler()

	req := httptest.NewRequest(http.MethodPatch, "/api/auth/account", bytes.NewBufferString(`{"language":"nl-BE"}`))
	req.RemoteAddr = "127.0.0.1:12345"
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Remote-User-Id", "ha-user-1")
	req.Header.Set("X-Remote-User-Name", "hauser")
	req.Header.Set("X-Remote-User-Display-Name", "HA User")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("HA PATCH account language = %d: %s", rec.Code, rec.Body.String())
	}
	u := decodeMap(t, rec)["user"].(map[string]any)
	if u["language"] != "nl" {
		t.Fatalf("HA user.language = %v, want nl", u["language"])
	}
}

func TestDefaultLanguageLockedInDemoMode(t *testing.T) {
	t.Setenv("DEFAULT_LANGUAGE", "")
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open demo db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, nil)
	mgr, err := demo.NewManager(conn, time.Hour)
	if err != nil {
		t.Fatalf("demo manager: %v", err)
	}
	srv.EnableDemoMode(mgr)
	h := srv.Handler()

	// Seed SQLite default_language = "de"; Demo Mode must ignore it when env is unset.
	if _, err := conn.Exec(`INSERT INTO settings (key, value, updated_at) VALUES ('default_language', 'de', datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`); err != nil {
		t.Fatalf("seed default_language: %v", err)
	}

	settings := decodeMap(t, doAPICall(t, h, http.MethodGet, "/api/settings", nil, ""))
	if settings["default_language"] != "" || settings["default_language_source"] != "demo" || settings["default_language_configured"] != "" {
		t.Fatalf("demo settings = %+v", settings)
	}
	status := decodeMap(t, doAPICall(t, h, http.MethodGet, "/api/auth/status", nil, ""))
	if status["default_language"] != "" {
		t.Fatalf("demo auth status default_language = %v, want empty", status["default_language"])
	}

	// Conflicting PATCH returns 403 Forbidden.
	rec := doAPICall(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_language": "fr"}, "")
	if rec.Code != http.StatusForbidden {
		t.Fatalf("demo conflicting PATCH default_language = %d, want 403: %s", rec.Code, rec.Body.String())
	}

	// Matching empty string and other allowed settings continue to succeed.
	rec = doAPICall(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_language": "", "currency_code": "EUR"}, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("demo allowed PATCH = %d: %s", rec.Code, rec.Body.String())
	}
	settings = decodeMap(t, rec)
	if settings["currency_code"] != "EUR" || settings["default_language_source"] != "demo" {
		t.Fatalf("demo updated settings = %+v", settings)
	}

	// Explicit DEFAULT_LANGUAGE=de in Demo Mode takes precedence with source "env" and 409 lock.
	t.Setenv("DEFAULT_LANGUAGE", "de")
	settings = decodeMap(t, doAPICall(t, h, http.MethodGet, "/api/settings", nil, ""))
	if settings["default_language"] != "de" || settings["default_language_source"] != "env" || settings["default_language_configured"] != "" {
		t.Fatalf("demo env de settings = %+v", settings)
	}
	rec = doAPICall(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_language": "fr"}, "")
	if rec.Code != http.StatusConflict {
		t.Fatalf("demo env de conflicting PATCH = %d, want 409: %s", rec.Code, rec.Body.String())
	}

	// Explicit DEFAULT_LANGUAGE=auto in Demo Mode reports source "env" with empty language and 409 lock.
	t.Setenv("DEFAULT_LANGUAGE", "auto")
	settings = decodeMap(t, doAPICall(t, h, http.MethodGet, "/api/settings", nil, ""))
	if settings["default_language"] != "" || settings["default_language_source"] != "env" {
		t.Fatalf("demo env auto settings = %+v", settings)
	}
	rec = doAPICall(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_language": "fr"}, "")
	if rec.Code != http.StatusConflict {
		t.Fatalf("demo env auto conflicting PATCH = %d, want 409: %s", rec.Code, rec.Body.String())
	}
}
