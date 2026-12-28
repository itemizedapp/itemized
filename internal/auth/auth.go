package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"golang.org/x/crypto/bcrypt"
	"itemized/internal/db"
	"itemized/internal/domain"
	"itemized/internal/oauth"
)

const (
	SessionCookieName = "itemized_session"
	DefaultSessionTTL = 30 * 24 * time.Hour
	RoleAdmin         = "admin"
	RoleMember        = "member"
	ThemeSystem       = "system"
	ThemeLight        = "light"
	ThemeDark         = "dark"
	SessionKindCookie = "cookie"
	SessionKindBearer = "bearer"

	ProviderHomeAssistant = "home_assistant"
	// HomeAssistantPasswordSentinel never matches a bcrypt hash, so HA-managed
	// accounts cannot authenticate with a local password.
	HomeAssistantPasswordSentinel = "!ha-managed"
)

var (
	ErrAlreadyInitialized = errors.New("application already initialized")
	ErrInvalidCredentials = errors.New("invalid email or password")
	ErrUnauthorized       = errors.New("unauthorized")
	ErrEmailNotVerified   = fmt.Errorf("%w: email not verified by identity provider", ErrUnauthorized)
	// ErrLinkRefused means an account has the identity's email address but may not
	// be linked by it.
	ErrLinkRefused       = fmt.Errorf("%w: account cannot be linked by email", ErrUnauthorized)
	ErrOIDCAlreadyLinked = errors.New("identity is already linked to another account")
	ErrForbidden         = errors.New("forbidden")
	ErrUserNotFound      = errors.New("user not found")
	ErrDuplicateEmail    = errors.New("email already in use")
	ErrInvalidRole       = errors.New("invalid role")
	ErrInvalidTheme      = errors.New("invalid theme")
	ErrInvalidLanguage   = errors.New("invalid language")
	ErrLastAdmin         = errors.New("cannot demote the last administrator")
)

func IsValidTheme(theme string) bool {
	return theme == ThemeSystem || theme == ThemeLight || theme == ThemeDark
}

type User struct {
	ID                  int64   `json:"id"`
	Email               string  `json:"email"`
	Role                string  `json:"role"`
	Theme               string  `json:"theme"`
	QuickActionsEnabled bool    `json:"quick_actions_enabled"`
	Language            string  `json:"language"`
	DefaultPrinterID    *int64  `json:"default_printer_id"`
	DisplayName         *string `json:"display_name,omitempty"`
	Username            *string `json:"username,omitempty"`
	OIDCIssuer          *string `json:"oidc_issuer,omitempty"`
	OIDCSubject         *string `json:"oidc_subject,omitempty"`
	CreatedAt           string  `json:"created_at"`
	UpdatedAt           string  `json:"updated_at"`
}

func (u *User) IsAdmin() bool {
	return u != nil && u.Role == RoleAdmin
}

type Session struct {
	ID        int64  `json:"id"`
	UserID    int64  `json:"user_id"`
	Kind      string `json:"kind"`
	UserAgent string `json:"user_agent,omitempty"`
	IPAddress string `json:"ip_address,omitempty"`
	ExpiresAt string `json:"expires_at"`
	CreatedAt string `json:"created_at"`
}

type Service struct {
	db *sql.DB
}

func NewService(conn *sql.DB) *Service {
	return &Service{db: conn}
}

func HashPassword(password string) (string, error) {
	if len(password) < 8 {
		return "", errors.New("password must be at least 8 characters")
	}
	b, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return "", err
	}
	return string(b), nil
}

func CheckPassword(hash, password string) bool {
	if hash == "" || password == "" {
		return false
	}
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) == nil
}

func HashToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func generateRandomToken(nBytes int) (string, error) {
	b := make([]byte, nBytes)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

func (s *Service) UserCount(ctx context.Context) (int, error) {
	var count int
	err := s.db.QueryRowContext(ctx, `SELECT COUNT(1) FROM users`).Scan(&count)
	return count, err
}

// LocalUserCount counts accounts capable of local password authentication,
// excluding sentinel hashes such as Home Assistant-managed users.
func (s *Service) LocalUserCount(ctx context.Context) (int, error) {
	var count int
	err := s.db.QueryRowContext(ctx, `SELECT COUNT(1) FROM users WHERE password_hash NOT LIKE '!%'`).Scan(&count)
	return count, err
}

func (s *Service) SetupAdmin(ctx context.Context, email, password string) (*User, error) {
	email = normalizeEmail(email)
	if email == "" {
		return nil, errors.New("email is required")
	}
	hash, err := HashPassword(password)
	if err != nil {
		return nil, err
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var count int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM users WHERE password_hash NOT LIKE '!%'`).Scan(&count); err != nil {
		return nil, err
	}
	if count > 0 {
		return nil, ErrAlreadyInitialized
	}

	now := db.NowUTC()
	res, err := tx.ExecContext(ctx, `
		INSERT INTO users (email, password_hash, role, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?)
	`, email, hash, RoleAdmin, now, now)
	if err != nil {
		return nil, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return &User{
		ID:                  id,
		Email:               email,
		Role:                RoleAdmin,
		Theme:               ThemeSystem,
		QuickActionsEnabled: true,
		CreatedAt:           now,
		UpdatedAt:           now,
	}, nil
}

func (s *Service) CreateUser(ctx context.Context, email, password, role string) (*User, error) {
	email = normalizeEmail(email)
	if email == "" {
		return nil, errors.New("email is required")
	}
	if role == "" {
		role = RoleMember
	}
	if role != RoleAdmin && role != RoleMember {
		return nil, ErrInvalidRole
	}
	hash, err := HashPassword(password)
	if err != nil {
		return nil, err
	}
	now := db.NowUTC()
	res, err := s.db.ExecContext(ctx, `
		INSERT INTO users (email, password_hash, role, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?)
	`, email, hash, role, now, now)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return nil, ErrDuplicateEmail
		}
		return nil, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return nil, err
	}
	return &User{
		ID:                  id,
		Email:               email,
		Role:                role,
		Theme:               ThemeSystem,
		QuickActionsEnabled: true,
		CreatedAt:           now,
		UpdatedAt:           now,
	}, nil
}

func (s *Service) ListUsers(ctx context.Context) ([]User, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, email, role, theme, quick_actions_enabled, language, default_printer_id, display_name, username, oidc_issuer, oidc_subject, created_at, updated_at
		FROM users
		ORDER BY id ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var users []User
	for rows.Next() {
		var u User
		var quickActions int
		var defaultPrinterID sql.NullInt64
		var dn, un, iss, sub sql.NullString
		if err := rows.Scan(&u.ID, &u.Email, &u.Role, &u.Theme, &quickActions, &u.Language, &defaultPrinterID, &dn, &un, &iss, &sub, &u.CreatedAt, &u.UpdatedAt); err != nil {
			return nil, err
		}
		u.QuickActionsEnabled = quickActions != 0
		if defaultPrinterID.Valid {
			v := defaultPrinterID.Int64
			u.DefaultPrinterID = &v
		}
		if dn.Valid {
			u.DisplayName = &dn.String
		}
		if un.Valid {
			u.Username = &un.String
		}
		if iss.Valid {
			u.OIDCIssuer = &iss.String
		}
		if sub.Valid {
			u.OIDCSubject = &sub.String
		}
		users = append(users, u)
	}
	return users, rows.Err()
}

func (s *Service) GetUser(ctx context.Context, id int64) (*User, error) {
	var u User
	var quickActions int
	var defaultPrinterID sql.NullInt64
	var dn, un, iss, sub sql.NullString
	err := s.db.QueryRowContext(ctx, `
		SELECT id, email, role, theme, quick_actions_enabled, language, default_printer_id, display_name, username, oidc_issuer, oidc_subject, created_at, updated_at
		FROM users WHERE id = ?
	`, id).Scan(&u.ID, &u.Email, &u.Role, &u.Theme, &quickActions, &u.Language, &defaultPrinterID, &dn, &un, &iss, &sub, &u.CreatedAt, &u.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrUserNotFound
	}
	if err != nil {
		return nil, err
	}
	u.QuickActionsEnabled = quickActions != 0
	if defaultPrinterID.Valid {
		v := defaultPrinterID.Int64
		u.DefaultPrinterID = &v
	}
	if dn.Valid {
		u.DisplayName = &dn.String
	}
	if un.Valid {
		u.Username = &un.String
	}
	if iss.Valid {
		u.OIDCIssuer = &iss.String
	}
	if sub.Valid {
		u.OIDCSubject = &sub.String
	}
	return &u, nil
}

func (s *Service) GetUserByEmail(ctx context.Context, email string) (*User, error) {
	var u User
	var quickActions int
	var defaultPrinterID sql.NullInt64
	var dn, un, iss, sub sql.NullString
	err := s.db.QueryRowContext(ctx, `
		SELECT id, email, role, theme, quick_actions_enabled, language, default_printer_id, display_name, username, oidc_issuer, oidc_subject, created_at, updated_at
		FROM users WHERE email = ?
	`, normalizeEmail(email)).Scan(&u.ID, &u.Email, &u.Role, &u.Theme, &quickActions, &u.Language, &defaultPrinterID, &dn, &un, &iss, &sub, &u.CreatedAt, &u.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrUserNotFound
	}
	if err != nil {
		return nil, err
	}
	u.QuickActionsEnabled = quickActions != 0
	if defaultPrinterID.Valid {
		v := defaultPrinterID.Int64
		u.DefaultPrinterID = &v
	}
	if dn.Valid {
		u.DisplayName = &dn.String
	}
	if un.Valid {
		u.Username = &un.String
	}
	if iss.Valid {
		u.OIDCIssuer = &iss.String
	}
	if sub.Valid {
		u.OIDCSubject = &sub.String
	}
	return &u, nil
}

func (s *Service) UpdateUserRole(ctx context.Context, id int64, role string) (*User, error) {
	if role != RoleAdmin && role != RoleMember {
		return nil, ErrInvalidRole
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var currentRole string
	err = tx.QueryRowContext(ctx, `SELECT role FROM users WHERE id = ?`, id).Scan(&currentRole)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrUserNotFound
	}
	if err != nil {
		return nil, err
	}

	if currentRole == RoleAdmin && role == RoleMember {
		var adminCount int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM users WHERE role = ?`, RoleAdmin).Scan(&adminCount); err != nil {
			return nil, err
		}
		if adminCount <= 1 {
			return nil, ErrLastAdmin
		}
	}

	now := db.NowUTC()
	if _, err := tx.ExecContext(ctx, `UPDATE users SET role = ?, updated_at = ? WHERE id = ?`, role, now, id); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetUser(ctx, id)
}

func (s *Service) ResetPassword(ctx context.Context, id int64, newPassword string) error {
	hash, err := HashPassword(newPassword)
	if err != nil {
		return err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	now := db.NowUTC()
	res, err := tx.ExecContext(ctx, `UPDATE users SET password_hash = ?, oidc_issuer = NULL, oidc_subject = NULL, updated_at = ? WHERE id = ?`, hash, now, id)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrUserNotFound
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id = ?`, id); err != nil {
		return err
	}
	if err := oauth.RevokeUserTokensTx(ctx, tx, id); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Service) DeleteUser(ctx context.Context, id int64) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM users WHERE id = ?`, id)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrUserNotFound
	}
	return nil
}

func (s *Service) UpdateAccount(ctx context.Context, userID, currentSessionID int64, email, currentPassword, newPassword, theme string, quickActionsEnabled *bool, language *string, defaultPrinterIDSet bool, defaultPrinterID *int64) (*User, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var existingEmail, existingHash, existingTheme, existingLanguage string
	var existingQuickActions, emailSelfSet int
	var existingDefaultPrinterID sql.NullInt64
	err = tx.QueryRowContext(ctx, `SELECT email, password_hash, theme, quick_actions_enabled, language, email_self_set, default_printer_id FROM users WHERE id = ?`, userID).Scan(&existingEmail, &existingHash, &existingTheme, &existingQuickActions, &existingLanguage, &emailSelfSet, &existingDefaultPrinterID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrUserNotFound
	}
	if err != nil {
		return nil, err
	}

	// Home Assistant-managed accounts may only change local preferences such as
	// theme and quick actions; identity and credentials come from HA headers.
	if strings.HasPrefix(existingHash, "!") {
		if newPassword != "" {
			return nil, ErrForbidden
		}
		if norm := normalizeEmail(email); norm != "" && norm != existingEmail {
			return nil, ErrForbidden
		}
	}

	nextEmail := existingEmail
	if strings.TrimSpace(email) != "" {
		nextEmail = normalizeEmail(email)
	}
	if nextEmail != existingEmail {
		// Self-service email changes need no password, so a hijacked session
		// must not pivot into a persistent OIDC login: any self-chosen address
		// is untrusted for automatic email-match linking, whatever the role.
		emailSelfSet = 1
	}

	nextTheme := existingTheme
	if strings.TrimSpace(theme) != "" {
		normalizedTheme := strings.ToLower(strings.TrimSpace(theme))
		if !IsValidTheme(normalizedTheme) {
			return nil, ErrInvalidTheme
		}
		nextTheme = normalizedTheme
	}

	nextQuickActions := existingQuickActions
	if quickActionsEnabled != nil {
		if *quickActionsEnabled {
			nextQuickActions = 1
		} else {
			nextQuickActions = 0
		}
	}

	nextLanguage := existingLanguage
	if language != nil {
		trimmed := strings.TrimSpace(*language)
		if trimmed == "" {
			nextLanguage = ""
		} else {
			normalizedLang, err := domain.NormalizeLanguageCode(trimmed)
			if err != nil {
				return nil, ErrInvalidLanguage
			}
			nextLanguage = normalizedLang
		}
	}

	nextDefaultPrinterID := existingDefaultPrinterID
	if defaultPrinterIDSet {
		if defaultPrinterID == nil {
			nextDefaultPrinterID = sql.NullInt64{Valid: false}
		} else {
			nextDefaultPrinterID = sql.NullInt64{Int64: *defaultPrinterID, Valid: true}
		}
	}

	nextHash := existingHash
	if newPassword != "" {
		if !CheckPassword(existingHash, currentPassword) {
			return nil, ErrInvalidCredentials
		}
		h, err := HashPassword(newPassword)
		if err != nil {
			return nil, err
		}
		nextHash = h
	}

	now := db.NowUTC()
	_, err = tx.ExecContext(ctx, `
		UPDATE users SET email = ?, password_hash = ?, theme = ?, quick_actions_enabled = ?, language = ?, email_self_set = ?, default_printer_id = ?, updated_at = ? WHERE id = ?
	`, nextEmail, nextHash, nextTheme, nextQuickActions, nextLanguage, emailSelfSet, nextDefaultPrinterID, now, userID)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return nil, ErrDuplicateEmail
		}
		return nil, err
	}

	if newPassword != "" {
		if currentSessionID > 0 {
			if _, err := tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id = ? AND id != ?`, userID, currentSessionID); err != nil {
				return nil, err
			}
		} else {
			if _, err := tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id = ?`, userID); err != nil {
				return nil, err
			}
		}
		if err := oauth.RevokeUserTokensTx(ctx, tx, userID); err != nil {
			return nil, err
		}
		// A linked OIDC identity is an independent way in; clear it so a
		// password change fully evicts a hijacked session's persistence.
		if _, err := tx.ExecContext(ctx, `UPDATE users SET oidc_issuer = NULL, oidc_subject = NULL WHERE id = ?`, userID); err != nil {
			return nil, err
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetUser(ctx, userID)
}

// UpsertHomeAssistantUser resolves an immutable Home Assistant subject to a
// local user, provisioning it on first sight and syncing mutable role/profile
// fields only when they change. It deliberately bypasses ErrLastAdmin on
// demotion because Home Assistant owns group membership.
func (s *Service) UpsertHomeAssistantUser(ctx context.Context, subject, username, displayName, groups string) (*User, error) {
	subject = strings.TrimSpace(subject)
	if subject == "" {
		return nil, ErrUnauthorized
	}
	role := RoleMember
	for _, group := range splitGroups(groups) {
		if group == "system-admin" {
			role = RoleAdmin
			break
		}
	}
	username = strings.TrimSpace(username)
	displayName = strings.TrimSpace(displayName)

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var userID int64
	err = tx.QueryRowContext(ctx, `
		SELECT user_id FROM user_identities WHERE provider = ? AND subject = ?
	`, ProviderHomeAssistant, subject).Scan(&userID)
	if err == nil {
		var currentRole string
		var currentUsername, currentDisplayName sql.NullString
		if err := tx.QueryRowContext(ctx, `
			SELECT role, username, display_name FROM users WHERE id = ?
		`, userID).Scan(&currentRole, &currentUsername, &currentDisplayName); err != nil {
			return nil, err
		}
		if currentRole != role || currentUsername.String != username || currentDisplayName.String != displayName {
			now := db.NowUTC()
			if _, err := tx.ExecContext(ctx, `
				UPDATE users SET role = ?, username = ?, display_name = ?, updated_at = ? WHERE id = ?
			`, role, nullableString(username), nullableString(displayName), now, userID); err != nil {
				return nil, err
			}
			if _, err := tx.ExecContext(ctx, `
				UPDATE user_identities SET updated_at = ? WHERE provider = ? AND subject = ?
			`, now, ProviderHomeAssistant, subject); err != nil {
				return nil, err
			}
		}
		if err := tx.Commit(); err != nil {
			return nil, err
		}
		return s.GetUser(ctx, userID)
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}

	email, err := uniqueHAEmail(ctx, tx, subject)
	if err != nil {
		return nil, err
	}
	now := db.NowUTC()
	res, err := tx.ExecContext(ctx, `
		INSERT INTO users (email, password_hash, role, display_name, username, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)
	`, email, HomeAssistantPasswordSentinel, role, nullableString(displayName), nullableString(username), now, now)
	if err != nil {
		return nil, err
	}
	userID, err = res.LastInsertId()
	if err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO user_identities (user_id, provider, subject, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?)
	`, userID, ProviderHomeAssistant, subject, now, now); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetUser(ctx, userID)
}

func splitGroups(raw string) []string {
	return strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == ';' || r == ' ' || r == '\t' || r == '\n'
	})
}

func nullableString(v string) any {
	if v == "" {
		return nil
	}
	return v
}

// uniqueHAEmail builds a synthetic email for a provisioned HA user, folding
// unsafe characters and adding a hash/ordinal suffix on collision.
func uniqueHAEmail(ctx context.Context, tx *sql.Tx, subject string) (string, error) {
	safe := make([]rune, 0, len(subject))
	for _, r := range strings.ToLower(subject) {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9', r == '-', r == '_', r == '.':
			safe = append(safe, r)
		default:
			safe = append(safe, '-')
		}
	}
	slug := strings.Trim(string(safe), "-._")
	if slug == "" {
		sum := sha256.Sum256([]byte(subject))
		slug = hex.EncodeToString(sum[:6])
	}
	if len(slug) > 40 {
		slug = slug[:40]
	}

	base := "ha-" + slug + "@home-assistant.local"
	email := base
	for i := 0; i < 100; i++ {
		var exists int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM users WHERE email = ?`, email).Scan(&exists); err != nil {
			return "", err
		}
		if exists == 0 {
			return email, nil
		}
		sum := sha256.Sum256([]byte(subject))
		email = fmt.Sprintf("ha-%s-%s@home-assistant.local", slug, hex.EncodeToString(sum[:4]))
		if i > 0 {
			email = fmt.Sprintf("ha-%s-%s-%d@home-assistant.local", slug, hex.EncodeToString(sum[:4]), i)
		}
	}
	return "", fmt.Errorf("could not allocate unique email for home assistant subject")
}

func (s *Service) Authenticate(ctx context.Context, email, password string) (*User, error) {
	email = normalizeEmail(email)
	var u User
	var hash string
	var quickActions int
	var defaultPrinterID sql.NullInt64
	var dn, un, iss, sub sql.NullString
	err := s.db.QueryRowContext(ctx, `
		SELECT id, email, password_hash, role, theme, quick_actions_enabled, language, default_printer_id, display_name, username, oidc_issuer, oidc_subject, created_at, updated_at
		FROM users WHERE email = ?
	`, email).Scan(&u.ID, &u.Email, &hash, &u.Role, &u.Theme, &quickActions, &u.Language, &defaultPrinterID, &dn, &un, &iss, &sub, &u.CreatedAt, &u.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrInvalidCredentials
	}
	if err != nil {
		return nil, err
	}
	if !CheckPassword(hash, password) {
		return nil, ErrInvalidCredentials
	}
	u.QuickActionsEnabled = quickActions != 0
	if defaultPrinterID.Valid {
		v := defaultPrinterID.Int64
		u.DefaultPrinterID = &v
	}
	if dn.Valid {
		u.DisplayName = &dn.String
	}
	if un.Valid {
		u.Username = &un.String
	}
	if iss.Valid {
		u.OIDCIssuer = &iss.String
	}
	if sub.Valid {
		u.OIDCSubject = &sub.String
	}
	return &u, nil
}

func (s *Service) CreateSession(ctx context.Context, userID int64, kind, userAgent, ip string, ttl time.Duration) (string, *Session, error) {
	if kind != SessionKindCookie && kind != SessionKindBearer {
		kind = SessionKindCookie
	}
	if ttl <= 0 {
		ttl = DefaultSessionTTL
	}
	raw, err := generateRandomToken(32)
	if err != nil {
		return "", nil, err
	}
	now := time.Now().UTC()
	expiresAt := now.Add(ttl).Format(time.RFC3339)
	createdAt := now.Format(time.RFC3339)

	res, err := s.db.ExecContext(ctx, `
		INSERT INTO sessions (user_id, token_hash, kind, user_agent, ip_address, expires_at, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)
	`, userID, HashToken(raw), kind, userAgent, ip, expiresAt, createdAt)
	if err != nil {
		return "", nil, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return "", nil, err
	}
	return raw, &Session{
		ID:        id,
		UserID:    userID,
		Kind:      kind,
		UserAgent: userAgent,
		IPAddress: ip,
		ExpiresAt: expiresAt,
		CreatedAt: createdAt,
	}, nil
}

func (s *Service) ValidateToken(ctx context.Context, rawToken string) (*User, *Session, error) {
	if rawToken == "" {
		return nil, nil, ErrUnauthorized
	}
	if strings.HasPrefix(rawToken, APITokenPrefix) {
		return s.validateAPIToken(ctx, rawToken)
	}
	var u User
	var sess Session
	var quickActions int
	var defaultPrinterID sql.NullInt64
	var dn, un, iss, sub, ua, ip sql.NullString
	err := s.db.QueryRowContext(ctx, `
		SELECT
			s.id, s.user_id, s.kind, s.user_agent, s.ip_address, s.expires_at, s.created_at,
			u.id, u.email, u.role, u.theme, u.quick_actions_enabled, u.language, u.default_printer_id, u.display_name, u.username, u.oidc_issuer, u.oidc_subject, u.created_at, u.updated_at
		FROM sessions s
		JOIN users u ON u.id = s.user_id
		WHERE s.token_hash = ?
	`, HashToken(rawToken)).Scan(
		&sess.ID, &sess.UserID, &sess.Kind, &ua, &ip, &sess.ExpiresAt, &sess.CreatedAt,
		&u.ID, &u.Email, &u.Role, &u.Theme, &quickActions, &u.Language, &defaultPrinterID, &dn, &un, &iss, &sub, &u.CreatedAt, &u.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil, ErrUnauthorized
	}
	if err != nil {
		return nil, nil, err
	}
	u.QuickActionsEnabled = quickActions != 0
	if defaultPrinterID.Valid {
		v := defaultPrinterID.Int64
		u.DefaultPrinterID = &v
	}

	exp, err := time.Parse(time.RFC3339, sess.ExpiresAt)
	if err != nil || time.Now().UTC().After(exp) {
		_ = s.RevokeSession(ctx, sess.ID)
		return nil, nil, ErrUnauthorized
	}

	if ua.Valid {
		sess.UserAgent = ua.String
	}
	if ip.Valid {
		sess.IPAddress = ip.String
	}
	if dn.Valid {
		u.DisplayName = &dn.String
	}
	if un.Valid {
		u.Username = &un.String
	}
	if iss.Valid {
		u.OIDCIssuer = &iss.String
	}
	if sub.Valid {
		u.OIDCSubject = &sub.String
	}
	return &u, &sess, nil
}

func (s *Service) RevokeSession(ctx context.Context, sessionID int64) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM sessions WHERE id = ?`, sessionID)
	return err
}

func (s *Service) RevokeToken(ctx context.Context, rawToken string) error {
	if rawToken == "" {
		return nil
	}
	_, err := s.db.ExecContext(ctx, `DELETE FROM sessions WHERE token_hash = ?`, HashToken(rawToken))
	return err
}

// OIDCUserOptions controls provisioning and optional role synchronization on OIDC login.
type OIDCUserOptions struct {
	AutoProvision bool
	SyncRole      bool
	Role          string
	// EmailVerified reports that the provider asserted email_verified for the
	// email. Without it an identity is never linked to an account by email.
	EmailVerified bool
}

// OIDCUserResult holds the resolved user and whether last-admin protection
// prevented demoting them during role synchronization.
type OIDCUserResult struct {
	User                *User
	RoleDemotionSkipped bool
}

// FindOrLinkOIDCUserWithOptions resolves an OIDC identity to a local user and,
// when opts.SyncRole is true, synchronizes their role to opts.Role on every
// login while preserving last-admin lockout protection.
//
//  1. Exact match on (oidc_issuer, oidc_subject).
//  2. Match by verified email -> links (oidc_issuer, oidc_subject) to that existing
//     user, unless it is already linked or its address was chosen by a member
//     (ErrLinkRefused).
//  3. If autoProvision is true, creates a new member user (or admin if DB is empty).
func (s *Service) FindOrLinkOIDCUserWithOptions(ctx context.Context, issuer, subject, email string, opts OIDCUserOptions) (*OIDCUserResult, error) {
	if opts.SyncRole && opts.Role != RoleAdmin && opts.Role != RoleMember {
		return nil, ErrInvalidRole
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	resolveSyncedRole := func(currentRole string) (nextRole string, changed bool, demotionSkipped bool, err error) {
		if !opts.SyncRole || currentRole == opts.Role {
			return currentRole, false, false, nil
		}
		if currentRole == RoleAdmin && opts.Role == RoleMember {
			var adminCount int
			if err := tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM users WHERE role = ?`, RoleAdmin).Scan(&adminCount); err != nil {
				return "", false, false, err
			}
			if adminCount <= 1 {
				return currentRole, false, true, nil
			}
		}
		return opts.Role, true, false, nil
	}

	var id int64
	var currentRole string
	err = tx.QueryRowContext(ctx, `
		SELECT id, role FROM users WHERE oidc_issuer = ? AND oidc_subject = ?
	`, issuer, subject).Scan(&id, &currentRole)
	if err == nil {
		nextRole, changed, demotionSkipped, err := resolveSyncedRole(currentRole)
		if err != nil {
			return nil, err
		}
		if changed {
			now := db.NowUTC()
			if _, err := tx.ExecContext(ctx, `
				UPDATE users SET role = ?, updated_at = ? WHERE id = ?
			`, nextRole, now, id); err != nil {
				return nil, err
			}
		}
		if err := tx.Commit(); err != nil {
			return nil, err
		}
		u, err := s.GetUser(ctx, id)
		if err != nil {
			return nil, err
		}
		return &OIDCUserResult{User: u, RoleDemotionSkipped: demotionSkipped}, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}

	normEmail := normalizeEmail(email)
	if normEmail != "" {
		var linked, selfSet bool
		err = tx.QueryRowContext(ctx, `SELECT id, role, COALESCE(oidc_subject, '') != '', email_self_set FROM users WHERE email = ?`, normEmail).Scan(&id, &currentRole, &linked, &selfSet)
		if err == nil {
			if !opts.EmailVerified {
				return nil, ErrEmailNotVerified
			}
			if linked || selfSet {
				return nil, ErrLinkRefused
			}
			nextRole, _, demotionSkipped, err := resolveSyncedRole(currentRole)
			if err != nil {
				return nil, err
			}
			now := db.NowUTC()
			if _, err := tx.ExecContext(ctx, `
				UPDATE users SET oidc_issuer = ?, oidc_subject = ?, role = ?, updated_at = ? WHERE id = ?
			`, issuer, subject, nextRole, now, id); err != nil {
				return nil, err
			}
			if err := tx.Commit(); err != nil {
				return nil, err
			}
			u, err := s.GetUser(ctx, id)
			if err != nil {
				return nil, err
			}
			return &OIDCUserResult{User: u, RoleDemotionSkipped: demotionSkipped}, nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
	}

	if !opts.AutoProvision {
		return nil, ErrUnauthorized
	}
	if normEmail == "" {
		return nil, fmt.Errorf("oidc user missing email")
	}

	role := RoleMember
	if opts.SyncRole {
		role = opts.Role
	} else {
		var count int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM users`).Scan(&count); err != nil {
			return nil, err
		}
		if count == 0 {
			role = RoleAdmin
		}
	}

	randomPass, err := generateRandomToken(32)
	if err != nil {
		return nil, err
	}
	hash, err := HashPassword(randomPass)
	if err != nil {
		return nil, err
	}
	now := db.NowUTC()
	res, err := tx.ExecContext(ctx, `
		INSERT INTO users (email, password_hash, role, oidc_issuer, oidc_subject, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)
	`, normEmail, hash, role, issuer, subject, now, now)
	if err != nil {
		return nil, err
	}
	newID, err := res.LastInsertId()
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	u, err := s.GetUser(ctx, newID)
	if err != nil {
		return nil, err
	}
	return &OIDCUserResult{User: u}, nil
}

// LinkOIDC links an identity to a signed-in user who asked for it, replacing any
// identity they had. The caller must have re-authenticated the user.
func (s *Service) LinkOIDC(ctx context.Context, userID int64, issuer, subject string) error {
	res, err := s.db.ExecContext(ctx, `
		UPDATE users SET oidc_issuer = ?, oidc_subject = ?, updated_at = ?
		WHERE id = ? AND password_hash NOT LIKE '!%'
	`, issuer, subject, db.NowUTC(), userID)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			return ErrOIDCAlreadyLinked
		}
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrUserNotFound
	}
	return nil
}

// VerifyPassword reports whether password is the user's local password.
func (s *Service) VerifyPassword(ctx context.Context, userID int64, password string) (bool, error) {
	var hash string
	if err := s.db.QueryRowContext(ctx, `SELECT password_hash FROM users WHERE id = ?`, userID).Scan(&hash); err != nil {
		return false, err
	}
	return CheckPassword(hash, password), nil
}

type ctxKey int

const (
	userCtxKey ctxKey = iota
	sessionCtxKey
	apiTokenCtxKey
)

func WithAuth(ctx context.Context, u *User, s *Session) context.Context {
	ctx = context.WithValue(ctx, userCtxKey, u)
	ctx = context.WithValue(ctx, sessionCtxKey, s)
	return ctx
}

// WithAPITokenAuth marks whether the request authenticated via a Personal API Token (itm_...).
func WithAPITokenAuth(ctx context.Context, isAPIToken bool) context.Context {
	return context.WithValue(ctx, apiTokenCtxKey, isAPIToken)
}

// IsAPITokenAuth reports whether the request authenticated via a Personal API Token (itm_...).
func IsAPITokenAuth(ctx context.Context) bool {
	v, _ := ctx.Value(apiTokenCtxKey).(bool)
	return v
}

func UserFromContext(ctx context.Context) *User {
	u, _ := ctx.Value(userCtxKey).(*User)
	return u
}

func SessionFromContext(ctx context.Context) *Session {
	s, _ := ctx.Value(sessionCtxKey).(*Session)
	return s
}

// ExtractToken extracts the raw auth token from Authorization: Bearer or session cookie.
func ExtractToken(r *http.Request) string {
	authz := strings.TrimSpace(r.Header.Get("Authorization"))
	if len(authz) > 7 && strings.EqualFold(authz[:7], "Bearer ") {
		return strings.TrimSpace(authz[7:])
	}
	if c, err := r.Cookie(SessionCookieName); err == nil && c.Value != "" {
		return c.Value
	}
	return ""
}

// RequireAuth middleware validates either Bearer token or session cookie.
func RequireAuth(svc *Service, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		tok := ExtractToken(r)
		u, sess, err := svc.ValidateToken(r.Context(), tok)
		if err != nil {
			http.Error(w, `{"error":"unauthorized"}`, http.StatusUnauthorized)
			return
		}
		ctx := WithAuth(r.Context(), u, sess)
		if strings.HasPrefix(tok, APITokenPrefix) {
			ctx = WithAPITokenAuth(ctx, true)
		}
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// RequireAdmin middleware ensures the authenticated user has admin role.
func RequireAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u := UserFromContext(r.Context())
		if !u.IsAdmin() {
			http.Error(w, `{"error":"forbidden"}`, http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func SetSessionCookie(w http.ResponseWriter, r *http.Request, rawToken string, ttl time.Duration, path string) {
	if ttl <= 0 {
		ttl = DefaultSessionTTL
	}
	if path == "" {
		path = "/"
	}
	secure := r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
	http.SetCookie(w, &http.Cookie{
		Name:     SessionCookieName,
		Value:    rawToken,
		Path:     path,
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   secure,
		MaxAge:   int(ttl.Seconds()),
	})
}

func ClearSessionCookie(w http.ResponseWriter, r *http.Request, path string) {
	if path == "" {
		path = "/"
	}
	secure := r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
	http.SetCookie(w, &http.Cookie{
		Name:     SessionCookieName,
		Value:    "",
		Path:     path,
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   secure,
		MaxAge:   -1,
	})
}

func normalizeEmail(email string) string {
	return strings.ToLower(strings.TrimSpace(email))
}
