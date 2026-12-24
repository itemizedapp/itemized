package updates

import (
	"context"
	"crypto/rand"
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"itemized/internal/db"
)

const (
	SettingInstanceID           = "instance_id"
	SettingUpdateCheckEnabled   = "update_check_enabled"
	SettingUpdateLatestVersion  = "update_latest_version"
	SettingUpdateReleaseURL     = "update_release_url"
	SettingUpdateCheckedAt      = "update_checked_at"
	SettingUpdateCheckedVersion = "update_checked_version"
)

// CachedStatus holds the persisted update check metadata from SQLite settings.
type CachedStatus struct {
	LatestVersion  string
	ReleaseURL     string
	CheckedAt      string
	CheckedVersion string
}

// EnsureInstanceID returns the persisted random UUIDv4 instance identifier,
// generating and storing one lazily inside a serialized transaction on first call.
// Callers must only invoke this when update checks are enabled.
func EnsureInstanceID(ctx context.Context, conn *sql.DB) (string, error) {
	if conn == nil {
		return "", errors.New("updates: nil database")
	}
	existing, err := getSetting(ctx, conn, SettingInstanceID)
	if err != nil {
		return "", err
	}
	if existing != "" {
		return existing, nil
	}

	id, err := newUUIDv4()
	if err != nil {
		return "", err
	}

	tx, err := conn.BeginTx(ctx, nil)
	if err != nil {
		return "", fmt.Errorf("updates: begin instance_id tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	// Re-check inside transaction in case another caller initialized concurrently.
	var stored string
	err = tx.QueryRowContext(ctx, `SELECT value FROM settings WHERE key = ?`, SettingInstanceID).Scan(&stored)
	if err == nil && strings.TrimSpace(stored) != "" {
		return strings.TrimSpace(stored), nil
	}
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return "", fmt.Errorf("updates: re-check instance_id: %w", err)
	}

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
		ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
	`, SettingInstanceID, id, db.NowUTC()); err != nil {
		return "", fmt.Errorf("updates: persist instance_id: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return "", fmt.Errorf("updates: commit instance_id: %w", err)
	}
	return id, nil
}

// ReadEnabled returns the persisted update_check_enabled preference.
// explicit is false when no valid preference row is stored in settings.
func ReadEnabled(ctx context.Context, conn *sql.DB) (enabled bool, explicit bool, err error) {
	if conn == nil {
		return true, false, nil
	}
	raw, err := getSetting(ctx, conn, SettingUpdateCheckEnabled)
	if err != nil {
		return false, false, err
	}
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "true":
		return true, true, nil
	case "false":
		return false, true, nil
	default:
		return true, false, nil
	}
}

// ReadCachedStatus returns the cached release metadata stored in settings.
func ReadCachedStatus(ctx context.Context, conn *sql.DB) (CachedStatus, error) {
	if conn == nil {
		return CachedStatus{}, nil
	}
	latest, err := getSetting(ctx, conn, SettingUpdateLatestVersion)
	if err != nil {
		return CachedStatus{}, err
	}
	releaseURL, err := getSetting(ctx, conn, SettingUpdateReleaseURL)
	if err != nil {
		return CachedStatus{}, err
	}
	checkedAt, err := getSetting(ctx, conn, SettingUpdateCheckedAt)
	if err != nil {
		return CachedStatus{}, err
	}
	checkedVersion, err := getSetting(ctx, conn, SettingUpdateCheckedVersion)
	if err != nil {
		return CachedStatus{}, err
	}
	return CachedStatus{
		LatestVersion:  latest,
		ReleaseURL:     releaseURL,
		CheckedAt:      checkedAt,
		CheckedVersion: checkedVersion,
	}, nil
}

func saveCachedStatus(ctx context.Context, conn *sql.DB, status CachedStatus) error {
	tx, err := conn.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("updates: begin cache tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	now := db.NowUTC()
	pairs := []struct {
		key   string
		value string
	}{
		{SettingUpdateLatestVersion, status.LatestVersion},
		{SettingUpdateReleaseURL, status.ReleaseURL},
		{SettingUpdateCheckedAt, status.CheckedAt},
		{SettingUpdateCheckedVersion, status.CheckedVersion},
	}
	for _, kv := range pairs {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
			ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
		`, kv.key, kv.value, now); err != nil {
			return fmt.Errorf("updates: persist %s: %w", kv.key, err)
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("updates: commit cache: %w", err)
	}
	return nil
}

func getSetting(ctx context.Context, conn *sql.DB, key string) (string, error) {
	var val string
	err := conn.QueryRowContext(ctx, `SELECT value FROM settings WHERE key = ?`, key).Scan(&val)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(val), nil
}

func newUUIDv4() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", fmt.Errorf("updates: generate uuid: %w", err)
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%08x-%04x-%04x-%04x-%012x",
		b[0:4],
		b[4:6],
		b[6:8],
		b[8:10],
		b[10:16],
	), nil
}
