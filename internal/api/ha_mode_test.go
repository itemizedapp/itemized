package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"itemized/internal/auth"
	"itemized/internal/db"
	"itemized/internal/demo"

	"testing/fstest"
)

func newHATestServer(t *testing.T) (*Server, http.Handler) {
	t.Helper()
	conn, err := db.Open(filepath.Join(t.TempDir(), "ha.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	spaFS := fstest.MapFS{"index.html": {Data: []byte("<!doctype html><html><body>spa</body></html>")}}
	srv := NewServer(conn, spaFS)
	srv.AuthMode = AuthModeHomeAssistant
	if srv.HATrustedProxies, err = ParseTrustedProxies(""); err != nil {
		t.Fatalf("parse proxies: %v", err)
	}
	return srv, srv.Handler()
}

func haRequest(t *testing.T, h http.Handler, method, path string, body any, remote string, headers map[string]string) *httptest.ResponseRecorder {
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
	req.RemoteAddr = remote
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func decodeStatus(t *testing.T, rec *httptest.ResponseRecorder) (map[string]any, map[string]any) {
	t.Helper()
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode status: %v (%s)", err, rec.Body.String())
	}
	user, _ := body["user"].(map[string]any)
	return body, user
}

func TestHomeAssistantModeTrustAndProvisioning(t *testing.T) {
	srv, h := newHATestServer(t)

	// Untrusted peer spoofing Supervisor headers is rejected and creates nothing.
	spoof := map[string]string{
		"X-Remote-User-Id":     "spoofed-admin",
		"X-Remote-User-Groups": "system-admin",
		"X-Forwarded-For":      "172.30.32.2",
	}
	rec := haRequest(t, h, http.MethodGet, "/api/summary", nil, "10.0.0.5:1234", spoof)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("spoofed peer /api/summary = %d, want 403", rec.Code)
	}
	rec = haRequest(t, h, http.MethodGet, "/api/auth/status", nil, "10.0.0.5:1234", spoof)
	body, user := decodeStatus(t, rec)
	if body["auth_mode"] != AuthModeHomeAssistant || user != nil {
		t.Fatalf("untrusted status = %+v", body)
	}
	if count, _ := srv.Auth.LocalUserCount(context.Background()); count != 0 {
		t.Fatalf("spoofed request created users")
	}
	if n, _ := srv.Auth.UserCount(context.Background()); n != 0 {
		t.Fatalf("spoofed request created users (total=%d)", n)
	}

	// First trusted request is a non-admin member, not auto-promoted.
	memberHeaders := map[string]string{
		"X-Remote-User-Id":           "user-nonadmin",
		"X-Remote-User-Name":         "alice",
		"X-Remote-User-Display-Name": "Alice Example",
		"X-Remote-User-Groups":       "system-users",
	}
	rec = haRequest(t, h, http.MethodGet, "/api/auth/status", nil, "172.30.32.2:1234", memberHeaders)
	body, user = decodeStatus(t, rec)
	if body["auth_mode"] != AuthModeHomeAssistant || user == nil {
		t.Fatalf("trusted status missing user: %+v", body)
	}
	if user["role"] != "member" || user["display_name"] != "Alice Example" || user["username"] != "alice" {
		t.Fatalf("unexpected provisioned user: %+v", user)
	}

	// Admin group provisions an administrator.
	adminHeaders := map[string]string{
		"X-Remote-User-Id":           "user-admin",
		"X-Remote-User-Name":         "root",
		"X-Remote-User-Display-Name": "Root Admin",
		"X-Remote-User-Groups":       "system-admin",
	}
	rec = haRequest(t, h, http.MethodGet, "/api/summary", nil, "172.30.32.2:1234", adminHeaders)
	if rec.Code != http.StatusOK {
		t.Fatalf("trusted admin summary = %d: %s", rec.Code, rec.Body.String())
	}
	rec = haRequest(t, h, http.MethodGet, "/api/auth/status", nil, "172.30.32.2:1234", adminHeaders)
	_, user = decodeStatus(t, rec)
	if user["role"] != "admin" {
		t.Fatalf("admin role = %v", user["role"])
	}

	// Demotion syncs immediately even for the last admin.
	demoted := map[string]string{
		"X-Remote-User-Id":     "user-admin",
		"X-Remote-User-Name":   "root",
		"X-Remote-User-Groups": "system-users",
	}
	rec = haRequest(t, h, http.MethodGet, "/api/auth/status", nil, "172.30.32.2:1234", demoted)
	_, user = decodeStatus(t, rec)
	if user["role"] != "member" {
		t.Fatalf("demoted role = %v, want member", user["role"])
	}
}

func TestHomeAssistantModeDisabledEndpointsAndCSRF(t *testing.T) {
	_, h := newHATestServer(t)
	headers := map[string]string{
		"X-Remote-User-Id":     "user-admin",
		"X-Remote-User-Groups": "system-admin",
	}
	const trusted = "172.30.32.2:1234"

	for _, tc := range []struct {
		method, path string
		body         any
	}{
		{http.MethodPost, "/api/auth/setup", map[string]any{"email": "a@b.local", "password": "password123"}},
		{http.MethodPost, "/api/auth/login", map[string]any{"email": "a@b.local", "password": "password123"}},
		{http.MethodPost, "/api/auth/logout", nil},
		{http.MethodGet, "/api/auth/oidc/login", nil},
		{http.MethodPatch, "/api/settings", map[string]any{"oidc_scopes": "openid groups"}},
		{http.MethodPatch, "/api/settings", map[string]any{"oidc_groups_claim": "entitlements"}},
		{http.MethodPatch, "/api/settings", map[string]any{"oidc_admin_group": "itemized-admins"}},
		{http.MethodPost, "/api/users", map[string]any{"email": "c@d.local", "password": "password123", "role": "member"}},
		{http.MethodPatch, "/api/users/1", map[string]any{"role": "member"}},
		{http.MethodPost, "/api/users/1/reset-password", map[string]any{"password": "password123"}},
	} {
		rec := haRequest(t, h, tc.method, tc.path, tc.body, trusted, headers)
		if rec.Code != http.StatusForbidden {
			t.Errorf("%s %s = %d, want 403", tc.method, tc.path, rec.Code)
		}
	}

	// Cross-site mutating header-authenticated request is rejected.
	csrf := map[string]string{
		"X-Remote-User-Id":     "user-admin",
		"X-Remote-User-Groups": "system-admin",
		"Sec-Fetch-Site":       "cross-site",
	}
	rec := haRequest(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Dairy"}, trusted, csrf)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("cross-site POST = %d, want 403", rec.Code)
	}
	// Same-site succeeds.
	sameSite := map[string]string{
		"X-Remote-User-Id":     "user-admin",
		"X-Remote-User-Groups": "system-admin",
		"Sec-Fetch-Site":       "same-origin",
	}
	rec = haRequest(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Dairy"}, trusted, sameSite)
	if rec.Code != http.StatusCreated {
		t.Fatalf("same-site POST = %d: %s", rec.Code, rec.Body.String())
	}
}

func TestHomeAssistantModeAccountPreferences(t *testing.T) {
	_, h := newHATestServer(t)
	headers := map[string]string{
		"X-Remote-User-Id":     "user-admin",
		"X-Remote-User-Groups": "system-admin",
	}
	const trusted = "172.30.32.2:1234"

	rec := haRequest(t, h, http.MethodPatch, "/api/auth/account", map[string]any{
		"theme": "dark", "quick_actions_enabled": false,
	}, trusted, headers)
	if rec.Code != http.StatusOK {
		t.Fatalf("theme/quick actions update = %d: %s", rec.Code, rec.Body.String())
	}
	rec = haRequest(t, h, http.MethodPatch, "/api/auth/account", map[string]any{
		"email": "other@example.com",
	}, trusted, headers)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("HA email change = %d, want 403", rec.Code)
	}
	rec = haRequest(t, h, http.MethodPatch, "/api/auth/account", map[string]any{
		"current_password": "whatever", "new_password": "newpassword123",
	}, trusted, headers)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("HA password change = %d, want 403", rec.Code)
	}
}

func TestHomeAssistantModeBearerTokenFromAnyPeer(t *testing.T) {
	srv, h := newHATestServer(t)
	ctx := context.Background()
	admin, err := srv.Auth.UpsertHomeAssistantUser(ctx, "user-admin", "root", "Root", "system-admin")
	if err != nil {
		t.Fatalf("provision admin: %v", err)
	}
	raw, _, err := srv.Auth.CreateAPIToken(ctx, admin.ID, "sensor", nil)
	if err != nil {
		t.Fatalf("create token: %v", err)
	}
	rec := haRequest(t, h, http.MethodGet, "/api/summary", nil, "10.0.0.5:1234", map[string]string{
		"Authorization": "Bearer " + raw,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("bearer from external peer = %d: %s", rec.Code, rec.Body.String())
	}
}

func TestHomeAssistantModeRejectsLegacyBearerTokens(t *testing.T) {
	srv, h := newHATestServer(t)
	ctx := context.Background()

	// A valid local session token issued before HA mode must not authenticate.
	localAdmin, err := srv.Auth.SetupAdmin(ctx, "legacy@example.com", "password123")
	if err != nil {
		t.Fatalf("setup local admin: %v", err)
	}
	legacyToken, _, err := srv.Auth.CreateSession(ctx, localAdmin.ID, auth.SessionKindBearer, "legacy", "127.0.0.1", auth.DefaultSessionTTL)
	if err != nil {
		t.Fatalf("create legacy session: %v", err)
	}
	legacyHeaders := map[string]string{"Authorization": "Bearer " + legacyToken}

	rec := haRequest(t, h, http.MethodGet, "/api/summary", nil, "10.0.0.5:1234", legacyHeaders)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("legacy session bearer from untrusted peer = %d, want 401", rec.Code)
	}
	rec = haRequest(t, h, http.MethodGet, "/api/auth/status", nil, "10.0.0.5:1234", legacyHeaders)
	body, user := decodeStatus(t, rec)
	if user != nil {
		t.Fatalf("legacy session bearer authenticated status: %+v", body)
	}

	// A non-itm bearer on a trusted peer must not fall back to HA headers.
	haHeaders := map[string]string{
		"X-Remote-User-Id":     "user-admin",
		"X-Remote-User-Groups": "system-admin",
		"Authorization":        "Bearer " + legacyToken,
	}
	rec = haRequest(t, h, http.MethodGet, "/api/summary", nil, "172.30.32.2:1234", haHeaders)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("non-itm bearer with trusted headers = %d, want 401", rec.Code)
	}
}

func TestHomeAssistantModeSwitchbackSetup(t *testing.T) {
	srv, _ := newHATestServer(t)
	ctx := context.Background()
	if _, err := srv.Auth.UpsertHomeAssistantUser(ctx, "user-admin", "root", "Root", "system-admin"); err != nil {
		t.Fatalf("provision HA admin: %v", err)
	}

	// Switch back to local mode on the same database.
	srv.AuthMode = AuthModeLocal
	h := srv.Handler()
	rec := haRequest(t, h, http.MethodGet, "/api/auth/status", nil, "127.0.0.1:1234", nil)
	var status map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &status)
	if status["initialized"] != false {
		t.Fatalf("initialized = %v, want false for HA-only database", status["initialized"])
	}
	rec = haRequest(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email": "local-admin@example.com", "password": "password123",
	}, "127.0.0.1:1234", nil)
	if rec.Code != http.StatusCreated {
		t.Fatalf("switchback setup = %d: %s", rec.Code, rec.Body.String())
	}
}

func TestHomeAssistantModeBaseURLAndQRPayloads(t *testing.T) {
	srv, _ := newHATestServer(t)
	srv.HAAppSlug = "727c692a_itemized"
	srv.TrustProxy = true

	req := httptest.NewRequest(http.MethodGet, "/api/auth/status", nil)
	req.Host = "abc.ui.nabu.casa"
	req.RemoteAddr = "172.30.32.2:1234"
	req.Header.Set("X-Forwarded-Proto", "https")
	req.Header.Set("X-Forwarded-Host", "abc.ui.nabu.casa")
	got := srv.baseURL(context.Background(), req)
	if got != "https://abc.ui.nabu.casa/app/727c692a_itemized" {
		t.Fatalf("HA base URL = %q, want app-panel URL", got)
	}

	// A canonical persisted override wins.
	if err := srv.setSetting(context.Background(), "base_url", "https://pantry.example.com/itemized"); err != nil {
		t.Fatalf("seed override: %v", err)
	}
	if got := srv.baseURL(context.Background(), req); got != "https://pantry.example.com/itemized" {
		t.Fatalf("canonical override base URL = %q", got)
	}
}

func TestHomeAssistantModeAuthStatusFields(t *testing.T) {
	srv, _ := newHATestServer(t)
	srv.HAAppSlug = "727c692a_itemized"
	h := srv.Handler()

	rec := haRequest(t, h, http.MethodGet, "/api/auth/status", nil, "127.0.0.1:1234", nil)
	body, _ := decodeStatus(t, rec)
	if body["pairing_enabled"] != true {
		t.Fatalf("HA status pairing_enabled = %v, want true", body["pairing_enabled"])
	}
	if body["ha_app_slug"] != "727c692a_itemized" {
		t.Fatalf("HA status ha_app_slug = %v, want 727c692a_itemized", body["ha_app_slug"])
	}

	// Local mode omits ha_app_slug even if HAAppSlug was set.
	srv.AuthMode = AuthModeLocal
	rec = haRequest(t, srv.Handler(), http.MethodGet, "/api/auth/status", nil, "127.0.0.1:1234", nil)
	body, _ = decodeStatus(t, rec)
	if body["pairing_enabled"] != true {
		t.Fatalf("local status pairing_enabled = %v, want true", body["pairing_enabled"])
	}
	if _, exists := body["ha_app_slug"]; exists {
		t.Fatalf("local status unexpectedly included ha_app_slug: %+v", body)
	}
}

func TestRequireAuthMiddlewareTracksAPITokenContext(t *testing.T) {
	srv, _ := newHATestServer(t)
	ctx := context.Background()

	// Create an HA-managed user and a Personal API Token.
	memberHeaders := map[string]string{
		"X-Remote-User-Id":           "user-pat-test",
		"X-Remote-User-Name":         "pat",
		"X-Remote-User-Display-Name": "PAT User",
		"X-Remote-User-Groups":       "system-users",
	}
	u, err := srv.Auth.UpsertHomeAssistantUser(ctx, "user-pat-test", "pat", "PAT User", "system-users")
	if err != nil {
		t.Fatalf("upsert ha user: %v", err)
	}
	patTok, _, err := srv.Auth.CreateAPIToken(ctx, u.ID, "HA Token", nil)
	if err != nil {
		t.Fatalf("create api token: %v", err)
	}

	var gotAPIToken bool
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAPIToken = auth.IsAPITokenAuth(r.Context())
		w.WriteHeader(http.StatusOK)
	})
	mw := srv.requireAuthMiddleware(next)

	// HA mode: trusted header -> false
	gotAPIToken = true
	rec := haRequest(t, mw, http.MethodGet, "/api/products/1", nil, "172.30.32.2:1234", memberHeaders)
	if rec.Code != http.StatusOK || gotAPIToken {
		t.Fatalf("HA trusted header: code=%d isAPIToken=%v, want 200 false", rec.Code, gotAPIToken)
	}

	// HA mode: PAT -> true
	gotAPIToken = false
	rec = haRequest(t, mw, http.MethodGet, "/api/products/1", nil, "10.0.0.5:1234", map[string]string{
		"Authorization": "Bearer " + patTok,
	})
	if rec.Code != http.StatusOK || !gotAPIToken {
		t.Fatalf("HA PAT: code=%d isAPIToken=%v, want 200 true", rec.Code, gotAPIToken)
	}

	// Demo mode -> false
	srv.AuthMode = AuthModeLocal
	srv.DemoMode = true
	if _, err := srv.Auth.CreateUser(ctx, demo.DemoAdminEmail, "password123", auth.RoleAdmin); err != nil {
		t.Fatalf("create demo user: %v", err)
	}
	gotAPIToken = true
	rec = haRequest(t, mw, http.MethodGet, "/api/products/1", nil, "10.0.0.5:1234", nil)
	if rec.Code != http.StatusOK || gotAPIToken {
		t.Fatalf("Demo mode: code=%d isAPIToken=%v, want 200 false", rec.Code, gotAPIToken)
	}
}
