package auth

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"itemized/internal/db"
)

func TestSetupAuthSessionsAndMiddleware(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	svc := NewService(conn)
	ctx := context.Background()

	// 1. First-run admin setup succeeds once, then locks out.
	admin, err := svc.SetupAdmin(ctx, "Admin@Example.com", "supersecret123")
	if err != nil {
		t.Fatalf("SetupAdmin failed: %v", err)
	}
	if admin.Role != RoleAdmin || admin.Email != "admin@example.com" {
		t.Fatalf("unexpected admin user: %+v", admin)
	}
	if _, err := svc.SetupAdmin(ctx, "other@example.com", "supersecret123"); err != ErrAlreadyInitialized {
		t.Fatalf("expected ErrAlreadyInitialized, got %v", err)
	}

	// 2. Authenticate valid vs invalid credentials.
	if _, err := svc.Authenticate(ctx, "admin@example.com", "wrongpassword"); err != ErrInvalidCredentials {
		t.Fatalf("expected ErrInvalidCredentials, got %v", err)
	}
	gotUser, err := svc.Authenticate(ctx, "ADMIN@example.com", "supersecret123")
	if err != nil || gotUser.ID != admin.ID {
		t.Fatalf("Authenticate failed: user=%+v err=%v", gotUser, err)
	}

	// 3. Create cookie and bearer sessions and verify RequireAuth middleware.
	cookieTok, _, err := svc.CreateSession(ctx, admin.ID, SessionKindCookie, "browser", "127.0.0.1", time.Hour)
	if err != nil {
		t.Fatalf("CreateSession cookie: %v", err)
	}
	bearerTok, _, err := svc.CreateSession(ctx, admin.ID, SessionKindBearer, "ios", "127.0.0.1", time.Hour)
	if err != nil {
		t.Fatalf("CreateSession bearer: %v", err)
	}

	protected := RequireAuth(svc, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u := UserFromContext(r.Context())
		if u == nil || u.ID != admin.ID {
			t.Fatalf("expected user in context")
		}
		w.WriteHeader(http.StatusOK)
	}))

	// Unauthenticated -> 401
	rec := httptest.NewRecorder()
	protected.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/test", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", rec.Code)
	}

	// Cookie auth -> 200
	reqCookie := httptest.NewRequest(http.MethodGet, "/api/test", nil)
	reqCookie.AddCookie(&http.Cookie{Name: SessionCookieName, Value: cookieTok})
	rec = httptest.NewRecorder()
	protected.ServeHTTP(rec, reqCookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for cookie auth, got %d", rec.Code)
	}

	// Bearer auth -> 200
	reqBearer := httptest.NewRequest(http.MethodGet, "/api/test", nil)
	reqBearer.Header.Set("Authorization", "Bearer "+bearerTok)
	rec = httptest.NewRecorder()
	protected.ServeHTTP(rec, reqBearer)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for bearer auth, got %d", rec.Code)
	}

	// Logout revokes token -> 401
	if err := svc.RevokeToken(ctx, bearerTok); err != nil {
		t.Fatalf("RevokeToken: %v", err)
	}
	rec = httptest.NewRecorder()
	protected.ServeHTTP(rec, reqBearer)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 after logout, got %d", rec.Code)
	}
}

func TestHomeAssistantUserProvisioningAndSync(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()
	svc := NewService(conn)
	ctx := context.Background()

	// First trusted HA user is a member, never auto-promoted on an empty DB.
	member, err := svc.UpsertHomeAssistantUser(ctx, "user-nonadmin", "alice", "Alice Example", "system-users")
	if err != nil {
		t.Fatalf("provision member: %v", err)
	}
	if member.Role != RoleMember {
		t.Fatalf("first non-admin HA user role = %q, want member", member.Role)
	}
	if member.DisplayName == nil || *member.DisplayName != "Alice Example" || member.Username == nil || *member.Username != "alice" {
		t.Fatalf("profile not stored: %+v", member)
	}
	if !strings.HasPrefix(member.Email, "ha-user-nonadmin@") {
		t.Fatalf("unexpected synthetic email %q", member.Email)
	}
	if got, _ := svc.LocalUserCount(ctx); got != 0 {
		t.Fatalf("LocalUserCount = %d, want 0 for HA-only database", got)
	}

	// Same headers cause no write.
	if _, err := conn.Exec(`UPDATE users SET updated_at = '2000-01-01T00:00:00Z' WHERE id = ?`, member.ID); err != nil {
		t.Fatalf("seed updated_at: %v", err)
	}
	if _, err := svc.UpsertHomeAssistantUser(ctx, "user-nonadmin", "alice", "Alice Example", "system-users"); err != nil {
		t.Fatalf("resync member: %v", err)
	}
	var unchanged string
	if err := conn.QueryRow(`SELECT updated_at FROM users WHERE id = ?`, member.ID).Scan(&unchanged); err != nil {
		t.Fatalf("read updated_at: %v", err)
	}
	if unchanged != "2000-01-01T00:00:00Z" {
		t.Fatalf("unchanged HA sync wrote updated_at %q", unchanged)
	}

	// Changed groups and profile sync immediately.
	updated, err := svc.UpsertHomeAssistantUser(ctx, "user-nonadmin", "alice2", "Alice Two", "system-admin,system-users")
	if err != nil {
		t.Fatalf("promote member: %v", err)
	}
	if updated.Role != RoleAdmin || updated.Username == nil || *updated.Username != "alice2" || updated.DisplayName == nil || *updated.DisplayName != "Alice Two" {
		t.Fatalf("profile did not sync: %+v", updated)
	}

	// Demotion of the only HA admin bypasses ErrLastAdmin.
	demoted, err := svc.UpsertHomeAssistantUser(ctx, "user-nonadmin", "alice2", "Alice Two", "system-users")
	if err != nil {
		t.Fatalf("demote HA admin: %v", err)
	}
	if demoted.Role != RoleMember {
		t.Fatalf("demoted role = %q, want member", demoted.Role)
	}

	// A second HA identity is provisioned and keyed by immutable subject.
	admin, err := svc.UpsertHomeAssistantUser(ctx, "user-admin", "admin", "Admin User", "system-admin")
	if err != nil {
		t.Fatalf("provision admin: %v", err)
	}
	if admin.Role != RoleAdmin {
		t.Fatalf("admin role = %q, want admin", admin.Role)
	}
	if admin.ID == member.ID {
		t.Fatalf("distinct subjects produced the same user")
	}

	// HA-managed accounts cannot change email or password via UpdateAccount.
	if _, err := svc.UpdateAccount(ctx, admin.ID, 0, "other@example.com", "", "", "", nil, nil, false, nil); !errors.Is(err, ErrForbidden) {
		t.Fatalf("email change error = %v, want ErrForbidden", err)
	}
	if _, err := svc.UpdateAccount(ctx, admin.ID, 0, "", "", "newpassword123", "", nil, nil, false, nil); !errors.Is(err, ErrForbidden) {
		t.Fatalf("password change error = %v, want ErrForbidden", err)
	}
	if _, err := svc.UpdateAccount(ctx, admin.ID, 0, "", "", "", "dark", nil, nil, false, nil); err != nil {
		t.Fatalf("theme change should be allowed: %v", err)
	}
}

type countingTransport struct {
	calls int
	base  http.RoundTripper
}

func (t *countingTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	t.calls++
	return t.base.RoundTrip(req)
}

func TestOIDCManagerRoutesRequestsThroughInjectedHTTPClient(t *testing.T) {
	var discoveryHits int
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.Contains(r.URL.Path, ".well-known/openid-configuration") {
			http.NotFound(w, r)
			return
		}
		discoveryHits++
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{
			"issuer": "` + "http://" + r.Host + `",
			"authorization_endpoint": "` + "http://" + r.Host + `/authorize",
			"token_endpoint": "` + "http://" + r.Host + `/token",
			"jwks_uri": "` + "http://" + r.Host + `/jwks",
			"response_types_supported": ["code"],
			"subject_types_supported": ["public"],
			"id_token_signing_alg_values_supported": ["RS256"]
		}`))
	}))
	defer srv.Close()

	transport := &countingTransport{base: http.DefaultTransport}
	mgr := NewOIDCManager()
	mgr.HTTPClient = &http.Client{Transport: transport}

	authURL, err := mgr.BeginAuth(context.Background(), OIDCConfig{
		Issuer:      srv.URL,
		ClientID:    "client",
		RedirectURL: "https://app.example.com/callback",
	}, SessionKindCookie, "/")
	if err != nil {
		t.Fatalf("BeginAuth: %v", err)
	}
	if authURL == "" {
		t.Fatalf("BeginAuth returned empty URL")
	}
	if discoveryHits == 0 {
		t.Fatalf("expected OIDC discovery to hit the test provider")
	}
	if transport.calls == 0 {
		t.Fatalf("expected OIDC discovery to route through injected HTTPClient")
	}
}

func TestOIDCUserLinkingAndAutoProvision(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	svc := NewService(conn)
	ctx := context.Background()

	// Create existing local user.
	u, err := svc.SetupAdmin(ctx, "alice@example.com", "password123")
	if err != nil {
		t.Fatalf("SetupAdmin: %v", err)
	}

	// An unverified email never links to an existing account, with or without auto-provisioning.
	for _, autoProvision := range []bool{false, true} {
		_, err := findOrLink(svc, ctx, "https://idp.local", "sub-123", "alice@example.com", autoProvision)
		if !errors.Is(err, ErrEmailNotVerified) || !errors.Is(err, ErrUnauthorized) {
			t.Fatalf("expected ErrEmailNotVerified, got %v", err)
		}
	}
	unlinked, err := svc.GetUser(ctx, u.ID)
	if err != nil || unlinked.OIDCSubject != nil {
		t.Fatalf("expected account to stay unlinked, got %+v err=%v", unlinked, err)
	}

	// Link by verified email on first OIDC login.
	res, err := svc.FindOrLinkOIDCUserWithOptions(ctx, "https://idp.local", "sub-123", "alice@example.com", OIDCUserOptions{EmailVerified: true})
	if err != nil {
		t.Fatalf("link by verified email: %v", err)
	}
	linked := res.User
	if linked.ID != u.ID || linked.OIDCSubject == nil || *linked.OIDCSubject != "sub-123" {
		t.Fatalf("expected linked user, got %+v", linked)
	}

	// Subsequent login matches (issuer, subject) even without email.
	again, err := findOrLink(svc, ctx, "https://idp.local", "sub-123", "", false)
	if err != nil || again.ID != u.ID {
		t.Fatalf("expected match by issuer+sub, got %+v err=%v", again, err)
	}

	// Unknown user with autoProvision=false -> ErrUnauthorized.
	if _, err := findOrLink(svc, ctx, "https://idp.local", "sub-999", "bob@example.com", false); err != ErrUnauthorized {
		t.Fatalf("expected ErrUnauthorized, got %v", err)
	}

	// Unknown user with autoProvision=true -> creates member.
	bob, err := findOrLink(svc, ctx, "https://idp.local", "sub-999", "bob@example.com", true)
	if err != nil || bob.Role != RoleMember {
		t.Fatalf("expected auto-provisioned member, got %+v err=%v", bob, err)
	}

	// OIDC disabled check.
	if (OIDCConfig{}).Enabled() {
		t.Fatalf("expected empty OIDCConfig to be disabled")
	}
}

func TestOIDCRoleSyncAndLastAdminGuard(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	svc := NewService(conn)
	ctx := context.Background()

	// Empty DB with SyncRole=true and Role=member MUST NOT auto-promote first user.
	firstRes, err := svc.FindOrLinkOIDCUserWithOptions(ctx, "https://idp.local", "sub-first", "first@example.com", OIDCUserOptions{
		AutoProvision: true,
		SyncRole:      true,
		Role:          RoleMember,
	})
	if err != nil {
		t.Fatalf("provision first user: %v", err)
	}
	if firstRes.User.Role != RoleMember || firstRes.RoleDemotionSkipped {
		t.Fatalf("expected first user to be member without skipped demotion, got %+v", firstRes)
	}

	// Promote first user on next OIDC login.
	promoted, err := svc.FindOrLinkOIDCUserWithOptions(ctx, "https://idp.local", "sub-first", "first@example.com", OIDCUserOptions{
		SyncRole: true,
		Role:     RoleAdmin,
	})
	if err != nil {
		t.Fatalf("promote first user: %v", err)
	}
	if promoted.User.Role != RoleAdmin || promoted.RoleDemotionSkipped {
		t.Fatalf("expected promoted admin, got %+v", promoted)
	}

	// Unchanged role performs no updated_at write.
	sentinelTime := "2020-01-01T00:00:00Z"
	if _, err := conn.ExecContext(ctx, `UPDATE users SET updated_at = ? WHERE id = ?`, sentinelTime, promoted.User.ID); err != nil {
		t.Fatalf("seed updated_at: %v", err)
	}
	unchanged, err := svc.FindOrLinkOIDCUserWithOptions(ctx, "https://idp.local", "sub-first", "first@example.com", OIDCUserOptions{
		SyncRole: true,
		Role:     RoleAdmin,
	})
	if err != nil {
		t.Fatalf("unchanged role login: %v", err)
	}
	if unchanged.User.UpdatedAt != sentinelTime {
		t.Fatalf("expected unchanged role to skip DB write, updated_at=%q want %q", unchanged.User.UpdatedAt, sentinelTime)
	}

	// Last remaining admin MUST NOT be demoted.
	protected, err := svc.FindOrLinkOIDCUserWithOptions(ctx, "https://idp.local", "sub-first", "first@example.com", OIDCUserOptions{
		SyncRole: true,
		Role:     RoleMember,
	})
	if err != nil {
		t.Fatalf("last admin login: %v", err)
	}
	if protected.User.Role != RoleAdmin || !protected.RoleDemotionSkipped {
		t.Fatalf("expected last admin retained with RoleDemotionSkipped=true, got %+v", protected)
	}

	// Pre-created local member linked by email gets promoted on first OIDC login.
	localMember, err := svc.CreateUser(ctx, "second@example.com", "password123", RoleMember)
	if err != nil {
		t.Fatalf("CreateUser: %v", err)
	}
	linkedPromoted, err := svc.FindOrLinkOIDCUserWithOptions(ctx, "https://idp.local", "sub-second", "second@example.com", OIDCUserOptions{
		SyncRole:      true,
		EmailVerified: true,
		Role:          RoleAdmin,
	})
	if err != nil {
		t.Fatalf("email link promote: %v", err)
	}
	if linkedPromoted.User.ID != localMember.ID || linkedPromoted.User.Role != RoleAdmin {
		t.Fatalf("expected email-linked user promoted to admin, got %+v", linkedPromoted.User)
	}

	// With two admins, demoting the first admin succeeds.
	demoted, err := svc.FindOrLinkOIDCUserWithOptions(ctx, "https://idp.local", "sub-first", "first@example.com", OIDCUserOptions{
		SyncRole: true,
		Role:     RoleMember,
	})
	if err != nil {
		t.Fatalf("demote first admin: %v", err)
	}
	if demoted.User.Role != RoleMember || demoted.RoleDemotionSkipped {
		t.Fatalf("expected demoted member, got %+v", demoted)
	}

	// Existing local admin linked by email when they are the ONLY admin is protected from demotion.
	emailProtected, err := svc.FindOrLinkOIDCUserWithOptions(ctx, "https://idp.local", "sub-third", "third@example.com", OIDCUserOptions{
		AutoProvision: true,
		SyncRole:      true,
		Role:          RoleMember,
	})
	if err != nil || emailProtected.User.Role != RoleMember {
		t.Fatalf("provision third member: %+v err=%v", emailProtected, err)
	}
	onlyAdmin, err := svc.CreateUser(ctx, "fourth@example.com", "password123", RoleAdmin)
	if err != nil {
		t.Fatalf("CreateUser fourth: %v", err)
	}
	// Demote second so onlyAdmin is the sole admin.
	if _, err := svc.UpdateUserRole(ctx, localMember.ID, RoleMember); err != nil {
		t.Fatalf("demote second: %v", err)
	}
	linkedProtected, err := svc.FindOrLinkOIDCUserWithOptions(ctx, "https://idp.local", "sub-fourth", "fourth@example.com", OIDCUserOptions{
		SyncRole:      true,
		EmailVerified: true,
		Role:          RoleMember,
	})
	if err != nil {
		t.Fatalf("email link last admin: %v", err)
	}
	if linkedProtected.User.ID != onlyAdmin.ID || linkedProtected.User.Role != RoleAdmin || !linkedProtected.RoleDemotionSkipped {
		t.Fatalf("expected email-linked last admin retained, got %+v", linkedProtected)
	}

	// Invalid role rejected when SyncRole is true.
	if _, err := svc.FindOrLinkOIDCUserWithOptions(ctx, "https://idp.local", "sub-first", "first@example.com", OIDCUserOptions{
		SyncRole: true,
		Role:     "superadmin",
	}); !errors.Is(err, ErrInvalidRole) {
		t.Fatalf("expected ErrInvalidRole, got %v", err)
	}
}

func TestOIDCEmptyDBAutoPromotesWhenSyncDisabled(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	svc := NewService(conn)
	u, err := findOrLink(svc, context.Background(), "https://idp.local", "sub-1", "first@example.com", true)
	if err != nil {
		t.Fatalf("FindOrLinkOIDCUserWithOptions: %v", err)
	}
	if u.Role != RoleAdmin {
		t.Fatalf("expected first user auto-promoted to admin when sync disabled, got %q", u.Role)
	}
}

func TestSessionRevocationOnPasswordResetAndChange(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	svc := NewService(conn)
	ctx := context.Background()

	u, err := svc.SetupAdmin(ctx, "admin@example.com", "password123")
	if err != nil {
		t.Fatalf("SetupAdmin: %v", err)
	}

	// Create two sessions for the user.
	tok1, sess1, err := svc.CreateSession(ctx, u.ID, SessionKindCookie, "browser-1", "127.0.0.1", time.Hour)
	if err != nil {
		t.Fatalf("CreateSession 1: %v", err)
	}
	tok2, _, err := svc.CreateSession(ctx, u.ID, SessionKindBearer, "mobile-2", "127.0.0.1", time.Hour)
	if err != nil {
		t.Fatalf("CreateSession 2: %v", err)
	}

	// Changing own password keeps current session (sess1) and revokes other sessions (tok2).
	if _, err := svc.UpdateAccount(ctx, u.ID, sess1.ID, "", "password123", "newpassword456", "", nil, nil, false, nil); err != nil {
		t.Fatalf("UpdateAccount password change: %v", err)
	}
	if _, _, err := svc.ValidateToken(ctx, tok1); err != nil {
		t.Fatalf("expected current session tok1 to remain valid, got %v", err)
	}
	if _, _, err := svc.ValidateToken(ctx, tok2); err != ErrUnauthorized {
		t.Fatalf("expected other session tok2 to be revoked, got %v", err)
	}

	// Admin password reset revokes ALL sessions including tok1.
	tok3, _, err := svc.CreateSession(ctx, u.ID, SessionKindBearer, "tablet-3", "127.0.0.1", time.Hour)
	if err != nil {
		t.Fatalf("CreateSession 3: %v", err)
	}
	if err := svc.ResetPassword(ctx, u.ID, "resetpassword789"); err != nil {
		t.Fatalf("ResetPassword: %v", err)
	}
	if _, _, err := svc.ValidateToken(ctx, tok1); err != ErrUnauthorized {
		t.Fatalf("expected tok1 revoked after ResetPassword, got %v", err)
	}
	if _, _, err := svc.ValidateToken(ctx, tok3); err != ErrUnauthorized {
		t.Fatalf("expected tok3 revoked after ResetPassword, got %v", err)
	}
}

func TestUpdateUserRoleSafeguards(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	svc := NewService(conn)
	ctx := context.Background()

	admin1, err := svc.SetupAdmin(ctx, "admin1@example.com", "password123")
	if err != nil {
		t.Fatalf("SetupAdmin: %v", err)
	}
	member, err := svc.CreateUser(ctx, "member@example.com", "password123", RoleMember)
	if err != nil {
		t.Fatalf("CreateUser: %v", err)
	}

	// Cannot demote the only remaining admin.
	if _, err := svc.UpdateUserRole(ctx, admin1.ID, RoleMember); err != ErrLastAdmin {
		t.Fatalf("expected ErrLastAdmin, got %v", err)
	}

	// Promote member to admin.
	promoted, err := svc.UpdateUserRole(ctx, member.ID, RoleAdmin)
	if err != nil || promoted.Role != RoleAdmin {
		t.Fatalf("expected promoted admin, got user=%+v err=%v", promoted, err)
	}

	// With two admins, demoting one to member succeeds.
	demoted, err := svc.UpdateUserRole(ctx, promoted.ID, RoleMember)
	if err != nil || demoted.Role != RoleMember {
		t.Fatalf("expected demoted member, got user=%+v err=%v", demoted, err)
	}

	// Invalid role and unknown user errors.
	if _, err := svc.UpdateUserRole(ctx, member.ID, "owner"); err != ErrInvalidRole {
		t.Fatalf("expected ErrInvalidRole, got %v", err)
	}
	if _, err := svc.UpdateUserRole(ctx, 9999, RoleAdmin); err != ErrUserNotFound {
		t.Fatalf("expected ErrUserNotFound, got %v", err)
	}
}

func TestSanitizeNextPath(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"", "/"},
		{"   ", "/"},
		{"/", "/"},
		{"/go/i/42", "/go/i/42"},
		{"/go/p/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", "/go/p/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"},
		{"/go/l/3?foo=bar", "/go/l/3?foo=bar"},
		{"https://evil.example/phish", "/"},
		{"http://evil.example/go/i/1", "/"},
		{"//evil.example/go/i/1", "/"},
		{"/\\evil.example", "/"},
		{"/go/i/1\\foo", "/"},
		{"/go/i/1\r\nSet-Cookie: a=b", "/"},
		{"javascript:alert(1)", "/"},
	}
	for _, tc := range cases {
		if got := SanitizeNextPath(tc.in); got != tc.want {
			t.Errorf("SanitizeNextPath(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestUserThemePreference(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	svc := NewService(conn)
	ctx := context.Background()

	u, err := svc.SetupAdmin(ctx, "admin@example.com", "password123")
	if err != nil {
		t.Fatalf("SetupAdmin: %v", err)
	}
	if u.Theme != ThemeSystem {
		t.Fatalf("expected default theme %q, got %q", ThemeSystem, u.Theme)
	}

	m, err := svc.CreateUser(ctx, "member@example.com", "password123", RoleMember)
	if err != nil {
		t.Fatalf("CreateUser: %v", err)
	}
	if m.Theme != ThemeSystem {
		t.Fatalf("expected member default theme %q, got %q", ThemeSystem, m.Theme)
	}

	// Update theme to light without changing email or password.
	updated, err := svc.UpdateAccount(ctx, u.ID, 0, "", "", "", ThemeLight, nil, nil, false, nil)
	if err != nil {
		t.Fatalf("UpdateAccount theme=light: %v", err)
	}
	if updated.Theme != ThemeLight || updated.Email != "admin@example.com" {
		t.Fatalf("unexpected updated user: %+v", updated)
	}

	// Verify persisted across GetUser, ListUsers, Authenticate, and ValidateToken.
	tok, _, err := svc.CreateSession(ctx, u.ID, SessionKindBearer, "test", "127.0.0.1", time.Hour)
	if err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	fromTok, _, err := svc.ValidateToken(ctx, tok)
	if err != nil || fromTok.Theme != ThemeLight {
		t.Fatalf("ValidateToken expected theme %q, got %+v err=%v", ThemeLight, fromTok, err)
	}
	fromAuth, err := svc.Authenticate(ctx, "admin@example.com", "password123")
	if err != nil || fromAuth.Theme != ThemeLight {
		t.Fatalf("Authenticate expected theme %q, got %+v err=%v", ThemeLight, fromAuth, err)
	}

	// Invalid theme is rejected without changing stored value.
	if _, err := svc.UpdateAccount(ctx, u.ID, 0, "", "", "", "sepia", nil, nil, false, nil); err != ErrInvalidTheme {
		t.Fatalf("expected ErrInvalidTheme, got %v", err)
	}
	reloaded, err := svc.GetUser(ctx, u.ID)
	if err != nil || reloaded.Theme != ThemeLight {
		t.Fatalf("expected stored theme to remain %q, got %+v err=%v", ThemeLight, reloaded, err)
	}
}

func TestUserQuickActionsPreference(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	svc := NewService(conn)
	ctx := context.Background()

	u, err := svc.SetupAdmin(ctx, "admin@example.com", "password123")
	if err != nil {
		t.Fatalf("SetupAdmin: %v", err)
	}
	if !u.QuickActionsEnabled {
		t.Fatalf("expected default quick_actions_enabled=true, got false")
	}

	m, err := svc.CreateUser(ctx, "member@example.com", "password123", RoleMember)
	if err != nil {
		t.Fatalf("CreateUser: %v", err)
	}
	if !m.QuickActionsEnabled {
		t.Fatalf("expected member default quick_actions_enabled=true, got false")
	}

	// Toggle off independently of email/password/theme.
	disabled := false
	updated, err := svc.UpdateAccount(ctx, u.ID, 0, "", "", "", "", &disabled, nil, false, nil)
	if err != nil {
		t.Fatalf("UpdateAccount quick_actions_enabled=false: %v", err)
	}
	if updated.QuickActionsEnabled || updated.Email != "admin@example.com" || updated.Theme != ThemeSystem {
		t.Fatalf("unexpected updated user: %+v", updated)
	}

	// Persists across ValidateToken, Authenticate, GetUser, and ListUsers.
	tok, _, err := svc.CreateSession(ctx, u.ID, SessionKindBearer, "test", "127.0.0.1", time.Hour)
	if err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	fromTok, _, err := svc.ValidateToken(ctx, tok)
	if err != nil || fromTok.QuickActionsEnabled {
		t.Fatalf("ValidateToken expected quick_actions_enabled=false, got %+v err=%v", fromTok, err)
	}
	fromAuth, err := svc.Authenticate(ctx, "admin@example.com", "password123")
	if err != nil || fromAuth.QuickActionsEnabled {
		t.Fatalf("Authenticate expected quick_actions_enabled=false, got %+v err=%v", fromAuth, err)
	}
	users, err := svc.ListUsers(ctx)
	if err != nil || len(users) != 2 || users[0].QuickActionsEnabled || !users[1].QuickActionsEnabled {
		t.Fatalf("ListUsers unexpected quick_actions_enabled values: %+v err=%v", users, err)
	}

	// Toggle back on.
	enabled := true
	updated, err = svc.UpdateAccount(ctx, u.ID, 0, "", "", "", "", &enabled, nil, false, nil)
	if err != nil || !updated.QuickActionsEnabled {
		t.Fatalf("UpdateAccount quick_actions_enabled=true failed: user=%+v err=%v", updated, err)
	}
}

func TestUserLanguagePreference(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	svc := NewService(conn)
	ctx := context.Background()

	u, err := svc.SetupAdmin(ctx, "admin@example.com", "password123")
	if err != nil {
		t.Fatalf("SetupAdmin: %v", err)
	}
	if u.Language != "" {
		t.Fatalf("expected default language=\"\", got %q", u.Language)
	}

	// Set BCP-47 tag -> normalized primary subtag.
	esMX := "es-MX"
	updated, err := svc.UpdateAccount(ctx, u.ID, 0, "", "", "", "", nil, &esMX, false, nil)
	if err != nil || updated.Language != "es" {
		t.Fatalf("UpdateAccount language=es-MX: user=%+v err=%v", updated, err)
	}

	// Omitting language (nil) leaves preference untouched.
	updated, err = svc.UpdateAccount(ctx, u.ID, 0, "", "", "", ThemeDark, nil, nil, false, nil)
	if err != nil || updated.Language != "es" || updated.Theme != ThemeDark {
		t.Fatalf("UpdateAccount nil language changed preference: user=%+v err=%v", updated, err)
	}

	// Reject unsupported language without modifying stored value.
	bad := "xx"
	if _, err := svc.UpdateAccount(ctx, u.ID, 0, "", "", "", "", nil, &bad, false, nil); !errors.Is(err, ErrInvalidLanguage) {
		t.Fatalf("expected ErrInvalidLanguage, got %v", err)
	}

	// Persists across ValidateToken, Authenticate, PAT auth, GetUser, and ListUsers.
	tok, _, err := svc.CreateSession(ctx, u.ID, SessionKindBearer, "test", "127.0.0.1", time.Hour)
	if err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	if fromTok, _, err := svc.ValidateToken(ctx, tok); err != nil || fromTok.Language != "es" {
		t.Fatalf("ValidateToken language=%v err=%v", fromTok, err)
	}
	rawPAT, _, err := svc.CreateAPIToken(ctx, u.ID, "cli", nil)
	if err != nil {
		t.Fatalf("CreateAPIToken: %v", err)
	}
	if fromPAT, _, err := svc.ValidateToken(ctx, rawPAT); err != nil || fromPAT.Language != "es" {
		t.Fatalf("ValidateToken(PAT) language=%v err=%v", fromPAT, err)
	}
	if fromAuth, err := svc.Authenticate(ctx, "admin@example.com", "password123"); err != nil || fromAuth.Language != "es" {
		t.Fatalf("Authenticate language=%v err=%v", fromAuth, err)
	}
	if users, err := svc.ListUsers(ctx); err != nil || len(users) != 1 || users[0].Language != "es" {
		t.Fatalf("ListUsers language=%+v err=%v", users, err)
	}

	// HA-managed user can update language.
	haUser, err := svc.UpsertHomeAssistantUser(ctx, "ha-sub-1", "hauser", "HA User", "")
	if err != nil {
		t.Fatalf("UpsertHomeAssistantUser: %v", err)
	}
	nl := "nl"
	if haUpdated, err := svc.UpdateAccount(ctx, haUser.ID, 0, "", "", "", "", nil, &nl, false, nil); err != nil || haUpdated.Language != "nl" {
		t.Fatalf("HA UpdateAccount language=nl: user=%+v err=%v", haUpdated, err)
	}

	// Resetting to empty string clears back to inherit default.
	empty := ""
	if reset, err := svc.UpdateAccount(ctx, u.ID, 0, "", "", "", "", nil, &empty, false, nil); err != nil || reset.Language != "" {
		t.Fatalf("UpdateAccount reset language=\"\": user=%+v err=%v", reset, err)
	}
}

func TestUserDefaultPrinterPreference(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	svc := NewService(conn)
	ctx := context.Background()

	now := db.NowUTC()
	res, err := conn.Exec(`
		INSERT INTO printers (name, driver, endpoint, enabled, created_at, updated_at)
		VALUES ('Pantry', 'browser_pdf', '', 1, ?, ?)
	`, now, now)
	if err != nil {
		t.Fatalf("insert printer: %v", err)
	}
	printerID, _ := res.LastInsertId()

	u, err := svc.SetupAdmin(ctx, "admin@example.com", "password123")
	if err != nil {
		t.Fatalf("SetupAdmin: %v", err)
	}
	if u.DefaultPrinterID != nil {
		t.Fatalf("expected nil DefaultPrinterID by default, got %v", *u.DefaultPrinterID)
	}

	// Set default printer.
	updated, err := svc.UpdateAccount(ctx, u.ID, 0, "", "", "", "", nil, nil, true, &printerID)
	if err != nil || updated.DefaultPrinterID == nil || *updated.DefaultPrinterID != printerID {
		t.Fatalf("set DefaultPrinterID: user=%+v err=%v", updated, err)
	}

	// Omitted (set=false) preserves existing preference when updating theme.
	updated, err = svc.UpdateAccount(ctx, u.ID, 0, "", "", "", ThemeDark, nil, nil, false, nil)
	if err != nil || updated.DefaultPrinterID == nil || *updated.DefaultPrinterID != printerID {
		t.Fatalf("omitted DefaultPrinterID changed: user=%+v err=%v", updated, err)
	}

	// Persists across ValidateToken, PAT auth, Authenticate, GetUser, GetUserByEmail, and ListUsers.
	tok, _, err := svc.CreateSession(ctx, u.ID, SessionKindBearer, "test", "127.0.0.1", time.Hour)
	if err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	if fromTok, _, err := svc.ValidateToken(ctx, tok); err != nil || fromTok.DefaultPrinterID == nil || *fromTok.DefaultPrinterID != printerID {
		t.Fatalf("ValidateToken DefaultPrinterID=%+v err=%v", fromTok, err)
	}
	rawPAT, _, err := svc.CreateAPIToken(ctx, u.ID, "cli", nil)
	if err != nil {
		t.Fatalf("CreateAPIToken: %v", err)
	}
	if fromPAT, _, err := svc.ValidateToken(ctx, rawPAT); err != nil || fromPAT.DefaultPrinterID == nil || *fromPAT.DefaultPrinterID != printerID {
		t.Fatalf("ValidateToken(PAT) DefaultPrinterID=%+v err=%v", fromPAT, err)
	}
	if fromAuth, err := svc.Authenticate(ctx, "admin@example.com", "password123"); err != nil || fromAuth.DefaultPrinterID == nil || *fromAuth.DefaultPrinterID != printerID {
		t.Fatalf("Authenticate DefaultPrinterID=%+v err=%v", fromAuth, err)
	}
	if fromEmail, err := svc.GetUserByEmail(ctx, "admin@example.com"); err != nil || fromEmail.DefaultPrinterID == nil || *fromEmail.DefaultPrinterID != printerID {
		t.Fatalf("GetUserByEmail DefaultPrinterID=%+v err=%v", fromEmail, err)
	}
	if users, err := svc.ListUsers(ctx); err != nil || len(users) != 1 || users[0].DefaultPrinterID == nil || *users[0].DefaultPrinterID != printerID {
		t.Fatalf("ListUsers DefaultPrinterID=%+v err=%v", users, err)
	}

	// HA-managed user can update default printer.
	haUser, err := svc.UpsertHomeAssistantUser(ctx, "ha-sub-printer", "hauser", "HA User", "")
	if err != nil {
		t.Fatalf("UpsertHomeAssistantUser: %v", err)
	}
	if haUpdated, err := svc.UpdateAccount(ctx, haUser.ID, 0, "", "", "", "", nil, nil, true, &printerID); err != nil || haUpdated.DefaultPrinterID == nil || *haUpdated.DefaultPrinterID != printerID {
		t.Fatalf("HA UpdateAccount DefaultPrinterID: user=%+v err=%v", haUpdated, err)
	}

	// Explicitly clearing (set=true, nil) resets to NULL.
	cleared, err := svc.UpdateAccount(ctx, u.ID, 0, "", "", "", "", nil, nil, true, nil)
	if err != nil || cleared.DefaultPrinterID != nil {
		t.Fatalf("clear DefaultPrinterID: user=%+v err=%v", cleared, err)
	}
}

func TestPersonalAPITokensLifecycle(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	svc := NewService(conn)
	ctx := context.Background()

	admin, err := svc.SetupAdmin(ctx, "admin@example.com", "password123")
	if err != nil {
		t.Fatalf("SetupAdmin: %v", err)
	}
	member, err := svc.CreateUser(ctx, "member@example.com", "password123", RoleMember)
	if err != nil {
		t.Fatalf("CreateUser: %v", err)
	}

	// Blank name and invalid TTL rejected.
	if _, _, err := svc.CreateAPIToken(ctx, admin.ID, "   ", nil); err != ErrInvalidAPITokenName {
		t.Fatalf("expected ErrInvalidAPITokenName, got %v", err)
	}
	badDays := 0
	if _, _, err := svc.CreateAPIToken(ctx, admin.ID, "HA", &badDays); err != ErrInvalidAPITokenTTL {
		t.Fatalf("expected ErrInvalidAPITokenTTL, got %v", err)
	}

	// Create non-expiring token for admin.
	raw, meta, err := svc.CreateAPIToken(ctx, admin.ID, "Home Assistant", nil)
	if err != nil {
		t.Fatalf("CreateAPIToken: %v", err)
	}
	if !strings.HasPrefix(raw, APITokenPrefix) || !strings.HasPrefix(raw, meta.TokenPrefix) {
		t.Fatalf("unexpected token format: raw=%q prefix=%q", raw, meta.TokenPrefix)
	}
	if meta.ExpiresAt != nil || meta.LastUsedAt != nil {
		t.Fatalf("expected nil expires/last_used initially, got %+v", meta)
	}

	// ValidateToken authenticates owning user and updates last_used_at.
	u, sess, err := svc.ValidateToken(ctx, raw)
	if err != nil || sess != nil || u.ID != admin.ID || u.Role != RoleAdmin {
		t.Fatalf("ValidateToken failed: u=%+v sess=%+v err=%v", u, sess, err)
	}

	list, err := svc.ListAPITokens(ctx, admin.ID)
	if err != nil || len(list) != 1 || list[0].LastUsedAt == nil {
		t.Fatalf("expected 1 token with last_used_at set, got %+v err=%v", list, err)
	}

	// Member cannot see or revoke admin's token.
	memberList, err := svc.ListAPITokens(ctx, member.ID)
	if err != nil || len(memberList) != 0 {
		t.Fatalf("expected 0 tokens for member, got %+v err=%v", memberList, err)
	}
	if err := svc.RevokeAPIToken(ctx, member.ID, meta.ID); err != ErrAPITokenNotFound {
		t.Fatalf("expected ErrAPITokenNotFound for cross-user revoke, got %v", err)
	}

	// Expired token is rejected.
	days := 1
	expRaw, expMeta, err := svc.CreateAPIToken(ctx, admin.ID, "Short-lived", &days)
	if err != nil {
		t.Fatalf("CreateAPIToken with ttl: %v", err)
	}
	past := time.Now().UTC().Add(-time.Hour).Format(time.RFC3339)
	if _, err := conn.ExecContext(ctx, `UPDATE api_tokens SET expires_at = ? WHERE id = ?`, past, expMeta.ID); err != nil {
		t.Fatalf("force expire: %v", err)
	}
	if _, _, err := svc.ValidateToken(ctx, expRaw); err != ErrUnauthorized {
		t.Fatalf("expected ErrUnauthorized for expired token, got %v", err)
	}

	// Revoking token rejects further auth.
	if err := svc.RevokeAPIToken(ctx, admin.ID, meta.ID); err != nil {
		t.Fatalf("RevokeAPIToken: %v", err)
	}
	if _, _, err := svc.ValidateToken(ctx, raw); err != ErrUnauthorized {
		t.Fatalf("expected ErrUnauthorized after revoke, got %v", err)
	}
}

func TestRequireAuthTracksAPITokenContext(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	svc := NewService(conn)
	ctx := context.Background()

	admin, err := svc.SetupAdmin(ctx, "admin@example.com", "password123")
	if err != nil {
		t.Fatalf("SetupAdmin: %v", err)
	}
	cookieTok, _, err := svc.CreateSession(ctx, admin.ID, SessionKindCookie, "test", "127.0.0.1", time.Hour)
	if err != nil {
		t.Fatalf("CreateSession cookie: %v", err)
	}
	bearerSessTok, _, err := svc.CreateSession(ctx, admin.ID, SessionKindBearer, "test", "127.0.0.1", time.Hour)
	if err != nil {
		t.Fatalf("CreateSession bearer: %v", err)
	}
	patTok, _, err := svc.CreateAPIToken(ctx, admin.ID, "Home Assistant", nil)
	if err != nil {
		t.Fatalf("CreateAPIToken: %v", err)
	}

	var gotAPIToken bool
	handler := RequireAuth(svc, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAPIToken = IsAPITokenAuth(r.Context())
		w.WriteHeader(http.StatusOK)
	}))

	// Cookie session -> false
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.AddCookie(&http.Cookie{Name: SessionCookieName, Value: cookieTok})
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || gotAPIToken {
		t.Fatalf("cookie session: code=%d isAPIToken=%v, want 200 false", rec.Code, gotAPIToken)
	}

	// Non-PAT bearer session -> false
	req = httptest.NewRequest(http.MethodGet, "/", nil)
	req.Header.Set("Authorization", "Bearer "+bearerSessTok)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || gotAPIToken {
		t.Fatalf("bearer session: code=%d isAPIToken=%v, want 200 false", rec.Code, gotAPIToken)
	}

	// Personal API Token (itm_...) -> true
	req = httptest.NewRequest(http.MethodGet, "/", nil)
	req.Header.Set("Authorization", "Bearer "+patTok)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || !gotAPIToken {
		t.Fatalf("PAT auth: code=%d isAPIToken=%v, want 200 true", rec.Code, gotAPIToken)
	}
}

// findOrLink resolves an identity that carries no email_verified assertion.
func findOrLink(svc *Service, ctx context.Context, issuer, subject, email string, autoProvision bool) (*User, error) {
	res, err := svc.FindOrLinkOIDCUserWithOptions(ctx, issuer, subject, email, OIDCUserOptions{AutoProvision: autoProvision})
	if err != nil {
		return nil, err
	}
	return res.User, nil
}

func TestOIDCEmailLinkingRefused(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()
	svc := NewService(conn)
	ctx := context.Background()
	verified := OIDCUserOptions{AutoProvision: true, EmailVerified: true}
	const issuer = "https://idp.local"

	admin, err := svc.SetupAdmin(ctx, "admin@example.com", "password123")
	if err != nil {
		t.Fatalf("setup: %v", err)
	}
	member, err := svc.CreateUser(ctx, "member@example.com", "password123", RoleMember)
	if err != nil {
		t.Fatalf("create member: %v", err)
	}
	change := func(id int64, email string) {
		t.Helper()
		if _, err := svc.UpdateAccount(ctx, id, 0, email, "", "", "", nil, nil, false, nil); err != nil {
			t.Fatalf("change email: %v", err)
		}
	}

	// A member cannot capture someone else's sign-in by taking their address.
	change(member.ID, "victim@example.com")
	if _, err := svc.FindOrLinkOIDCUserWithOptions(ctx, issuer, "victim", "victim@example.com", verified); !errors.Is(err, ErrLinkRefused) {
		t.Fatalf("self-chosen email: expected ErrLinkRefused, got %v", err)
	}
	// Saving other preferences does not restore trust.
	change(member.ID, "victim@example.com")
	if _, err := svc.FindOrLinkOIDCUserWithOptions(ctx, issuer, "victim", "victim@example.com", verified); !errors.Is(err, ErrLinkRefused) {
		t.Fatalf("after resave: expected ErrLinkRefused, got %v", err)
	}

	// An admin's self-chosen address is untrusted too: a hijacked admin
	// session must not pivot into a persistent OIDC login.
	change(admin.ID, "boss@example.com")
	if _, err := svc.FindOrLinkOIDCUserWithOptions(ctx, issuer, "boss", "boss@example.com", verified); !errors.Is(err, ErrLinkRefused) {
		t.Fatalf("admin self-chosen email: expected ErrLinkRefused, got %v", err)
	}
	// Explicit linking still works, and the linked identity then resolves.
	if err := svc.LinkOIDC(ctx, admin.ID, issuer, "boss"); err != nil {
		t.Fatalf("admin explicit link: %v", err)
	}
	res, err := svc.FindOrLinkOIDCUserWithOptions(ctx, issuer, "boss", "boss@example.com", verified)
	if err != nil || res.User.ID != admin.ID {
		t.Fatalf("admin link after explicit link: %v", err)
	}

	// A linked account is never re-linked by email.
	if _, err := svc.FindOrLinkOIDCUserWithOptions(ctx, issuer, "other", "boss@example.com", verified); !errors.Is(err, ErrLinkRefused) {
		t.Fatalf("relink: expected ErrLinkRefused, got %v", err)
	}

	// Neither is one provisioned from an unverified address.
	if _, err := findOrLink(svc, ctx, issuer, "squatter", "owner@example.com", true); err != nil {
		t.Fatalf("provision: %v", err)
	}
	if _, err := svc.FindOrLinkOIDCUserWithOptions(ctx, issuer, "owner", "owner@example.com", verified); !errors.Is(err, ErrLinkRefused) {
		t.Fatalf("squatted address: expected ErrLinkRefused, got %v", err)
	}

	// Explicit linking replaces the user's identity, but cannot take another's.
	if err := svc.LinkOIDC(ctx, member.ID, issuer, "boss"); !errors.Is(err, ErrOIDCAlreadyLinked) {
		t.Fatalf("expected ErrOIDCAlreadyLinked, got %v", err)
	}
	if err := svc.LinkOIDC(ctx, member.ID, issuer, "member"); err != nil {
		t.Fatalf("link: %v", err)
	}
	res, err = svc.FindOrLinkOIDCUserWithOptions(ctx, issuer, "member", "", OIDCUserOptions{})
	if err != nil || res.User.ID != member.ID {
		t.Fatalf("sign in after link: %v", err)
	}
}

// A linked OIDC identity is an independent way in, so password change and
// admin reset must clear it along with sessions and OAuth tokens.
func TestOIDCLinkClearedOnPasswordChangeAndReset(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()
	svc := NewService(conn)
	ctx := context.Background()
	const issuer = "https://idp.local"

	linked := func(t *testing.T, email string) *User {
		t.Helper()
		u, err := svc.CreateUser(ctx, email, "password123", RoleMember)
		if err != nil {
			t.Fatalf("create user: %v", err)
		}
		if err := svc.LinkOIDC(ctx, u.ID, issuer, email); err != nil {
			t.Fatalf("link: %v", err)
		}
		return u
	}
	assertCleared := func(t *testing.T, id int64) {
		t.Helper()
		var issuerCol, subjectCol *string
		if err := conn.QueryRow(`SELECT oidc_issuer, oidc_subject FROM users WHERE id = ?`, id).Scan(&issuerCol, &subjectCol); err != nil {
			t.Fatalf("query oidc columns: %v", err)
		}
		if issuerCol != nil || subjectCol != nil {
			t.Fatalf("oidc link not cleared: issuer=%v subject=%v", issuerCol, subjectCol)
		}
	}

	byChange := linked(t, "change@example.com")
	if _, err := svc.UpdateAccount(ctx, byChange.ID, 0, "", "password123", "newpassword456", "", nil, nil, false, nil); err != nil {
		t.Fatalf("password change: %v", err)
	}
	assertCleared(t, byChange.ID)

	byReset := linked(t, "reset@example.com")
	if err := svc.ResetPassword(ctx, byReset.ID, "newpassword456"); err != nil {
		t.Fatalf("reset: %v", err)
	}
	assertCleared(t, byReset.ID)
}

func TestOIDCLegacyMemberEmailLinkingRefusedWithRoleSync(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()
	svc := NewService(conn)
	ctx := context.Background()
	if _, err := svc.SetupAdmin(ctx, "admin@example.com", "password123"); err != nil {
		t.Fatalf("setup admin: %v", err)
	}
	member, err := svc.CreateUser(ctx, "member@example.com", "password123", RoleMember)
	if err != nil {
		t.Fatalf("create member: %v", err)
	}
	if _, err := conn.Exec(`UPDATE users SET email = ?, email_self_set = 1 WHERE id = ?`, "victim@example.com", member.ID); err != nil {
		t.Fatalf("seed migrated legacy member: %v", err)
	}
	_, err = svc.FindOrLinkOIDCUserWithOptions(ctx, "https://idp.local", "victim", "victim@example.com", OIDCUserOptions{
		AutoProvision: true,
		EmailVerified: true,
		SyncRole:      true,
		Role:          RoleAdmin,
	})
	if !errors.Is(err, ErrLinkRefused) {
		t.Fatalf("legacy member link error = %v, want ErrLinkRefused", err)
	}
	stored, err := svc.GetUser(ctx, member.ID)
	if err != nil {
		t.Fatalf("get member: %v", err)
	}
	if stored.Role != RoleMember || stored.OIDCIssuer != nil || stored.OIDCSubject != nil {
		t.Fatalf("refused link changed member: %+v", stored)
	}
	if count, err := svc.UserCount(ctx); err != nil || count != 2 {
		t.Fatalf("refused link provisioned a user: count=%d err=%v", count, err)
	}
}
