package app

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"net/netip"
	"os"
	"strings"
	"time"

	"itemized/internal/api"
	"itemized/internal/db"
	"itemized/internal/llm"
	"itemized/internal/media"
	"itemized/internal/notify"
	"itemized/web"
)

// MediaStore stores raw uploaded media blobs (custom field images) outside
// SQLite. It matches media.BlobStore.
type MediaStore = media.BlobStore

// LLMConfig is an operator-supplied, read-only LLM configuration. When set on
// Config it is resolved exclusively from memory and never persisted to SQLite.
type LLMConfig struct {
	Provider     string
	Model        string
	ReceiptModel string
	APIKey       string
	BaseURL      string
}

// DigestSchedule represents a distinct HH:MM send time and the union of active
// weekdays (sorted unique 0..6, Sunday=0..Saturday=6) scheduled at that time.
type DigestSchedule struct {
	Time string
	Days []int
}

// NotificationScheduleSnapshot summarizes the household's active digest
// schedule for an external scheduler.
type NotificationScheduleSnapshot struct {
	Timezone        string
	ActiveUserCount int
	EarliestDigest  string // earliest enabled HH:MM or ""
	DigestTimes     []string
	DigestSchedules []DigestSchedule
}

func convertScheduleSnapshot(snap notify.NotificationScheduleSnapshot) NotificationScheduleSnapshot {
	times := make([]string, len(snap.DigestTimes))
	copy(times, snap.DigestTimes)
	schedules := make([]DigestSchedule, len(snap.DigestSchedules))
	for i, s := range snap.DigestSchedules {
		days := make([]int, len(s.Days))
		copy(days, s.Days)
		schedules[i] = DigestSchedule{Time: s.Time, Days: days}
	}
	return NotificationScheduleSnapshot{
		Timezone:        snap.Timezone,
		ActiveUserCount: snap.ActiveUserCount,
		EarliestDigest:  snap.EarliestDigest,
		DigestTimes:     times,
		DigestSchedules: schedules,
	}
}

// Config configures an embedded Itemized instance.
type Config struct {
	// DB is the open SQLite database the instance owns. Required.
	DB *sql.DB
	// StaticFS optionally supplies the built SPA assets. When nil the assets
	// embedded in itemized/web are used.
	StaticFS fs.FS

	// BaseURL, when non-empty, locks the effective base URL and reports
	// base_url_source "managed".
	BaseURL string
	// DisableEnvFallback ignores process environment variables for embedded
	// isolation.
	DisableEnvFallback bool
	// TrustProxy controls whether X-Forwarded-* headers influence request
	// derived URLs and single-hop client IP extraction.
	TrustProxy bool
	// TrustedProxies optionally supplies explicit reverse-proxy IP/CIDR
	// prefixes used to verify peers and peel X-Forwarded-For hops for rate
	// limiting.
	TrustedProxies []netip.Prefix
	// Timezone is the instance default household timezone, used when no
	// settings.timezone override is persisted.
	Timezone *time.Location

	// LLMOverride supplies an operator-managed, read-only LLM configuration.
	LLMOverride *LLMConfig
	// DisableNetworkPrinters restricts printing to browser_pdf.
	DisableNetworkPrinters bool

	// MediaStore optionally supplies a custom blob store for custom field
	// images. When nil, MediaPath (or MEDIA_PATH unless DisableEnvFallback is
	// set) configures a local disk store.
	MediaStore MediaStore
	// MediaPath is the local filesystem directory for custom field images.
	MediaPath string
	// MediaMaxFileSize is the max custom field image upload size in bytes.
	// Values <= 0 fall back to MEDIA_MAX_FILE_SIZE or media.DefaultMaxFileSize.
	MediaMaxFileSize int64

	// HTTPClient is used for OIDC, Web Push, and UPC requests.
	HTTPClient *http.Client
	// LLMHTTPClient optionally overrides the HTTP client used for LLM calls.
	LLMHTTPClient *http.Client

	// OnNotificationPrefsChanged is invoked when notification preferences or
	// the household timezone change.
	OnNotificationPrefsChanged func(ctx context.Context, snap NotificationScheduleSnapshot)
}

// Instance is a single isolated Itemized application instance.
type Instance struct {
	server     *api.Server
	store      *notify.Store
	dispatcher *notify.Dispatcher
	scheduler  *notify.Scheduler
	handler    http.Handler
}

// OpenDB opens (or creates) the SQLite database at path, applying Itemized's
// WAL and foreign-key pragmas plus all pending migrations.
func OpenDB(path string) (*sql.DB, error) {
	return db.Open(path)
}

// CheckpointAndClose runs PRAGMA wal_checkpoint(TRUNCATE) and always closes
// conn, joining any checkpoint and close errors.
func CheckpointAndClose(conn *sql.DB) error {
	if conn == nil {
		return nil
	}
	var checkpointErr error
	if _, err := conn.Exec(`PRAGMA wal_checkpoint(TRUNCATE)`); err != nil {
		checkpointErr = fmt.Errorf("wal checkpoint: %w", err)
	}
	closeErr := conn.Close()
	if closeErr != nil {
		closeErr = fmt.Errorf("close database: %w", closeErr)
	}
	return errors.Join(checkpointErr, closeErr)
}

// New constructs an isolated instance. The HTTP handler is built once and
// cached so callers can serve it directly from any number of requests.
func New(cfg Config) (*Instance, error) {
	if cfg.DB == nil {
		return nil, errors.New("app: Config.DB is required")
	}

	staticFS := cfg.StaticFS
	if staticFS == nil {
		dist, err := web.DistFS()
		if err != nil {
			return nil, fmt.Errorf("app: load embedded web assets: %w", err)
		}
		staticFS = dist
	}

	srv := api.NewServer(cfg.DB, staticFS)
	srv.BaseURLOverride = cfg.BaseURL
	srv.DisableEnvFallback = cfg.DisableEnvFallback
	srv.TrustProxy = cfg.TrustProxy
	srv.TrustedProxies = cfg.TrustedProxies
	srv.DisableNetworkPrinters = cfg.DisableNetworkPrinters

	if cfg.MediaStore != nil {
		srv.MediaStore = cfg.MediaStore
	} else {
		mediaPath := strings.TrimSpace(cfg.MediaPath)
		if mediaPath == "" && !cfg.DisableEnvFallback {
			mediaPath = strings.TrimSpace(os.Getenv("MEDIA_PATH"))
		}
		if mediaPath != "" {
			store, err := media.NewDiskStore(mediaPath)
			if err != nil {
				return nil, fmt.Errorf("app: media store: %w", err)
			}
			srv.MediaStore = store
		}
	}
	if cfg.MediaMaxFileSize > 0 {
		srv.MediaMaxFileSize = cfg.MediaMaxFileSize
	} else if raw := strings.TrimSpace(os.Getenv("MEDIA_MAX_FILE_SIZE")); raw != "" && !cfg.DisableEnvFallback {
		parsed, err := media.ParseByteSize(raw)
		if err != nil {
			return nil, fmt.Errorf("app: invalid MEDIA_MAX_FILE_SIZE %q: %w", raw, err)
		}
		srv.MediaMaxFileSize = parsed
	} else {
		srv.MediaMaxFileSize = media.DefaultMaxFileSize
	}

	if cfg.LLMOverride != nil {
		srv.LLMOverride = &llm.Config{
			Provider:     cfg.LLMOverride.Provider,
			Model:        cfg.LLMOverride.Model,
			ReceiptModel: cfg.LLMOverride.ReceiptModel,
			APIKey:       cfg.LLMOverride.APIKey,
			BaseURL:      cfg.LLMOverride.BaseURL,
		}
	}
	if v := web.AppVersion(); v != "" {
		srv.AppVersion = v
	}

	store := notify.NewStore(cfg.DB)
	store.BaseURLOverride = cfg.BaseURL
	store.DisableEnvFallback = cfg.DisableEnvFallback
	store.DefaultTimezone = cfg.Timezone

	webPush := notify.NewWebPushChannel(store)
	if cfg.HTTPClient != nil {
		webPush.HTTPClient = cfg.HTTPClient
	}
	dispatcher := notify.NewDispatcher(store, webPush)

	srv.NotifyStore = store
	srv.NotifyDispatcher = dispatcher

	if cfg.HTTPClient != nil {
		srv.OIDC.HTTPClient = cfg.HTTPClient
		srv.UPC.HTTPClient = cfg.HTTPClient
	}
	llmClient := cfg.LLMHTTPClient
	if llmClient == nil {
		llmClient = cfg.HTTPClient
	}
	if llmClient != nil {
		srv.LLM.HTTPClient = llmClient
	}
	if cfg.OnNotificationPrefsChanged != nil {
		hook := cfg.OnNotificationPrefsChanged
		srv.OnNotificationPrefsChanged = func(ctx context.Context, snap notify.NotificationScheduleSnapshot) {
			hook(ctx, convertScheduleSnapshot(snap))
		}
	}

	return &Instance{
		server:     srv,
		store:      store,
		dispatcher: dispatcher,
		scheduler:  notify.NewScheduler(store, dispatcher),
		handler:    srv.Handler(),
	}, nil
}

// Handler returns the complete Itemized HTTP handler (API plus embedded SPA).
func (i *Instance) Handler() http.Handler {
	return i.handler
}

// RunNotifications evaluates all active digests at the supplied instant,
// interpreting digest windows in the resolved household timezone.
func (i *Instance) RunNotifications(ctx context.Context, now time.Time) {
	i.scheduler.RunOnceAt(ctx, now)
}

// NotificationSchedule returns the resolved timezone and active digest schedule.
func (i *Instance) NotificationSchedule(ctx context.Context) (NotificationScheduleSnapshot, error) {
	snap, err := i.store.NotificationSchedule(ctx)
	if err != nil {
		return NotificationScheduleSnapshot{}, err
	}
	return convertScheduleSnapshot(snap), nil
}

// UserCount returns the number of local accounts in the instance database.
func (i *Instance) UserCount(ctx context.Context) (int, error) {
	return i.server.Auth.LocalUserCount(ctx)
}
