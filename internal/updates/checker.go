package updates

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"runtime"
	"strings"
	"time"
)

const (
	DefaultEndpoint       = "https://updates.itemizedapp.com/latest.json"
	DefaultInitialDelay   = 60 * time.Second
	DefaultInterval       = 24 * time.Hour
	DefaultRequestTimeout = 3 * time.Second
	maxResponseBytes      = 64 << 10 // 64 KiB
)

var (
	// ErrDisabled is returned by CheckNow when update checks are disabled.
	ErrDisabled = errors.New("update checks are disabled")
	// ErrDevVersion is returned by CheckNow when running an empty or dev version.
	ErrDevVersion = errors.New("update checks are skipped for development builds")
)

// UpdateAvailable describes a newer stable release surfaced to admins.
type UpdateAvailable struct {
	LatestVersion string `json:"latest_version"`
	ReleaseURL    string `json:"release_url"`
}

// Checker manages periodic, privacy-respecting update checks against the
// configured release metadata endpoint.
type Checker struct {
	DB             *sql.DB
	AppVersion     string
	InstallMethod  string
	Endpoint       string
	EnvDisabled    bool
	HTTPClient     *http.Client
	InitialDelay   time.Duration
	Interval       time.Duration
	RequestTimeout time.Duration
	Now            func() time.Time
}

// NewChecker constructs a Checker with standard production defaults.
func NewChecker(conn *sql.DB, appVersion, installMethod string, envDisabled bool) *Checker {
	return &Checker{
		DB:             conn,
		AppVersion:     strings.TrimSpace(appVersion),
		InstallMethod:  installMethod,
		Endpoint:       DefaultEndpoint,
		EnvDisabled:    envDisabled,
		HTTPClient:     &http.Client{Timeout: DefaultRequestTimeout},
		InitialDelay:   DefaultInitialDelay,
		Interval:       DefaultInterval,
		RequestTimeout: DefaultRequestTimeout,
		Now:            time.Now,
	}
}

func (c *Checker) now() time.Time {
	if c.Now != nil {
		return c.Now().UTC()
	}
	return time.Now().UTC()
}

func (c *Checker) endpoint() string {
	if ep := strings.TrimSpace(c.Endpoint); ep != "" {
		return ep
	}
	return DefaultEndpoint
}

func (c *Checker) interval() time.Duration {
	if c.Interval > 0 {
		return c.Interval
	}
	return DefaultInterval
}

func (c *Checker) requestTimeout() time.Duration {
	if c.RequestTimeout > 0 {
		return c.RequestTimeout
	}
	return DefaultRequestTimeout
}

func (c *Checker) httpClient() *http.Client {
	if c.HTTPClient != nil {
		return c.HTTPClient
	}
	return &http.Client{Timeout: c.requestTimeout()}
}

func normalizeVersion(raw string) string {
	s := strings.TrimSpace(raw)
	if strings.HasPrefix(s, "v") || strings.HasPrefix(s, "V") {
		s = s[1:]
	}
	return s
}

func (c *Checker) isDevVersion() bool {
	v := strings.TrimSpace(c.AppVersion)
	return v == "" || strings.EqualFold(v, "dev")
}

// Resolution returns the effective enabled state and source ("env", "db", or "default").
func (c *Checker) Resolution(ctx context.Context) (bool, string) {
	if c.EnvDisabled {
		return false, "env"
	}
	enabled, explicit, err := ReadEnabled(ctx, c.DB)
	if err != nil {
		return false, "db"
	}
	if explicit {
		return enabled, "db"
	}
	return true, "default"
}

// CachedStatus returns the persisted update check cache from SQLite.
func (c *Checker) CachedStatus(ctx context.Context) CachedStatus {
	status, err := ReadCachedStatus(ctx, c.DB)
	if err != nil {
		return CachedStatus{}
	}
	return status
}

// AvailableUpdate returns the newer stable release info if update checks are
// enabled and the cached latest version is strictly newer than AppVersion.
func (c *Checker) AvailableUpdate(ctx context.Context) *UpdateAvailable {
	enabled, _ := c.Resolution(ctx)
	if !enabled {
		return nil
	}
	cached := c.CachedStatus(ctx)
	if !IsNewerStable(c.AppVersion, cached.LatestVersion) {
		return nil
	}
	return &UpdateAvailable{
		LatestVersion: strings.TrimPrefix(strings.TrimSpace(cached.LatestVersion), "v"),
		ReleaseURL:    cached.ReleaseURL,
	}
}

// Start runs the background update checker until ctx is canceled.
// All failures are ignored silently so air-gapped instances never hang or spam logs.
func (c *Checker) Start(ctx context.Context) {
	delay := c.InitialDelay
	if delay < 0 {
		delay = 0
	}
	interval := c.interval()

	go func() {
		timer := time.NewTimer(delay)
		defer timer.Stop()

		select {
		case <-ctx.Done():
			return
		case <-timer.C:
			nextWait := c.checkIfDue(ctx)
			if nextWait > 0 && nextWait < interval {
				waitTimer := time.NewTimer(nextWait)
				select {
				case <-ctx.Done():
					waitTimer.Stop()
					return
				case <-waitTimer.C:
					c.checkIfEnabled(ctx)
				}
			}
		}

		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				c.checkIfEnabled(ctx)
			}
		}
	}()
}

func (c *Checker) checkIfDue(ctx context.Context) time.Duration {
	interval := c.interval()
	if ctx.Err() != nil {
		return interval
	}
	enabled, _ := c.Resolution(ctx)
	if !enabled || c.isDevVersion() {
		return interval
	}
	cached := c.CachedStatus(ctx)
	currentVer := normalizeVersion(c.AppVersion)
	checkedVer := normalizeVersion(cached.CheckedVersion)
	if cached.LatestVersion != "" && cached.CheckedAt != "" && checkedVer != "" && strings.EqualFold(checkedVer, currentVer) {
		if checkedAt, err := time.Parse(time.RFC3339, cached.CheckedAt); err == nil {
			age := c.now().Sub(checkedAt.UTC())
			if age >= 0 && age < interval {
				return interval - age
			}
		}
	}
	_, _ = c.CheckNow(ctx)
	return interval
}

func (c *Checker) checkIfEnabled(ctx context.Context) {
	if ctx.Err() != nil {
		return
	}
	enabled, _ := c.Resolution(ctx)
	if !enabled || c.isDevVersion() {
		return
	}
	_, _ = c.CheckNow(ctx)
}

// CheckNow bypasses the 24-hour freshness cache and performs an immediate check
// when update checks are enabled and AppVersion is not empty or "dev".
func (c *Checker) CheckNow(ctx context.Context) (CachedStatus, error) {
	enabled, _ := c.Resolution(ctx)
	if !enabled {
		return CachedStatus{}, ErrDisabled
	}
	if c.isDevVersion() {
		return CachedStatus{}, ErrDevVersion
	}

	instanceID, err := EnsureInstanceID(ctx, c.DB)
	if err != nil {
		return CachedStatus{}, err
	}

	reqCtx, cancel := context.WithTimeout(ctx, c.requestTimeout())
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, c.endpoint(), nil)
	if err != nil {
		return CachedStatus{}, fmt.Errorf("updates: build request: %w", err)
	}
	req.Header.Set("X-Itemized-Instance-Id", instanceID)
	req.Header.Set("X-Itemized-Version", strings.TrimSpace(c.AppVersion))
	req.Header.Set("X-Itemized-OS", runtime.GOOS)
	req.Header.Set("X-Itemized-Arch", runtime.GOARCH)
	installMethod := strings.TrimSpace(c.InstallMethod)
	if installMethod == "" {
		installMethod = InstallMethodBinary
	}
	req.Header.Set("X-Itemized-Install-Method", installMethod)
	req.Header.Set("User-Agent", "itemized/"+strings.TrimSpace(c.AppVersion))

	resp, err := c.httpClient().Do(req)
	if err != nil {
		return CachedStatus{}, fmt.Errorf("updates: request failed: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return CachedStatus{}, fmt.Errorf("updates: unexpected status %d", resp.StatusCode)
	}

	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes))
	if err != nil {
		return CachedStatus{}, fmt.Errorf("updates: read body: %w", err)
	}

	var payload struct {
		Version    string `json:"version"`
		ReleaseURL string `json:"release_url"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return CachedStatus{}, fmt.Errorf("updates: decode json: %w", err)
	}

	version := strings.TrimPrefix(strings.TrimSpace(payload.Version), "v")
	if !IsStableVersion(version) {
		return CachedStatus{}, fmt.Errorf("updates: ignoring non-stable version %q", payload.Version)
	}
	releaseURL := strings.TrimSpace(payload.ReleaseURL)
	if releaseURL != "" {
		u, err := url.Parse(releaseURL)
		if err != nil || !strings.EqualFold(u.Scheme, "https") || u.Host == "" {
			return CachedStatus{}, fmt.Errorf("updates: invalid release_url %q", payload.ReleaseURL)
		}
	}

	status := CachedStatus{
		LatestVersion:  version,
		ReleaseURL:     releaseURL,
		CheckedAt:      c.now().Format(time.RFC3339),
		CheckedVersion: normalizeVersion(c.AppVersion),
	}
	if err := saveCachedStatus(ctx, c.DB, status); err != nil {
		return CachedStatus{}, err
	}
	return status, nil
}
