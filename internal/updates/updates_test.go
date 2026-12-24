package updates

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"regexp"
	"runtime"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"itemized/internal/db"
)

var uuidV4Pattern = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)

func openTestDB(t *testing.T) context.Context {
	t.Helper()
	return context.Background()
}

func TestEnsureInstanceIDLazyAndPersistent(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	ctx := openTestDB(t)

	// No instance_id exists initially.
	var count int
	if err := conn.QueryRowContext(ctx, `SELECT COUNT(1) FROM settings WHERE key = ?`, SettingInstanceID).Scan(&count); err != nil {
		t.Fatalf("query count: %v", err)
	}
	if count != 0 {
		t.Fatalf("expected 0 instance_id rows initially, got %d", count)
	}

	// Disabled checker must never generate an instance_id.
	disabled := NewChecker(conn, "1.17.0", InstallMethodDocker, true)
	if _, err := disabled.CheckNow(ctx); !errors.Is(err, ErrDisabled) {
		t.Fatalf("expected ErrDisabled, got %v", err)
	}
	if err := conn.QueryRowContext(ctx, `SELECT COUNT(1) FROM settings WHERE key = ?`, SettingInstanceID).Scan(&count); err != nil {
		t.Fatalf("query count after disabled check: %v", err)
	}
	if count != 0 {
		t.Fatalf("disabled checker should not create instance_id, got %d rows", count)
	}

	// First call generates a valid UUIDv4 and persists it.
	id1, err := EnsureInstanceID(ctx, conn)
	if err != nil {
		t.Fatalf("EnsureInstanceID 1: %v", err)
	}
	if !uuidV4Pattern.MatchString(id1) {
		t.Fatalf("generated id %q is not valid UUIDv4", id1)
	}

	// Subsequent calls return the same ID.
	id2, err := EnsureInstanceID(ctx, conn)
	if err != nil {
		t.Fatalf("EnsureInstanceID 2: %v", err)
	}
	if id2 != id1 {
		t.Fatalf("expected persistent id %q, got %q", id1, id2)
	}
}

func TestSemVerComparison(t *testing.T) {
	cases := []struct {
		current string
		latest  string
		want    bool
	}{
		{"1.17.0", "1.18.0", true},
		{"1.17.0", "v1.18.0", true},
		{"1.17.0", "2.0.0", true},
		{"1.17.0", "1.17.1", true},
		{"1.17.0", "1.17.0", false},
		{"1.18.0", "1.17.0", false},
		{"1.18.0-rc.1", "1.18.0", true},
		{"1.18.0-rc.1", "1.18.1", true},
		{"1.18.0-rc.1", "1.17.9", false},
		{"1.17.0", "1.19.0-rc.1", false},
		{"1.17.0", "1.18.0-beta.2", false},
		{"dev", "1.18.0", false},
		{"", "1.18.0", false},
		{"1.17.0", "not-a-version", false},
		{"1.17", "1.18.0", false},
		{"1.17.0", "1.18", false},
	}

	for _, tc := range cases {
		got := IsNewerStable(tc.current, tc.latest)
		if got != tc.want {
			t.Errorf("IsNewerStable(%q, %q) = %v, want %v", tc.current, tc.latest, got, tc.want)
		}
	}
}

func TestDetectInstallMethod(t *testing.T) {
	none := func(string) bool { return false }
	has := func(paths ...string) func(string) bool {
		m := map[string]bool{}
		for _, p := range paths {
			m[p] = true
		}
		return func(p string) bool { return m[p] }
	}

	if got := DetectInstallMethod("home_assistant", "", has("/etc/itemized-container")); got != InstallMethodHAApp {
		t.Fatalf("AUTH_MODE=home_assistant got %q, want %q", got, InstallMethodHAApp)
	}
	if got := DetectInstallMethod("local", "abc_itemized", has("/etc/itemized-container")); got != InstallMethodHAApp {
		t.Fatalf("HA_APP_SLUG got %q, want %q", got, InstallMethodHAApp)
	}
	if got := DetectInstallMethod("local", "", has("/data/options.json", "/etc/itemized-container")); got != InstallMethodHAApp {
		t.Fatalf("/data/options.json got %q, want %q", got, InstallMethodHAApp)
	}
	if got := DetectInstallMethod("local", "", has("/etc/itemized-container")); got != InstallMethodDocker {
		t.Fatalf("/etc/itemized-container got %q, want %q", got, InstallMethodDocker)
	}
	if got := DetectInstallMethod("local", "", has("/.dockerenv")); got != InstallMethodDocker {
		t.Fatalf("/.dockerenv got %q, want %q", got, InstallMethodDocker)
	}
	if got := DetectInstallMethod("local", "", has("/run/.containerenv")); got != InstallMethodDocker {
		t.Fatalf("/run/.containerenv got %q, want %q", got, InstallMethodDocker)
	}
	if got := DetectInstallMethod("local", "", none); got != InstallMethodBinary {
		t.Fatalf("fallback got %q, want %q", got, InstallMethodBinary)
	}
}

func TestCheckerHeadersCacheAndUpgradeClear(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	var captured http.Header
	var hits atomic.Int32
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		captured = r.Header.Clone()
		_ = json.NewEncoder(w).Encode(map[string]string{
			"version":     "1.18.0",
			"tag":         "v1.18.0",
			"release_url": "https://github.com/itemizedapp/itemized/releases/tag/v1.18.0",
		})
	}))
	defer ts.Close()

	fixedNow := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	c := NewChecker(conn, "1.17.0", InstallMethodDocker, false)
	c.Endpoint = ts.URL
	c.Now = func() time.Time { return fixedNow }

	ctx := context.Background()
	status, err := c.CheckNow(ctx)
	if err != nil {
		t.Fatalf("CheckNow: %v", err)
	}
	if status.LatestVersion != "1.18.0" || status.CheckedAt != "2026-12-19T12:00:00Z" || status.CheckedVersion != "1.17.0" {
		t.Fatalf("unexpected status: %+v", status)
	}
	if cached := c.CachedStatus(ctx); cached.CheckedVersion != "1.17.0" {
		t.Fatalf("expected persisted CheckedVersion 1.17.0, got %+v", cached)
	}

	if got := captured.Get("X-Itemized-Instance-Id"); !uuidV4Pattern.MatchString(got) {
		t.Fatalf("X-Itemized-Instance-Id = %q", got)
	}
	if got := captured.Get("X-Itemized-Version"); got != "1.17.0" {
		t.Fatalf("X-Itemized-Version = %q", got)
	}
	if got := captured.Get("X-Itemized-OS"); got != runtime.GOOS {
		t.Fatalf("X-Itemized-OS = %q", got)
	}
	if got := captured.Get("X-Itemized-Arch"); got != runtime.GOARCH {
		t.Fatalf("X-Itemized-Arch = %q", got)
	}
	if got := captured.Get("X-Itemized-Install-Method"); got != InstallMethodDocker {
		t.Fatalf("X-Itemized-Install-Method = %q", got)
	}
	if got := captured.Get("User-Agent"); got != "itemized/1.17.0" {
		t.Fatalf("User-Agent = %q", got)
	}
	// Verify only expected X-Itemized-* headers are sent.
	for k := range captured {
		if strings.HasPrefix(strings.ToLower(k), "x-itemized-") {
			switch k {
			case "X-Itemized-Instance-Id", "X-Itemized-Version", "X-Itemized-Os", "X-Itemized-Arch", "X-Itemized-Install-Method":
			default:
				t.Fatalf("unexpected header %q sent", k)
			}
		}
	}

	// Available update is reported while running 1.17.0.
	avail := c.AvailableUpdate(ctx)
	if avail == nil || avail.LatestVersion != "1.18.0" {
		t.Fatalf("expected available update 1.18.0, got %+v", avail)
	}

	// Fresh cache skips startup check.
	c.checkIfDue(ctx)
	if hits.Load() != 1 {
		t.Fatalf("expected checkIfDue to skip fresh cache, hits=%d", hits.Load())
	}

	// Upgrading immediately clears AvailableUpdate even with cached 1.18.0.
	c.AppVersion = "1.18.0"
	if avail := c.AvailableUpdate(ctx); avail != nil {
		t.Fatalf("expected nil AvailableUpdate after upgrade, got %+v", avail)
	}
}

func TestCheckerSkipsDevPrereleaseAndRespectsOptOut(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	var hits atomic.Int32
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		_ = json.NewEncoder(w).Encode(map[string]string{
			"version":     "1.19.0-rc.1",
			"release_url": "https://github.com/itemizedapp/itemized/releases/tag/v1.19.0-rc.1",
		})
	}))
	defer ts.Close()

	ctx := context.Background()

	// dev build skips request and creates no instance_id.
	devChecker := NewChecker(conn, "dev", InstallMethodBinary, false)
	devChecker.Endpoint = ts.URL
	if _, err := devChecker.CheckNow(ctx); !errors.Is(err, ErrDevVersion) {
		t.Fatalf("expected ErrDevVersion, got %v", err)
	}
	if hits.Load() != 0 {
		t.Fatalf("dev version should not make requests, hits=%d", hits.Load())
	}

	// Prerelease payload is rejected.
	c := NewChecker(conn, "1.17.0", InstallMethodBinary, false)
	c.Endpoint = ts.URL
	if _, err := c.CheckNow(ctx); err == nil {
		t.Fatalf("expected error for prerelease payload")
	}
	if avail := c.AvailableUpdate(ctx); avail != nil {
		t.Fatalf("expected nil AvailableUpdate for prerelease, got %+v", avail)
	}

	// DB opt-out skips next background tick.
	if _, err := conn.ExecContext(ctx, `INSERT INTO settings (key, value, updated_at) VALUES (?, 'false', ?)`, SettingUpdateCheckEnabled, db.NowUTC()); err != nil {
		t.Fatalf("insert opt-out: %v", err)
	}
	before := hits.Load()
	c.checkIfEnabled(ctx)
	if hits.Load() != before {
		t.Fatalf("expected DB opt-out to suppress tick, hits before=%d after=%d", before, hits.Load())
	}
}

func TestCheckerTimeoutAndShutdownCancellation(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	// Server hangs longer than request timeout.
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-time.After(2 * time.Second):
		case <-r.Context().Done():
		}
	}))
	defer ts.Close()

	c := NewChecker(conn, "1.17.0", InstallMethodBinary, false)
	c.Endpoint = ts.URL
	c.RequestTimeout = 100 * time.Millisecond
	c.HTTPClient = &http.Client{Timeout: 100 * time.Millisecond}

	start := time.Now()
	if _, err := c.CheckNow(context.Background()); err == nil {
		t.Fatalf("expected timeout error")
	}
	if elapsed := time.Since(start); elapsed > time.Second {
		t.Fatalf("timeout took too long: %s", elapsed)
	}

	// Context cancellation during initial delay exits cleanly without making a request.
	cancelCtx, cancel := context.WithCancel(context.Background())
	c.InitialDelay = 5 * time.Second
	c.Interval = 5 * time.Second
	c.Start(cancelCtx)
	time.Sleep(20 * time.Millisecond)
	cancel()
}

func TestCheckerVersionAwareStartupAndScheduling(t *testing.T) {
	ctx := context.Background()

	t.Run("fresh install checks after initial delay", func(t *testing.T) {
		conn, err := db.Open(":memory:")
		if err != nil {
			t.Fatalf("open db: %v", err)
		}
		defer conn.Close()

		hitCh := make(chan string, 4)
		ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			hitCh <- r.Header.Get("X-Itemized-Version")
			_ = json.NewEncoder(w).Encode(map[string]string{
				"version":     "1.18.0",
				"release_url": "https://github.com/itemizedapp/itemized/releases/tag/v1.18.0",
			})
		}))
		defer ts.Close()

		c := NewChecker(conn, "1.18.0", InstallMethodDocker, false)
		c.Endpoint = ts.URL
		c.InitialDelay = 15 * time.Millisecond
		c.Interval = 10 * time.Second

		runCtx, cancel := context.WithCancel(ctx)
		defer cancel()
		c.Start(runCtx)

		select {
		case ver := <-hitCh:
			if ver != "1.18.0" {
				t.Fatalf("expected X-Itemized-Version 1.18.0, got %q", ver)
			}
		case <-time.After(time.Second):
			t.Fatalf("timed out waiting for fresh install check")
		}

		// Wait briefly for SQLite cache commit.
		deadline := time.Now().Add(500 * time.Millisecond)
		for time.Now().Before(deadline) {
			if c.CachedStatus(ctx).CheckedVersion == "1.18.0" {
				return
			}
			time.Sleep(5 * time.Millisecond)
		}
		t.Fatalf("expected CheckedVersion 1.18.0 persisted, got %+v", c.CachedStatus(ctx))
	})

	t.Run("upgrade, legacy cache, rollback, normalization, and offline failure", func(t *testing.T) {
		conn, err := db.Open(":memory:")
		if err != nil {
			t.Fatalf("open db: %v", err)
		}
		defer conn.Close()

		var fail atomic.Bool
		var hits atomic.Int32
		var lastVersion atomic.Value
		ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			hits.Add(1)
			lastVersion.Store(r.Header.Get("X-Itemized-Version"))
			if fail.Load() {
				w.WriteHeader(http.StatusInternalServerError)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]string{
				"version":     "1.18.0",
				"release_url": "https://github.com/itemizedapp/itemized/releases/tag/v1.18.0",
			})
		}))
		defer ts.Close()

		base := time.Date(2026, 12, 23, 12, 0, 0, 0, time.UTC)
		now := base
		c := NewChecker(conn, "1.17.0", InstallMethodDocker, false)
		c.Endpoint = ts.URL
		c.Now = func() time.Time { return now }

		// Legacy cache missing update_checked_version (checked 1h ago) triggers immediate check.
		legacy := CachedStatus{
			LatestVersion: "1.18.0",
			ReleaseURL:    "https://github.com/itemizedapp/itemized/releases/tag/v1.18.0",
			CheckedAt:     base.Format(time.RFC3339),
		}
		if err := saveCachedStatus(ctx, conn, legacy); err != nil {
			t.Fatalf("seed legacy cache: %v", err)
		}
		now = base.Add(time.Hour)
		if wait := c.checkIfDue(ctx); wait != DefaultInterval {
			t.Fatalf("expected DefaultInterval after legacy cache check, got %s", wait)
		}
		if hits.Load() != 1 {
			t.Fatalf("expected legacy cache to trigger check, hits=%d", hits.Load())
		}
		if got := c.CachedStatus(ctx).CheckedVersion; got != "1.17.0" {
			t.Fatalf("expected CheckedVersion 1.17.0, got %q", got)
		}

		// Same-version restart with leading 'v' normalization and fresh cache skips and returns remaining TTL.
		now = base.Add(2 * time.Hour)
		c.AppVersion = "v1.17.0"
		wait := c.checkIfDue(ctx)
		if hits.Load() != 1 {
			t.Fatalf("expected same-version fresh cache (v-prefixed) to skip, hits=%d", hits.Load())
		}
		if wait != 23*time.Hour {
			t.Fatalf("expected remaining wait 23h, got %s", wait)
		}

		// Upgrade within the same day triggers check; if it fails, CheckedVersion stays 1.17.0.
		fail.Store(true)
		c.AppVersion = "1.18.0"
		if wait := c.checkIfDue(ctx); wait != DefaultInterval {
			t.Fatalf("expected DefaultInterval on failed upgrade check, got %s", wait)
		}
		if hits.Load() != 2 || lastVersion.Load() != "1.18.0" {
			t.Fatalf("expected upgrade attempt for 1.18.0, hits=%d last=%v", hits.Load(), lastVersion.Load())
		}
		if got := c.CachedStatus(ctx).CheckedVersion; got != "1.17.0" {
			t.Fatalf("expected failed upgrade to leave CheckedVersion 1.17.0, got %q", got)
		}

		// Retry after recovery succeeds and persists 1.18.0.
		fail.Store(false)
		c.checkIfDue(ctx)
		if hits.Load() != 3 {
			t.Fatalf("expected retry check, hits=%d", hits.Load())
		}
		if got := c.CachedStatus(ctx).CheckedVersion; got != "1.18.0" {
			t.Fatalf("expected CheckedVersion 1.18.0 after recovery, got %q", got)
		}

		// Rollback within the same day also checks in and updates CheckedVersion.
		now = base.Add(3 * time.Hour)
		c.AppVersion = "1.17.0"
		c.checkIfDue(ctx)
		if hits.Load() != 4 || lastVersion.Load() != "1.17.0" {
			t.Fatalf("expected rollback check for 1.17.0, hits=%d last=%v", hits.Load(), lastVersion.Load())
		}
		if got := c.CachedStatus(ctx).CheckedVersion; got != "1.17.0" {
			t.Fatalf("expected CheckedVersion 1.17.0 after rollback, got %q", got)
		}
	})

	t.Run("same-version restart aligns next check to remaining interval", func(t *testing.T) {
		conn, err := db.Open(":memory:")
		if err != nil {
			t.Fatalf("open db: %v", err)
		}
		defer conn.Close()

		hitTimes := make(chan time.Time, 4)
		ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			hitTimes <- time.Now()
			_ = json.NewEncoder(w).Encode(map[string]string{
				"version":     "1.18.0",
				"release_url": "https://github.com/itemizedapp/itemized/releases/tag/v1.18.0",
			})
		}))
		defer ts.Close()

		checkedAt := time.Date(2026, 12, 23, 12, 0, 0, 0, time.UTC)
		if err := saveCachedStatus(ctx, conn, CachedStatus{
			LatestVersion:  "1.18.0",
			ReleaseURL:     "https://github.com/itemizedapp/itemized/releases/tag/v1.18.0",
			CheckedAt:      checkedAt.Format(time.RFC3339),
			CheckedVersion: "1.18.0",
		}); err != nil {
			t.Fatalf("seed cache: %v", err)
		}

		// Simulate age = 400ms with Interval = 500ms => remaining = 100ms.
		c := NewChecker(conn, "1.18.0", InstallMethodDocker, false)
		c.Endpoint = ts.URL
		c.InitialDelay = 10 * time.Millisecond
		c.Interval = 500 * time.Millisecond
		c.Now = func() time.Time { return checkedAt.Add(400 * time.Millisecond) }

		start := time.Now()
		runCtx, cancel := context.WithCancel(ctx)
		defer cancel()
		c.Start(runCtx)

		select {
		case hitAt := <-hitTimes:
			elapsed := hitAt.Sub(start)
			if elapsed < 70*time.Millisecond {
				t.Fatalf("expected startup check to be skipped and wait remaining interval, hit after %s", elapsed)
			}
			if elapsed > 350*time.Millisecond {
				t.Fatalf("expected check near remaining 100ms instead of full 500ms interval, hit after %s", elapsed)
			}
		case <-time.After(time.Second):
			t.Fatalf("timed out waiting for aligned check")
		}
	})

	t.Run("shutdown cancels during remaining freshness wait", func(t *testing.T) {
		conn, err := db.Open(":memory:")
		if err != nil {
			t.Fatalf("open db: %v", err)
		}
		defer conn.Close()

		var hits atomic.Int32
		ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			hits.Add(1)
			_ = json.NewEncoder(w).Encode(map[string]string{
				"version":     "1.18.0",
				"release_url": "https://github.com/itemizedapp/itemized/releases/tag/v1.18.0",
			})
		}))
		defer ts.Close()

		checkedAt := time.Date(2026, 12, 23, 12, 0, 0, 0, time.UTC)
		if err := saveCachedStatus(ctx, conn, CachedStatus{
			LatestVersion:  "1.18.0",
			ReleaseURL:     "https://github.com/itemizedapp/itemized/releases/tag/v1.18.0",
			CheckedAt:      checkedAt.Format(time.RFC3339),
			CheckedVersion: "1.18.0",
		}); err != nil {
			t.Fatalf("seed cache: %v", err)
		}

		c := NewChecker(conn, "1.18.0", InstallMethodDocker, false)
		c.Endpoint = ts.URL
		c.InitialDelay = 5 * time.Millisecond
		c.Interval = 5 * time.Second
		c.Now = func() time.Time { return checkedAt.Add(time.Second) }

		runCtx, cancel := context.WithCancel(ctx)
		c.Start(runCtx)
		time.Sleep(30 * time.Millisecond)
		cancel()
		time.Sleep(30 * time.Millisecond)

		if hits.Load() != 0 {
			t.Fatalf("expected 0 hits after canceling during remaining freshness wait, got %d", hits.Load())
		}
	})
}
