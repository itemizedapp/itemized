package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"

	"itemized/internal/auth"
	"itemized/internal/basepath"
	"itemized/internal/db"
)

const subpathIndex = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="./favicon.svg" />
    <link rel="apple-touch-icon" sizes="180x180" href="./apple-touch-icon.png" />
    <link rel="manifest" href="./manifest.json" />
    <script type="module" crossorigin src="./assets/index-abc.js"></script>
    <link rel="stylesheet" crossorigin href="./assets/index-abc.css" />
  </head>
  <body>
    <div id="root">itemized-spa</div>
  </body>
</html>`

func newSubpathServer(t *testing.T, base string, trustHeader bool) (*Server, http.Handler) {
	t.Helper()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	spaFS := fstest.MapFS{
		"index.html":               {Data: []byte(subpathIndex)},
		"assets/index-abc.js":      {Data: []byte("console.log('app')")},
		"assets/index-abc.css":     {Data: []byte("body{}")},
		"assets/zxing_reader.wasm": {Data: []byte{0x00, 0x61, 0x73, 0x6d}},
		"favicon.svg":              {Data: []byte("<svg></svg>")},
		"apple-touch-icon.png":     {Data: []byte("png")},
		"manifest.json":            {Data: []byte(`{"name":"itemized"}`)},
		"sw.js":                    {Data: []byte("// sw")},
	}
	srv := NewServer(conn, spaFS)
	srv.BasePath = base
	srv.TrustIngressHeader = trustHeader
	return srv, srv.Handler()
}

func requestWithPrefix(t *testing.T, h http.Handler, method, path, ingress string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, nil)
	if ingress != "" {
		req.Header.Set("X-Ingress-Path", ingress)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestSubpathRoutingWiring(t *testing.T) {
	_, h := newSubpathServer(t, "/itemized", false)

	cases := []struct {
		path        string
		wantStatus  int
		wantType    string
		wantBody    string
		description string
	}{
		{"/up", http.StatusOK, "application/json", `"status":"ok"`, "unprefixed health"},
		{"/itemized/up", http.StatusOK, "application/json", `"status":"ok"`, "prefixed health"},
		{"/api/auth/status", http.StatusOK, "application/json", `"initialized"`, "unprefixed public API"},
		{"/itemized/api/auth/status", http.StatusOK, "application/json", `"initialized"`, "prefixed public API"},
		{"/itemized/assets/index-abc.js", http.StatusOK, "", "console.log", "prefixed static file"},
		{"/itemized/products/42", http.StatusOK, "text/html", "itemized-spa", "prefixed deep SPA route"},
		{"/itemizedevil/api/auth/status", http.StatusOK, "text/html", "itemized-spa", "segment boundary is not stripped"},
	}
	for _, tc := range cases {
		rec := requestWithPrefix(t, h, http.MethodGet, tc.path, "")
		if rec.Code != tc.wantStatus {
			t.Errorf("%s: GET %s status=%d, want %d", tc.description, tc.path, rec.Code, tc.wantStatus)
			continue
		}
		if tc.wantType != "" && !strings.HasPrefix(rec.Header().Get("Content-Type"), tc.wantType) {
			t.Errorf("%s: content-type=%q, want %q", tc.description, rec.Header().Get("Content-Type"), tc.wantType)
		}
		if !strings.Contains(rec.Body.String(), tc.wantBody) {
			t.Errorf("%s: body missing %q: %s", tc.description, tc.wantBody, rec.Body.String())
		}
	}
}

func TestSubpathProtectedAPIAndCookiePath(t *testing.T) {
	_, h := newSubpathServer(t, "/itemized", false)

	rec := doReq(t, h, http.MethodPost, "/itemized/api/auth/setup", map[string]any{
		"email": "admin@home.local", "password": "password123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup status=%d: %s", rec.Code, rec.Body.String())
	}
	cookies := rec.Result().Cookies()
	if len(cookies) != 1 || cookies[0].Path != "/itemized" {
		t.Fatalf("setup cookie path = %+v, want /itemized", cookies)
	}

	rec = doReq(t, h, http.MethodPost, "/itemized/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("login status=%d: %s", rec.Code, rec.Body.String())
	}
	var login struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &login)

	rec = doReq(t, h, http.MethodGet, "/itemized/api/auth/me", nil, login.Token)
	if rec.Code != http.StatusOK {
		t.Fatalf("prefixed bearer me status=%d: %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodPost, "/itemized/api/auth/logout", nil, "")
	logoutCookies := rec.Result().Cookies()
	if len(logoutCookies) != 1 || logoutCookies[0].Path != "/itemized" || logoutCookies[0].MaxAge != -1 {
		t.Fatalf("logout cookie = %+v, want cleared path /itemized", logoutCookies)
	}
}

func TestSubpathCookiePathRoot(t *testing.T) {
	_, h := newSubpathServer(t, "/", false)
	rec := doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email": "admin@home.local", "password": "password123",
	}, "")
	cookies := rec.Result().Cookies()
	if len(cookies) != 1 || cookies[0].Path != "/" {
		t.Fatalf("root cookie path = %+v, want /", cookies)
	}
}

func TestSubpathSPAShellTransformation(t *testing.T) {
	_, h := newSubpathServer(t, "/itemized", false)
	rec := requestWithPrefix(t, h, http.MethodGet, "/itemized/products/42", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status=%d", rec.Code)
	}
	body := rec.Body.String()

	if !strings.Contains(body, `<meta name="itemized-base-path" content="/itemized">`) {
		t.Errorf("missing base meta: %s", body)
	}
	for _, want := range []string{
		`href="/itemized/favicon.svg"`,
		`href="/itemized/apple-touch-icon.png"`,
		`href="/itemized/manifest.json"`,
		`src="/itemized/assets/index-abc.js"`,
		`href="/itemized/assets/index-abc.css"`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("missing %q in shell: %s", want, body)
		}
	}
	if strings.Contains(body, `"./`) {
		t.Errorf("relative reference was not rewritten: %s", body)
	}
	if strings.Contains(strings.ToLower(body), "<base ") {
		t.Errorf("shell must not inject a <base> element: %s", body)
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-store" {
		t.Errorf("Cache-Control=%q, want no-store", got)
	}
	if got := rec.Header().Get("Vary"); got != "X-Ingress-Path" {
		t.Errorf("Vary=%q, want X-Ingress-Path", got)
	}
	if got := rec.Header().Get("Content-Type"); got != "text/html; charset=utf-8" {
		t.Errorf("Content-Type=%q", got)
	}
}

func TestSubpathDynamicIngressShell(t *testing.T) {
	_, h := newSubpathServer(t, "/itemized", true)

	recA := requestWithPrefix(t, h, http.MethodGet, "/products/42", "/api/hassio_ingress/tokenA")
	recB := requestWithPrefix(t, h, http.MethodGet, "/products/42", "/api/hassio_ingress/tokenB")
	if recA.Code != http.StatusOK || recB.Code != http.StatusOK {
		t.Fatalf("status A=%d B=%d", recA.Code, recB.Code)
	}
	bodyA, bodyB := recA.Body.String(), recB.Body.String()
	if !strings.Contains(bodyA, `content="/api/hassio_ingress/tokenA"`) {
		t.Errorf("tokenA shell missing its base: %s", bodyA)
	}
	if !strings.Contains(bodyB, `content="/api/hassio_ingress/tokenB"`) {
		t.Errorf("tokenB shell missing its base: %s", bodyB)
	}
	if bodyA == bodyB {
		t.Error("different ingress tokens produced identical shells")
	}
	if !strings.Contains(bodyA, `src="/api/hassio_ingress/tokenA/assets/index-abc.js"`) {
		t.Errorf("tokenA asset not rewritten: %s", bodyA)
	}

	// A preserved ingress prefix is stripped and still serves the same shell.
	rec := requestWithPrefix(t, h, http.MethodGet, "/api/hassio_ingress/tokenA/products/42", "/api/hassio_ingress/tokenA")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "itemized-spa") {
		t.Fatalf("preserved ingress deep link status=%d: %s", rec.Code, rec.Body.String())
	}

	// Untrusted header is ignored entirely.
	_, untrusted := newSubpathServer(t, "/itemized", false)
	rec = requestWithPrefix(t, untrusted, http.MethodGet, "/products/42", "/evil")
	if strings.Contains(rec.Body.String(), "/evil") {
		t.Errorf("untrusted ingress header influenced the shell: %s", rec.Body.String())
	}

	// Malformed trusted header is rejected.
	rec = requestWithPrefix(t, h, http.MethodGet, "/products/42", "//evil")
	if rec.Code != http.StatusBadRequest {
		t.Errorf("malformed trusted header status=%d, want 400", rec.Code)
	}
}

func TestSubpathServiceWorkerCacheHeader(t *testing.T) {
	_, h := newSubpathServer(t, "/itemized", false)
	rec := requestWithPrefix(t, h, http.MethodGet, "/itemized/sw.js", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status=%d", rec.Code)
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-cache" {
		t.Errorf("sw.js Cache-Control=%q, want no-cache", got)
	}
}

func TestSubpathRootShellUnchanged(t *testing.T) {
	_, h := newSubpathServer(t, "/", false)
	rec := requestWithPrefix(t, h, http.MethodGet, "/products/42", "")
	body := rec.Body.String()
	if !strings.Contains(body, `<meta name="itemized-base-path" content="/">`) {
		t.Errorf("root shell missing base meta: %s", body)
	}
	if !strings.Contains(body, `src="/assets/index-abc.js"`) {
		t.Errorf("root shell asset not absolute: %s", body)
	}
	if !strings.Contains(body, `href="/manifest.json"`) {
		t.Errorf("root shell manifest not absolute: %s", body)
	}
}

func TestSubpathRequestDerivedBaseURLIncludesStaticBase(t *testing.T) {
	srv, _ := newSubpathServer(t, "/itemized", false)
	req := httptest.NewRequest(http.MethodGet, "/api/auth/status", nil)
	req.Host = "home.example.com"
	got := srv.baseURL(req.Context(), req)
	if got != "http://home.example.com/itemized" {
		t.Fatalf("baseURL=%q, want http://home.example.com/itemized", got)
	}
}

func TestSubpathOIDCCallbackTargetJoinsBase(t *testing.T) {
	cases := []struct {
		base, next, want string
	}{
		{"/", "/go/i/42", "/go/i/42"},
		{"/itemized", "/go/i/42", "/itemized/go/i/42"},
		{"/itemized", "/", "/itemized/"},
		{"/itemized", "https://evil.example/phish", "/itemized/"},
		{"/itemized", "//evil.example", "/itemized/"},
	}
	for _, tc := range cases {
		got := basepath.Join(tc.base, auth.SanitizeNextPath(tc.next))
		if got != tc.want {
			t.Errorf("Join(%q, SanitizeNextPath(%q)) = %q, want %q", tc.base, tc.next, got, tc.want)
		}
	}
}

func TestSubpathDurableURLsExcludeIngressToken(t *testing.T) {
	t.Setenv("BASE_URL", "https://home.example.com/itemized")
	srv, _ := newSubpathServer(t, "/itemized", true)
	req := httptest.NewRequest(http.MethodPost, "/api/products/1/print-label", nil)
	req.Host = "home.example.com"
	req.Header.Set("X-Ingress-Path", "/api/hassio_ingress/secret-token")
	req = req.WithContext(basepath.WithBasePath(req.Context(), "/api/hassio_ingress/secret-token"))

	got := srv.baseURL(req.Context(), req)
	if got != "https://home.example.com/itemized" {
		t.Fatalf("durable base URL = %q, want stable BASE_URL", got)
	}
	if strings.Contains(got, "hassio_ingress") || strings.Contains(got, "secret-token") {
		t.Fatalf("durable base URL leaked the ingress token: %q", got)
	}
	for _, kind := range []string{"i", "p", "l"} {
		qr := got + "/go/" + kind + "/42"
		if strings.Contains(qr, "hassio_ingress") || strings.Contains(qr, "secret-token") {
			t.Errorf("QR payload leaked the ingress token: %q", qr)
		}
	}

	// Without a configured BASE_URL the request-derived value includes the
	// static BASE_PATH but still never the ingress header.
	t.Setenv("BASE_URL", "")
	got = srv.baseURL(req.Context(), req)
	if got != "http://home.example.com/itemized" {
		t.Fatalf("request-derived base URL = %q, want static BASE_PATH", got)
	}
}

func TestSubpathBaseURLPrecedence(t *testing.T) {
	srv, _ := newSubpathServer(t, "/itemized", false)
	ctx := context.Background()
	if err := srv.setSetting(ctx, "base_url", "https://db.example.com/"); err != nil {
		t.Fatalf("seed base_url: %v", err)
	}
	req := httptest.NewRequest(http.MethodGet, "/api/auth/status", nil)
	req.Host = "request.example.com"

	t.Setenv("BASE_URL", "")
	res := srv.resolveBaseURL(ctx, req)
	if res.URL != "https://db.example.com" || res.Source != "db" || res.Configured != "https://db.example.com" {
		t.Fatalf("db resolution = %+v, want db source with trimmed URL", res)
	}

	t.Setenv("BASE_URL", "https://env.example.com/")
	res = srv.resolveBaseURL(ctx, req)
	if res.URL != "https://env.example.com" || res.Source != "env" {
		t.Fatalf("env resolution = %+v, want env source with trimmed URL", res)
	}
	if res.Configured != "https://db.example.com" {
		t.Fatalf("configured = %q, want persisted DB value", res.Configured)
	}

	t.Setenv("BASE_URL", "")
	if err := srv.deleteSetting(ctx, "base_url"); err != nil {
		t.Fatalf("delete base_url: %v", err)
	}
	res = srv.resolveBaseURL(ctx, req)
	if res.URL != "http://request.example.com/itemized" || res.Source != "request" || res.Configured != "" {
		t.Fatalf("request resolution = %+v, want request-derived fallback", res)
	}
}

func TestSubpathRequestBaseURLForwardedHost(t *testing.T) {
	srv, _ := newSubpathServer(t, "/itemized", false)
	srv.TrustProxy = true
	req := httptest.NewRequest(http.MethodGet, "/api/auth/status", nil)
	req.Host = "internal:8080"
	req.Header.Set("X-Forwarded-Proto", "https")
	req.Header.Set("X-Forwarded-Host", "public.example.com, proxy.local")

	if got := srv.baseURL(req.Context(), req); got != "https://public.example.com/itemized" {
		t.Fatalf("forwarded base URL = %q, want https://public.example.com/itemized", got)
	}

	// A malformed forwarded host is rejected and the request Host is used.
	req.Header.Set("X-Forwarded-Host", "evil.example.com/path")
	if got := srv.baseURL(req.Context(), req); got != "https://internal:8080/itemized" {
		t.Fatalf("malformed forwarded host base URL = %q, want request Host fallback", got)
	}

	// Forwarded headers are ignored when TrustProxy is disabled.
	srv.TrustProxy = false
	req.Header.Set("X-Forwarded-Host", "public.example.com")
	req.Header.Del("X-Forwarded-Proto")
	if got := srv.baseURL(req.Context(), req); got != "http://internal:8080/itemized" {
		t.Fatalf("untrusted forwarded base URL = %q, want request Host", got)
	}
}

func TestSubpathHomeAssistantIngressPeerTrust(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	spaFS := fstest.MapFS{"index.html": {Data: []byte(subpathIndex)}}
	srv := NewServer(conn, spaFS)
	srv.BasePath = "/itemized"
	srv.TrustIngressHeader = true
	srv.AuthMode = AuthModeHomeAssistant
	if srv.HATrustedProxies, err = ParseTrustedProxies(""); err != nil {
		t.Fatalf("parse proxies: %v", err)
	}
	h := srv.Handler()

	trusted := httptest.NewRequest(http.MethodGet, "/products/42", nil)
	trusted.RemoteAddr = "172.30.32.2:41234"
	trusted.Header.Set("X-Ingress-Path", "/api/hassio_ingress/trusted-token")
	trusted.Header.Set("X-Forwarded-For", "203.0.113.9")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, trusted)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `content="/api/hassio_ingress/trusted-token"`) {
		t.Fatalf("trusted peer ingress header not honored: status=%d body=%s", rec.Code, rec.Body.String())
	}

	untrusted := httptest.NewRequest(http.MethodGet, "/products/42", nil)
	untrusted.RemoteAddr = "10.0.0.5:41234"
	untrusted.Header.Set("X-Ingress-Path", "/api/hassio_ingress/spoofed-token")
	untrusted.Header.Set("X-Forwarded-For", "172.30.32.2")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, untrusted)
	body := rec.Body.String()
	if strings.Contains(body, "spoofed-token") || !strings.Contains(body, `content="/itemized"`) {
		t.Fatalf("untrusted peer ingress header was honored: %s", body)
	}
}

func TestSubpathHomeAssistantForwardedHeaderTrust(t *testing.T) {
	srv, _ := newSubpathServer(t, "/itemized", false)
	srv.AuthMode = AuthModeHomeAssistant
	srv.HAAppSlug = "727c692a_itemized"
	srv.TrustProxy = true
	var err error
	if srv.HATrustedProxies, err = ParseTrustedProxies(""); err != nil {
		t.Fatalf("parse proxies: %v", err)
	}
	req := httptest.NewRequest(http.MethodGet, "/api/auth/status", nil)
	req.Host = "internal:8080"
	req.Header.Set("X-Forwarded-Proto", "https")
	req.Header.Set("X-Forwarded-Host", "evil.example.com")

	// Untrusted direct peer: forwarded headers must be ignored.
	req.RemoteAddr = "10.0.0.5:1234"
	if got := srv.baseURL(req.Context(), req); got != "http://internal:8080/app/727c692a_itemized" {
		t.Fatalf("untrusted forwarded base URL = %q, want request scheme/host", got)
	}

	// Trusted Supervisor peer: forwarded headers are honored.
	req.RemoteAddr = "172.30.32.2:1234"
	req.Header.Set("X-Forwarded-Host", "public.example.com")
	if got := srv.baseURL(req.Context(), req); got != "https://public.example.com/app/727c692a_itemized" {
		t.Fatalf("trusted forwarded base URL = %q, want forwarded scheme/host", got)
	}
}

func TestSubpathPDFURLsRemainLogical(t *testing.T) {
	srv, h := newSubpathServer(t, "/itemized", false)
	rec := doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email": "admin@home.local", "password": "password123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup status=%d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	var login struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &login)
	rec = doReq(t, h, http.MethodPost, "/itemized/api/printers", map[string]any{
		"name": "Browser", "driver": "browser_pdf", "endpoint": "",
		"label_width_mm": 57.15, "label_height_mm": 31.75, "dpi": 300, "media_type": "die_cut",
	}, login.Token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create browser printer status=%d: %s", rec.Code, rec.Body.String())
	}

	urls := srv.browserPDFURLs(t.Context(), "item", 7)
	if len(urls) != 1 {
		t.Fatalf("pdf urls = %v, want one", urls)
	}
	if !strings.HasPrefix(urls[0], "/api/labels/item/7/pdf") {
		t.Fatalf("pdf url is not logical: %q", urls[0])
	}
	if strings.Contains(urls[0], "/itemized") {
		t.Fatalf("pdf url must not embed the deployment prefix: %q", urls[0])
	}
}
