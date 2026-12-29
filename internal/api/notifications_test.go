package api_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"itemized/internal/api"
	"itemized/internal/db"
	"itemized/internal/demo"
	"itemized/internal/notify"
)

type stubPushChannel struct {
	sent int
}

func (s *stubPushChannel) Type() string { return notify.ChannelWebPush }
func (s *stubPushChannel) Send(_ context.Context, _ notify.Target, _ notify.Message) error {
	s.sent++
	return nil
}

func TestNotificationsAPIFlow(t *testing.T) {
	conn, err := db.Open(filepath.Join(t.TempDir(), "notify-api.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	staticFS := fstest.MapFS{
		"index.html": {Data: []byte("<html></html>")},
		"sw.js":      {Data: []byte("// sw")},
	}
	srv := api.NewServer(conn, staticFS)
	stub := &stubPushChannel{}
	srv.NotifyDispatcher.Register(stub)

	ts := httptest.NewServer(srv.Handler())
	t.Cleanup(ts.Close)

	// Verify /sw.js has Cache-Control: no-cache
	swResp, err := http.Get(ts.URL + "/sw.js")
	if err != nil {
		t.Fatalf("GET /sw.js: %v", err)
	}
	_ = swResp.Body.Close()
	if swResp.StatusCode != http.StatusOK || swResp.Header.Get("Cache-Control") != "no-cache" {
		t.Fatalf("expected 200 with Cache-Control: no-cache for /sw.js, got %d %q", swResp.StatusCode, swResp.Header.Get("Cache-Control"))
	}

	// Setup admin user (User A)
	setupResp, err := http.Post(ts.URL+"/api/auth/setup", "application/json", strings.NewReader(`{"email":"admin@example.com","password":"password123"}`))
	if err != nil || setupResp.StatusCode != http.StatusCreated {
		t.Fatalf("setup failed: err=%v resp=%v", err, setupResp)
	}
	adminCookies := setupResp.Cookies()
	_ = setupResp.Body.Close()

	doReq := func(method, path, body string, cookies []*http.Cookie) *http.Response {
		t.Helper()
		req, err := http.NewRequest(method, ts.URL+path, strings.NewReader(body))
		if err != nil {
			t.Fatalf("new req: %v", err)
		}
		if body != "" {
			req.Header.Set("Content-Type", "application/json")
		}
		for _, c := range cookies {
			req.AddCookie(c)
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatalf("do req %s %s: %v", method, path, err)
		}
		return resp
	}

	// Create second user (User B) and login
	resp := doReq("POST", "/api/users", `{"email":"member@example.com","password":"password123","role":"member"}`, adminCookies)
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("create member status = %d", resp.StatusCode)
	}
	_ = resp.Body.Close()

	loginResp, err := http.Post(ts.URL+"/api/auth/login", "application/json", strings.NewReader(`{"email":"member@example.com","password":"password123"}`))
	if err != nil || loginResp.StatusCode != http.StatusOK {
		t.Fatalf("member login failed: %v", err)
	}
	memberCookies := loginResp.Cookies()
	_ = loginResp.Body.Close()

	// 1. Config exposes VAPID public key idempotently
	cfgResp1 := doReq("GET", "/api/notifications/config", "", adminCookies)
	var cfg1 struct {
		Enabled        bool   `json:"enabled"`
		VAPIDPublicKey string `json:"vapid_public_key"`
		Timezone       string `json:"timezone"`
	}
	_ = json.NewDecoder(cfgResp1.Body).Decode(&cfg1)
	_ = cfgResp1.Body.Close()
	if !cfg1.Enabled || cfg1.VAPIDPublicKey == "" || cfg1.Timezone == "" {
		t.Fatalf("unexpected config: %+v", cfg1)
	}

	cfgResp2 := doReq("GET", "/api/notifications/config", "", memberCookies)
	var cfg2 struct {
		VAPIDPublicKey string `json:"vapid_public_key"`
	}
	_ = json.NewDecoder(cfgResp2.Body).Decode(&cfg2)
	_ = cfgResp2.Body.Close()
	if cfg1.VAPIDPublicKey != cfg2.VAPIDPublicKey {
		t.Fatalf("VAPID public key changed between requests")
	}

	// 2. Preferences validation & update
	for _, badBody := range []string{
		`{"expiration_digest_time":"25:99"}`,
		`{"shopping_list_digest_time":"8:30 AM"}`,
		`{"expiration_days":[-1]}`,
		`{"shopping_list_days":[7]}`,
	} {
		badPref := doReq("PATCH", "/api/notifications/preferences", badBody, adminCookies)
		_ = badPref.Body.Close()
		if badPref.StatusCode != http.StatusUnprocessableEntity {
			t.Fatalf("expected 422 for %s, got %d", badBody, badPref.StatusCode)
		}
	}

	type prefsResp struct {
		ExpirationEnabled      bool   `json:"expiration_enabled"`
		ExpirationDigestTime   string `json:"expiration_digest_time"`
		ExpirationDays         []int  `json:"expiration_days"`
		ShoppingListEnabled    bool   `json:"shopping_list_enabled"`
		ShoppingListDigestTime string `json:"shopping_list_digest_time"`
		ShoppingListDays       []int  `json:"shopping_list_days"`
	}

	okPref := doReq("PATCH", "/api/notifications/preferences", `{
		"expiration_enabled":true,
		"expiration_digest_time":"08:00",
		"expiration_days":[0,1,2,3,4,5,6],
		"shopping_list_enabled":true,
		"shopping_list_digest_time":"17:30",
		"shopping_list_days":[6,5,5]
	}`, adminCookies)
	var prefOut prefsResp
	_ = json.NewDecoder(okPref.Body).Decode(&prefOut)
	_ = okPref.Body.Close()
	if okPref.StatusCode != http.StatusOK ||
		!prefOut.ExpirationEnabled || prefOut.ExpirationDigestTime != "08:00" || !reflect.DeepEqual(prefOut.ExpirationDays, []int{0, 1, 2, 3, 4, 5, 6}) ||
		!prefOut.ShoppingListEnabled || prefOut.ShoppingListDigestTime != "17:30" || !reflect.DeepEqual(prefOut.ShoppingListDays, []int{5, 6}) {
		t.Fatalf("unexpected updated prefs: status=%d body=%+v", okPref.StatusCode, prefOut)
	}

	// Disable via toggle preserves days, re-enable restores them
	disPref := doReq("PATCH", "/api/notifications/preferences", `{"shopping_list_enabled":false}`, adminCookies)
	var disOut prefsResp
	_ = json.NewDecoder(disPref.Body).Decode(&disOut)
	_ = disPref.Body.Close()
	if disOut.ShoppingListEnabled || !reflect.DeepEqual(disOut.ShoppingListDays, []int{5, 6}) {
		t.Fatalf("expected shopping_list_days preserved on disable, got %+v", disOut)
	}

	rePref := doReq("PATCH", "/api/notifications/preferences", `{"shopping_list_enabled":true}`, adminCookies)
	var reOut prefsResp
	_ = json.NewDecoder(rePref.Body).Decode(&reOut)
	_ = rePref.Body.Close()
	if !reOut.ShoppingListEnabled || !reflect.DeepEqual(reOut.ShoppingListDays, []int{5, 6}) {
		t.Fatalf("expected shopping_list_days restored on re-enable, got %+v", reOut)
	}

	// Empty days disables even when enabled=true is requested; re-enable restores all 7 days
	emptyPref := doReq("PATCH", "/api/notifications/preferences", `{"shopping_list_days":[],"shopping_list_enabled":true}`, adminCookies)
	var emptyOut prefsResp
	_ = json.NewDecoder(emptyPref.Body).Decode(&emptyOut)
	_ = emptyPref.Body.Close()
	if emptyOut.ShoppingListEnabled || len(emptyOut.ShoppingListDays) != 0 {
		t.Fatalf("expected empty days to disable digest, got %+v", emptyOut)
	}

	restorePref := doReq("PATCH", "/api/notifications/preferences", `{"shopping_list_enabled":true}`, adminCookies)
	var restoreOut prefsResp
	_ = json.NewDecoder(restorePref.Body).Decode(&restoreOut)
	_ = restorePref.Body.Close()
	if !restoreOut.ShoppingListEnabled || !reflect.DeepEqual(restoreOut.ShoppingListDays, []int{0, 1, 2, 3, 4, 5, 6}) {
		t.Fatalf("expected all 7 days restored on re-enable from empty, got %+v", restoreOut)
	}

	// 3. Test notification with no targets -> 422
	noTargetTest := doReq("POST", "/api/notifications/test", "", adminCookies)
	_ = noTargetTest.Body.Close()
	if noTargetTest.StatusCode != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 with no enrolled targets, got %d", noTargetTest.StatusCode)
	}

	// 4. Enroll target & send test
	createTarget := doReq("POST", "/api/notifications/targets", `{
		"channel":"web_push",
		"label":"iPhone",
		"endpoint":"https://web.push.apple.com/sub/123",
		"p256dh":"pubKeyValue",
		"auth":"authSecretValue"
	}`, adminCookies)
	var targetOut notify.TargetSummary
	_ = json.NewDecoder(createTarget.Body).Decode(&targetOut)
	_ = createTarget.Body.Close()
	if createTarget.StatusCode != http.StatusCreated || targetOut.ID == 0 || targetOut.Label != "iPhone" || len(targetOut.DedupeKey) != 64 {
		t.Fatalf("unexpected create target: status=%d body=%+v", createTarget.StatusCode, targetOut)
	}

	// List targets returns dedupe_key without exposing raw keys
	listResp := doReq("GET", "/api/notifications/targets", "", adminCookies)
	var listOut struct {
		Targets []notify.TargetSummary `json:"targets"`
	}
	_ = json.NewDecoder(listResp.Body).Decode(&listOut)
	_ = listResp.Body.Close()
	if listResp.StatusCode != http.StatusOK || len(listOut.Targets) != 1 || listOut.Targets[0].DedupeKey != targetOut.DedupeKey {
		t.Fatalf("unexpected list targets: status=%d body=%+v", listResp.StatusCode, listOut)
	}

	// Member cannot delete admin's target -> 404
	forbiddenDel := doReq("DELETE", "/api/notifications/targets/1", "", memberCookies)
	_ = forbiddenDel.Body.Close()
	if forbiddenDel.StatusCode != http.StatusNotFound {
		t.Fatalf("expected 404 deleting another user's target, got %d", forbiddenDel.StatusCode)
	}

	// Test notification succeeds
	testResp := doReq("POST", "/api/notifications/test", "", adminCookies)
	var testOut notify.DeliveryResult
	_ = json.NewDecoder(testResp.Body).Decode(&testOut)
	_ = testResp.Body.Close()
	if testResp.StatusCode != http.StatusOK || testOut.Sent != 1 || stub.sent != 1 {
		t.Fatalf("unexpected test notification result: status=%d out=%+v stub=%d", testResp.StatusCode, testOut, stub.sent)
	}

	// Unsafe / spoofed push endpoints are rejected with 422
	for _, badEndpoint := range []string{
		"http://127.0.0.1.evil.com/push",
		"http://localhost:8080/push",
		"http://127.0.0.1/push",
		"https://169.254.169.254/latest/meta-data",
		"https://10.0.0.1/push",
		"https://[::ffff:127.0.0.1]/push",
	} {
		badResp := doReq("POST", "/api/notifications/targets", `{"channel":"web_push","label":"Bad","endpoint":"`+badEndpoint+`","p256dh":"pub","auth":"sec"}`, memberCookies)
		_ = badResp.Body.Close()
		if badResp.StatusCode != http.StatusUnprocessableEntity {
			t.Fatalf("POST /api/notifications/targets with %q expected 422, got %d", badEndpoint, badResp.StatusCode)
		}
	}
}

func TestNotificationsBlockedInDemoMode(t *testing.T) {
	conn, err := db.Open(filepath.Join(t.TempDir(), "notify-demo.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	mgr, err := demo.NewManager(conn, time.Hour)
	if err != nil {
		t.Fatalf("new demo manager: %v", err)
	}
	srv := api.NewServer(conn, nil)
	srv.EnableDemoMode(mgr)

	ts := httptest.NewServer(srv.Handler())
	t.Cleanup(ts.Close)

	for _, tc := range []struct {
		method string
		path   string
		body   string
	}{
		{"POST", "/api/notifications/targets", `{"endpoint":"https://example.com","p256dh":"a","auth":"b"}`},
		{"DELETE", "/api/notifications/targets/1", ""},
		{"POST", "/api/notifications/test", ""},
		{"PATCH", "/api/notifications/preferences", `{"expiration_enabled":true}`},
	} {
		req, _ := http.NewRequest(tc.method, ts.URL+tc.path, strings.NewReader(tc.body))
		req.Header.Set("Content-Type", "application/json")
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatalf("%s %s: %v", tc.method, tc.path, err)
		}
		_ = resp.Body.Close()
		if resp.StatusCode != http.StatusForbidden {
			t.Fatalf("demo mode %s %s: expected 403, got %d", tc.method, tc.path, resp.StatusCode)
		}
	}
}
