package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"itemized/internal/db"
	"itemized/internal/demo"
)

func newPairingTestServer(t *testing.T) (*Server, http.Handler, string) {
	t.Helper()
	conn, err := db.Open(filepath.Join(t.TempDir(), "pairing.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	spaFS := fstest.MapFS{"index.html": {Data: []byte("<!doctype html><html><body>spa</body></html>")}}
	srv := NewServer(conn, spaFS)
	h := srv.Handler()

	rec := doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]string{
		"email":    "admin@example.com",
		"password": "password123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup = %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]string{
		"email":    "admin@example.com",
		"password": "password123",
		"mode":     "bearer",
	}, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("login = %d: %s", rec.Code, rec.Body.String())
	}
	var loginResp struct {
		Token string `json:"token"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &loginResp); err != nil {
		t.Fatalf("decode login: %v", err)
	}
	return srv, h, loginResp.Token
}

func TestPairingApproveAndOneTimePickup(t *testing.T) {
	_, h, adminTok := newPairingTestServer(t)

	// Start pairing unauthenticated.
	rec := doReq(t, h, http.MethodPost, "/api/auth/pairing", map[string]string{
		"client_name": "Home Assistant",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("start pairing = %d: %s", rec.Code, rec.Body.String())
	}
	var startResp struct {
		UserCode         string `json:"user_code"`
		PollSecret       string `json:"poll_secret"`
		VerificationPath string `json:"verification_path"`
		ExpiresIn        int    `json:"expires_in"`
		Interval         int    `json:"interval"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &startResp); err != nil {
		t.Fatalf("decode start: %v", err)
	}
	if len(startResp.UserCode) != 9 || startResp.UserCode[4] != '-' {
		t.Fatalf("unexpected user_code format: %q", startResp.UserCode)
	}
	if startResp.VerificationPath != "/pair/"+startResp.UserCode {
		t.Fatalf("unexpected verification_path: %q", startResp.VerificationPath)
	}
	if startResp.PollSecret == "" || startResp.ExpiresIn <= 0 || startResp.Interval <= 0 {
		t.Fatalf("unexpected start payload: %+v", startResp)
	}

	// Poll while pending.
	rec = doReq(t, h, http.MethodPost, "/api/auth/pairing/poll", map[string]string{
		"poll_secret": startResp.PollSecret,
	}, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("pending poll = %d: %s", rec.Code, rec.Body.String())
	}
	var pollResp pairingPollResult
	if err := json.Unmarshal(rec.Body.Bytes(), &pollResp); err != nil {
		t.Fatalf("decode poll: %v", err)
	}
	if pollResp.Status != "pending" || pollResp.Token != "" {
		t.Fatalf("unexpected pending poll resp: %+v", pollResp)
	}

	// Unauthenticated GET/approve/deny are rejected.
	if rec := doReq(t, h, http.MethodGet, "/api/auth/pairing/"+startResp.UserCode, nil, ""); rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauth GET pairing = %d, want 401", rec.Code)
	}
	if rec := doReq(t, h, http.MethodPost, "/api/auth/pairing/"+startResp.UserCode+"/approve", nil, ""); rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauth approve = %d, want 401", rec.Code)
	}
	if rec := doReq(t, h, http.MethodPost, "/api/auth/pairing/"+startResp.UserCode+"/deny", nil, ""); rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauth deny = %d, want 401", rec.Code)
	}

	// Authenticated user inspects code (case-insensitive / without hyphen works too).
	noDashLower := strings.ToLower(strings.ReplaceAll(startResp.UserCode, "-", ""))
	rec = doReq(t, h, http.MethodGet, "/api/auth/pairing/"+noDashLower, nil, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET pairing = %d: %s", rec.Code, rec.Body.String())
	}
	var meta pairingMetadata
	if err := json.Unmarshal(rec.Body.Bytes(), &meta); err != nil {
		t.Fatalf("decode meta: %v", err)
	}
	if meta.UserCode != startResp.UserCode || meta.ClientName != "Home Assistant" || meta.Status != "pending" {
		t.Fatalf("unexpected pairing metadata: %+v", meta)
	}

	// Approve pairing (browser receives metadata only, never plaintext token).
	rec = doReq(t, h, http.MethodPost, "/api/auth/pairing/"+startResp.UserCode+"/approve", nil, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("approve pairing = %d: %s", rec.Code, rec.Body.String())
	}
	var approveResp struct {
		UserCode      string         `json:"user_code"`
		Status        string         `json:"status"`
		Token         string         `json:"token"`
		TokenMetadata map[string]any `json:"token_metadata"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &approveResp); err != nil {
		t.Fatalf("decode approve resp: %v", err)
	}
	if approveResp.Token != "" || approveResp.Status != "approved" || approveResp.TokenMetadata == nil {
		t.Fatalf("unexpected approve resp: %s", rec.Body.String())
	}

	// Re-approving or denying an already-approved code fails with 409.
	if rec := doReq(t, h, http.MethodPost, "/api/auth/pairing/"+startResp.UserCode+"/approve", nil, adminTok); rec.Code != http.StatusConflict {
		t.Fatalf("second approve = %d, want 409", rec.Code)
	}

	// Wrong poll secret returns 401.
	if rec := doReq(t, h, http.MethodPost, "/api/auth/pairing/poll", map[string]string{
		"poll_secret": "wrong-secret",
	}, ""); rec.Code != http.StatusUnauthorized {
		t.Fatalf("wrong poll_secret = %d, want 401", rec.Code)
	}

	// First poll with valid secret returns the itm_ token once.
	rec = doReq(t, h, http.MethodPost, "/api/auth/pairing/poll", map[string]string{
		"poll_secret": startResp.PollSecret,
	}, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("approved poll = %d: %s", rec.Code, rec.Body.String())
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &pollResp); err != nil {
		t.Fatalf("decode approved poll: %v", err)
	}
	if pollResp.Status != "approved" || !strings.HasPrefix(pollResp.Token, "itm_") || pollResp.TokenName != "Home Assistant" {
		t.Fatalf("unexpected approved poll resp: %+v", pollResp)
	}

	// Second poll fails because entry was deleted upon pickup.
	if rec := doReq(t, h, http.MethodPost, "/api/auth/pairing/poll", map[string]string{
		"poll_secret": startResp.PollSecret,
	}, ""); rec.Code != http.StatusUnauthorized {
		t.Fatalf("second poll = %d, want 401", rec.Code)
	}

	// Issued token authenticates API requests.
	if rec := doReq(t, h, http.MethodGet, "/api/integrations", nil, pollResp.Token); rec.Code != http.StatusOK {
		t.Fatalf("GET /api/integrations with paired token = %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPairingDenyAndExpiration(t *testing.T) {
	srv, h, adminTok := newPairingTestServer(t)

	now := time.Date(2026, 12, 5, 19, 0, 0, 0, time.UTC)
	srv.Pairing.nowFunc = func() time.Time { return now }

	// Deny flow.
	rec := doReq(t, h, http.MethodPost, "/api/auth/pairing", map[string]string{"client_name": "HA Test"}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("start = %d", rec.Code)
	}
	var startA struct {
		UserCode   string `json:"user_code"`
		PollSecret string `json:"poll_secret"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &startA)

	rec = doReq(t, h, http.MethodPost, "/api/auth/pairing/"+startA.UserCode+"/deny", nil, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("deny = %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/pairing/poll", map[string]string{"poll_secret": startA.PollSecret}, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("poll denied = %d", rec.Code)
	}
	var pollA pairingPollResult
	_ = json.Unmarshal(rec.Body.Bytes(), &pollA)
	if pollA.Status != "denied" || pollA.Token != "" {
		t.Fatalf("expected denied without token, got %+v", pollA)
	}

	// Expiration flow.
	rec = doReq(t, h, http.MethodPost, "/api/auth/pairing", map[string]string{"client_name": "HA Expire"}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("start expire = %d", rec.Code)
	}
	var startB struct {
		UserCode   string `json:"user_code"`
		PollSecret string `json:"poll_secret"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &startB)

	now = now.Add(pairingPendingTTL + time.Second)
	if rec := doReq(t, h, http.MethodGet, "/api/auth/pairing/"+startB.UserCode, nil, adminTok); rec.Code != http.StatusNotFound {
		t.Fatalf("GET expired pairing = %d, want 404", rec.Code)
	}
	if rec := doReq(t, h, http.MethodPost, "/api/auth/pairing/"+startB.UserCode+"/approve", nil, adminTok); rec.Code != http.StatusNotFound {
		t.Fatalf("approve expired pairing = %d, want 404", rec.Code)
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/pairing/poll", map[string]string{"poll_secret": startB.PollSecret}, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("poll expired = %d", rec.Code)
	}
	var pollB pairingPollResult
	_ = json.Unmarshal(rec.Body.Bytes(), &pollB)
	if pollB.Status != "expired" || pollB.Token != "" {
		t.Fatalf("expected expired without token, got %+v", pollB)
	}
}

func TestPairingHomeAssistantTrustedHeaderAndCSRF(t *testing.T) {
	_, h := newHATestServer(t)

	rec := haRequest(t, h, http.MethodPost, "/api/auth/pairing", map[string]string{"client_name": "Home Assistant"}, "172.30.32.1:4567", nil)
	if rec.Code != http.StatusCreated {
		t.Fatalf("HA start pairing = %d: %s", rec.Code, rec.Body.String())
	}
	var startResp struct {
		UserCode   string `json:"user_code"`
		PollSecret string `json:"poll_secret"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &startResp)

	// Cross-site approval via Supervisor peer is rejected by requireAuthMiddleware.
	haHeaders := map[string]string{
		"X-Remote-User-Id":           "ha-admin-1",
		"X-Remote-User-Name":         "alice",
		"X-Remote-User-Display-Name": "Alice",
		"X-Remote-User-Groups":       "system-admin",
	}
	crossSite := map[string]string{
		"X-Remote-User-Id":     "ha-admin-1",
		"X-Remote-User-Groups": "system-admin",
		"Sec-Fetch-Site":       "cross-site",
	}
	if rec := haRequest(t, h, http.MethodPost, "/api/auth/pairing/"+startResp.UserCode+"/approve", nil, "172.30.32.2:1234", crossSite); rec.Code != http.StatusForbidden {
		t.Fatalf("cross-site approve = %d, want 403", rec.Code)
	}

	// Untrusted peer cannot approve.
	if rec := haRequest(t, h, http.MethodPost, "/api/auth/pairing/"+startResp.UserCode+"/approve", nil, "10.0.0.5:1234", haHeaders); rec.Code != http.StatusForbidden {
		t.Fatalf("untrusted approve = %d, want 403", rec.Code)
	}

	// Trusted Supervisor peer approves and mints token for provisioned HA user.
	rec = haRequest(t, h, http.MethodPost, "/api/auth/pairing/"+startResp.UserCode+"/approve", nil, "172.30.32.2:1234", haHeaders)
	if rec.Code != http.StatusOK {
		t.Fatalf("trusted HA approve = %d: %s", rec.Code, rec.Body.String())
	}

	rec = haRequest(t, h, http.MethodPost, "/api/auth/pairing/poll", map[string]string{"poll_secret": startResp.PollSecret}, "172.30.32.1:4567", nil)
	var pollResp pairingPollResult
	_ = json.Unmarshal(rec.Body.Bytes(), &pollResp)
	if pollResp.Status != "approved" || !strings.HasPrefix(pollResp.Token, "itm_") {
		t.Fatalf("HA poll resp = %+v", pollResp)
	}

	// Token works from non-Supervisor peer in HA mode.
	rec = doReq(t, h, http.MethodGet, "/api/integrations", nil, pollResp.Token)
	if rec.Code != http.StatusOK {
		t.Fatalf("HA API with paired token = %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPairingRateLimitsValidationAndDemoMode(t *testing.T) {
	srv, h, _ := newPairingTestServer(t)

	// Blank client_name is rejected with 422.
	if rec := doReq(t, h, http.MethodPost, "/api/auth/pairing", map[string]string{"client_name": "   "}, ""); rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("blank client_name = %d, want 422", rec.Code)
	}

	// Rate limits on start and poll.
	srv.PairingStartLimiter = newLoginRateLimiter(2, time.Minute)
	srv.PairingPollLimiter = newLoginRateLimiter(2, time.Minute)

	for i := 0; i < 2; i++ {
		req := httptest.NewRequest(http.MethodPost, "/api/auth/pairing", strings.NewReader(`{"client_name":"Test"}`))
		req.Header.Set("Content-Type", "application/json")
		req.RemoteAddr = "192.0.2.10:1234"
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusCreated {
			t.Fatalf("start %d = %d", i, rec.Code)
		}
	}
	req := httptest.NewRequest(http.MethodPost, "/api/auth/pairing", strings.NewReader(`{"client_name":"Test"}`))
	req.Header.Set("Content-Type", "application/json")
	req.RemoteAddr = "192.0.2.10:1234"
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("rate-limited start = %d, want 429", rec.Code)
	}

	for i := 0; i < 2; i++ {
		pReq := httptest.NewRequest(http.MethodPost, "/api/auth/pairing/poll", strings.NewReader(`{"poll_secret":"missing"}`))
		pReq.Header.Set("Content-Type", "application/json")
		pReq.RemoteAddr = "192.0.2.11:1234"
		pRec := httptest.NewRecorder()
		h.ServeHTTP(pRec, pReq)
		if pRec.Code != http.StatusUnauthorized {
			t.Fatalf("poll %d = %d", i, pRec.Code)
		}
	}
	pReq := httptest.NewRequest(http.MethodPost, "/api/auth/pairing/poll", strings.NewReader(`{"poll_secret":"missing"}`))
	pReq.Header.Set("Content-Type", "application/json")
	pReq.RemoteAddr = "192.0.2.11:1234"
	pRec := httptest.NewRecorder()
	h.ServeHTTP(pRec, pReq)
	if pRec.Code != http.StatusTooManyRequests {
		t.Fatalf("rate-limited poll = %d, want 429", pRec.Code)
	}

	// Demo mode disables all pairing endpoints with 403.
	connDemo, err := db.Open(filepath.Join(t.TempDir(), "demo.db"))
	if err != nil {
		t.Fatalf("open demo db: %v", err)
	}
	t.Cleanup(func() { _ = connDemo.Close() })
	demoSrv := NewServer(connDemo, nil)
	mgr, err := demo.NewManager(connDemo, time.Hour)
	if err != nil {
		t.Fatalf("new demo manager: %v", err)
	}
	demoSrv.EnableDemoMode(mgr)
	demoH := demoSrv.Handler()

	for _, tc := range []struct {
		method, path string
		body         any
	}{
		{http.MethodPost, "/api/auth/pairing", map[string]string{"client_name": "HA"}},
		{http.MethodPost, "/api/auth/pairing/poll", map[string]string{"poll_secret": "x"}},
		{http.MethodGet, "/api/auth/pairing/ABCD-EFGH", nil},
		{http.MethodPost, "/api/auth/pairing/ABCD-EFGH/approve", nil},
		{http.MethodPost, "/api/auth/pairing/ABCD-EFGH/deny", nil},
	} {
		r := doReq(t, demoH, tc.method, tc.path, tc.body, "")
		if r.Code != http.StatusForbidden {
			t.Fatalf("demo %s %s = %d, want 403", tc.method, tc.path, r.Code)
		}
	}
}
