package auth

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"golang.org/x/oauth2"
)

type OIDCConfig struct {
	Issuer        string
	ClientID      string
	ClientSecret  string
	RedirectURL   string
	Scopes        string
	GroupsClaim   string
	AdminGroup    string
	AutoProvision bool
	Force         bool
}

func (c OIDCConfig) Enabled() bool {
	return strings.TrimSpace(c.Issuer) != "" && strings.TrimSpace(c.ClientID) != ""
}

func (c OIDCConfig) ForceActive() bool {
	return c.Enabled() && c.Force
}

func (c OIDCConfig) AdminGroupEnabled() bool {
	return strings.TrimSpace(c.AdminGroup) != ""
}

func (c OIDCConfig) EffectiveGroupsClaim() string {
	if claim := strings.TrimSpace(c.GroupsClaim); claim != "" {
		return claim
	}
	return "groups"
}

func (c OIDCConfig) MatchesAdminGroup(groups []string) bool {
	target := strings.TrimSpace(c.AdminGroup)
	if target == "" {
		return false
	}
	for _, g := range groups {
		if strings.TrimSpace(g) == target {
			return true
		}
	}
	return false
}

// ParseOIDCScopes parses space-separated scopes, falling back to
// "openid profile email" when empty, deduplicating while preserving order, and
// ensuring "openid" is always included.
func ParseOIDCScopes(raw string) []string {
	fields := strings.Fields(raw)
	if len(fields) == 0 {
		return []string{oidc.ScopeOpenID, "profile", "email"}
	}
	seen := make(map[string]bool, len(fields)+1)
	scopes := make([]string, 0, len(fields)+1)
	hasOpenID := false
	for _, f := range fields {
		if f == oidc.ScopeOpenID {
			hasOpenID = true
		}
		if seen[f] {
			continue
		}
		seen[f] = true
		scopes = append(scopes, f)
	}
	if !hasOpenID {
		scopes = append([]string{oidc.ScopeOpenID}, scopes...)
	}
	return scopes
}

func extractGroupsClaim(raw map[string]any, claimPath string) ([]string, bool) {
	claimPath = strings.TrimSpace(claimPath)
	if claimPath == "" || raw == nil {
		return nil, false
	}
	val, ok := raw[claimPath]
	if !ok && strings.Contains(claimPath, ".") {
		parts := strings.Split(claimPath, ".")
		var cur any = raw
		found := true
		for _, part := range parts {
			m, isMap := cur.(map[string]any)
			if !isMap {
				found = false
				break
			}
			next, exists := m[part]
			if !exists {
				found = false
				break
			}
			cur = next
		}
		if found {
			val = cur
			ok = true
		}
	}
	if !ok {
		return nil, false
	}
	switch v := val.(type) {
	case string:
		trimmed := strings.TrimSpace(v)
		if trimmed == "" {
			return nil, true
		}
		return []string{trimmed}, true
	case []string:
		var groups []string
		for _, item := range v {
			if trimmed := strings.TrimSpace(item); trimmed != "" {
				groups = append(groups, trimmed)
			}
		}
		return groups, true
	case []any:
		var groups []string
		for _, item := range v {
			if s, ok := item.(string); ok {
				if trimmed := strings.TrimSpace(s); trimmed != "" {
					groups = append(groups, trimmed)
				}
			}
		}
		return groups, true
	default:
		return nil, true
	}
}

type pendingOIDCState struct {
	Verifier string
	Kind     string
	Next     string
	// LinkUserID is set when a signed-in user is linking their own account.
	LinkUserID int64
	ExpiresAt  time.Time
}

// SanitizeNextPath validates a post-login redirect path so only safe relative
// in-app paths starting with a single "/" are allowed. Anything else falls back
// to "/".
func SanitizeNextPath(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || !strings.HasPrefix(trimmed, "/") {
		return "/"
	}
	if strings.HasPrefix(trimmed, "//") || strings.HasPrefix(trimmed, "/\\") {
		return "/"
	}
	for i := 0; i < len(trimmed); i++ {
		c := trimmed[i]
		if c < 0x20 || c == 0x7f || c == '\\' {
			return "/"
		}
	}
	return trimmed
}

type OIDCManager struct {
	mu     sync.Mutex
	states map[string]pendingOIDCState

	// HTTPClient, when non-nil, is used for OIDC discovery, token exchange, and
	// ID token verification (JWKS) via oidc.ClientContext. Embedders inject a
	// hardened client here.
	HTTPClient *http.Client
}

func NewOIDCManager() *OIDCManager {
	return &OIDCManager{
		states: make(map[string]pendingOIDCState),
	}
}

// withHTTPClient attaches the manager's injected client to ctx when configured.
func (m *OIDCManager) withHTTPClient(ctx context.Context) context.Context {
	if m.HTTPClient != nil {
		return oidc.ClientContext(ctx, m.HTTPClient)
	}
	return ctx
}

func pkceChallenge(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

func (m *OIDCManager) BeginAuth(ctx context.Context, cfg OIDCConfig, sessionKind, nextPath string) (string, error) {
	return m.begin(ctx, cfg, pendingOIDCState{Kind: sessionKind, Next: nextPath})
}

// BeginLink starts a sign-in that links the resulting identity to userID.
func (m *OIDCManager) BeginLink(ctx context.Context, cfg OIDCConfig, userID int64, nextPath string) (string, error) {
	return m.begin(ctx, cfg, pendingOIDCState{Kind: SessionKindCookie, Next: nextPath, LinkUserID: userID})
}

func (m *OIDCManager) begin(ctx context.Context, cfg OIDCConfig, pending pendingOIDCState) (string, error) {
	if !cfg.Enabled() {
		return "", errors.New("oidc is not configured")
	}
	ctx = m.withHTTPClient(ctx)
	provider, err := oidc.NewProvider(ctx, cfg.Issuer)
	if err != nil {
		return "", fmt.Errorf("discover oidc provider: %w", err)
	}

	state, err := generateRandomToken(24)
	if err != nil {
		return "", err
	}
	verifier, err := generateRandomToken(32)
	if err != nil {
		return "", err
	}

	m.mu.Lock()
	m.pruneLocked()
	pending.Verifier = verifier
	pending.Next = SanitizeNextPath(pending.Next)
	pending.ExpiresAt = time.Now().UTC().Add(10 * time.Minute)
	m.states[state] = pending
	m.mu.Unlock()

	oauthCfg := oauth2.Config{
		ClientID:     cfg.ClientID,
		ClientSecret: cfg.ClientSecret,
		RedirectURL:  cfg.RedirectURL,
		Endpoint:     provider.Endpoint(),
		Scopes:       ParseOIDCScopes(cfg.Scopes),
	}

	authURL := oauthCfg.AuthCodeURL(
		state,
		oauth2.SetAuthURLParam("code_challenge", pkceChallenge(verifier)),
		oauth2.SetAuthURLParam("code_challenge_method", "S256"),
	)
	return authURL, nil
}

type OIDCResult struct {
	Issuer  string
	Subject string
	Email   string
	// EmailVerified is the ID token's email_verified claim.
	EmailVerified bool
	Groups        []string
	SessionKind   string
	Next          string
	// LinkUserID is non-zero when this sign-in was started by BeginLink.
	LinkUserID int64
}

func (m *OIDCManager) CompleteAuth(ctx context.Context, cfg OIDCConfig, state, code string) (*OIDCResult, error) {
	if !cfg.Enabled() {
		return nil, errors.New("oidc is not configured")
	}

	m.mu.Lock()
	pending, ok := m.states[state]
	if ok {
		delete(m.states, state)
	}
	m.mu.Unlock()

	if !ok || time.Now().UTC().After(pending.ExpiresAt) {
		return nil, errors.New("invalid or expired oidc state")
	}

	ctx = m.withHTTPClient(ctx)
	provider, err := oidc.NewProvider(ctx, cfg.Issuer)
	if err != nil {
		return nil, fmt.Errorf("discover oidc provider: %w", err)
	}

	oauthCfg := oauth2.Config{
		ClientID:     cfg.ClientID,
		ClientSecret: cfg.ClientSecret,
		RedirectURL:  cfg.RedirectURL,
		Endpoint:     provider.Endpoint(),
		Scopes:       ParseOIDCScopes(cfg.Scopes),
	}

	token, err := oauthCfg.Exchange(
		ctx,
		code,
		oauth2.SetAuthURLParam("code_verifier", pending.Verifier),
	)
	if err != nil {
		return nil, fmt.Errorf("exchange oidc code: %w", err)
	}

	rawIDToken, ok := token.Extra("id_token").(string)
	if !ok || rawIDToken == "" {
		return nil, errors.New("oidc token response missing id_token")
	}

	verifier := provider.Verifier(&oidc.Config{ClientID: cfg.ClientID})
	idToken, err := verifier.Verify(ctx, rawIDToken)
	if err != nil {
		return nil, fmt.Errorf("verify id_token: %w", err)
	}

	var claims struct {
		Email string `json:"email"`
		// Some providers (e.g. AWS Cognito) send this as a string.
		EmailVerified any `json:"email_verified"`
	}
	_ = idToken.Claims(&claims)

	var groups []string
	if cfg.AdminGroupEnabled() {
		var rawClaims map[string]any
		if err := idToken.Claims(&rawClaims); err != nil {
			return nil, fmt.Errorf("decode id_token claims: %w", err)
		}
		claimName := cfg.EffectiveGroupsClaim()
		var found bool
		groups, found = extractGroupsClaim(rawClaims, claimName)
		if !found {
			ui, err := provider.UserInfo(ctx, oauth2.StaticTokenSource(token))
			if err != nil {
				return nil, fmt.Errorf("fetch oidc userinfo: %w", err)
			}
			if ui.Subject != idToken.Subject {
				return nil, errors.New("oidc userinfo subject mismatch")
			}
			var uiRaw map[string]any
			if err := ui.Claims(&uiRaw); err != nil {
				return nil, fmt.Errorf("decode oidc userinfo claims: %w", err)
			}
			groups, _ = extractGroupsClaim(uiRaw, claimName)
		}
	}

	return &OIDCResult{
		Issuer:        idToken.Issuer,
		Subject:       idToken.Subject,
		Email:         claims.Email,
		EmailVerified: claims.EmailVerified == true || claims.EmailVerified == "true",
		Groups:        groups,
		SessionKind:   pending.Kind,
		Next:          SanitizeNextPath(pending.Next),
		LinkUserID:    pending.LinkUserID,
	}, nil
}

func (m *OIDCManager) pruneLocked() {
	now := time.Now().UTC()
	for k, v := range m.states {
		if now.After(v.ExpiresAt) {
			delete(m.states, k)
		}
	}
}
