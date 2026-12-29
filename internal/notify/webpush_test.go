package notify

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"itemized/internal/db"
)

const (
	testP256DH = "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U"
	testAuth   = "BTBZMqHH6r4Tts7J_aSIgg"
)

func openNotifyUnitDB(t *testing.T) (*Store, int64) {
	t.Helper()
	conn, err := db.Open(filepath.Join(t.TempDir(), "notify-ssrf.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	now := db.NowUTC()
	res, err := conn.Exec(`INSERT INTO users (email, password_hash, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
		"user@home.local", "hash", "member", now, now)
	if err != nil {
		t.Fatalf("insert user: %v", err)
	}
	uid, err := res.LastInsertId()
	if err != nil {
		t.Fatalf("last insert id: %v", err)
	}
	return NewStore(conn), uid
}

func TestValidateWebPushEndpoint(t *testing.T) {
	valid := []string{
		"https://fcm.googleapis.com/fcm/send/abc123",
		"https://web.push.apple.com/sub/xyz",
		"https://updates.push.services.mozilla.com/wpush/v2/token",
		"https://93.184.216.34:8443/push",
	}
	for _, ep := range valid {
		got, err := ValidateWebPushEndpoint(ep)
		if err != nil {
			t.Errorf("ValidateWebPushEndpoint(%q) unexpected error: %v", ep, err)
		}
		if got != ep {
			t.Errorf("ValidateWebPushEndpoint(%q) = %q, want %q", ep, got, ep)
		}
	}

	invalid := []string{
		"",
		"http://127.0.0.1.evil.com/push",
		"http://localhost.evil.com/push",
		"http://localhost:8080/push",
		"http://127.0.0.1/push",
		"http://fcm.googleapis.com/push",
		"https://localhost/push",
		"https://sub.localhost/push",
		"https://127.0.0.1/push",
		"https://10.0.0.5/push",
		"https://192.168.1.10/push",
		"https://172.16.0.1/push",
		"https://169.254.169.254/latest/meta-data",
		"https://100.64.0.1/push",
		"https://100.100.100.100/push",
		"https://[::ffff:100.64.0.1]/push",
		"https://192.0.2.1/push",
		"https://198.18.0.1/push",
		"https://198.51.100.10:8443/push",
		"https://203.0.113.5/push",
		"https://240.0.0.1/push",
		"https://[::1]/push",
		"https://[::ffff:127.0.0.1]/push",
		"https://[::ffff:169.254.169.254]/push",
		"https://0.0.0.0/push",
		"https://224.0.0.1/push",
		"https://[fc00::1]/push",
		"https://[fe80::1]/push",
		"https://[100::1]/push",
		"https://[2001:db8::1]/push",
		"https://[64:ff9b::10.0.0.1]/push",
		"https://user:pass@fcm.googleapis.com/push",
		"https://fcm.googleapis.com/push#frag",
		"https://fcm.googleapis.com:99999/push",
		"ftp://fcm.googleapis.com/push",
	}
	for _, ep := range invalid {
		if _, err := ValidateWebPushEndpoint(ep); err == nil {
			t.Errorf("ValidateWebPushEndpoint(%q) expected error, got nil", ep)
		}
	}
}

func TestUpsertWebPushTargetRejectsUnsafeEndpoints(t *testing.T) {
	store, uid := openNotifyUnitDB(t)
	ctx := context.Background()

	for _, ep := range []string{
		"http://127.0.0.1.evil.com/push",
		"http://localhost:8080/push",
		"http://127.0.0.1/push",
		"https://169.254.169.254/latest/meta-data",
		"https://10.0.0.1/push",
		"https://[::ffff:127.0.0.1]/push",
	} {
		_, err := store.UpsertWebPushTarget(ctx, uid, "Bad", WebPushConfig{
			Endpoint: ep,
			P256DH:   testP256DH,
			Auth:     testAuth,
		})
		if !errors.Is(err, ErrInvalidTarget) {
			t.Errorf("UpsertWebPushTarget(%q) err = %v, want ErrInvalidTarget", ep, err)
		}
	}
}

func TestSafeWebPushDialContextBlocksNonPublicIPs(t *testing.T) {
	ctx := context.Background()
	for _, addr := range []string{
		"127.0.0.1:443",
		"169.254.169.254:80",
		"10.0.0.1:443",
		"192.168.1.1:443",
		"100.64.0.1:443",
		"100.100.100.100:443",
		"[::ffff:100.64.0.1]:443",
		"198.18.0.1:443",
		"[2001:db8::1]:443",
		"[64:ff9b::10.0.0.1]:443",
		"[::1]:443",
		"[::ffff:127.0.0.1]:443",
		"[::ffff:169.254.169.254]:443",
		"0.0.0.0:443",
	} {
		conn, err := safeWebPushDialContext(ctx, "tcp", addr)
		if conn != nil {
			_ = conn.Close()
		}
		if err == nil {
			t.Errorf("safeWebPushDialContext(%q) expected error, got nil", addr)
		}
	}
}

func TestWebPushChannelRejectsRedirects(t *testing.T) {
	store, uid := openNotifyUnitDB(t)
	store.AllowInsecureEndpointsForTest = true
	ctx := context.Background()

	var targetHit atomic.Bool
	secretTarget := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		targetHit.Store(true)
		w.WriteHeader(http.StatusOK)
	}))
	t.Cleanup(secretTarget.Close)

	redirector := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, secretTarget.URL+"/secret", http.StatusFound)
	}))
	t.Cleanup(redirector.Close)

	_, err := store.UpsertWebPushTarget(ctx, uid, "Redirect", WebPushConfig{
		Endpoint: redirector.URL + "/push",
		P256DH:   testP256DH,
		Auth:     testAuth,
	})
	if err != nil {
		t.Fatalf("upsert target: %v", err)
	}
	targets, err := store.ListTargets(ctx, uid)
	if err != nil || len(targets) != 1 {
		t.Fatalf("list targets: %v (%d)", err, len(targets))
	}

	// Default client must configure CheckRedirect that rejects redirects.
	defaultCh := NewWebPushChannel(store)
	defaultClient, ok := defaultCh.HTTPClient.(*http.Client)
	if !ok || defaultClient.CheckRedirect == nil {
		t.Fatalf("expected default WebPushChannel HTTPClient with CheckRedirect")
	}

	client := redirector.Client()
	client.CheckRedirect = defaultClient.CheckRedirect
	ch := &WebPushChannel{
		Store:                         store,
		HTTPClient:                    client,
		AllowInsecureEndpointsForTest: true,
	}
	err = ch.Send(ctx, targets[0], Message{Topic: TopicTest, Title: "T", Body: "B", URL: "/"})
	if err == nil {
		t.Fatalf("expected redirect error, got nil")
	}
	if targetHit.Load() {
		t.Fatalf("redirect target was contacted")
	}
}

func TestWebPushChannelRejectsPreexistingUnsafeDBRowOnSend(t *testing.T) {
	store, uid := openNotifyUnitDB(t)
	ctx := context.Background()

	var hit atomic.Bool
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hit.Store(true)
		w.WriteHeader(http.StatusOK)
	}))
	t.Cleanup(ts.Close)

	rawCfg, _ := json.Marshal(WebPushConfig{
		Endpoint: ts.URL + "/push",
		P256DH:   testP256DH,
		Auth:     testAuth,
	})
	now := db.NowUTC()
	if _, err := store.db.ExecContext(ctx, `
		INSERT INTO notification_targets (user_id, channel, label, config_json, dedupe_key, created_at)
		VALUES (?, ?, ?, ?, ?, ?)
	`, uid, ChannelWebPush, "Legacy", string(rawCfg), "legacy-key", now); err != nil {
		t.Fatalf("insert legacy row: %v", err)
	}
	targets, err := store.ListTargets(ctx, uid)
	if err != nil || len(targets) != 1 {
		t.Fatalf("list targets: %v (%d)", err, len(targets))
	}

	ch := NewWebPushChannel(store)
	err = ch.Send(ctx, targets[0], Message{Topic: TopicTest, Title: "T", Body: "B", URL: "/"})
	if !errors.Is(err, ErrInvalidTarget) {
		t.Fatalf("Send legacy unsafe target err = %v, want ErrInvalidTarget", err)
	}
	if hit.Load() {
		t.Fatalf("unsafe legacy endpoint was contacted")
	}
}

func TestWebPushChannelSanitizesNon2xxErrorBody(t *testing.T) {
	store, uid := openNotifyUnitDB(t)
	store.AllowInsecureEndpointsForTest = true
	ctx := context.Background()

	const secretBody = "SECRET_INTERNAL_TOKEN_12345"
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
		_, _ = w.Write([]byte(secretBody))
	}))
	t.Cleanup(ts.Close)

	_, err := store.UpsertWebPushTarget(ctx, uid, "Failing", WebPushConfig{
		Endpoint: ts.URL + "/fail",
		P256DH:   testP256DH,
		Auth:     testAuth,
	})
	if err != nil {
		t.Fatalf("upsert target: %v", err)
	}

	ch := NewWebPushChannel(store)
	ch.HTTPClient = ts.Client()
	ch.AllowInsecureEndpointsForTest = true
	disp := NewDispatcher(store, ch)

	res, err := disp.SendToUser(ctx, uid, Message{Topic: TopicTest, Title: "T", Body: "B", URL: "/"})
	if err != nil {
		t.Fatalf("SendToUser: %v", err)
	}
	if res.Failed != 1 {
		t.Fatalf("expected Failed=1, got %+v", res)
	}

	summaries, err := store.ListTargetSummaries(ctx, uid)
	if err != nil || len(summaries) != 1 {
		t.Fatalf("list summaries: %v (%d)", err, len(summaries))
	}
	if summaries[0].LastError == nil {
		t.Fatalf("expected LastError to be populated")
	}
	if !strings.Contains(*summaries[0].LastError, "500") {
		t.Fatalf("expected LastError to contain status 500, got %q", *summaries[0].LastError)
	}
	if strings.Contains(*summaries[0].LastError, secretBody) {
		t.Fatalf("LastError leaked upstream response body: %q", *summaries[0].LastError)
	}
}

func TestWebPushHTTPClientProxyRouting(t *testing.T) {
	t.Run("direct mode blocks CGNAT and loopback", func(t *testing.T) {
		client := newWebPushHTTPClientWithProxy(func(*http.Request) (*url.URL, error) {
			return nil, nil
		})
		for _, target := range []string{"http://100.64.0.1/push", "http://127.0.0.1:1/push"} {
			req, err := http.NewRequest(http.MethodPost, target, nil)
			if err != nil {
				t.Fatalf("new request: %v", err)
			}
			resp, err := client.Do(req)
			if resp != nil {
				_ = resp.Body.Close()
			}
			if err == nil || !strings.Contains(err.Error(), "not allowed") {
				t.Fatalf("direct Do(%q) err = %v, want error containing 'not allowed'", target, err)
			}
		}
	})

	t.Run("proxied HTTP request dials private-IP proxy", func(t *testing.T) {
		var seenTarget atomic.Value
		proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			seenTarget.Store(r.URL.String())
			w.WriteHeader(http.StatusCreated)
		}))
		t.Cleanup(proxy.Close)

		proxyURL, err := url.Parse(proxy.URL)
		if err != nil {
			t.Fatalf("parse proxy url: %v", err)
		}
		client := newWebPushHTTPClientWithProxy(func(*http.Request) (*url.URL, error) {
			return proxyURL, nil
		})

		req, err := http.NewRequest(http.MethodPost, "http://push.example.test/send", nil)
		if err != nil {
			t.Fatalf("new request: %v", err)
		}
		resp, err := client.Do(req)
		if err != nil {
			t.Fatalf("proxied HTTP Do failed: %v", err)
		}
		_ = resp.Body.Close()
		if resp.StatusCode != http.StatusCreated {
			t.Fatalf("status = %d, want %d", resp.StatusCode, http.StatusCreated)
		}
		if got, _ := seenTarget.Load().(string); got != "http://push.example.test/send" {
			t.Fatalf("proxy saw URL %q, want %q", got, "http://push.example.test/send")
		}
	})

	t.Run("proxied HTTPS CONNECT dials private-IP proxy", func(t *testing.T) {
		var connectHit atomic.Bool
		var connectHost atomic.Value
		proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method == http.MethodConnect {
				connectHit.Store(true)
				connectHost.Store(r.Host)
				w.WriteHeader(http.StatusBadGateway)
				return
			}
			w.WriteHeader(http.StatusBadRequest)
		}))
		t.Cleanup(proxy.Close)

		proxyURL, err := url.Parse(proxy.URL)
		if err != nil {
			t.Fatalf("parse proxy url: %v", err)
		}
		client := newWebPushHTTPClientWithProxy(func(*http.Request) (*url.URL, error) {
			return proxyURL, nil
		})

		req, err := http.NewRequest(http.MethodPost, "https://fcm.googleapis.com/fcm/send/test", nil)
		if err != nil {
			t.Fatalf("new request: %v", err)
		}
		resp, err := client.Do(req)
		if resp != nil {
			_ = resp.Body.Close()
		}
		if err == nil {
			t.Fatalf("expected error from 502 CONNECT response, got nil")
		}
		if strings.Contains(err.Error(), "not allowed") {
			t.Fatalf("proxy dial was unexpectedly rejected by ValidatePublicIP: %v", err)
		}
		if !connectHit.Load() {
			t.Fatalf("expected proxy to receive HTTP CONNECT request")
		}
		if got, _ := connectHost.Load().(string); got != "fcm.googleapis.com:443" {
			t.Fatalf("CONNECT host = %q, want %q", got, "fcm.googleapis.com:443")
		}
	})

	t.Run("redirect over proxy is rejected", func(t *testing.T) {
		var secondHit atomic.Bool
		proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if strings.Contains(r.URL.Path, "secret") {
				secondHit.Store(true)
				w.WriteHeader(http.StatusOK)
				return
			}
			http.Redirect(w, r, "http://push.example.test/secret", http.StatusFound)
		}))
		t.Cleanup(proxy.Close)

		proxyURL, err := url.Parse(proxy.URL)
		if err != nil {
			t.Fatalf("parse proxy url: %v", err)
		}
		client := newWebPushHTTPClientWithProxy(func(*http.Request) (*url.URL, error) {
			return proxyURL, nil
		})

		req, err := http.NewRequest(http.MethodPost, "http://push.example.test/start", nil)
		if err != nil {
			t.Fatalf("new request: %v", err)
		}
		resp, err := client.Do(req)
		if resp != nil {
			_ = resp.Body.Close()
		}
		if err == nil || !strings.Contains(err.Error(), "web push redirects are not allowed") {
			t.Fatalf("redirect err = %v, want 'web push redirects are not allowed'", err)
		}
		if secondHit.Load() {
			t.Fatalf("redirect target was contacted over proxy")
		}
	})
}
