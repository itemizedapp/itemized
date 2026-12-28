package auth

import (
	"context"
	"database/sql"
	"fmt"
	"testing"
	"time"

	"itemized/internal/db"
	"itemized/internal/oauth"
)

func seedOAuthGrant(t *testing.T, conn *sql.DB, userID int64, clientID, suffix string) {
	t.Helper()
	now := time.Now().UTC().Format(time.RFC3339Nano)
	for _, table := range []string{"oauth_access_tokens", "oauth_refresh_tokens"} {
		if _, err := conn.Exec(fmt.Sprintf(`INSERT INTO %s (
			signature, request_id, client_id, user_id, issuer, kind, request_data, active, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`, table),
			"signature-"+suffix+"-"+table, "request-"+suffix, clientID, userID, "https://itemized.example.com", "access", "{}", now, now,
		); err != nil {
			t.Fatalf("seed %s: %v", table, err)
		}
	}
}

func oauthGrantCount(t *testing.T, conn *sql.DB, userID int64) int {
	t.Helper()
	var count int
	if err := conn.QueryRow(`SELECT
		(SELECT COUNT(1) FROM oauth_access_tokens WHERE user_id = ?) +
		(SELECT COUNT(1) FROM oauth_refresh_tokens WHERE user_id = ?)`, userID, userID).Scan(&count); err != nil {
		t.Fatal(err)
	}
	return count
}

func newOAuthRevocationFixture(t *testing.T) (*Service, *sql.DB, *User, string) {
	t.Helper()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	svc := NewService(conn)
	user, err := svc.SetupAdmin(context.Background(), "admin@example.com", "password123")
	if err != nil {
		t.Fatal(err)
	}
	_, client, err := oauth.NewStore(conn).CreateClientRecord(context.Background(), user.ID, "Test client", []string{"https://client.example.com/callback"})
	if err != nil {
		t.Fatal(err)
	}
	return svc, conn, user, client.ID
}

func TestOAuthTokensRevokedOnPasswordChangeAndReset(t *testing.T) {
	t.Run("UpdateAccount", func(t *testing.T) {
		svc, conn, user, clientID := newOAuthRevocationFixture(t)
		seedOAuthGrant(t, conn, user.ID, clientID, "update")
		_, session, err := svc.CreateSession(context.Background(), user.ID, SessionKindCookie, "test", "127.0.0.1", time.Hour)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := svc.UpdateAccount(context.Background(), user.ID, session.ID, "", "password123", "newpassword456", "", nil, nil, false, nil); err != nil {
			t.Fatalf("UpdateAccount: %v", err)
		}
		if count := oauthGrantCount(t, conn, user.ID); count != 0 {
			t.Fatalf("OAuth grants remaining after password change: %d", count)
		}
		var clients int
		if err := conn.QueryRow(`SELECT COUNT(1) FROM oauth_clients WHERE id = ?`, clientID).Scan(&clients); err != nil || clients != 1 {
			t.Fatalf("client was not preserved: count %d, err %v", clients, err)
		}
	})

	t.Run("ResetPassword", func(t *testing.T) {
		svc, conn, user, clientID := newOAuthRevocationFixture(t)
		seedOAuthGrant(t, conn, user.ID, clientID, "reset")
		if err := svc.ResetPassword(context.Background(), user.ID, "resetpassword789"); err != nil {
			t.Fatalf("ResetPassword: %v", err)
		}
		if count := oauthGrantCount(t, conn, user.ID); count != 0 {
			t.Fatalf("OAuth grants remaining after reset: %d", count)
		}
	})

	t.Run("logout preserves OAuth grants", func(t *testing.T) {
		svc, conn, user, clientID := newOAuthRevocationFixture(t)
		seedOAuthGrant(t, conn, user.ID, clientID, "logout")
		raw, _, err := svc.CreateSession(context.Background(), user.ID, SessionKindBearer, "test", "127.0.0.1", time.Hour)
		if err != nil {
			t.Fatal(err)
		}
		if err := svc.RevokeToken(context.Background(), raw); err != nil {
			t.Fatalf("RevokeToken: %v", err)
		}
		if count := oauthGrantCount(t, conn, user.ID); count != 2 {
			t.Fatalf("logout changed OAuth grants: %d", count)
		}
	})
}
