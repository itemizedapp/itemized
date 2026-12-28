package oauth

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	oauth2 "authelia.com/provider/oauth2"
)

type replayClock struct {
	now time.Time
}

func (c *replayClock) Now() time.Time {
	return c.now
}

func (c *replayClock) NowUTC() time.Time {
	return c.now.UTC()
}

type replayFixture struct {
	store    *Store
	provider *OAuthProvider
	client   *Client
	secret   string
	ctx      context.Context
	clock    *replayClock
}

func newReplayFixture(t *testing.T) *replayFixture {
	t.Helper()
	store, _ := newTestStore(t)
	clock := &replayClock{now: time.Now().UTC()}
	store.now = clock.NowUTC
	service := &Service{Store: store, providers: make(map[string]*OAuthProvider)}
	secret, client := newTestClient(t, store, "https://client.example.com/callback")
	ctx := WithIssuer(context.Background(), testIssuer)
	provider, err := service.Provider(ctx, testIssuer)
	if err != nil {
		t.Fatalf("provider: %v", err)
	}
	provider.Config.Clock = clock
	return &replayFixture{store: store, provider: provider, client: client, secret: secret, ctx: ctx, clock: clock}
}

func (f *replayFixture) authorizeCode(t *testing.T, verifier string) string {
	t.Helper()
	digest := sha256.Sum256([]byte(verifier))
	query := url.Values{
		"client_id":             {f.client.ID},
		"redirect_uri":          {f.client.RedirectURIs[0]},
		"response_type":         {"code"},
		"scope":                 {Scope},
		"state":                 {"state-state-state"},
		"code_challenge":        {base64.RawURLEncoding.EncodeToString(digest[:])},
		"code_challenge_method": {"S256"},
	}
	req := httptest.NewRequest(http.MethodGet, testIssuer+"/oauth/authorize?"+query.Encode(), nil)
	authorize, err := f.provider.OAuth2.NewAuthorizeRequest(f.ctx, req)
	if err != nil {
		t.Fatalf("authorize request: %v", oauth2.ErrorToDebugRFC6749Error(err))
	}
	GrantMCP(authorize, f.provider.Resource)
	response, err := f.provider.OAuth2.NewAuthorizeResponse(f.ctx, authorize, &oauth2.DefaultSession{Subject: "1"})
	if err != nil {
		t.Fatalf("authorize response: %v", oauth2.ErrorToDebugRFC6749Error(err))
	}
	return response.GetCode()
}

func (f *replayFixture) authorizationForm(code, verifier string) url.Values {
	return url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {code},
		"redirect_uri":  {f.client.RedirectURIs[0]},
		"code_verifier": {verifier},
	}
}

func (f *replayFixture) refreshForm(refresh string) url.Values {
	return url.Values{"grant_type": {"refresh_token"}, "refresh_token": {refresh}}
}

func (f *replayFixture) token(t *testing.T, form url.Values) (string, string) {
	t.Helper()
	return tokenRequest(t, f.provider, f.ctx, "post", f.client.ID, f.secret, form)
}

func (f *replayFixture) tokenError(form url.Values) error {
	form = cloneValues(form)
	form.Set("client_id", f.client.ID)
	form.Set("client_secret", f.secret)
	req := httptest.NewRequest(http.MethodPost, testIssuer+"/oauth/token", strings.NewReader(form.Encode()))
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	request, err := f.provider.OAuth2.NewAccessRequest(f.ctx, req, &oauth2.DefaultSession{})
	if err != nil {
		return err
	}
	_, err = f.provider.OAuth2.NewAccessResponse(f.ctx, request)
	return err
}

func (f *replayFixture) rowCount(t *testing.T, table, signature string) int {
	t.Helper()
	var count int
	if err := f.store.db.QueryRow(`SELECT COUNT(1) FROM `+table+` WHERE signature = ?`, signature).Scan(&count); err != nil {
		t.Fatal(err)
	}
	return count
}

func (f *replayFixture) refreshActive(t *testing.T, signature string) int {
	t.Helper()
	var active int
	if err := f.store.db.QueryRow(`SELECT active FROM oauth_refresh_tokens WHERE signature = ?`, signature).Scan(&active); err != nil {
		t.Fatal(err)
	}
	return active
}

func TestCleanupExpiredRetainsAuthorizeCodeReplayEvidence(t *testing.T) {
	fixture := newReplayFixture(t)
	verifier := "authorize-code-replay-verifier-authorize-code-replay-verifier"
	code := fixture.authorizeCode(t, verifier)
	form := fixture.authorizationForm(code, verifier)
	_, refresh := fixture.token(t, form)
	refreshSignature := fixture.provider.Strategy.RefreshTokenSignature(fixture.ctx, refresh)
	codeSignature := fixture.provider.Strategy.AuthorizeCodeSignature(fixture.ctx, code)

	fixture.clock.now = fixture.clock.now.Add(3 * time.Hour)
	if err := fixture.store.CleanupExpired(fixture.ctx); err != nil {
		t.Fatalf("cleanup: %v", err)
	}
	if count := fixture.rowCount(t, "oauth_authorize_codes", codeSignature); count != 1 {
		t.Fatalf("used code rows after cleanup = %d, want 1", count)
	}
	if err := fixture.tokenError(form); !oauth2.IsOutermostError(err, oauth2.ErrInvalidGrant) {
		t.Fatalf("replayed code error = %v, want invalid_grant", oauth2.ErrorToDebugRFC6749Error(err))
	}
	if active := fixture.refreshActive(t, refreshSignature); active != 0 {
		t.Fatalf("refresh token active after code replay = %d, want 0", active)
	}

	fixture.clock.now = fixture.clock.now.Add(refreshTokenLifespan)
	if err := fixture.store.CleanupExpired(fixture.ctx); err != nil {
		t.Fatalf("retention cleanup: %v", err)
	}
	if count := fixture.rowCount(t, "oauth_authorize_codes", codeSignature); count != 0 {
		t.Fatalf("used code rows after retention = %d, want 0", count)
	}
}

func TestCleanupExpiredRetainsRotatedRefreshTokenReplayEvidence(t *testing.T) {
	fixture := newReplayFixture(t)
	verifier := "refresh-token-replay-verifier-refresh-token-replay-verifier"
	code := fixture.authorizeCode(t, verifier)
	_, refresh := fixture.token(t, fixture.authorizationForm(code, verifier))
	oldSignature := fixture.provider.Strategy.RefreshTokenSignature(fixture.ctx, refresh)

	fixture.clock.now = fixture.clock.now.Add(29 * 24 * time.Hour)
	_, rotated := fixture.token(t, fixture.refreshForm(refresh))
	rotatedSignature := fixture.provider.Strategy.RefreshTokenSignature(fixture.ctx, rotated)
	fixture.clock.now = fixture.clock.now.Add(25 * time.Hour)
	if err := fixture.store.CleanupExpired(fixture.ctx); err != nil {
		t.Fatalf("cleanup: %v", err)
	}
	if count := fixture.rowCount(t, "oauth_refresh_tokens", oldSignature); count != 1 {
		t.Fatalf("rotated refresh rows after cleanup = %d, want 1", count)
	}
	if err := fixture.tokenError(fixture.refreshForm(refresh)); !oauth2.IsOutermostError(err, oauth2.ErrInvalidGrant) {
		t.Fatalf("replayed refresh error = %v, want invalid_grant", oauth2.ErrorToDebugRFC6749Error(err))
	}
	if active := fixture.refreshActive(t, rotatedSignature); active != 0 {
		t.Fatalf("rotated refresh token active after replay = %d, want 0", active)
	}

	fixture.clock.now = fixture.clock.now.Add(refreshTokenLifespan)
	if err := fixture.store.CleanupExpired(fixture.ctx); err != nil {
		t.Fatalf("retention cleanup: %v", err)
	}
	if count := fixture.rowCount(t, "oauth_refresh_tokens", oldSignature); count != 0 {
		t.Fatalf("rotated refresh rows after retention = %d, want 0", count)
	}
}
