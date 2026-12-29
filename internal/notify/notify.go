package notify

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"

	"itemized/internal/db"
)

const (
	ChannelWebPush = "web_push"

	TopicExpiration   = "expiration"
	TopicShoppingList = "shopping_list"
	TopicTest         = "test"

	DefaultDigestTime = "08:30"

	settingVAPIDPublicKey  = "vapid_public_key"
	settingVAPIDPrivateKey = "vapid_private_key"
)

var (
	// ErrTargetGone indicates the remote delivery endpoint is permanently invalid
	// (e.g. HTTP 404 or 410 from a push service) and the target should be pruned.
	ErrTargetGone = errors.New("notification target is gone")

	// ErrTargetNotFound indicates the requested target does not exist or does not belong to the user.
	ErrTargetNotFound = errors.New("notification target not found")

	// ErrInvalidDigestTime indicates a digest_time value is not valid 24-hour HH:MM.
	ErrInvalidDigestTime = errors.New("digest_time must be in 24-hour HH:MM format")

	// ErrInvalidDigestDays indicates a day-of-week array contains values outside 0 (Sunday) through 6 (Saturday).
	ErrInvalidDigestDays = errors.New("digest days must contain integers between 0 (Sunday) and 6 (Saturday)")

	// ErrInvalidTarget indicates a target payload failed validation.
	ErrInvalidTarget = errors.New("invalid notification target")

	hhmmRegex = regexp.MustCompile(`^([01]\d|2[0-3]):[0-5]\d$`)
)

// Message is a channel-agnostic notification payload.
type Message struct {
	Topic string `json:"topic"`
	Title string `json:"title"`
	Body  string `json:"body"`
	URL   string `json:"url"`
	Tag   string `json:"tag,omitempty"`
}

// Target represents a persisted delivery target owned by a user.
type Target struct {
	ID         int64
	UserID     int64
	Channel    string
	Label      string
	ConfigJSON string
	DedupeKey  string
	CreatedAt  string
	LastUsedAt *string
	LastError  *string
}

// TargetSummary is the safe public representation of a Target returned by the API
// without exposing raw Web Push encryption keys.
type TargetSummary struct {
	ID         int64   `json:"id"`
	Channel    string  `json:"channel"`
	Label      string  `json:"label"`
	DedupeKey  string  `json:"dedupe_key"`
	CreatedAt  string  `json:"created_at"`
	LastUsedAt *string `json:"last_used_at"`
	LastError  *string `json:"last_error"`
}

// WebPushConfig is the JSON configuration stored in notification_targets.config_json
// for web_push targets.
type WebPushConfig struct {
	Endpoint string `json:"endpoint"`
	P256DH   string `json:"p256dh"`
	Auth     string `json:"auth"`
}

// DigestSchedule represents a distinct HH:MM send time and the union of active
// weekdays (sorted unique 0..6, Sunday=0..Saturday=6) scheduled at that time.
type DigestSchedule struct {
	Time string `json:"time"`
	Days []int  `json:"days"`
}

// NotificationScheduleSnapshot summarizes the household's active digest schedule
// for an external scheduler.
type NotificationScheduleSnapshot struct {
	Timezone        string           `json:"timezone"`
	ActiveUserCount int              `json:"active_user_count"`
	EarliestDigest  string           `json:"earliest_digest"` // earliest enabled HH:MM or ""
	DigestTimes     []string         `json:"digest_times"`
	DigestSchedules []DigestSchedule `json:"digest_schedules"`
}

// Preferences holds a user's per-digest notification schedule settings.
type Preferences struct {
	UserID                   int64   `json:"-"`
	ExpirationEnabled        bool    `json:"expiration_enabled"`
	ExpirationDigestTime     string  `json:"expiration_digest_time"`
	ExpirationDays           []int   `json:"expiration_days"`
	ShoppingListEnabled      bool    `json:"shopping_list_enabled"`
	ShoppingListDigestTime   string  `json:"shopping_list_digest_time"`
	ShoppingListDays         []int   `json:"shopping_list_days"`
	ExpirationLastSentDate   *string `json:"-"`
	ShoppingListLastSentDate *string `json:"-"`
	UpdatedAt                string  `json:"updated_at,omitempty"`
}

// PreferencesUpdate specifies partial updates to a user's per-digest preferences.
type PreferencesUpdate struct {
	ExpirationEnabled      *bool
	ExpirationDigestTime   *string
	ExpirationDays         *[]int
	ShoppingListEnabled    *bool
	ShoppingListDigestTime *string
	ShoppingListDays       *[]int
}

// VAPIDKeys holds the server's VAPID ECDSA P-256 keypair.
type VAPIDKeys struct {
	PublicKey  string
	PrivateKey string
}

// Channel delivers a Message to a Target over a specific transport (e.g. web_push).
type Channel interface {
	Type() string
	Send(ctx context.Context, target Target, msg Message) error
}

// DeliveryResult summarizes a fan-out delivery attempt across a user's targets.
type DeliveryResult struct {
	Sent   int `json:"sent"`
	Failed int `json:"failed"`
	Pruned int `json:"pruned"`
}

// ValidateDigestTime validates a 24-hour HH:MM time string.
func ValidateDigestTime(v string) error {
	if !hhmmRegex.MatchString(v) {
		return ErrInvalidDigestTime
	}
	return nil
}

// AllDigestDays returns a fresh slice containing all 7 weekdays (0=Sunday..6=Saturday).
func AllDigestDays() []int {
	return []int{0, 1, 2, 3, 4, 5, 6}
}

// ValidateDigestDays validates that every weekday is in 0..6 (Sunday=0..Saturday=6)
// and returns a non-nil, deduplicated, ascending-sorted copy.
func ValidateDigestDays(days []int) ([]int, error) {
	var seen [7]bool
	for _, d := range days {
		if d < 0 || d > 6 {
			return nil, ErrInvalidDigestDays
		}
		seen[d] = true
	}
	out := make([]int, 0, 7)
	for d := 0; d <= 6; d++ {
		if seen[d] {
			out = append(out, d)
		}
	}
	return out, nil
}

func parseDigestDays(raw string) ([]int, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return AllDigestDays(), nil
	}
	var days []int
	if err := json.Unmarshal([]byte(raw), &days); err != nil {
		return nil, fmt.Errorf("parse digest days %q: %w", raw, err)
	}
	return ValidateDigestDays(days)
}

func resolveDigestSchedule(curEnabled bool, curTime string, curDays []int, reqEnabled *bool, reqTime *string, reqDays *[]int) (bool, string, []int, error) {
	digestTime := strings.TrimSpace(curTime)
	if reqTime != nil {
		digestTime = strings.TrimSpace(*reqTime)
	}
	if err := ValidateDigestTime(digestTime); err != nil {
		return false, "", nil, err
	}

	var days []int
	var err error
	if reqDays != nil {
		days, err = ValidateDigestDays(*reqDays)
	} else {
		days, err = ValidateDigestDays(curDays)
	}
	if err != nil {
		return false, "", nil, err
	}

	enabled := curEnabled
	if reqEnabled != nil {
		enabled = *reqEnabled
	}

	if reqDays != nil && len(days) == 0 {
		enabled = false
	} else if reqEnabled != nil && *reqEnabled && len(days) == 0 {
		days = AllDigestDays()
	} else if len(days) == 0 {
		enabled = false
	}
	return enabled, digestTime, days, nil
}

// Store handles SQLite persistence for VAPID keys, user preferences, and targets.
type Store struct {
	db *sql.DB

	// BaseURLOverride locks the instance base URL for VAPID subscriber
	// derivation when running as an embedded instance.
	BaseURLOverride string
	// DisableEnvFallback ignores process environment variables (such as
	// BASE_URL) when running as an embedded instance.
	DisableEnvFallback bool
	// DefaultTimezone is the configured instance timezone used when the
	// household has not persisted a settings.timezone override.
	DefaultTimezone *time.Location
	// AllowInsecureEndpointsForTest disables strict public-HTTPS validation
	// for unit tests backed by httptest.NewServer. Never set in production.
	AllowInsecureEndpointsForTest bool
}

// NewStore creates a Store backed by conn.
func NewStore(conn *sql.DB) *Store {
	return &Store{db: conn}
}

// DB returns the underlying *sql.DB.
func (s *Store) DB() *sql.DB {
	return s.db
}

// EnsureVAPIDKeys returns the persisted VAPID keypair, generating and storing a new
// keypair in the settings table if one does not yet exist.
func (s *Store) EnsureVAPIDKeys(ctx context.Context) (VAPIDKeys, error) {
	pub, err := s.getSetting(ctx, settingVAPIDPublicKey)
	if err != nil {
		return VAPIDKeys{}, err
	}
	priv, err := s.getSetting(ctx, settingVAPIDPrivateKey)
	if err != nil {
		return VAPIDKeys{}, err
	}
	if pub != "" && priv != "" {
		return VAPIDKeys{PublicKey: pub, PrivateKey: priv}, nil
	}

	privKey, pubKey, err := webpush.GenerateVAPIDKeys()
	if err != nil {
		return VAPIDKeys{}, fmt.Errorf("generate VAPID keys: %w", err)
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return VAPIDKeys{}, fmt.Errorf("begin VAPID tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	// Re-check inside transaction in case another caller initialized concurrently.
	var existingPub, existingPriv string
	_ = tx.QueryRowContext(ctx, `SELECT value FROM settings WHERE key = ?`, settingVAPIDPublicKey).Scan(&existingPub)
	_ = tx.QueryRowContext(ctx, `SELECT value FROM settings WHERE key = ?`, settingVAPIDPrivateKey).Scan(&existingPriv)
	if existingPub != "" && existingPriv != "" {
		return VAPIDKeys{PublicKey: existingPub, PrivateKey: existingPriv}, nil
	}

	now := db.NowUTC()
	for k, v := range map[string]string{
		settingVAPIDPublicKey:  pubKey,
		settingVAPIDPrivateKey: privKey,
	} {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
			ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
		`, k, v, now); err != nil {
			return VAPIDKeys{}, fmt.Errorf("store %s: %w", k, err)
		}
	}

	if err := tx.Commit(); err != nil {
		return VAPIDKeys{}, fmt.Errorf("commit VAPID keys: %w", err)
	}
	return VAPIDKeys{PublicKey: pubKey, PrivateKey: privKey}, nil
}

func (s *Store) getSetting(ctx context.Context, key string) (string, error) {
	var val string
	err := s.db.QueryRowContext(ctx, `SELECT value FROM settings WHERE key = ?`, key).Scan(&val)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	return val, nil
}

// GetPreferences returns a user's notification preferences, falling back to defaults
// if the user has not saved preferences yet.
func (s *Store) GetPreferences(ctx context.Context, userID int64) (Preferences, error) {
	prefs := Preferences{
		UserID:                 userID,
		ExpirationDigestTime:   DefaultDigestTime,
		ExpirationDays:         AllDigestDays(),
		ShoppingListDigestTime: DefaultDigestTime,
		ShoppingListDays:       AllDigestDays(),
	}
	var expInt, shopInt int
	var expDaysRaw, shopDaysRaw string
	var expSent, shopSent sql.NullString
	err := s.db.QueryRowContext(ctx, `
		SELECT expiration_enabled, expiration_digest_time, expiration_days,
		       shopping_list_enabled, shopping_list_digest_time, shopping_list_days,
		       expiration_last_sent_date, shopping_list_last_sent_date, updated_at
		FROM notification_preferences
		WHERE user_id = ?
	`, userID).Scan(
		&expInt, &prefs.ExpirationDigestTime, &expDaysRaw,
		&shopInt, &prefs.ShoppingListDigestTime, &shopDaysRaw,
		&expSent, &shopSent, &prefs.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return prefs, nil
	}
	if err != nil {
		return Preferences{}, fmt.Errorf("get notification preferences: %w", err)
	}
	expDays, err := parseDigestDays(expDaysRaw)
	if err != nil {
		return Preferences{}, fmt.Errorf("get expiration_days: %w", err)
	}
	shopDays, err := parseDigestDays(shopDaysRaw)
	if err != nil {
		return Preferences{}, fmt.Errorf("get shopping_list_days: %w", err)
	}
	prefs.ExpirationEnabled = expInt != 0
	prefs.ExpirationDays = expDays
	prefs.ShoppingListEnabled = shopInt != 0
	prefs.ShoppingListDays = shopDays
	if expSent.Valid {
		prefs.ExpirationLastSentDate = &expSent.String
	}
	if shopSent.Valid {
		prefs.ShoppingListLastSentDate = &shopSent.String
	}
	return prefs, nil
}

// UpdatePreferences validates and persists a user's per-digest preferences.
func (s *Store) UpdatePreferences(ctx context.Context, userID int64, upd PreferencesUpdate) (Preferences, error) {
	current, err := s.GetPreferences(ctx, userID)
	if err != nil {
		return Preferences{}, err
	}

	expEnabled, expTime, expDays, err := resolveDigestSchedule(
		current.ExpirationEnabled, current.ExpirationDigestTime, current.ExpirationDays,
		upd.ExpirationEnabled, upd.ExpirationDigestTime, upd.ExpirationDays,
	)
	if err != nil {
		return Preferences{}, err
	}
	shopEnabled, shopTime, shopDays, err := resolveDigestSchedule(
		current.ShoppingListEnabled, current.ShoppingListDigestTime, current.ShoppingListDays,
		upd.ShoppingListEnabled, upd.ShoppingListDigestTime, upd.ShoppingListDays,
	)
	if err != nil {
		return Preferences{}, err
	}

	expDaysJSON, err := json.Marshal(expDays)
	if err != nil {
		return Preferences{}, fmt.Errorf("marshal expiration_days: %w", err)
	}
	shopDaysJSON, err := json.Marshal(shopDays)
	if err != nil {
		return Preferences{}, fmt.Errorf("marshal shopping_list_days: %w", err)
	}

	expInt := 0
	if expEnabled {
		expInt = 1
	}
	shopInt := 0
	if shopEnabled {
		shopInt = 1
	}
	now := db.NowUTC()
	_, err = s.db.ExecContext(ctx, `
		INSERT INTO notification_preferences (
			user_id, expiration_enabled, expiration_digest_time, expiration_days,
			shopping_list_enabled, shopping_list_digest_time, shopping_list_days, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(user_id) DO UPDATE SET
			expiration_enabled = excluded.expiration_enabled,
			expiration_digest_time = excluded.expiration_digest_time,
			expiration_days = excluded.expiration_days,
			shopping_list_enabled = excluded.shopping_list_enabled,
			shopping_list_digest_time = excluded.shopping_list_digest_time,
			shopping_list_days = excluded.shopping_list_days,
			updated_at = excluded.updated_at
	`, userID, expInt, expTime, string(expDaysJSON), shopInt, shopTime, string(shopDaysJSON), now)
	if err != nil {
		return Preferences{}, fmt.Errorf("update notification preferences: %w", err)
	}
	return s.GetPreferences(ctx, userID)
}

// MarkDigestSent records today's local date (YYYY-MM-DD) for the given user and topic.
func (s *Store) MarkDigestSent(ctx context.Context, userID int64, topic, localDate string) error {
	var col string
	switch topic {
	case TopicExpiration:
		col = "expiration_last_sent_date"
	case TopicShoppingList:
		col = "shopping_list_last_sent_date"
	default:
		return fmt.Errorf("unknown digest topic %q", topic)
	}
	_, err := s.db.ExecContext(ctx, fmt.Sprintf(`
		UPDATE notification_preferences SET %s = ? WHERE user_id = ?
	`, col), localDate, userID)
	return err
}

// ListActivePreferences returns preferences for all users who have at least one
// digest enabled with non-empty days and at least one registered target.
func (s *Store) ListActivePreferences(ctx context.Context) ([]Preferences, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT p.user_id, p.expiration_enabled, p.expiration_digest_time, p.expiration_days,
		       p.shopping_list_enabled, p.shopping_list_digest_time, p.shopping_list_days,
		       p.expiration_last_sent_date, p.shopping_list_last_sent_date, p.updated_at
		FROM notification_preferences p
		WHERE ((p.expiration_enabled = 1 AND p.expiration_days != '[]')
		    OR (p.shopping_list_enabled = 1 AND p.shopping_list_days != '[]'))
		  AND EXISTS (SELECT 1 FROM notification_targets t WHERE t.user_id = p.user_id)
		ORDER BY p.user_id ASC
	`)
	if err != nil {
		return nil, fmt.Errorf("list active preferences: %w", err)
	}
	defer rows.Close()

	var result []Preferences
	for rows.Next() {
		var p Preferences
		var expInt, shopInt int
		var expDaysRaw, shopDaysRaw string
		var expSent, shopSent sql.NullString
		if err := rows.Scan(
			&p.UserID, &expInt, &p.ExpirationDigestTime, &expDaysRaw,
			&shopInt, &p.ShoppingListDigestTime, &shopDaysRaw,
			&expSent, &shopSent, &p.UpdatedAt,
		); err != nil {
			return nil, fmt.Errorf("scan active preferences: %w", err)
		}
		expDays, err := parseDigestDays(expDaysRaw)
		if err != nil {
			return nil, fmt.Errorf("parse expiration_days for user %d: %w", p.UserID, err)
		}
		shopDays, err := parseDigestDays(shopDaysRaw)
		if err != nil {
			return nil, fmt.Errorf("parse shopping_list_days for user %d: %w", p.UserID, err)
		}
		p.ExpirationEnabled = expInt != 0
		p.ExpirationDays = expDays
		p.ShoppingListEnabled = shopInt != 0
		p.ShoppingListDays = shopDays
		if expSent.Valid {
			p.ExpirationLastSentDate = &expSent.String
		}
		if shopSent.Valid {
			p.ShoppingListLastSentDate = &shopSent.String
		}
		result = append(result, p)
	}
	return result, rows.Err()
}

// UpsertWebPushTarget registers or updates a Web Push target for a user.
// Re-registering the same endpoint for the same user updates keys/label idempotently.
func (s *Store) UpsertWebPushTarget(ctx context.Context, userID int64, label string, cfg WebPushConfig) (TargetSummary, error) {
	cfg.Endpoint = strings.TrimSpace(cfg.Endpoint)
	cfg.P256DH = strings.TrimSpace(cfg.P256DH)
	cfg.Auth = strings.TrimSpace(cfg.Auth)
	label = strings.TrimSpace(label)

	if cfg.Endpoint == "" || cfg.P256DH == "" || cfg.Auth == "" {
		return TargetSummary{}, fmt.Errorf("%w: endpoint, p256dh, and auth are required", ErrInvalidTarget)
	}
	if s.AllowInsecureEndpointsForTest {
		if _, err := validateTestWebPushEndpoint(cfg.Endpoint); err != nil {
			return TargetSummary{}, fmt.Errorf("%w: %v", ErrInvalidTarget, err)
		}
	} else {
		cleanEndpoint, err := ValidateWebPushEndpoint(cfg.Endpoint)
		if err != nil {
			return TargetSummary{}, fmt.Errorf("%w: %v", ErrInvalidTarget, err)
		}
		cfg.Endpoint = cleanEndpoint
	}
	if len(label) > 100 {
		label = label[:100]
	}

	rawCfg, err := json.Marshal(cfg)
	if err != nil {
		return TargetSummary{}, fmt.Errorf("marshal web push config: %w", err)
	}

	sum := sha256.Sum256([]byte(cfg.Endpoint))
	dedupeKey := hex.EncodeToString(sum[:])
	now := db.NowUTC()

	_, err = s.db.ExecContext(ctx, `
		INSERT INTO notification_targets (
			user_id, channel, label, config_json, dedupe_key, created_at
		) VALUES (?, ?, ?, ?, ?, ?)
		ON CONFLICT(user_id, channel, dedupe_key) DO UPDATE SET
			label = CASE WHEN excluded.label != '' THEN excluded.label ELSE notification_targets.label END,
			config_json = excluded.config_json,
			last_error = NULL
	`, userID, ChannelWebPush, label, string(rawCfg), dedupeKey, now)
	if err != nil {
		return TargetSummary{}, fmt.Errorf("upsert web push target: %w", err)
	}

	var out TargetSummary
	var lastUsed, lastErr sql.NullString
	err = s.db.QueryRowContext(ctx, `
		SELECT id, channel, label, dedupe_key, created_at, last_used_at, last_error
		FROM notification_targets
		WHERE user_id = ? AND channel = ? AND dedupe_key = ?
	`, userID, ChannelWebPush, dedupeKey).Scan(&out.ID, &out.Channel, &out.Label, &out.DedupeKey, &out.CreatedAt, &lastUsed, &lastErr)
	if err != nil {
		return TargetSummary{}, fmt.Errorf("reload web push target: %w", err)
	}
	if lastUsed.Valid {
		out.LastUsedAt = &lastUsed.String
	}
	if lastErr.Valid {
		out.LastError = &lastErr.String
	}
	return out, nil
}

// ListTargets returns all full Target records for a user (for internal dispatch).
func (s *Store) ListTargets(ctx context.Context, userID int64) ([]Target, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, user_id, channel, label, config_json, dedupe_key, created_at, last_used_at, last_error
		FROM notification_targets
		WHERE user_id = ?
		ORDER BY created_at DESC, id DESC
	`, userID)
	if err != nil {
		return nil, fmt.Errorf("list targets: %w", err)
	}
	defer rows.Close()

	var targets []Target
	for rows.Next() {
		var t Target
		var lastUsed, lastErr sql.NullString
		if err := rows.Scan(&t.ID, &t.UserID, &t.Channel, &t.Label, &t.ConfigJSON, &t.DedupeKey, &t.CreatedAt, &lastUsed, &lastErr); err != nil {
			return nil, fmt.Errorf("scan target: %w", err)
		}
		if lastUsed.Valid {
			t.LastUsedAt = &lastUsed.String
		}
		if lastErr.Valid {
			t.LastError = &lastErr.String
		}
		targets = append(targets, t)
	}
	return targets, rows.Err()
}

// ListTargetSummaries returns safe summaries of a user's enrolled targets for API responses.
func (s *Store) ListTargetSummaries(ctx context.Context, userID int64) ([]TargetSummary, error) {
	targets, err := s.ListTargets(ctx, userID)
	if err != nil {
		return nil, err
	}
	summaries := make([]TargetSummary, 0, len(targets))
	for _, t := range targets {
		summaries = append(summaries, TargetSummary{
			ID:         t.ID,
			Channel:    t.Channel,
			Label:      t.Label,
			DedupeKey:  t.DedupeKey,
			CreatedAt:  t.CreatedAt,
			LastUsedAt: t.LastUsedAt,
			LastError:  t.LastError,
		})
	}
	return summaries, nil
}

// DeleteTarget removes a target owned by userID. Returns ErrTargetNotFound if no matching row exists.
func (s *Store) DeleteTarget(ctx context.Context, userID, targetID int64) error {
	res, err := s.db.ExecContext(ctx, `
		DELETE FROM notification_targets WHERE id = ? AND user_id = ?
	`, targetID, userID)
	if err != nil {
		return fmt.Errorf("delete target: %w", err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrTargetNotFound
	}
	return nil
}

// DeleteTargetByID deletes a target by ID (used when pruning stale endpoints).
func (s *Store) DeleteTargetByID(ctx context.Context, targetID int64) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM notification_targets WHERE id = ?`, targetID)
	return err
}

// RecordTargetSuccess updates last_used_at and clears last_error for a target.
func (s *Store) RecordTargetSuccess(ctx context.Context, targetID int64) error {
	_, err := s.db.ExecContext(ctx, `
		UPDATE notification_targets SET last_used_at = ?, last_error = NULL WHERE id = ?
	`, db.NowUTC(), targetID)
	return err
}

// RecordTargetError stores the latest delivery error message for a target.
func (s *Store) RecordTargetError(ctx context.Context, targetID int64, errMsg string) error {
	if len(errMsg) > 300 {
		errMsg = errMsg[:300]
	}
	_, err := s.db.ExecContext(ctx, `
		UPDATE notification_targets SET last_error = ? WHERE id = ?
	`, errMsg, targetID)
	return err
}

// GetBaseURL returns the durable instance base URL. BaseURLOverride takes
// precedence, then the BASE_URL environment variable (skipped when
// DisableEnvFallback is set) over a persisted settings.base_url value;
// trailing slashes are trimmed.
func (s *Store) GetBaseURL(ctx context.Context) string {
	if managed := strings.TrimRight(strings.TrimSpace(s.BaseURLOverride), "/"); managed != "" {
		return managed
	}
	if !s.DisableEnvFallback {
		if env := strings.TrimRight(strings.TrimSpace(os.Getenv("BASE_URL")), "/"); env != "" {
			return env
		}
	}
	val, _ := s.getSetting(ctx, "base_url")
	return strings.TrimRight(strings.TrimSpace(val), "/")
}

// ErrInvalidTimezone indicates a timezone value is not a valid IANA location or
// is the ambiguous "Local" alias.
var ErrInvalidTimezone = errors.New("timezone must be a valid IANA name such as America/New_York")

// ValidateTimezone validates an optional IANA timezone name. An empty value is
// allowed and means "clear the override". "Local" is rejected because it would
// resolve to the host container's timezone rather than an explicit household
// zone.
func ValidateTimezone(name string) error {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil
	}
	if strings.EqualFold(name, "Local") {
		return ErrInvalidTimezone
	}
	if _, err := time.LoadLocation(name); err != nil {
		return ErrInvalidTimezone
	}
	return nil
}

// ResolveLocation returns the effective household timezone and its name. The
// precedence is persisted settings.timezone, then DefaultTimezone, then the
// container's local timezone (TZ).
func (s *Store) ResolveLocation(ctx context.Context) (*time.Location, string) {
	if stored, err := s.getSetting(ctx, "timezone"); err == nil {
		if stored = strings.TrimSpace(stored); stored != "" && ValidateTimezone(stored) == nil {
			if loc, err := time.LoadLocation(stored); err == nil {
				return loc, stored
			}
		}
	}
	if s.DefaultTimezone != nil {
		name := s.DefaultTimezone.String()
		if name == "" || name == "Local" {
			name = LocalTimezoneName()
		}
		return s.DefaultTimezone, name
	}
	loc := time.Now().Location()
	if loc == nil {
		loc = time.UTC
	}
	return loc, LocalTimezoneName()
}

// NotificationSchedule returns the resolved household timezone along with the
// count of users that have at least one active digest (enabled with non-empty
// days), the sorted distinct digest times, and weekday-aware DigestSchedules
// grouped by HH:MM time.
func (s *Store) NotificationSchedule(ctx context.Context) (NotificationScheduleSnapshot, error) {
	_, tzName := s.ResolveLocation(ctx)
	snap := NotificationScheduleSnapshot{
		Timezone:        tzName,
		DigestTimes:     []string{},
		DigestSchedules: []DigestSchedule{},
	}

	rows, err := s.db.QueryContext(ctx, `
		SELECT expiration_enabled, expiration_digest_time, expiration_days,
		       shopping_list_enabled, shopping_list_digest_time, shopping_list_days
		FROM notification_preferences
		WHERE expiration_enabled = 1 OR shopping_list_enabled = 1
	`)
	if err != nil {
		return NotificationScheduleSnapshot{}, fmt.Errorf("load notification schedule: %w", err)
	}
	defer rows.Close()

	byTime := map[string][7]bool{}
	addEntry := func(t string, days []int) {
		mask := byTime[t]
		for _, d := range days {
			if d >= 0 && d <= 6 {
				mask[d] = true
			}
		}
		byTime[t] = mask
	}

	for rows.Next() {
		var expInt, shopInt int
		var expTime, expDaysRaw, shopTime, shopDaysRaw string
		if err := rows.Scan(&expInt, &expTime, &expDaysRaw, &shopInt, &shopTime, &shopDaysRaw); err != nil {
			return NotificationScheduleSnapshot{}, fmt.Errorf("scan notification schedule: %w", err)
		}
		expDays, err := parseDigestDays(expDaysRaw)
		if err != nil {
			return NotificationScheduleSnapshot{}, fmt.Errorf("parse expiration_days in schedule: %w", err)
		}
		shopDays, err := parseDigestDays(shopDaysRaw)
		if err != nil {
			return NotificationScheduleSnapshot{}, fmt.Errorf("parse shopping_list_days in schedule: %w", err)
		}

		active := false
		if expInt != 0 && len(expDays) > 0 {
			addEntry(expTime, expDays)
			active = true
		}
		if shopInt != 0 && len(shopDays) > 0 {
			addEntry(shopTime, shopDays)
			active = true
		}
		if active {
			snap.ActiveUserCount++
		}
	}
	if err := rows.Err(); err != nil {
		return NotificationScheduleSnapshot{}, err
	}

	times := make([]string, 0, len(byTime))
	for t := range byTime {
		times = append(times, t)
	}
	sort.Strings(times)

	snap.DigestTimes = times
	snap.DigestSchedules = make([]DigestSchedule, 0, len(times))
	for _, t := range times {
		mask := byTime[t]
		days := make([]int, 0, 7)
		for d := 0; d <= 6; d++ {
			if mask[d] {
				days = append(days, d)
			}
		}
		snap.DigestSchedules = append(snap.DigestSchedules, DigestSchedule{Time: t, Days: days})
	}
	if len(snap.DigestTimes) > 0 {
		snap.EarliestDigest = snap.DigestTimes[0]
	}
	return snap, nil
}

// localTimezoneNameFrom resolves an IANA timezone name from a /etc/localtime
// symlink such as /usr/share/zoneinfo/America/New_York. It returns "" when the
// path is not a symlink outside zoneinfo or does not name a valid location.
func localTimezoneNameFrom(path string) string {
	target, err := os.Readlink(path)
	if err != nil {
		return ""
	}
	target = filepath.ToSlash(target)
	const marker = "zoneinfo/"
	idx := strings.LastIndex(target, marker)
	if idx < 0 {
		return ""
	}
	name := strings.Trim(target[idx+len(marker):], "/")
	if name == "" {
		return ""
	}
	if _, err := time.LoadLocation(name); err != nil {
		return ""
	}
	return name
}

// LocalTimezoneName returns the server's current local timezone name (from TZ / time.Local).
// When time.Local reports "Local" it inspects /etc/localtime's zoneinfo/ symlink
// suffix for an IANA name before falling back to the zone abbreviation.
func LocalTimezoneName() string {
	loc := time.Now().Location()
	if loc == nil {
		return "UTC"
	}
	name := loc.String()
	if name == "" || name == "Local" {
		if iana := localTimezoneNameFrom("/etc/localtime"); iana != "" {
			return iana
		}
		tz, _ := time.Now().Zone()
		if tz != "" {
			return tz
		}
		return "Local"
	}
	return name
}
