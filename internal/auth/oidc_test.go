package auth

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"math/big"
	"net/http"
	"net/http/httptest"
	"net/url"
	"reflect"
	"sync/atomic"
	"testing"
	"time"
)

type mockOIDCProvider struct {
	server           *httptest.Server
	key              *rsa.PrivateKey
	kid              string
	idTokenClaims    map[string]any
	userInfoClaims   map[string]any
	userInfoStatus   int
	userInfoRequests atomic.Int32
}

func newMockOIDCProvider(t *testing.T) *mockOIDCProvider {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("generate rsa key: %v", err)
	}
	m := &mockOIDCProvider{
		key:            key,
		kid:            "test-key-1",
		idTokenClaims:  map[string]any{},
		userInfoClaims: map[string]any{},
		userInfoStatus: http.StatusOK,
	}

	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/.well-known/openid-configuration":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"issuer":                                srv.URL,
				"authorization_endpoint":                srv.URL + "/authorize",
				"token_endpoint":                        srv.URL + "/token",
				"userinfo_endpoint":                     srv.URL + "/userinfo",
				"jwks_uri":                              srv.URL + "/jwks",
				"id_token_signing_alg_values_supported": []string{"RS256"},
			})
		case "/jwks":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"keys": []map[string]any{
					{
						"kty": "RSA",
						"kid": m.kid,
						"use": "sig",
						"alg": "RS256",
						"n":   base64.RawURLEncoding.EncodeToString(m.key.N.Bytes()),
						"e":   base64.RawURLEncoding.EncodeToString(big.NewInt(int64(m.key.E)).Bytes()),
					},
				},
			})
		case "/token":
			now := time.Now().UTC()
			claims := map[string]any{
				"iss":   srv.URL,
				"sub":   "user-123",
				"aud":   "itemized-client",
				"iat":   now.Unix(),
				"exp":   now.Add(10 * time.Minute).Unix(),
				"email": "alice@example.com",
			}
			for k, v := range m.idTokenClaims {
				claims[k] = v
			}
			idToken := signTestJWT(t, m.key, m.kid, claims)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"access_token": "test-access-token",
				"token_type":   "Bearer",
				"expires_in":   600,
				"id_token":     idToken,
			})
		case "/userinfo":
			m.userInfoRequests.Add(1)
			if m.userInfoStatus != http.StatusOK {
				http.Error(w, "userinfo failure", m.userInfoStatus)
				return
			}
			_ = json.NewEncoder(w).Encode(m.userInfoClaims)
		default:
			http.NotFound(w, r)
		}
	}))
	m.server = srv
	t.Cleanup(srv.Close)
	return m
}

func signTestJWT(t *testing.T, key *rsa.PrivateKey, kid string, claims map[string]any) string {
	t.Helper()
	headerBytes, err := json.Marshal(map[string]any{"alg": "RS256", "typ": "JWT", "kid": kid})
	if err != nil {
		t.Fatalf("marshal jwt header: %v", err)
	}
	payloadBytes, err := json.Marshal(claims)
	if err != nil {
		t.Fatalf("marshal jwt payload: %v", err)
	}
	signingInput := base64.RawURLEncoding.EncodeToString(headerBytes) + "." + base64.RawURLEncoding.EncodeToString(payloadBytes)
	digest := sha256.Sum256([]byte(signingInput))
	sig, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, digest[:])
	if err != nil {
		t.Fatalf("sign jwt: %v", err)
	}
	return signingInput + "." + base64.RawURLEncoding.EncodeToString(sig)
}

func TestParseOIDCScopes(t *testing.T) {
	tests := []struct {
		name string
		raw  string
		want []string
	}{
		{"empty defaults", "", []string{"openid", "profile", "email"}},
		{"whitespace defaults", "   \t  ", []string{"openid", "profile", "email"}},
		{"missing openid prepended", "profile email entitlements email", []string{"openid", "profile", "email", "entitlements"}},
		{"preserves order and dedupes", "email openid groups openid email", []string{"email", "openid", "groups"}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := ParseOIDCScopes(tc.raw)
			if !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("ParseOIDCScopes(%q) = %v, want %v", tc.raw, got, tc.want)
			}
		})
	}
}

func TestMatchesAdminGroup(t *testing.T) {
	cfg := OIDCConfig{AdminGroup: "  CN=Itemized Admins,OU=Groups,DC=example,DC=com  "}
	if !cfg.AdminGroupEnabled() {
		t.Fatalf("expected AdminGroupEnabled=true")
	}
	if !cfg.MatchesAdminGroup([]string{"CN=Users,DC=example,DC=com", "CN=Itemized Admins,OU=Groups,DC=example,DC=com"}) {
		t.Fatalf("expected exact LDAP DN match")
	}
	if cfg.MatchesAdminGroup([]string{"CN=Itemized Admins"}) {
		t.Fatalf("must not split DN on commas")
	}
	if (OIDCConfig{}).MatchesAdminGroup([]string{"itemized-admins"}) {
		t.Fatalf("empty AdminGroup must not match")
	}
}

func TestOIDCScopesAndClaimExtraction(t *testing.T) {
	beginAndComplete := func(t *testing.T, m *mockOIDCProvider, cfg OIDCConfig) (string, *OIDCResult, error) {
		t.Helper()
		mgr := NewOIDCManager()
		mgr.HTTPClient = m.server.Client()
		authURL, err := mgr.BeginAuth(context.Background(), cfg, SessionKindCookie, "/")
		if err != nil {
			t.Fatalf("BeginAuth: %v", err)
		}
		parsed, err := url.Parse(authURL)
		if err != nil {
			t.Fatalf("parse authURL: %v", err)
		}
		res, err := mgr.CompleteAuth(context.Background(), cfg, parsed.Query().Get("state"), "test-code")
		return parsed.Query().Get("scope"), res, err
	}

	t.Run("default and custom scopes", func(t *testing.T) {
		m := newMockOIDCProvider(t)
		cfg := OIDCConfig{
			Issuer:      m.server.URL,
			ClientID:    "itemized-client",
			RedirectURL: "http://app.local/api/auth/oidc/callback",
		}
		scope, res, err := beginAndComplete(t, m, cfg)
		if err != nil {
			t.Fatalf("CompleteAuth: %v", err)
		}
		if scope != "openid profile email" {
			t.Fatalf("default scope = %q, want %q", scope, "openid profile email")
		}
		if res.Email != "alice@example.com" || len(res.Groups) != 0 {
			t.Fatalf("unexpected result: %+v", res)
		}
		if m.userInfoRequests.Load() != 0 {
			t.Fatalf("expected userinfo not called when AdminGroup is empty")
		}

		cfg.Scopes = "profile email entitlements email"
		scope, _, err = beginAndComplete(t, m, cfg)
		if err != nil {
			t.Fatalf("CompleteAuth custom scopes: %v", err)
		}
		if scope != "openid profile email entitlements" {
			t.Fatalf("custom scope = %q, want %q", scope, "openid profile email entitlements")
		}
	})

	t.Run("claim in ID token array skips userinfo", func(t *testing.T) {
		m := newMockOIDCProvider(t)
		m.idTokenClaims = map[string]any{
			"groups": []string{"itemized-users", "itemized-admins"},
		}
		cfg := OIDCConfig{
			Issuer:      m.server.URL,
			ClientID:    "itemized-client",
			RedirectURL: "http://app.local/api/auth/oidc/callback",
			AdminGroup:  "itemized-admins",
		}
		_, res, err := beginAndComplete(t, m, cfg)
		if err != nil {
			t.Fatalf("CompleteAuth: %v", err)
		}
		if m.userInfoRequests.Load() != 0 {
			t.Fatalf("expected UserInfo not called when claim is in ID token")
		}
		if !cfg.MatchesAdminGroup(res.Groups) {
			t.Fatalf("expected admin group match, got %v", res.Groups)
		}
	})

	t.Run("claim in ID token single string", func(t *testing.T) {
		m := newMockOIDCProvider(t)
		m.idTokenClaims = map[string]any{
			"entitlements": "itemized-admins",
		}
		cfg := OIDCConfig{
			Issuer:      m.server.URL,
			ClientID:    "itemized-client",
			RedirectURL: "http://app.local/api/auth/oidc/callback",
			GroupsClaim: "entitlements",
			AdminGroup:  "itemized-admins",
		}
		_, res, err := beginAndComplete(t, m, cfg)
		if err != nil {
			t.Fatalf("CompleteAuth: %v", err)
		}
		if !reflect.DeepEqual(res.Groups, []string{"itemized-admins"}) {
			t.Fatalf("got groups %v", res.Groups)
		}
		if m.userInfoRequests.Load() != 0 {
			t.Fatalf("expected UserInfo not called")
		}
	})

	t.Run("nested dot path and literal dotted key", func(t *testing.T) {
		m := newMockOIDCProvider(t)
		m.idTokenClaims = map[string]any{
			"realm_access": map[string]any{
				"roles": []string{"member", "itemized-admins"},
			},
			"https://example.com/roles": []string{"uri-admin"},
		}
		nestedCfg := OIDCConfig{
			Issuer:      m.server.URL,
			ClientID:    "itemized-client",
			RedirectURL: "http://app.local/api/auth/oidc/callback",
			GroupsClaim: "realm_access.roles",
			AdminGroup:  "itemized-admins",
		}
		_, res, err := beginAndComplete(t, m, nestedCfg)
		if err != nil {
			t.Fatalf("nested CompleteAuth: %v", err)
		}
		if !nestedCfg.MatchesAdminGroup(res.Groups) {
			t.Fatalf("expected nested claim match, got %v", res.Groups)
		}

		dottedCfg := nestedCfg
		dottedCfg.GroupsClaim = "https://example.com/roles"
		dottedCfg.AdminGroup = "uri-admin"
		_, res, err = beginAndComplete(t, m, dottedCfg)
		if err != nil {
			t.Fatalf("dotted CompleteAuth: %v", err)
		}
		if !dottedCfg.MatchesAdminGroup(res.Groups) {
			t.Fatalf("expected literal dotted claim match, got %v", res.Groups)
		}
	})

	t.Run("userinfo fallback when claim absent from ID token", func(t *testing.T) {
		m := newMockOIDCProvider(t)
		m.userInfoClaims = map[string]any{
			"sub":    "user-123",
			"groups": []string{"CN=Itemized Admins,OU=Groups,DC=example,DC=com"},
		}
		cfg := OIDCConfig{
			Issuer:      m.server.URL,
			ClientID:    "itemized-client",
			RedirectURL: "http://app.local/api/auth/oidc/callback",
			AdminGroup:  "CN=Itemized Admins,OU=Groups,DC=example,DC=com",
		}
		_, res, err := beginAndComplete(t, m, cfg)
		if err != nil {
			t.Fatalf("CompleteAuth: %v", err)
		}
		if m.userInfoRequests.Load() != 1 {
			t.Fatalf("expected 1 UserInfo call, got %d", m.userInfoRequests.Load())
		}
		if !cfg.MatchesAdminGroup(res.Groups) {
			t.Fatalf("expected UserInfo DN group match, got %v", res.Groups)
		}
	})

	t.Run("claim absent from both ID token and valid userinfo returns empty groups", func(t *testing.T) {
		m := newMockOIDCProvider(t)
		m.userInfoClaims = map[string]any{
			"sub": "user-123",
		}
		cfg := OIDCConfig{
			Issuer:      m.server.URL,
			ClientID:    "itemized-client",
			RedirectURL: "http://app.local/api/auth/oidc/callback",
			AdminGroup:  "itemized-admins",
		}
		_, res, err := beginAndComplete(t, m, cfg)
		if err != nil {
			t.Fatalf("CompleteAuth: %v", err)
		}
		if len(res.Groups) != 0 {
			t.Fatalf("expected empty groups, got %v", res.Groups)
		}
	})

	t.Run("userinfo failure fails auth", func(t *testing.T) {
		m := newMockOIDCProvider(t)
		m.userInfoStatus = http.StatusInternalServerError
		cfg := OIDCConfig{
			Issuer:      m.server.URL,
			ClientID:    "itemized-client",
			RedirectURL: "http://app.local/api/auth/oidc/callback",
			AdminGroup:  "itemized-admins",
		}
		if _, _, err := beginAndComplete(t, m, cfg); err == nil {
			t.Fatalf("expected error on userinfo HTTP 500")
		}
	})

	t.Run("userinfo subject mismatch fails auth", func(t *testing.T) {
		m := newMockOIDCProvider(t)
		m.userInfoClaims = map[string]any{
			"sub":    "different-user",
			"groups": []string{"itemized-admins"},
		}
		cfg := OIDCConfig{
			Issuer:      m.server.URL,
			ClientID:    "itemized-client",
			RedirectURL: "http://app.local/api/auth/oidc/callback",
			AdminGroup:  "itemized-admins",
		}
		if _, _, err := beginAndComplete(t, m, cfg); err == nil {
			t.Fatalf("expected error on userinfo subject mismatch")
		}
	})
}

func TestCompleteAuthEmailVerified(t *testing.T) {
	cases := []struct {
		name  string
		claim any
		want  bool
	}{
		{"absent", nil, false},
		{"false", false, false},
		{"true", true, true},
		{"string true", "true", true},
		{"string false", "false", false},
		{"number", 1, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			idp := newMockOIDCProvider(t)
			if tc.claim != nil {
				idp.idTokenClaims["email_verified"] = tc.claim
			}
			cfg := OIDCConfig{Issuer: idp.server.URL, ClientID: "itemized-client", RedirectURL: "http://app.local/cb"}
			m := NewOIDCManager()
			authURL, err := m.BeginAuth(context.Background(), cfg, SessionKindBearer, "/")
			if err != nil {
				t.Fatalf("BeginAuth: %v", err)
			}
			u, err := url.Parse(authURL)
			if err != nil {
				t.Fatalf("parse auth url: %v", err)
			}
			res, err := m.CompleteAuth(context.Background(), cfg, u.Query().Get("state"), "code")
			if err != nil {
				t.Fatalf("CompleteAuth: %v", err)
			}
			if res.EmailVerified != tc.want {
				t.Fatalf("EmailVerified = %v, want %v", res.EmailVerified, tc.want)
			}
		})
	}
}
