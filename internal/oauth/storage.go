package oauth

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	oauth2 "authelia.com/provider/oauth2"
)

func issuerMatches(ctx context.Context, row *requestRow) bool {
	current := issuerFromContext(ctx)
	return current == "" || row.issuer == current
}

func (s *Store) CreateAuthorizeCodeSession(ctx context.Context, code string, request oauth2.Requester) error {
	return s.insertRequest(ctx, "oauth_authorize_codes", code, request, "")
}

func (s *Store) GetAuthorizeCodeSession(ctx context.Context, code string, session oauth2.Session) (oauth2.Requester, error) {
	row, request, err := s.loadRequest(ctx, "oauth_authorize_codes", code, session)
	if err != nil {
		return nil, err
	}
	if !row.active || !issuerMatches(ctx, row) {
		return request, oauth2.ErrInvalidatedAuthorizeCode
	}
	return request, nil
}

func (s *Store) InvalidateAuthorizeCodeSession(ctx context.Context, code string) error {
	result, err := s.executor(ctx).ExecContext(ctx, `
		UPDATE oauth_authorize_codes SET active = 0, updated_at = ? WHERE signature = ? AND active = 1`,
		formatTime(s.nowUTC()), code)
	if err != nil {
		return err
	}
	count, _ := result.RowsAffected()
	if count > 0 {
		return nil
	}
	var active int
	err = s.executor(ctx).QueryRowContext(ctx, `SELECT active FROM oauth_authorize_codes WHERE signature = ?`, code).Scan(&active)
	if errors.Is(err, sql.ErrNoRows) {
		return oauth2.ErrNotFound
	}
	if err != nil {
		return err
	}
	if active == 0 {
		return oauth2.ErrInvalidatedAuthorizeCode
	}
	return oauth2.ErrSerializationFailure
}

func (s *Store) CreatePKCERequestSession(ctx context.Context, code string, request oauth2.Requester) error {
	return s.insertRequest(ctx, "oauth_pkce_requests", code, request, "")
}

func (s *Store) GetPKCERequestSession(ctx context.Context, code string, session oauth2.Session) (oauth2.Requester, error) {
	row, request, err := s.loadRequest(ctx, "oauth_pkce_requests", code, session)
	if err != nil {
		return nil, err
	}
	if !row.active || !issuerMatches(ctx, row) {
		return nil, oauth2.ErrNotFound
	}
	return request, nil
}

func (s *Store) DeletePKCERequestSession(ctx context.Context, code string) error {
	_, err := s.executor(ctx).ExecContext(ctx, `DELETE FROM oauth_pkce_requests WHERE signature = ?`, code)
	return err
}

func (s *Store) SetPKCEChallengeUsed(ctx context.Context, clientID, challenge string, expiresAt time.Time) error {
	var userID int64
	if err := s.executor(ctx).QueryRowContext(ctx, `SELECT user_id FROM oauth_clients WHERE id = ?`, clientID).Scan(&userID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return oauth2.ErrNotFound
		}
		return err
	}
	now := formatTime(s.nowUTC())
	result, err := s.executor(ctx).ExecContext(ctx, `
		INSERT INTO oauth_pkce_challenges (client_id, user_id, challenge_hash, expires_at, created_at)
		VALUES (?, ?, ?, ?, ?)
		ON CONFLICT(client_id, challenge_hash) DO UPDATE SET expires_at = excluded.expires_at, created_at = excluded.created_at
		WHERE julianday(oauth_pkce_challenges.expires_at) <= julianday(?)`,
		clientID, userID, hashValue(challenge), formatTime(expiresAt), now, now)
	if err != nil {
		return err
	}
	count, _ := result.RowsAffected()
	if count == 0 {
		return oauth2.ErrPKCEChallengeReused
	}
	return nil
}

func (s *Store) CreateAccessTokenSession(ctx context.Context, signature string, request oauth2.Requester) error {
	return s.insertRequest(ctx, "oauth_access_tokens", signature, request, "")
}

func (s *Store) GetAccessTokenSession(ctx context.Context, signature string, session oauth2.Session) (oauth2.Requester, error) {
	row, request, err := s.loadRequest(ctx, "oauth_access_tokens", signature, session)
	if err != nil {
		return nil, err
	}
	if !row.active || !issuerMatches(ctx, row) {
		return request, oauth2.ErrInactiveToken
	}
	if expires := parseTime(row.expiresAt); !expires.IsZero() && request.GetSession() != nil {
		request.GetSession().SetExpiresAt(oauth2.AccessToken, expires)
	}
	return request, nil
}

func (s *Store) DeleteAccessTokenSession(ctx context.Context, signature string) error {
	_, err := s.executor(ctx).ExecContext(ctx, `DELETE FROM oauth_access_tokens WHERE signature = ?`, signature)
	return err
}

func (s *Store) CreateRefreshTokenSession(ctx context.Context, signature, accessSignature string, request oauth2.Requester) error {
	return s.insertRequest(ctx, "oauth_refresh_tokens", signature, request, accessSignature)
}

func (s *Store) GetRefreshTokenSession(ctx context.Context, signature string, session oauth2.Session) (oauth2.Requester, error) {
	row, request, err := s.loadRequest(ctx, "oauth_refresh_tokens", signature, session)
	if err != nil {
		return nil, err
	}
	if !row.active || !issuerMatches(ctx, row) {
		return request, oauth2.ErrInactiveToken
	}
	if deadline := parseTime(row.graceDeadline); !deadline.IsZero() && !deadline.After(s.nowUTC()) {
		return request, oauth2.ErrInactiveToken
	}
	return request, nil
}

func (s *Store) UpdateRefreshTokenSession(ctx context.Context, signature string, request oauth2.Requester) error {
	kind, requestData, sessionData, err := marshalRequest(request)
	if err != nil {
		return err
	}
	userID, err := subjectUserID(request.GetSession())
	if err != nil {
		return err
	}
	result, err := s.executor(ctx).ExecContext(ctx, `
		UPDATE oauth_refresh_tokens SET request_id = ?, user_id = ?, kind = ?, request_data = ?, session_data = ?, expires_at = ?, updated_at = ?
		WHERE signature = ?`,
		request.GetID(), userID, kind, string(requestData), nullableString(string(sessionData)),
		formatTime(request.GetSession().GetExpiresAt(oauth2.RefreshToken)), formatTime(s.nowUTC()), signature)
	if err != nil {
		return err
	}
	count, _ := result.RowsAffected()
	if count == 0 {
		return oauth2.ErrNotFound
	}
	return nil
}

func (s *Store) DeleteRefreshTokenSession(ctx context.Context, signature string) error {
	_, err := s.executor(ctx).ExecContext(ctx, `DELETE FROM oauth_refresh_tokens WHERE signature = ?`, signature)
	return err
}

func (s *Store) RotateRefreshToken(ctx context.Context, requestID, signature string) error {
	now := formatTime(s.nowUTC())
	currentIssuer := issuerFromContext(ctx)
	result, err := s.executor(ctx).ExecContext(ctx, `
		UPDATE oauth_refresh_tokens SET active = 0, grace_deadline = NULL, updated_at = ?
		WHERE signature = ? AND active = 1
		AND (grace_deadline IS NULL OR julianday(grace_deadline) > julianday(?))
		AND (? = '' OR issuer = ?)`, now, signature, now, currentIssuer, currentIssuer)
	if err != nil {
		return err
	}
	count, _ := result.RowsAffected()
	if count == 0 {
		return s.refreshRotationError(ctx, signature)
	}
	return s.revokeAccessToken(ctx, requestID)
}

func (s *Store) RotateRefreshTokenWithGracePeriod(ctx context.Context, requestID, signature string, deadline time.Time) error {
	now := formatTime(s.nowUTC())
	currentIssuer := issuerFromContext(ctx)
	result, err := s.executor(ctx).ExecContext(ctx, `
		UPDATE oauth_refresh_tokens SET grace_deadline = COALESCE(grace_deadline, ?), updated_at = ?
		WHERE signature = ? AND active = 1
		AND (grace_deadline IS NULL OR julianday(grace_deadline) > julianday(?))
		AND (? = '' OR issuer = ?)`, formatTime(deadline), now, signature, now, currentIssuer, currentIssuer)
	if err != nil {
		return err
	}
	count, _ := result.RowsAffected()
	if count == 0 {
		return s.refreshRotationError(ctx, signature)
	}
	var accessSignature string
	if err := s.executor(ctx).QueryRowContext(ctx, `SELECT access_signature FROM oauth_refresh_tokens WHERE signature = ?`, signature).Scan(&accessSignature); err != nil {
		return err
	}
	if accessSignature != "" {
		return s.DeleteAccessTokenSession(ctx, accessSignature)
	}
	return nil
}

func (s *Store) refreshRotationError(ctx context.Context, signature string) error {
	var active int
	var grace string
	var issuer string
	err := s.executor(ctx).QueryRowContext(ctx, `
		SELECT active, COALESCE(grace_deadline, ''), issuer FROM oauth_refresh_tokens WHERE signature = ?`, signature).Scan(&active, &grace, &issuer)
	if errors.Is(err, sql.ErrNoRows) {
		return oauth2.ErrNotFound
	}
	if err != nil {
		return err
	}
	current := issuerFromContext(ctx)
	if active == 0 || (current != "" && issuer != current) || (grace != "" && !parseTime(grace).After(s.nowUTC())) {
		return oauth2.ErrInactiveToken
	}
	return oauth2.ErrSerializationFailure
}

func (s *Store) RevokeRefreshToken(ctx context.Context, requestID string) error {
	if err := s.revokeRefreshToken(ctx, requestID); err != nil {
		return err
	}
	if err := s.revokeAccessToken(ctx, requestID); err != nil {
		return err
	}
	if _, err := s.executor(ctx).ExecContext(ctx, `
		UPDATE oauth_authorize_codes SET active = 0, updated_at = ? WHERE request_id = ?`, formatTime(s.nowUTC()), requestID); err != nil {
		return err
	}
	_, err := s.executor(ctx).ExecContext(ctx, `DELETE FROM oauth_pkce_requests WHERE request_id = ?`, requestID)
	return err
}

func (s *Store) RevokeAccessToken(ctx context.Context, requestID string) error {
	return s.revokeAccessToken(ctx, requestID)
}

func (s *Store) CleanupExpired(ctx context.Context) error {
	current := s.nowUTC()
	now := formatTime(current)
	retentionCutoff := formatTime(current.Add(-refreshTokenLifespan))
	if _, err := s.executor(ctx).ExecContext(ctx, `
		DELETE FROM oauth_authorize_codes
		WHERE expires_at IS NOT NULL AND expires_at <> ''
		AND (
			(active = 1 AND julianday(expires_at) <= julianday(?))
			OR (active = 0 AND julianday(expires_at) <= julianday(?))
		)`, now, retentionCutoff); err != nil {
		return err
	}
	for _, table := range []string{"oauth_pkce_requests", "oauth_access_tokens", "oauth_pkce_challenges", "oauth_client_assertions"} {
		if _, err := s.executor(ctx).ExecContext(ctx, fmt.Sprintf(`DELETE FROM %s WHERE expires_at IS NOT NULL AND expires_at <> '' AND julianday(expires_at) <= julianday(?)`, table), now); err != nil {
			return err
		}
	}
	_, err := s.executor(ctx).ExecContext(ctx, `
		DELETE FROM oauth_refresh_tokens
		WHERE expires_at IS NOT NULL AND expires_at <> ''
		AND (
			(
				active = 1
				AND (grace_deadline IS NULL OR grace_deadline = '')
				AND julianday(expires_at) <= julianday(?)
			)
			OR (
				(active = 0 OR (grace_deadline IS NOT NULL AND grace_deadline <> ''))
				AND julianday(expires_at) <= julianday(?)
				AND (grace_deadline IS NULL OR grace_deadline = '' OR julianday(grace_deadline) <= julianday(?))
			)
		)`, now, retentionCutoff, now)
	return err
}
