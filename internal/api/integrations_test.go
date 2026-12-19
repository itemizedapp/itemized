package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"itemized/internal/db"
)

func TestIntegrationsDiscovery(t *testing.T) {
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
		t.Fatalf("setup expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	cookies := rec.Result().Cookies()
	if len(cookies) == 0 {
		t.Fatalf("expected session cookie from setup")
	}

	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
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

	// Unauthenticated discovery is rejected.
	rec = doReq(t, h, http.MethodGet, "/api/integrations", nil, "")
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated GET /api/integrations expected 401, got %d", rec.Code)
	}

	assertDiscovery := func(t *testing.T, rec *httptest.ResponseRecorder, wantVersion string) {
		t.Helper()
		if rec.Code != http.StatusOK {
			t.Fatalf("GET /api/integrations expected 200, got %d: %s", rec.Code, rec.Body.String())
		}
		var payload map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil {
			t.Fatalf("decode discovery response: %v", err)
		}
		if len(payload) != 3 {
			t.Fatalf("expected exactly 3 top-level keys, got %v", payload)
		}
		apiVer, ok := payload["api_version"].(string)
		if !ok || apiVer != "1" {
			t.Fatalf("api_version = %v, want string \"1\"", payload["api_version"])
		}
		appVer, ok := payload["app_version"].(string)
		if !ok || appVer != wantVersion {
			t.Fatalf("app_version = %v, want %q", payload["app_version"], wantVersion)
		}
		rawCaps, ok := payload["capabilities"].(map[string]any)
		if !ok {
			t.Fatalf("capabilities must be an object, got %T", payload["capabilities"])
		}
		wantCaps := map[string]bool{
			"items.list":             true,
			"items.custom_fields":    true,
			"items.notes":            true,
			"items.consumed_filters": true,
			"summary.read":           true,
			"summary.next_item_id":   true,
			"shopping_list.read":     true,
			"shopping_list.check":    true,
			"shopping_list.add":      true,
			"shopping_list.remove":   true,
			"shopping_list.put_away": true,
			"products.resolve":       true,
			"events.stream":          true,
		}
		if len(rawCaps) != len(wantCaps) {
			t.Fatalf("capabilities = %v, want %v", rawCaps, wantCaps)
		}
		for key, want := range wantCaps {
			got, ok := rawCaps[key].(bool)
			if !ok || got != want {
				t.Fatalf("capabilities[%q] = %v, want %t", key, rawCaps[key], want)
			}
		}
	}

	// In-process servers fall back to "dev".
	rec = doReqWithCookie(t, h, http.MethodGet, "/api/integrations", cookies[0])
	assertDiscovery(t, rec, "dev")

	rec = doReq(t, h, http.MethodGet, "/api/integrations", nil, memberTok)
	assertDiscovery(t, rec, "dev")
	rec = doReq(t, h, http.MethodGet, "/api/integrations", nil, adminTok)
	assertDiscovery(t, rec, "dev")

	// Personal API Token uses the same contract.
	rec = doReq(t, h, http.MethodPost, "/api/auth/tokens", map[string]any{
		"name": "Home Assistant", "expires_in_days": 90,
	}, adminTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create token expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var tokenResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &tokenResp)
	rec = doReq(t, h, http.MethodGet, "/api/integrations", nil, tokenResp.Token)
	assertDiscovery(t, rec, "dev")

	// Configured release version is returned verbatim.
	srv.AppVersion = "1.2.5"
	rec = doReq(t, h, http.MethodGet, "/api/integrations", nil, adminTok)
	assertDiscovery(t, rec, "1.2.5")

	// A blank configured version falls back to "dev".
	srv.AppVersion = ""
	rec = doReq(t, h, http.MethodGet, "/api/integrations", nil, adminTok)
	assertDiscovery(t, rec, "dev")
}
