package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"itemized/internal/db"
	"itemized/internal/demo"
	"itemized/internal/updates"
)

func setupUpdateTestServer(t *testing.T, appVersion string, envDisabled bool, endpoint string) (*Server, string, string) {
	t.Helper()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	srv := NewServer(conn, nil)
	srv.AppVersion = appVersion
	checker := updates.NewChecker(conn, appVersion, updates.InstallMethodDocker, envDisabled)
	checker.Endpoint = endpoint
	srv.UpdateChecker = checker

	h := srv.Handler()
	// Create admin user.
	setupBody := `{"email":"admin@example.com","password":"password123"}`
	req := httptest.NewRequest(http.MethodPost, "/api/auth/setup", bytes.NewBufferString(setupBody))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup admin = %d: %s", rec.Code, rec.Body.String())
	}

	adminTok := loginBearer(t, h, "admin@example.com", "password123")

	// Create member user.
	createMember := `{"email":"member@example.com","password":"password123","role":"member"}`
	req = httptest.NewRequest(http.MethodPost, "/api/users", bytes.NewBufferString(createMember))
	req.Header.Set("Authorization", "Bearer "+adminTok)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create member = %d: %s", rec.Code, rec.Body.String())
	}
	memberTok := loginBearer(t, h, "member@example.com", "password123")

	return srv, adminTok, memberTok
}

func loginBearer(t *testing.T, h http.Handler, email, password string) string {
	t.Helper()
	body, _ := json.Marshal(map[string]string{
		"email":    email,
		"password": password,
		"mode":     "bearer",
	})
	req := httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewReader(body))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("login %s = %d: %s", email, rec.Code, rec.Body.String())
	}
	var out struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return out.Token
}

func doAPIJSON(t *testing.T, h http.Handler, method, path string, body any, token string) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		_ = json.NewEncoder(&buf).Encode(body)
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

func TestUpdateCheckSettingsAndAdminVisibility(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]string{
			"version":     "1.18.0",
			"tag":         "v1.18.0",
			"release_url": "https://github.com/itemizedapp/itemized/releases/tag/v1.18.0",
		})
	}))
	defer ts.Close()

	srv, adminTok, memberTok := setupUpdateTestServer(t, "1.17.0", false, ts.URL)
	h := srv.Handler()

	// Default state.
	rec := doAPIJSON(t, h, http.MethodGet, "/api/settings", nil, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/settings = %d", rec.Code)
	}
	var settings map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &settings)
	if settings["app_version"] != "1.17.0" || settings["update_check_enabled"] != true || settings["update_check_source"] != "default" {
		t.Fatalf("unexpected default settings: %v", settings)
	}

	// Non-admin cannot trigger manual check.
	rec = doAPIJSON(t, h, http.MethodPost, "/api/settings/update-check", nil, memberTok)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("member POST update-check = %d, want 403", rec.Code)
	}

	// Admin triggers manual check.
	rec = doAPIJSON(t, h, http.MethodPost, "/api/settings/update-check", nil, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("admin POST update-check = %d: %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &settings)
	if settings["update_latest_version"] != "1.18.0" || settings["update_release_url"] == "" || settings["update_checked_at"] == "" {
		t.Fatalf("expected refreshed update metadata, got %v", settings)
	}

	// Admin sees update_available on /api/auth/status.
	rec = doAPIJSON(t, h, http.MethodGet, "/api/auth/status", nil, adminTok)
	var adminStatus map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &adminStatus)
	ua, ok := adminStatus["update_available"].(map[string]any)
	if !ok || ua["latest_version"] != "1.18.0" {
		t.Fatalf("expected admin update_available 1.18.0, got %v", adminStatus["update_available"])
	}

	// Unauthenticated and member callers never see update_available.
	for label, tok := range map[string]string{"anon": "", "member": memberTok} {
		rec = doAPIJSON(t, h, http.MethodGet, "/api/auth/status", nil, tok)
		var st map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &st)
		if _, exists := st["update_available"]; exists {
			t.Fatalf("%s should not see update_available, got %v", label, st["update_available"])
		}
	}

	// Admin toggles update checks off via PATCH /api/settings.
	rec = doAPIJSON(t, h, http.MethodPatch, "/api/settings", map[string]any{"update_check_enabled": false}, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH disable = %d: %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &settings)
	if settings["update_check_enabled"] != false || settings["update_check_source"] != "db" {
		t.Fatalf("expected db-disabled settings, got %v", settings)
	}

	// Disabled hides update_available and rejects manual check with 409.
	rec = doAPIJSON(t, h, http.MethodGet, "/api/auth/status", nil, adminTok)
	var disabledStatus map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &disabledStatus)
	if _, exists := disabledStatus["update_available"]; exists {
		t.Fatalf("disabled instance should omit update_available")
	}
	rec = doAPIJSON(t, h, http.MethodPost, "/api/settings/update-check", nil, adminTok)
	if rec.Code != http.StatusConflict {
		t.Fatalf("manual check when disabled = %d, want 409", rec.Code)
	}

	// Upgrading clears update_available immediately when re-enabled.
	_ = doAPIJSON(t, h, http.MethodPatch, "/api/settings", map[string]any{"update_check_enabled": true}, adminTok)
	srv.UpdateChecker.AppVersion = "1.18.0"
	rec = doAPIJSON(t, h, http.MethodGet, "/api/auth/status", nil, adminTok)
	var upgradedStatus map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &upgradedStatus)
	if _, exists := upgradedStatus["update_available"]; exists {
		t.Fatalf("upgraded instance should omit update_available")
	}
}

func TestUpdateCheckEnvLockAndDemoSuppression(t *testing.T) {
	t.Setenv("DISABLE_UPDATE_CHECK", "true")
	srv, adminTok, _ := setupUpdateTestServer(t, "1.17.0", true, "http://127.0.0.1:0")
	h := srv.Handler()

	rec := doAPIJSON(t, h, http.MethodGet, "/api/settings", nil, adminTok)
	var settings map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &settings)
	if settings["update_check_enabled"] != false || settings["update_check_source"] != "env" {
		t.Fatalf("expected env-locked false, got %v", settings)
	}

	// Conflicting update returns 409 Conflict.
	rec = doAPIJSON(t, h, http.MethodPatch, "/api/settings", map[string]any{"update_check_enabled": true}, adminTok)
	if rec.Code != http.StatusConflict {
		t.Fatalf("conflicting env-locked PATCH = %d, want 409", rec.Code)
	}

	// Matching value succeeds without persisting.
	rec = doAPIJSON(t, h, http.MethodPatch, "/api/settings", map[string]any{"update_check_enabled": false}, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("matching env-locked PATCH = %d, want 200", rec.Code)
	}

	// Manual check returns 409 Conflict.
	rec = doAPIJSON(t, h, http.MethodPost, "/api/settings/update-check", nil, adminTok)
	if rec.Code != http.StatusConflict {
		t.Fatalf("env-locked POST update-check = %d, want 409", rec.Code)
	}

	// No instance_id was generated.
	var count int
	if err := srv.DB.QueryRowContext(context.Background(), `SELECT COUNT(1) FROM settings WHERE key = 'instance_id'`).Scan(&count); err != nil {
		t.Fatalf("query instance_id: %v", err)
	}
	if count != 0 {
		t.Fatalf("expected 0 instance_id rows under env lock, got %d", count)
	}

	// Demo mode suppresses update checks completely.
	demoConn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open demo db: %v", err)
	}
	defer demoConn.Close()
	demoMgr, err := demo.NewManager(demoConn, demo.DefaultResetInterval)
	if err != nil {
		t.Fatalf("demo manager: %v", err)
	}
	demoSrv := NewServer(demoConn, nil)
	demoSrv.AppVersion = "1.17.0"
	demoSrv.EnableDemoMode(demoMgr)
	demoH := demoSrv.Handler()

	rec = doAPIJSON(t, demoH, http.MethodGet, "/api/settings", nil, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("demo GET settings = %d", rec.Code)
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &settings)
	if settings["update_check_enabled"] != false || settings["update_check_source"] != "managed" {
		t.Fatalf("demo settings expected managed false, got %v", settings)
	}
	rec = doAPIJSON(t, demoH, http.MethodGet, "/api/auth/status", nil, "")
	var demoStatus map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &demoStatus)
	if _, exists := demoStatus["update_available"]; exists {
		t.Fatalf("demo mode should omit update_available")
	}
	rec = doAPIJSON(t, demoH, http.MethodPost, "/api/settings/update-check", nil, "")
	if rec.Code != http.StatusConflict {
		t.Fatalf("demo POST update-check = %d, want 409", rec.Code)
	}
}
