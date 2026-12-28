package oauth

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	oauth2 "authelia.com/provider/oauth2"
)

type issuerContextKey struct{}
type userContextKey struct{}
type transactionContextKey struct{}

type transactionState struct {
	mu   sync.Mutex
	tx   *sql.Tx
	deep int
	done bool
}

type sqlExecutor interface {
	ExecContext(context.Context, string, ...any) (sql.Result, error)
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

type Store struct {
	db  *sql.DB
	now func() time.Time
}

func NewStore(conn *sql.DB) *Store {
	return &Store{db: conn, now: time.Now}
}

func WithIssuer(ctx context.Context, issuer string) context.Context {
	return context.WithValue(ctx, issuerContextKey{}, strings.TrimRight(strings.TrimSpace(issuer), "/"))
}

func WithUserID(ctx context.Context, userID int64) context.Context {
	return context.WithValue(ctx, userContextKey{}, userID)
}

func issuerFromContext(ctx context.Context) string {
	issuer, _ := ctx.Value(issuerContextKey{}).(string)
	return strings.TrimRight(strings.TrimSpace(issuer), "/")
}

func (s *Store) executor(ctx context.Context) sqlExecutor {
	if state, ok := ctx.Value(transactionContextKey{}).(*transactionState); ok && state != nil {
		return state.tx
	}
	return s.db
}

func (s *Store) BeginTX(ctx context.Context) (context.Context, error) {
	if state, ok := ctx.Value(transactionContextKey{}).(*transactionState); ok && state != nil {
		state.mu.Lock()
		defer state.mu.Unlock()
		if !state.done {
			state.deep++
			return ctx, nil
		}
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return ctx, err
	}
	return context.WithValue(ctx, transactionContextKey{}, &transactionState{tx: tx, deep: 1}), nil
}

func (s *Store) Commit(ctx context.Context) error {
	state, ok := ctx.Value(transactionContextKey{}).(*transactionState)
	if !ok || state == nil {
		return nil
	}
	state.mu.Lock()
	defer state.mu.Unlock()
	if state.done {
		return nil
	}
	state.deep--
	if state.deep > 0 {
		return nil
	}
	state.done = true
	err := state.tx.Commit()
	if errors.Is(err, sql.ErrTxDone) {
		return nil
	}
	return err
}

func (s *Store) Rollback(ctx context.Context) error {
	state, ok := ctx.Value(transactionContextKey{}).(*transactionState)
	if !ok || state == nil {
		return nil
	}
	state.mu.Lock()
	defer state.mu.Unlock()
	if state.done {
		return nil
	}
	state.done = true
	err := state.tx.Rollback()
	if errors.Is(err, sql.ErrTxDone) {
		return nil
	}
	return err
}

func (s *Store) nowUTC() time.Time {
	return s.now().UTC()
}

func formatTime(value time.Time) string {
	if value.IsZero() {
		return ""
	}
	return value.UTC().Format(time.RFC3339Nano)
}

func parseTime(value string) time.Time {
	if value == "" {
		return time.Time{}
	}
	parsed, err := time.Parse(time.RFC3339Nano, value)
	if err != nil {
		return time.Time{}
	}
	return parsed
}

func hashValue(value string) string {
	sum := sha256.Sum256([]byte(value))
	return fmt.Sprintf("%x", sum[:])
}

type requestRow struct {
	signature       string
	requestID       string
	clientID        string
	userID          int64
	issuer          string
	kind            string
	requestData     string
	sessionData     string
	active          bool
	accessSignature string
	graceDeadline   string
	expiresAt       string
	createdAt       string
	updatedAt       string
}

func marshalRequest(request oauth2.Requester) (string, []byte, []byte, error) {
	var kind string
	var payload any
	switch value := request.(type) {
	case *oauth2.AccessRequest:
		clone := *value
		clone.Session = nil
		kind = "access"
		payload = &clone
	case *oauth2.AuthorizeRequest:
		clone := *value
		clone.Session = nil
		kind = "authorize"
		payload = &clone
	case *oauth2.Request:
		clone := *value
		clone.Session = nil
		kind = "request"
		payload = &clone
	default:
		return "", nil, nil, fmt.Errorf("unsupported oauth request type %T", request)
	}
	requestData, err := json.Marshal(payload)
	if err != nil {
		return "", nil, nil, err
	}
	var sessionData []byte
	if request.GetSession() != nil {
		sessionData, err = json.Marshal(request.GetSession())
		if err != nil {
			return "", nil, nil, err
		}
	}
	return kind, requestData, sessionData, nil
}

func (s *Store) hydrateRequest(ctx context.Context, row *requestRow, session oauth2.Session) (oauth2.Requester, error) {
	client, err := s.GetClient(ctx, row.clientID)
	if err != nil {
		return nil, err
	}
	var request oauth2.Requester
	switch row.kind {
	case "access":
		request = &oauth2.AccessRequest{}
	case "authorize":
		request = &oauth2.AuthorizeRequest{}
	case "request":
		request = &oauth2.Request{}
	default:
		return nil, fmt.Errorf("unknown oauth request kind %q", row.kind)
	}
	if err := json.Unmarshal([]byte(row.requestData), request); err != nil {
		return nil, err
	}
	switch value := request.(type) {
	case *oauth2.AccessRequest:
		value.Client = client
	case *oauth2.AuthorizeRequest:
		value.Client = client
	case *oauth2.Request:
		value.Client = client
	}
	if row.sessionData != "" && row.sessionData != "null" {
		if session == nil {
			session = &oauth2.DefaultSession{}
		}
		if err := json.Unmarshal([]byte(row.sessionData), session); err != nil {
			return nil, err
		}
	}
	request.SetSession(session)
	return request, nil
}

func (s *Store) loadRequest(ctx context.Context, table, signature string, session oauth2.Session) (*requestRow, oauth2.Requester, error) {
	query := fmt.Sprintf(`SELECT signature, request_id, client_id, user_id, issuer, kind, request_data, COALESCE(session_data, ''), active, access_signature, COALESCE(grace_deadline, ''), COALESCE(expires_at, ''), created_at, updated_at FROM %s WHERE signature = ?`, table)
	var row requestRow
	var active int
	err := s.executor(ctx).QueryRowContext(ctx, query, signature).Scan(
		&row.signature, &row.requestID, &row.clientID, &row.userID, &row.issuer, &row.kind,
		&row.requestData, &row.sessionData, &active, &row.accessSignature, &row.graceDeadline,
		&row.expiresAt, &row.createdAt, &row.updatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil, oauth2.ErrNotFound
	}
	if err != nil {
		return nil, nil, err
	}
	row.active = active != 0
	request, err := s.hydrateRequest(ctx, &row, session)
	if err != nil {
		return nil, nil, err
	}
	return &row, request, nil
}

func (s *Store) insertRequest(ctx context.Context, table, signature string, request oauth2.Requester, accessSignature string) error {
	if request == nil || request.GetClient() == nil {
		return errors.New("oauth request and client are required")
	}
	userID, err := subjectUserID(request.GetSession())
	if err != nil {
		if value, ok := ctx.Value(userContextKey{}).(int64); ok && value > 0 {
			userID = value
		} else {
			return err
		}
	}
	kind, requestData, sessionData, err := marshalRequest(request)
	if err != nil {
		return err
	}
	issuer := issuerFromContext(ctx)
	if issuer == "" {
		for _, resource := range request.GetGrantedResource() {
			if strings.HasSuffix(resource, "/mcp") {
				issuer = strings.TrimSuffix(resource, "/mcp")
				break
			}
		}
	}
	var expiresAt time.Time
	if session := request.GetSession(); session != nil {
		tokenType := oauth2.AccessToken
		switch table {
		case "oauth_authorize_codes", "oauth_pkce_requests":
			tokenType = oauth2.AuthorizeCode
		case "oauth_refresh_tokens":
			tokenType = oauth2.RefreshToken
		}
		expiresAt = session.GetExpiresAt(tokenType)
	}
	now := formatTime(s.nowUTC())
	query := fmt.Sprintf(`INSERT INTO %s (
		signature, request_id, client_id, user_id, issuer, kind, request_data, session_data,
		active, access_signature, grace_deadline, expires_at, created_at, updated_at
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, NULL, ?, ?, ?)`, table)
	_, err = s.executor(ctx).ExecContext(ctx, query,
		signature, request.GetID(), request.GetClient().GetID(), userID, issuer, kind,
		string(requestData), nullableString(string(sessionData)), accessSignature,
		formatTime(expiresAt), now, now,
	)
	return err
}

func nullableString(value string) any {
	if value == "" {
		return nil
	}
	return value
}

func (s *Store) GetClient(ctx context.Context, id string) (oauth2.Client, error) {
	client, err := s.getClient(ctx, id)
	if err != nil {
		return nil, err
	}
	return client, nil
}

func (s *Store) getClient(ctx context.Context, id string) (*Client, error) {
	row := s.executor(ctx).QueryRowContext(ctx, `
		SELECT c.id, c.user_id, c.name, c.secret_hash, c.redirect_uris, c.application_type, c.created_at, u.email
		FROM oauth_clients c JOIN users u ON u.id = c.user_id WHERE c.id = ?`, id)
	client, err := scanClient(row, issuerFromContext(ctx))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, oauth2.ErrNotFound
	}
	return client, err
}

type rowScanner interface {
	Scan(...any) error
}

func scanClient(scanner rowScanner, issuer string) (*Client, error) {
	var client Client
	var redirects string
	err := scanner.Scan(
		&client.ID, &client.UserID, &client.Name, &client.SecretHash, &redirects,
		&client.ApplicationType, &client.CreatedAt, &client.UserEmail,
	)
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal([]byte(redirects), &client.RedirectURIs); err != nil {
		return nil, err
	}
	if issuer != "" {
		client.Resource = []string{ResourceForIssuer(issuer)}
	}
	return &client, nil
}

func (s *Store) ListClients(ctx context.Context, userID *int64) ([]Client, error) {
	query := `
		SELECT c.id, c.user_id, c.name, c.secret_hash, c.redirect_uris, c.application_type, c.created_at, u.email
		FROM oauth_clients c JOIN users u ON u.id = c.user_id`
	args := []any{}
	if userID != nil {
		query += ` WHERE c.user_id = ?`
		args = append(args, *userID)
	}
	query += ` ORDER BY c.created_at DESC, c.id DESC`
	rows, err := s.executor(ctx).QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	clients := []Client{}
	for rows.Next() {
		client, scanErr := scanClient(rows, issuerFromContext(ctx))
		if scanErr != nil {
			rows.Close()
			return nil, scanErr
		}
		clients = append(clients, *client)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()
	return clients, nil
}

func (s *Store) DeleteClient(ctx context.Context, id string) error {
	result, err := s.executor(ctx).ExecContext(ctx, `DELETE FROM oauth_clients WHERE id = ?`, id)
	if err != nil {
		return err
	}
	count, _ := result.RowsAffected()
	if count == 0 {
		return oauth2.ErrNotFound
	}
	return nil
}

func (s *Store) DeleteClientForUser(ctx context.Context, id string, userID int64) error {
	result, err := s.executor(ctx).ExecContext(ctx, `DELETE FROM oauth_clients WHERE id = ? AND user_id = ?`, id, userID)
	if err != nil {
		return err
	}
	count, _ := result.RowsAffected()
	if count == 0 {
		return oauth2.ErrNotFound
	}
	return nil
}

func (s *Store) CreateClient(ctx context.Context, client oauth2.Client) error {
	value, ok := client.(*Client)
	if !ok {
		return errors.New("unsupported oauth client implementation")
	}
	redirects, err := json.Marshal(value.RedirectURIs)
	if err != nil {
		return err
	}
	_, err = s.executor(ctx).ExecContext(ctx, `
		INSERT INTO oauth_clients (id, user_id, name, secret_hash, redirect_uris, application_type, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)`,
		value.ID, value.UserID, value.Name, value.SecretHash, string(redirects), value.GetApplicationType(), value.CreatedAt,
	)
	return err
}

func (s *Store) UpdateClient(ctx context.Context, id string, client oauth2.Client) error {
	value, ok := client.(*Client)
	if !ok {
		return errors.New("unsupported oauth client implementation")
	}
	redirects, err := json.Marshal(value.RedirectURIs)
	if err != nil {
		return err
	}
	result, err := s.executor(ctx).ExecContext(ctx, `
		UPDATE oauth_clients SET name = ?, secret_hash = ?, redirect_uris = ?, application_type = ?
		WHERE id = ?`, value.Name, value.SecretHash, string(redirects), value.GetApplicationType(), id)
	if err != nil {
		return err
	}
	count, _ := result.RowsAffected()
	if count == 0 {
		return oauth2.ErrNotFound
	}
	return nil
}

func (s *Store) ClientAssertionJWTValid(ctx context.Context, clientID, jti string) error {
	var expires string
	err := s.executor(ctx).QueryRowContext(ctx, `
		SELECT expires_at FROM oauth_client_assertions WHERE client_id = ? AND jti_hash = ?`, clientID, hashValue(jti)).Scan(&expires)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if parseTime(expires).After(s.nowUTC()) {
		return oauth2.ErrJTIKnown
	}
	_, err = s.executor(ctx).ExecContext(ctx, `DELETE FROM oauth_client_assertions WHERE client_id = ? AND jti_hash = ?`, clientID, hashValue(jti))
	return err
}

func (s *Store) SetClientAssertionJWT(ctx context.Context, clientID, jti string, expires time.Time) error {
	userID := int64(0)
	if err := s.executor(ctx).QueryRowContext(ctx, `SELECT user_id FROM oauth_clients WHERE id = ?`, clientID).Scan(&userID); err != nil {
		return err
	}
	result, err := s.executor(ctx).ExecContext(ctx, `
		INSERT INTO oauth_client_assertions (client_id, user_id, jti_hash, expires_at, created_at)
		VALUES (?, ?, ?, ?, ?)
		ON CONFLICT(client_id, jti_hash) DO UPDATE SET expires_at = excluded.expires_at
		WHERE oauth_client_assertions.expires_at <= ?`,
		clientID, userID, hashValue(jti), formatTime(expires), formatTime(s.nowUTC()), formatTime(s.nowUTC()),
	)
	if err != nil {
		return err
	}
	count, _ := result.RowsAffected()
	if count == 0 {
		return oauth2.ErrJTIKnown
	}
	return nil
}

func (s *Store) GlobalSecret(ctx context.Context) ([]byte, error) {
	var secret []byte
	err := s.executor(ctx).QueryRowContext(ctx, `SELECT secret FROM oauth_secrets WHERE id = 1`).Scan(&secret)
	if err == nil {
		return secret, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	generated, err := randomToken("", 32)
	if err != nil {
		return nil, err
	}
	secret = []byte(generated)
	_, err = s.executor(ctx).ExecContext(ctx, `
		INSERT INTO oauth_secrets (id, secret, created_at) VALUES (1, ?, ?)
		ON CONFLICT(id) DO NOTHING`, secret, formatTime(s.nowUTC()))
	if err != nil {
		return nil, err
	}
	if err := s.executor(ctx).QueryRowContext(ctx, `SELECT secret FROM oauth_secrets WHERE id = 1`).Scan(&secret); err != nil {
		return nil, err
	}
	return secret, nil
}

func RevokeUserTokensTx(ctx context.Context, tx *sql.Tx, userID int64) error {
	for _, table := range []string{"oauth_authorize_codes", "oauth_pkce_requests", "oauth_access_tokens", "oauth_refresh_tokens", "oauth_pkce_challenges", "oauth_client_assertions"} {
		if _, err := tx.ExecContext(ctx, fmt.Sprintf(`DELETE FROM %s WHERE user_id = ?`, table), userID); err != nil {
			return err
		}
	}
	return nil
}

func (s *Store) RevokeUserTokens(ctx context.Context, userID int64) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := RevokeUserTokensTx(ctx, tx, userID); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) revokeAccessToken(ctx context.Context, requestID string) error {
	_, err := s.executor(ctx).ExecContext(ctx, `DELETE FROM oauth_access_tokens WHERE request_id = ?`, requestID)
	return err
}

func (s *Store) revokeRefreshToken(ctx context.Context, requestID string) error {
	_, err := s.executor(ctx).ExecContext(ctx, `
		UPDATE oauth_refresh_tokens SET active = 0, grace_deadline = NULL, updated_at = ? WHERE request_id = ?`,
		formatTime(s.nowUTC()), requestID)
	return err
}
