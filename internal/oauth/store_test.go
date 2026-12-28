package oauth

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	oauth2 "authelia.com/provider/oauth2"
	"authelia.com/provider/oauth2/compose"
	"itemized/internal/db"
)

const testIssuer = "https://itemized.example.com"

func newTestStore(t *testing.T) (*Store, *sql.DB) {
	t.Helper()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { conn.Close() })
	now := db.NowUTC()
	if _, err := conn.Exec(`INSERT INTO users (email, password_hash, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`, "user@example.com", "hash", "admin", now, now); err != nil {
		t.Fatalf("insert user: %v", err)
	}
	return NewStore(conn), conn
}

func newTestClient(t *testing.T, store *Store, redirect string) (string, *Client) {
	t.Helper()
	secret, client, err := store.CreateClientRecord(context.Background(), 1, "Test client", []string{redirect})
	if err != nil {
		t.Fatalf("create client: %v", err)
	}
	client.Resource = []string{ResourceForIssuer(testIssuer)}
	return secret, client
}

func newTestRequest(client *Client, id string) *oauth2.Request {
	request := oauth2.NewRequest()
	request.SetID(id)
	request.Client = client
	request.Session = &oauth2.DefaultSession{Subject: "1"}
	request.SetRequestedScopes(oauth2.Arguments{Scope})
	request.GrantScope(Scope)
	request.SetRequestedResource(oauth2.Arguments{ResourceForIssuer(testIssuer)})
	request.GrantResource(ResourceForIssuer(testIssuer))
	request.Form = url.Values{"redirect_uri": {client.RedirectURIs[0]}}
	return request
}

func TestClientValidationAndSecretStorage(t *testing.T) {
	store, conn := newTestStore(t)
	for _, redirect := range []string{"http://example.com/callback", "ftp://localhost/callback", "https://example.com/callback#fragment", "not-a-url"} {
		if _, _, err := store.CreateClientRecord(context.Background(), 1, "bad", []string{redirect}); !errors.Is(err, ErrInvalidRedirectURI) {
			t.Fatalf("redirect %q error = %v, want ErrInvalidRedirectURI", redirect, err)
		}
	}
	secret, client := newTestClient(t, store, "http://localhost:8080/callback")
	if client.GetApplicationType() != "native" {
		t.Fatalf("application type = %q, want native", client.GetApplicationType())
	}
	var storedHash string
	if err := conn.QueryRow(`SELECT secret_hash FROM oauth_clients WHERE id = ?`, client.ID).Scan(&storedHash); err != nil {
		t.Fatal(err)
	}
	if storedHash == secret || strings.Contains(storedHash, secret) {
		t.Fatal("plaintext client secret was stored")
	}
	loaded, err := store.GetClient(WithIssuer(context.Background(), testIssuer), client.ID)
	if err != nil {
		t.Fatalf("get client: %v", err)
	}
	if !loaded.GetResource().Has(ResourceForIssuer(testIssuer)) {
		t.Fatalf("client resource = %v", loaded.GetResource())
	}
	if err := loaded.GetClientSecret().Compare(context.Background(), []byte(secret)); err != nil {
		t.Fatalf("secret comparison: %v", err)
	}
	if err := loaded.GetClientSecret().Compare(context.Background(), []byte("wrong")); err == nil {
		t.Fatal("wrong secret accepted")
	}
}

func TestAuthorizationCodeReplayAndRevocation(t *testing.T) {
	store, _ := newTestStore(t)
	_, client := newTestClient(t, store, "https://client.example.com/callback")
	ctx := WithIssuer(context.Background(), testIssuer)
	request := newTestRequest(client, "grant-1")
	if err := store.CreateAuthorizeCodeSession(ctx, "code-signature", request); err != nil {
		t.Fatalf("create code: %v", err)
	}
	if _, err := store.GetAuthorizeCodeSession(ctx, "code-signature", &oauth2.DefaultSession{}); err != nil {
		t.Fatalf("get code: %v", err)
	}
	if err := store.InvalidateAuthorizeCodeSession(ctx, "code-signature"); err != nil {
		t.Fatalf("invalidate code: %v", err)
	}
	if _, err := store.GetAuthorizeCodeSession(ctx, "code-signature", &oauth2.DefaultSession{}); !errors.Is(err, oauth2.ErrInvalidatedAuthorizeCode) {
		t.Fatalf("replayed code error = %v", err)
	}
	if err := store.InvalidateAuthorizeCodeSession(ctx, "code-signature"); !errors.Is(err, oauth2.ErrInvalidatedAuthorizeCode) {
		t.Fatalf("second invalidation error = %v", err)
	}
	if err := store.CreateAccessTokenSession(ctx, "access-signature", request); err != nil {
		t.Fatalf("create access token: %v", err)
	}
	if err := store.CreateRefreshTokenSession(ctx, "refresh-signature", "access-signature", request); err != nil {
		t.Fatalf("create refresh token: %v", err)
	}
	if err := store.RevokeRefreshToken(ctx, request.GetID()); err != nil {
		t.Fatalf("revoke grant: %v", err)
	}
	if _, err := store.GetAccessTokenSession(ctx, "access-signature", &oauth2.DefaultSession{}); !errors.Is(err, oauth2.ErrNotFound) {
		t.Fatalf("access token after revocation error = %v", err)
	}
	if _, err := store.GetRefreshTokenSession(ctx, "refresh-signature", &oauth2.DefaultSession{}); !errors.Is(err, oauth2.ErrInactiveToken) {
		t.Fatalf("refresh token after revocation error = %v", err)
	}
}

func TestRefreshTokenGracePeriodAndIssuerMismatch(t *testing.T) {
	store, _ := newTestStore(t)
	_, client := newTestClient(t, store, "https://client.example.com/callback")
	ctx := WithIssuer(context.Background(), testIssuer)
	request := newTestRequest(client, "grant-grace")
	request.Session.SetExpiresAt(oauth2.RefreshToken, time.Now().Add(time.Hour))
	if err := store.CreateRefreshTokenSession(ctx, "refresh-grace", "access-grace", request); err != nil {
		t.Fatal(err)
	}
	if err := store.CreateAccessTokenSession(ctx, "access-grace", request); err != nil {
		t.Fatal(err)
	}
	firstDeadline := time.Now().Add(time.Minute)
	if err := store.RotateRefreshTokenWithGracePeriod(ctx, request.GetID(), "refresh-grace", firstDeadline); err != nil {
		t.Fatalf("rotate with grace: %v", err)
	}
	if err := store.RotateRefreshTokenWithGracePeriod(ctx, request.GetID(), "refresh-grace", firstDeadline.Add(time.Hour)); err != nil {
		t.Fatalf("repeat within grace: %v", err)
	}
	row, _, err := store.loadRequest(ctx, "oauth_refresh_tokens", "refresh-grace", nil)
	if err != nil {
		t.Fatal(err)
	}
	if parseTime(row.graceDeadline).Unix() != firstDeadline.Unix() {
		t.Fatalf("grace deadline changed: %s", row.graceDeadline)
	}
	if _, err := store.GetAccessTokenSession(ctx, "access-grace", &oauth2.DefaultSession{}); !errors.Is(err, oauth2.ErrNotFound) {
		t.Fatalf("paired access token error = %v", err)
	}
	store.now = func() time.Time { return firstDeadline.Add(time.Second) }
	if _, err := store.GetRefreshTokenSession(ctx, "refresh-grace", &oauth2.DefaultSession{}); !errors.Is(err, oauth2.ErrInactiveToken) {
		t.Fatalf("expired grace error = %v", err)
	}
	if err := store.RotateRefreshToken(ctx, request.GetID(), "refresh-grace"); !errors.Is(err, oauth2.ErrInactiveToken) {
		t.Fatalf("rotation after grace error = %v", err)
	}
	store.now = time.Now
	if _, err := store.GetRefreshTokenSession(WithIssuer(context.Background(), "https://other.example.com"), "refresh-grace", &oauth2.DefaultSession{}); !errors.Is(err, oauth2.ErrInactiveToken) {
		t.Fatalf("issuer mismatch error = %v", err)
	}
}

func TestUserAndClientCascades(t *testing.T) {
	store, conn := newTestStore(t)
	_, client := newTestClient(t, store, "https://client.example.com/callback")
	ctx := WithIssuer(context.Background(), testIssuer)
	request := newTestRequest(client, "grant-cascade")
	for table, signature := range map[string]string{"oauth_authorize_codes": "code", "oauth_pkce_requests": "pkce", "oauth_access_tokens": "access", "oauth_refresh_tokens": "refresh"} {
		if err := store.insertRequest(ctx, table, signature, request, ""); err != nil {
			t.Fatalf("insert %s: %v", table, err)
		}
	}
	if err := store.DeleteClient(ctx, client.ID); err != nil {
		t.Fatalf("delete client: %v", err)
	}
	for _, table := range []string{"oauth_authorize_codes", "oauth_pkce_requests", "oauth_access_tokens", "oauth_refresh_tokens"} {
		var count int
		if err := conn.QueryRow(fmt.Sprintf(`SELECT COUNT(1) FROM %s`, table)).Scan(&count); err != nil {
			t.Fatal(err)
		}
		if count != 0 {
			t.Fatalf("%s count after client delete = %d", table, count)
		}
	}
	_, second := newTestClient(t, store, "https://second.example.com/callback")
	if err := store.insertRequest(ctx, "oauth_access_tokens", "second-access", newTestRequest(second, "grant-second"), ""); err != nil {
		t.Fatal(err)
	}
	if _, err := conn.Exec(`DELETE FROM users WHERE id = 1`); err != nil {
		t.Fatal(err)
	}
	var clients, tokens int
	if err := conn.QueryRow(`SELECT COUNT(1) FROM oauth_clients`).Scan(&clients); err != nil {
		t.Fatal(err)
	}
	if err := conn.QueryRow(`SELECT COUNT(1) FROM oauth_access_tokens`).Scan(&tokens); err != nil {
		t.Fatal(err)
	}
	if clients != 0 || tokens != 0 {
		t.Fatalf("user cascade left clients=%d tokens=%d", clients, tokens)
	}
}

func TestCleanupExpiredOAuthRows(t *testing.T) {
	store, conn := newTestStore(t)
	_, client := newTestClient(t, store, "https://client.example.com/callback")
	ctx := WithIssuer(context.Background(), testIssuer)
	now := time.Now().UTC()
	store.now = func() time.Time { return now }
	past := formatTime(now.Add(-time.Hour))
	future := formatTime(now.Add(time.Hour))
	rows := []struct {
		suffix  string
		expires string
	}{
		{"expired", past},
		{"live", future},
	}
	tables := []string{"oauth_authorize_codes", "oauth_pkce_requests", "oauth_access_tokens", "oauth_refresh_tokens"}
	for _, table := range tables {
		for _, row := range rows {
			signature := table + "-" + row.suffix
			request := newTestRequest(client, "grant-"+signature)
			if err := store.insertRequest(ctx, table, signature, request, ""); err != nil {
				t.Fatalf("insert %s: %v", signature, err)
			}
			if _, err := conn.Exec(fmt.Sprintf(`UPDATE %s SET expires_at = ? WHERE signature = ?`, table), row.expires, signature); err != nil {
				t.Fatalf("age %s: %v", signature, err)
			}
		}
	}
	request := newTestRequest(client, "grant-refresh-grace")
	if err := store.insertRequest(ctx, "oauth_refresh_tokens", "refresh-grace", request, ""); err != nil {
		t.Fatal(err)
	}
	if _, err := conn.Exec(`UPDATE oauth_refresh_tokens SET expires_at = ?, grace_deadline = ? WHERE signature = ?`, past, future, "refresh-grace"); err != nil {
		t.Fatal(err)
	}
	for _, table := range []string{"oauth_pkce_challenges", "oauth_client_assertions"} {
		column := "challenge_hash"
		if table == "oauth_client_assertions" {
			column = "jti_hash"
		}
		for _, row := range rows {
			query := fmt.Sprintf(`INSERT INTO %s (client_id, user_id, %s, expires_at, created_at) VALUES (?, ?, ?, ?, ?)`, table, column)
			if _, err := conn.Exec(query, client.ID, 1, row.suffix, row.expires, formatTime(now)); err != nil {
				t.Fatalf("insert %s %s: %v", table, row.suffix, err)
			}
		}
	}
	if err := store.CleanupExpired(ctx); err != nil {
		t.Fatalf("CleanupExpired: %v", err)
	}
	for _, table := range tables {
		for _, row := range rows {
			var count int
			if err := conn.QueryRow(fmt.Sprintf(`SELECT COUNT(1) FROM %s WHERE signature = ?`, table), table+"-"+row.suffix).Scan(&count); err != nil {
				t.Fatal(err)
			}
			want := 0
			if row.suffix == "live" {
				want = 1
			}
			if count != want {
				t.Fatalf("%s %s count = %d, want %d", table, row.suffix, count, want)
			}
		}
	}
	var graceCount int
	if err := conn.QueryRow(`SELECT COUNT(1) FROM oauth_refresh_tokens WHERE signature = ?`, "refresh-grace").Scan(&graceCount); err != nil {
		t.Fatal(err)
	}
	if graceCount != 1 {
		t.Fatalf("grace-period refresh row count = %d, want 1", graceCount)
	}
	for _, table := range []string{"oauth_pkce_challenges", "oauth_client_assertions"} {
		var count int
		if err := conn.QueryRow(fmt.Sprintf(`SELECT COUNT(1) FROM %s`, table)).Scan(&count); err != nil {
			t.Fatal(err)
		}
		if count != 1 {
			t.Fatalf("%s count = %d, want 1", table, count)
		}
	}
}

func TestProviderAuthorizationCodeAndRefreshFlow(t *testing.T) {
	store, _ := newTestStore(t)
	service := &Service{Store: store, providers: make(map[string]*OAuthProvider)}
	secret, client := newTestClient(t, store, "https://client.example.com/callback")
	ctx := WithIssuer(context.Background(), testIssuer)
	provider, err := service.Provider(ctx, testIssuer)
	if err != nil {
		t.Fatalf("provider: %v", err)
	}
	for _, method := range []string{"post", "basic"} {
		t.Run(method, func(t *testing.T) {
			verifier := "verifier-verifier-verifier-verifier-verifier-" + method
			digest := sha256.Sum256([]byte(verifier))
			query := url.Values{
				"client_id":             {client.ID},
				"redirect_uri":          {client.RedirectURIs[0]},
				"response_type":         {"code"},
				"scope":                 {Scope},
				"state":                 {"state-state-state"},
				"code_challenge":        {base64.RawURLEncoding.EncodeToString(digest[:])},
				"code_challenge_method": {"S256"},
			}
			authorizeReq := httptest.NewRequest(http.MethodGet, testIssuer+"/oauth/authorize?"+query.Encode(), nil)
			authorize, err := provider.OAuth2.NewAuthorizeRequest(ctx, authorizeReq)
			if err != nil {
				t.Fatalf("authorize request: %v", oauth2.ErrorToDebugRFC6749Error(err))
			}
			GrantMCP(authorize, provider.Resource)
			if !authorize.GetGrantedResource().Has(provider.Resource) {
				t.Fatal("request without resource was not bound to MCP")
			}
			response, err := provider.OAuth2.NewAuthorizeResponse(ctx, authorize, &oauth2.DefaultSession{Subject: "1"})
			if err != nil {
				t.Fatalf("authorize response: %v", oauth2.ErrorToDebugRFC6749Error(err))
			}
			code := response.GetCode()
			if !strings.HasPrefix(code, AuthorizeCodePrefix) {
				t.Fatalf("code prefix = %q", code)
			}
			form := url.Values{
				"grant_type":    {"authorization_code"},
				"code":          {code},
				"redirect_uri":  {client.RedirectURIs[0]},
				"code_verifier": {verifier},
			}
			access, refresh := tokenRequest(t, provider, ctx, method, client.ID, secret, form)
			if !strings.HasPrefix(access, AccessTokenPrefix) || !strings.HasPrefix(refresh, RefreshTokenPrefix) {
				t.Fatalf("token prefixes access=%q refresh=%q", access, refresh)
			}
			info, err := service.ValidateAccessToken(ctx, testIssuer, access)
			if err != nil {
				t.Fatalf("validate access token: %v", err)
			}
			if info.UserID != 1 || info.ClientID != client.ID {
				t.Fatalf("token info = %+v", info)
			}
			signature := provider.Strategy.RefreshTokenSignature(ctx, refresh)
			_, stored, err := store.loadRequest(ctx, "oauth_refresh_tokens", signature, nil)
			if err != nil {
				t.Fatalf("load refresh grant: %v", err)
			}
			bounded, ok := stored.GetSession().(oauth2.ExpiryDeadlineSession)
			if !ok {
				t.Fatal("refresh session does not expose its expiry deadline")
			}
			if !bounded.GetExpiryDeadline().IsZero() {
				t.Fatalf("refresh grant has an absolute deadline: %v", bounded.GetExpiryDeadline())
			}
			refreshedAccess, refreshedRefresh := tokenRequest(t, provider, ctx, method, client.ID, secret, url.Values{
				"grant_type":    {"refresh_token"},
				"refresh_token": {refresh},
			})
			if refreshedAccess == access || refreshedRefresh == refresh {
				t.Fatal("refresh did not rotate tokens")
			}
			tokenRequest(t, provider, ctx, method, client.ID, secret, url.Values{
				"grant_type":    {"refresh_token"},
				"refresh_token": {refresh},
			})
		})
	}
}

func TestProviderProfileLoopbackAndRequestValidation(t *testing.T) {
	store, _ := newTestStore(t)
	service := &Service{Store: store, providers: make(map[string]*OAuthProvider)}
	ctx := WithIssuer(context.Background(), testIssuer)
	provider, err := service.Provider(ctx, testIssuer)
	if err != nil {
		t.Fatalf("provider: %v", err)
	}
	if err := compose.ValidateOAuth21Profile(ctx, provider.Config); err != nil {
		t.Fatalf("OAuth 2.1 profile: %v", err)
	}
	if provider.Config.AccessTokenLifespan != time.Hour || provider.Config.RefreshTokenLifespan != 30*24*time.Hour || provider.Config.RefreshTokenGracePeriod != 30*time.Second {
		t.Fatalf("unexpected token lifetimes: %+v", provider.Config)
	}
	for index, redirect := range []string{"http://localhost:8080/callback", "http://127.0.0.1:8080/callback"} {
		secret, client := newTestClient(t, store, redirect)
		verifier := fmt.Sprintf("loopback-verifier-loopback-verifier-loopback-verifier-%d", index)
		digest := sha256.Sum256([]byte(verifier))
		query := url.Values{
			"client_id":             {client.ID},
			"redirect_uri":          {redirect},
			"response_type":         {"code"},
			"scope":                 {Scope},
			"state":                 {"state-state-state"},
			"code_challenge":        {base64.RawURLEncoding.EncodeToString(digest[:])},
			"code_challenge_method": {"S256"},
		}
		authorize, err := provider.OAuth2.NewAuthorizeRequest(ctx, httptest.NewRequest(http.MethodGet, testIssuer+"/oauth/authorize?"+query.Encode(), nil))
		if err != nil {
			t.Fatalf("loopback authorize %s: %v", redirect, oauth2.ErrorToDebugRFC6749Error(err))
		}
		GrantMCP(authorize, provider.Resource)
		response, err := provider.OAuth2.NewAuthorizeResponse(ctx, authorize, &oauth2.DefaultSession{Subject: "1"})
		if err != nil {
			t.Fatalf("loopback response %s: %v", redirect, oauth2.ErrorToDebugRFC6749Error(err))
		}
		tokenRequest(t, provider, ctx, "post", client.ID, secret, url.Values{
			"grant_type":    {"authorization_code"},
			"code":          {response.GetCode()},
			"redirect_uri":  {redirect},
			"code_verifier": {verifier},
		})
	}
	_, client := newTestClient(t, store, "https://client.example.com/callback")
	verifier := "validation-verifier-validation-verifier-validation-verifier"
	digest := sha256.Sum256([]byte(verifier))
	query := url.Values{
		"client_id":             {client.ID},
		"redirect_uri":          {client.RedirectURIs[0]},
		"response_type":         {"code"},
		"scope":                 {Scope},
		"state":                 {"state-state-state"},
		"code_challenge":        {base64.RawURLEncoding.EncodeToString(digest[:])},
		"code_challenge_method": {"S256"},
		"resource":              {"https://other.example.com/mcp"},
	}
	if _, err := provider.OAuth2.NewAuthorizeRequest(ctx, httptest.NewRequest(http.MethodGet, testIssuer+"/oauth/authorize?"+query.Encode(), nil)); err == nil {
		t.Fatal("another resource was accepted")
	}
	query.Del("resource")
	query.Del("code_challenge")
	if _, err := provider.OAuth2.NewAuthorizeRequest(ctx, httptest.NewRequest(http.MethodGet, testIssuer+"/oauth/authorize?"+query.Encode(), nil)); err == nil {
		t.Fatal("missing PKCE was accepted")
	}
}

func tokenRequest(t *testing.T, provider *OAuthProvider, ctx context.Context, method, clientID, secret string, form url.Values) (string, string) {
	t.Helper()
	form = cloneValues(form)
	if method == "post" {
		form.Set("client_id", clientID)
		form.Set("client_secret", secret)
	}
	req := httptest.NewRequest(http.MethodPost, testIssuer+"/oauth/token", strings.NewReader(form.Encode()))
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	if method == "basic" {
		req.SetBasicAuth(clientID, secret)
	}
	accessRequest, err := provider.OAuth2.NewAccessRequest(ctx, req, &oauth2.DefaultSession{})
	if err != nil {
		t.Fatalf("access request: %v", oauth2.ErrorToDebugRFC6749Error(err))
	}
	response, err := provider.OAuth2.NewAccessResponse(ctx, accessRequest)
	if err != nil {
		t.Fatalf("access response: %v", oauth2.ErrorToDebugRFC6749Error(err))
	}
	refresh, _ := response.ToMap()["refresh_token"].(string)
	return response.GetAccessToken(), refresh
}

func cloneValues(values url.Values) url.Values {
	clone := make(url.Values, len(values))
	for key, value := range values {
		clone[key] = append([]string(nil), value...)
	}
	return clone
}
