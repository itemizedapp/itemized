package api

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	oauth2 "authelia.com/provider/oauth2"
	"itemized/internal/auth"
	"itemized/internal/db"
	"itemized/internal/oauth"
)

type countingClientAuthenticationStrategy struct {
	delegate oauth2.ClientAuthenticationStrategy
	calls    int
}

func (s *countingClientAuthenticationStrategy) AuthenticateClient(ctx context.Context, r *http.Request, form url.Values, strategy oauth2.EndpointClientAuthStrategy) (oauth2.Client, string, error) {
	s.calls++
	return s.delegate.AuthenticateClient(ctx, r, form, strategy)
}

func (s *countingClientAuthenticationStrategy) AuthMethodsSupported(ctx context.Context) []string {
	return s.delegate.AuthMethodsSupported(ctx)
}

func countOAuthClientAuthentications(t *testing.T, srv *Server, issuer string) *countingClientAuthenticationStrategy {
	t.Helper()
	provider, err := srv.OAuth.Provider(oauth.WithIssuer(context.Background(), issuer), issuer)
	if err != nil {
		t.Fatalf("oauth provider: %v", err)
	}
	counter := &countingClientAuthenticationStrategy{delegate: provider.Config.ClientAuthenticationStrategy}
	provider.Config.ClientAuthenticationStrategy = counter
	return counter
}

func newOAuthAPITestServer(t *testing.T, baseURL, basePath string) (*Server, http.Handler, string, string) {
	t.Helper()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { conn.Close() })
	staticFS := fstest.MapFS{"index.html": {Data: []byte("<!doctype html><html><body>oauth-spa</body></html>")}}
	srv := NewServer(conn, staticFS)
	srv.DisableEnvFallback = true
	srv.MCPOAuthEnabled = true
	srv.BaseURLOverride = baseURL
	srv.BasePath = basePath
	srv.MCPHandler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user := auth.UserFromContext(r.Context())
		writeJSON(w, http.StatusOK, map[string]any{"user_id": user.ID, "api_token_auth": auth.IsAPITokenAuth(r.Context())})
	})
	if _, err := srv.Auth.SetupAdmin(context.Background(), "admin@example.com", "password123"); err != nil {
		t.Fatalf("setup admin: %v", err)
	}
	cookie, _, err := srv.Auth.CreateSession(context.Background(), 1, auth.SessionKindCookie, "test", "127.0.0.1", time.Hour)
	if err != nil {
		t.Fatalf("cookie session: %v", err)
	}
	bearer, _, err := srv.Auth.CreateSession(context.Background(), 1, auth.SessionKindBearer, "test", "127.0.0.1", time.Hour)
	if err != nil {
		t.Fatalf("bearer session: %v", err)
	}
	return srv, srv.Handler(), cookie, bearer
}

func oauthFormRequest(handler http.Handler, method, path string, form url.Values, cookie, bearer, origin string) *httptest.ResponseRecorder {
	var body *strings.Reader
	if form == nil {
		body = strings.NewReader("")
	} else {
		body = strings.NewReader(form.Encode())
	}
	req := httptest.NewRequest(method, path, body)
	if form != nil {
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	}
	if cookie != "" {
		req.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: cookie})
	}
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	if origin != "" {
		req.Header.Set("Origin", origin)
		req.Header.Set("Sec-Fetch-Site", "same-origin")
	}
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, req)
	return recorder
}

func oauthBasicFormRequest(handler http.Handler, path string, form url.Values, clientID, secret string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(form.Encode()))
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.SetBasicAuth(clientID, secret)
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, req)
	return recorder
}

func createOAuthAPIClient(t *testing.T, srv *Server, redirect string) (string, *oauth.Client) {
	t.Helper()
	secret, client, err := srv.OAuth.Store.CreateClientRecord(context.Background(), 1, "Test MCP client", []string{redirect})
	if err != nil {
		t.Fatalf("create oauth client: %v", err)
	}
	return secret, client
}

func oauthQuery(client *oauth.Client, verifier string) url.Values {
	digest := sha256.Sum256([]byte(verifier))
	return url.Values{
		"client_id":             {client.ID},
		"redirect_uri":          {client.RedirectURIs[0]},
		"response_type":         {"code"},
		"scope":                 {oauth.Scope},
		"state":                 {"state-state-state"},
		"code_challenge":        {base64.RawURLEncoding.EncodeToString(digest[:])},
		"code_challenge_method": {"S256"},
	}
}

func approveOAuthAPI(t *testing.T, handler http.Handler, issuer string, client *oauth.Client, secret, cookie, verifier string) (string, string, url.Values) {
	t.Helper()
	if len(verifier) < 43 {
		verifier += strings.Repeat("x", 43-len(verifier))
	}
	query := oauthQuery(client, verifier)
	authorize := oauthFormRequest(handler, http.MethodGet, "/oauth/authorize?"+query.Encode(), nil, "", "", "")
	if authorize.Code != http.StatusFound {
		t.Fatalf("authorize status = %d, body %s", authorize.Code, authorize.Body.String())
	}
	if !strings.HasPrefix(authorize.Header().Get("Location"), "/oauth/consent?") {
		t.Fatalf("authorize location = %q", authorize.Header().Get("Location"))
	}
	approved := oauthFormRequest(handler, http.MethodPost, "/oauth/approve", query, cookie, "", issuer)
	if approved.Code != http.StatusFound && approved.Code != http.StatusSeeOther {
		t.Fatalf("approve status = %d, body %s", approved.Code, approved.Body.String())
	}
	location, err := url.Parse(approved.Header().Get("Location"))
	if err != nil {
		t.Fatalf("parse approve location: %v", err)
	}
	code := location.Query().Get("code")
	if code == "" {
		t.Fatalf("approve location has no code: %s", approved.Header().Get("Location"))
	}
	token := oauthFormRequest(handler, http.MethodPost, "/oauth/token", url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {code},
		"redirect_uri":  {client.RedirectURIs[0]},
		"code_verifier": {verifier},
		"client_id":     {client.ID},
		"client_secret": {secret},
	}, "", "", "")
	if token.Code != http.StatusOK {
		t.Fatalf("token status = %d, body %s", token.Code, token.Body.String())
	}
	var response struct {
		AccessToken  string `json:"access_token"`
		RefreshToken string `json:"refresh_token"`
	}
	if err := json.Unmarshal(token.Body.Bytes(), &response); err != nil {
		t.Fatalf("decode token response: %v", err)
	}
	return response.AccessToken, response.RefreshToken, query
}

func revokeOAuthAPI(handler http.Handler, client *oauth.Client, secret, token string) *httptest.ResponseRecorder {
	return oauthFormRequest(handler, http.MethodPost, "/oauth/revoke", url.Values{
		"token":           {token},
		"token_type_hint": {"access_token"},
		"client_id":       {client.ID},
		"client_secret":   {secret},
	}, "", "", "")
}

func TestOAuthDisabledAndMetadata(t *testing.T) {
	srv, handler, _, _ := newOAuthAPITestServer(t, "", "/")
	srv.MCPOAuthEnabled = false
	for _, path := range []string{"/.well-known/oauth-authorization-server", "/.well-known/oauth-protected-resource/mcp", "/oauth/authorize"} {
		recorder := oauthFormRequest(handler, http.MethodGet, path, nil, "", "", "")
		if recorder.Code != http.StatusNotFound {
			t.Fatalf("disabled %s status = %d", path, recorder.Code)
		}
	}
	disabledToken := oauthFormRequest(handler, http.MethodPost, "/oauth/token", url.Values{}, "", "", "")
	if disabledToken.Code != http.StatusNotFound {
		t.Fatalf("disabled token status = %d", disabledToken.Code)
	}
	recorder := oauthFormRequest(handler, http.MethodGet, "/mcp", nil, "", "", "")
	if recorder.Code != http.StatusUnauthorized || recorder.Header().Get("WWW-Authenticate") != "" {
		t.Fatalf("disabled MCP response = %d, challenge %q", recorder.Code, recorder.Header().Get("WWW-Authenticate"))
	}

	srv, handler, _, _ = newOAuthAPITestServer(t, "https://itemized.example.com", "/")
	recorder = oauthFormRequest(handler, http.MethodGet, "/.well-known/oauth-authorization-server", nil, "", "", "")
	if recorder.Code != http.StatusOK {
		t.Fatalf("authorization metadata status = %d, body %s", recorder.Code, recorder.Body.String())
	}
	var metadata map[string]any
	if err := json.Unmarshal(recorder.Body.Bytes(), &metadata); err != nil {
		t.Fatal(err)
	}
	if metadata["issuer"] != "https://itemized.example.com" || metadata["registration_endpoint"] != nil {
		t.Fatalf("unexpected authorization metadata: %v", metadata)
	}
	methods := fmt.Sprintf("%v", metadata["token_endpoint_auth_methods_supported"])
	if !strings.Contains(methods, "client_secret_basic") || !strings.Contains(methods, "client_secret_post") {
		t.Fatalf("token auth methods = %s", methods)
	}
	recorder = oauthFormRequest(handler, http.MethodGet, "/.well-known/oauth-protected-resource/mcp", nil, "", "", "")
	if recorder.Code != http.StatusOK || !strings.Contains(recorder.Body.String(), "https://itemized.example.com/mcp") {
		t.Fatalf("protected metadata = %d %s", recorder.Code, recorder.Body.String())
	}
}

func TestOAuthSubpathMetadataAndChallenge(t *testing.T) {
	_, handler, _, _ := newOAuthAPITestServer(t, "https://itemized.example.com/itemized", "/itemized")
	for _, path := range []string{
		"/itemized/.well-known/oauth-authorization-server",
		"/.well-known/oauth-authorization-server/itemized",
		"/itemized/.well-known/oauth-protected-resource/mcp",
		"/.well-known/oauth-protected-resource/itemized/mcp",
	} {
		recorder := oauthFormRequest(handler, http.MethodGet, path, nil, "", "", "")
		if recorder.Code != http.StatusOK {
			t.Fatalf("subpath metadata %s status = %d, body %s", path, recorder.Code, recorder.Body.String())
		}
	}
	recorder := oauthFormRequest(handler, http.MethodGet, "/itemized/mcp", nil, "", "", "")
	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("subpath MCP status = %d", recorder.Code)
	}
	challenge := recorder.Header().Get("WWW-Authenticate")
	if !strings.Contains(challenge, "https://itemized.example.com/.well-known/oauth-protected-resource/itemized/mcp") || !strings.Contains(challenge, `scope="mcp"`) {
		t.Fatalf("subpath challenge = %q", challenge)
	}
}

func TestOAuthBrowserFlowAndMCPAuthentication(t *testing.T) {
	srv, handler, cookie, bearer := newOAuthAPITestServer(t, "https://itemized.example.com", "/")
	secret, client := createOAuthAPIClient(t, srv, "https://client.example.com/callback")
	access, _, query := approveOAuthAPI(t, handler, "https://itemized.example.com", client, secret, cookie, "browser-verifier-browser-verifier-browser")
	recorder := oauthFormRequest(handler, http.MethodGet, "/mcp", nil, "", access, "")
	if recorder.Code != http.StatusOK || !strings.Contains(recorder.Body.String(), `"api_token_auth":true`) {
		t.Fatalf("OAuth MCP response = %d %s", recorder.Code, recorder.Body.String())
	}
	recorder = oauthFormRequest(handler, http.MethodGet, "/api/auth/me", nil, "", access, "")
	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("OAuth token on API status = %d", recorder.Code)
	}
	recorder = oauthFormRequest(handler, http.MethodGet, "/mcp", nil, "", bearer, "")
	if recorder.Code != http.StatusOK || !strings.Contains(recorder.Body.String(), `"api_token_auth":false`) {
		t.Fatalf("bearer session MCP response = %d %s", recorder.Code, recorder.Body.String())
	}
	recorder = oauthFormRequest(handler, http.MethodGet, "/mcp", nil, "", "", "")
	if recorder.Code != http.StatusUnauthorized || !strings.Contains(recorder.Header().Get("WWW-Authenticate"), "resource_metadata") {
		t.Fatalf("MCP challenge = %d %q", recorder.Code, recorder.Header().Get("WWW-Authenticate"))
	}
	recorder = oauthFormRequest(handler, http.MethodGet, "/api/oauth/consent?"+query.Encode(), nil, cookie, "", "")
	if recorder.Code != http.StatusOK || !strings.Contains(recorder.Body.String(), "Test MCP client") || !strings.Contains(recorder.Body.String(), "client.example.com") {
		t.Fatalf("consent details = %d %s", recorder.Code, recorder.Body.String())
	}
}

func TestOAuthConsentRejectsDenyOriginAndOtherUser(t *testing.T) {
	srv, handler, cookie, _ := newOAuthAPITestServer(t, "https://itemized.example.com", "/")
	_, client := createOAuthAPIClient(t, srv, "https://client.example.com/callback")
	query := oauthQuery(client, "deny-verifier-deny-verifier-deny-verifier")
	denied := oauthFormRequest(handler, http.MethodPost, "/oauth/deny", query, cookie, "", "https://itemized.example.com")
	if denied.Code != http.StatusFound && denied.Code != http.StatusSeeOther {
		t.Fatalf("deny status = %d, body %s", denied.Code, denied.Body.String())
	}
	location, _ := url.Parse(denied.Header().Get("Location"))
	if location.Query().Get("error") != "access_denied" || location.Query().Get("code") != "" {
		t.Fatalf("deny location = %s", denied.Header().Get("Location"))
	}
	nullOrigin := oauthFormRequest(handler, http.MethodPost, "/oauth/deny", query, cookie, "", "null")
	if nullOrigin.Code != http.StatusFound && nullOrigin.Code != http.StatusSeeOther {
		t.Fatalf("null-origin deny status = %d, body %s", nullOrigin.Code, nullOrigin.Body.String())
	}
	cross := oauthFormRequest(handler, http.MethodPost, "/oauth/approve", query, cookie, "", "https://evil.example.com")
	if cross.Code != http.StatusForbidden {
		t.Fatalf("cross-origin approve status = %d", cross.Code)
	}
	missingOrigin := oauthFormRequest(handler, http.MethodPost, "/oauth/approve", query, cookie, "", "")
	if missingOrigin.Code != http.StatusForbidden {
		t.Fatalf("missing-origin approve status = %d", missingOrigin.Code)
	}
	if _, err := srv.Auth.CreateUser(context.Background(), "member@example.com", "password123", auth.RoleMember); err != nil {
		t.Fatal(err)
	}
	otherCookie, _, err := srv.Auth.CreateSession(context.Background(), 2, auth.SessionKindCookie, "test", "127.0.0.1", time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	other := oauthFormRequest(handler, http.MethodPost, "/oauth/approve", query, otherCookie, "", "https://itemized.example.com")
	if other.Code != http.StatusForbidden {
		t.Fatalf("other-user approve status = %d", other.Code)
	}
	token := oauthFormRequest(handler, http.MethodPost, "/oauth/approve", query, "", "not-a-session", "https://itemized.example.com")
	if token.Code != http.StatusForbidden {
		t.Fatalf("token approve status = %d", token.Code)
	}
}

func TestOAuthConsentOriginAndFrameProtection(t *testing.T) {
	srv := &Server{}
	const issuer = "https://itemized.example.com"
	for _, tc := range []struct {
		name   string
		site   string
		origin string
		issuer string
		want   bool
	}{
		{"same origin", "same-origin", issuer, issuer, true},
		{"null same origin", "same-origin", "null", issuer, true},
		{"null cross site", "cross-site", "null", issuer, false},
		{"null without fetch site", "", "null", issuer, false},
		{"null with none fetch site", "none", "null", issuer, false},
		{"default https port", "same-origin", issuer, issuer + ":443", true},
		{"different port", "same-origin", issuer + ":444", issuer + ":443", false},
		{"different scheme", "same-origin", "http://itemized.example.com", issuer, false},
		{"missing origin and fetch site", "", "", issuer, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, "/oauth/approve", nil)
			if tc.site != "" {
				req.Header.Set("Sec-Fetch-Site", tc.site)
			}
			if tc.origin != "" {
				req.Header.Set("Origin", tc.origin)
			}
			if got := srv.oauthSameOrigin(req, tc.issuer); got != tc.want {
				t.Fatalf("oauthSameOrigin() = %v, want %v", got, tc.want)
			}
		})
	}

	_, handler, _, _ := newOAuthAPITestServer(t, issuer, "/")
	response := oauthFormRequest(handler, http.MethodGet, "/oauth/consent", nil, "", "", "")
	if response.Code != http.StatusOK {
		t.Fatalf("consent page status = %d, body %s", response.Code, response.Body.String())
	}
	if got := response.Header().Get("Content-Security-Policy"); got != "frame-ancestors 'none'" {
		t.Fatalf("consent CSP = %q", got)
	}
	for _, path := range []string{"/oauth/consent/", "/OAuth/Consent"} {
		response = oauthFormRequest(handler, http.MethodGet, path, nil, "", "", "")
		if response.Code != http.StatusOK {
			t.Fatalf("consent variant %q status = %d", path, response.Code)
		}
		if got := response.Header().Get("Content-Security-Policy"); got != "frame-ancestors 'none'" {
			t.Fatalf("consent variant %q CSP = %q", path, got)
		}
	}
	response = oauthFormRequest(handler, http.MethodGet, "/products", nil, "", "", "")
	if got := response.Header().Get("Content-Security-Policy"); got != "" {
		t.Fatalf("unrelated SPA route CSP = %q", got)
	}

	_, baseHandler, _, _ := newOAuthAPITestServer(t, issuer, "/itemized")
	response = oauthFormRequest(baseHandler, http.MethodGet, "/itemized/OAuth/Consent/", nil, "", "", "")
	if response.Code != http.StatusOK || response.Header().Get("Content-Security-Policy") != "frame-ancestors 'none'" {
		t.Fatalf("base-path consent status = %d, CSP = %q", response.Code, response.Header().Get("Content-Security-Policy"))
	}

	_, ingressHandler, _, _ := newOAuthAPITestServer(t, issuer, "/api/hassio_ingress/token")
	response = oauthFormRequest(ingressHandler, http.MethodGet, "/api/hassio_ingress/token/OAuth/Consent/", nil, "", "", "")
	if response.Code != http.StatusOK {
		t.Fatalf("ingress consent status = %d", response.Code)
	}
	if got := response.Header().Get("Content-Security-Policy"); got != "" {
		t.Fatalf("Home Assistant ingress CSP = %q", got)
	}
}

func TestOAuthTokenRateLimitBeforeClientAuthentication(t *testing.T) {
	srv, handler, _, _ := newOAuthAPITestServer(t, "https://itemized.example.com", "/")
	secret, client := createOAuthAPIClient(t, srv, "https://client.example.com/callback")
	counter := countOAuthClientAuthentications(t, srv, "https://itemized.example.com")
	srv.OAuthTokenLimiter = newLoginRateLimiter(1, time.Minute)
	form := url.Values{
		"grant_type":    {"unsupported"},
		"client_id":     {client.ID},
		"client_secret": {"wrong"},
	}
	first := oauthFormRequest(handler, http.MethodPost, "/oauth/token", form, "", "", "")
	if first.Code == http.StatusTooManyRequests {
		t.Fatalf("first authentication failure was limited: %d", first.Code)
	}
	if counter.calls != 1 {
		t.Fatalf("authentication calls after first request = %d, want 1", counter.calls)
	}
	form.Set("client_secret", secret)
	second := oauthFormRequest(handler, http.MethodPost, "/oauth/token", form, "", "", "")
	if second.Code != http.StatusTooManyRequests {
		t.Fatalf("exhausted client budget status = %d, want 429", second.Code)
	}
	if counter.calls != 1 {
		t.Fatalf("limited request reached client authentication: calls = %d", counter.calls)
	}
	_, other := createOAuthAPIClient(t, srv, "https://other.example.com/callback")
	form.Set("client_id", other.ID)
	form.Set("client_secret", "wrong")
	otherResponse := oauthFormRequest(handler, http.MethodPost, "/oauth/token", form, "", "", "")
	if otherResponse.Code == http.StatusTooManyRequests {
		t.Fatal("one client exhausted another client's budget")
	}
}

func TestOAuthTokenRateLimitBasicAuth(t *testing.T) {
	srv, handler, _, _ := newOAuthAPITestServer(t, "https://itemized.example.com", "/")
	secret, client := createOAuthAPIClient(t, srv, "https://client.example.com/callback")
	counter := countOAuthClientAuthentications(t, srv, "https://itemized.example.com")
	srv.OAuthTokenLimiter = newLoginRateLimiter(1, time.Minute)
	form := url.Values{"grant_type": {"unsupported"}}
	first := oauthBasicFormRequest(handler, "/oauth/token", form, client.ID, "wrong")
	if first.Code == http.StatusTooManyRequests {
		t.Fatalf("first basic-auth failure was limited: %d", first.Code)
	}
	second := oauthBasicFormRequest(handler, "/oauth/token", form, client.ID, secret)
	if second.Code != http.StatusTooManyRequests {
		t.Fatalf("exhausted basic-auth budget status = %d, want 429", second.Code)
	}
	if counter.calls != 1 {
		t.Fatalf("authentication calls = %d, want 1", counter.calls)
	}
}

func TestOAuthRevokeRateLimitBeforeClientAuthentication(t *testing.T) {
	srv, handler, _, _ := newOAuthAPITestServer(t, "https://itemized.example.com", "/")
	secret, client := createOAuthAPIClient(t, srv, "https://client.example.com/callback")
	counter := countOAuthClientAuthentications(t, srv, "https://itemized.example.com")
	srv.OAuthTokenLimiter = newLoginRateLimiter(1, time.Minute)
	form := url.Values{
		"token":         {"invalid"},
		"client_id":     {client.ID},
		"client_secret": {"wrong"},
	}
	first := oauthFormRequest(handler, http.MethodPost, "/oauth/revoke", form, "", "", "")
	if first.Code == http.StatusTooManyRequests {
		t.Fatalf("first revocation authentication failure was limited: %d", first.Code)
	}
	form.Set("client_secret", secret)
	second := oauthFormRequest(handler, http.MethodPost, "/oauth/revoke", form, "", "", "")
	if second.Code != http.StatusTooManyRequests {
		t.Fatalf("exhausted revocation budget status = %d, want 429", second.Code)
	}
	if counter.calls != 1 {
		t.Fatalf("limited revocation reached client authentication: calls = %d", counter.calls)
	}
}

func TestOAuthTokenRateLimitIgnoresGrantErrors(t *testing.T) {
	for _, tc := range []struct {
		name       string
		grantType  string
		additional url.Values
	}{
		{name: "unsupported grant", grantType: "unsupported"},
		{name: "invalid grant", grantType: "authorization_code", additional: url.Values{"code": {"invalid"}, "redirect_uri": {"https://client.example.com/callback"}, "code_verifier": {"verifier-verifier-verifier-verifier-verifier"}}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			srv, handler, _, _ := newOAuthAPITestServer(t, "https://itemized.example.com", "/")
			secret, client := createOAuthAPIClient(t, srv, "https://client.example.com/callback")
			counter := countOAuthClientAuthentications(t, srv, "https://itemized.example.com")
			srv.OAuthTokenLimiter = newLoginRateLimiter(1, time.Minute)
			form := url.Values{"grant_type": {tc.grantType}, "client_id": {client.ID}, "client_secret": {secret}}
			for key, values := range tc.additional {
				form[key] = values
			}
			for i := 0; i < 2; i++ {
				response := oauthFormRequest(handler, http.MethodPost, "/oauth/token", form, "", "", "")
				if response.Code == http.StatusTooManyRequests {
					t.Fatalf("grant error %d consumed authentication budget", i+1)
				}
			}
			if counter.calls != 2 {
				t.Fatalf("authentication calls = %d, want 2", counter.calls)
			}
		})
	}
}

func TestOAuthTokenRateLimitAllowsValidClientsAfterFailures(t *testing.T) {
	srv, handler, cookie, _ := newOAuthAPITestServer(t, "https://itemized.example.com", "/")
	srv.OAuthTokenLimiter = newLoginRateLimiter(1, time.Minute)
	unknown := url.Values{"grant_type": {"authorization_code"}, "client_id": {"unknown"}, "client_secret": {"wrong"}}
	first := oauthFormRequest(handler, http.MethodPost, "/oauth/token", unknown, "", "", "")
	if first.Code == http.StatusTooManyRequests {
		t.Fatalf("first failed request was limited: %d", first.Code)
	}
	secret, client := createOAuthAPIClient(t, srv, "https://client.example.com/callback")
	access, _, _ := approveOAuthAPI(t, handler, "https://itemized.example.com", client, secret, cookie, "rate-valid-verifier-rate-valid-verifier")
	if access == "" {
		t.Fatal("valid client was blocked by earlier failed requests")
	}
	limited := oauthFormRequest(handler, http.MethodPost, "/oauth/token", unknown, "", "", "")
	if limited.Code != http.StatusTooManyRequests {
		t.Fatalf("subsequent failed request status = %d, want 429", limited.Code)
	}
}

func TestOAuthTokenIssueCleansExpiredRows(t *testing.T) {
	srv, handler, cookie, _ := newOAuthAPITestServer(t, "https://itemized.example.com", "/")
	secret, client := createOAuthAPIClient(t, srv, "https://client.example.com/callback")
	_, refresh, _ := approveOAuthAPI(t, handler, "https://itemized.example.com", client, secret, cookie, "cleanup-verifier-cleanup-verifier-cleanup")
	now := time.Now().UTC()
	if _, err := srv.DB.Exec(`INSERT INTO oauth_pkce_challenges (client_id, user_id, challenge_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)`, client.ID, 1, "expired-cleanup", now.Add(-time.Hour).Format(time.RFC3339Nano), now.Format(time.RFC3339Nano)); err != nil {
		t.Fatal(err)
	}
	response := oauthFormRequest(handler, http.MethodPost, "/oauth/token", url.Values{
		"grant_type":    {"refresh_token"},
		"refresh_token": {refresh},
		"client_id":     {client.ID},
		"client_secret": {secret},
	}, "", "", "")
	if response.Code != http.StatusOK {
		t.Fatalf("refresh status = %d, body %s", response.Code, response.Body.String())
	}
	var count int
	if err := srv.DB.QueryRow(`SELECT COUNT(1) FROM oauth_pkce_challenges WHERE client_id = ? AND challenge_hash = ?`, client.ID, "expired-cleanup").Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != 0 {
		t.Fatalf("expired row survived token issuance: count=%d", count)
	}
}

func TestOAuthBaseURLChangeRejectsOldGrants(t *testing.T) {
	srv, handler, cookie, bearer := newOAuthAPITestServer(t, "", "/")
	response := doReq(t, handler, http.MethodPatch, "/api/settings", map[string]any{"base_url": "https://one.example.com"}, bearer)
	if response.Code != http.StatusOK {
		t.Fatalf("save base URL = %d %s", response.Code, response.Body.String())
	}
	secret, client := createOAuthAPIClient(t, srv, "https://client.example.com/callback")
	access, _, _ := approveOAuthAPI(t, handler, "https://one.example.com", client, secret, cookie, "runtime-verifier-runtime-verifier-runtime")
	response = doReq(t, handler, http.MethodPatch, "/api/settings", map[string]any{"base_url": "https://two.example.com"}, bearer)
	if response.Code != http.StatusOK {
		t.Fatalf("change base URL = %d %s", response.Code, response.Body.String())
	}
	recorder := oauthFormRequest(handler, http.MethodGet, "/mcp", nil, "", access, "")
	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("old grant after Base URL change = %d", recorder.Code)
	}
	recorder = oauthFormRequest(handler, http.MethodGet, "/.well-known/oauth-authorization-server", nil, "", "", "")
	if recorder.Code != http.StatusOK || !strings.Contains(recorder.Body.String(), "https://two.example.com") {
		t.Fatalf("new metadata = %d %s", recorder.Code, recorder.Body.String())
	}
}
