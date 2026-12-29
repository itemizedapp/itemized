package notify_test

import (
	"context"
	"database/sql"
	"encoding/base64"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"itemized/internal/db"
	"itemized/internal/notify"
)

func openTestDB(t *testing.T) (*sql.DB, int64, int64) {
	t.Helper()
	conn, err := db.Open(filepath.Join(t.TempDir(), "notify.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	now := db.NowUTC()
	res1, err := conn.Exec(`INSERT INTO users (email, password_hash, role, created_at, updated_at) VALUES ('a@example.com', 'hash', 'admin', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert user 1: %v", err)
	}
	u1, _ := res1.LastInsertId()

	res2, err := conn.Exec(`INSERT INTO users (email, password_hash, role, created_at, updated_at) VALUES ('b@example.com', 'hash', 'member', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert user 2: %v", err)
	}
	u2, _ := res2.LastInsertId()

	return conn, u1, u2
}

func TestVAPIDKeysIdempotent(t *testing.T) {
	conn, _, _ := openTestDB(t)
	store := notify.NewStore(conn)
	ctx := context.Background()

	k1, err := store.EnsureVAPIDKeys(ctx)
	if err != nil {
		t.Fatalf("EnsureVAPIDKeys 1: %v", err)
	}
	if k1.PublicKey == "" || k1.PrivateKey == "" {
		t.Fatalf("expected non-empty VAPID keys")
	}

	k2, err := store.EnsureVAPIDKeys(ctx)
	if err != nil {
		t.Fatalf("EnsureVAPIDKeys 2: %v", err)
	}
	if k1.PublicKey != k2.PublicKey || k1.PrivateKey != k2.PrivateKey {
		t.Fatalf("expected identical persisted VAPID keys across calls")
	}
}

func TestResolveLocationPrecedence(t *testing.T) {
	conn, _, _ := openTestDB(t)
	ctx := context.Background()
	ny, err := time.LoadLocation("America/New_York")
	if err != nil {
		t.Fatalf("load location: %v", err)
	}

	store := notify.NewStore(conn)
	store.DefaultTimezone = ny
	if _, name := store.ResolveLocation(ctx); name != "America/New_York" {
		t.Fatalf("default timezone = %q, want America/New_York", name)
	}

	if _, err := conn.ExecContext(ctx, `INSERT INTO settings (key, value, updated_at) VALUES ('timezone', ?, ?)`, "Asia/Tokyo", db.NowUTC()); err != nil {
		t.Fatalf("persist timezone: %v", err)
	}
	if _, name := store.ResolveLocation(ctx); name != "Asia/Tokyo" {
		t.Fatalf("persisted timezone = %q, want Asia/Tokyo", name)
	}
}

func boolPtr(b bool) *bool        { return &b }
func intsPtr(s ...int) *[]int     { out := append([]int{}, s...); return &out }
func emptyIntsPtr() *[]int        { out := []int{}; return &out }

func TestSchedulerRunOnceAtHonorsHouseholdTimezone(t *testing.T) {
	conn, u1, _ := openTestDB(t)
	seedDigestInventory(t, conn, true, false)
	store := notify.NewStore(conn)
	ctx := context.Background()

	if _, err := store.UpdatePreferences(ctx, u1, notify.PreferencesUpdate{
		ExpirationDigestTime: strPtr("08:30"),
		ExpirationEnabled:    boolPtr(true),
		ShoppingListEnabled:  boolPtr(false),
	}); err != nil {
		t.Fatalf("update prefs: %v", err)
	}
	if _, err := store.UpsertWebPushTarget(ctx, u1, "Phone", notify.WebPushConfig{
		Endpoint: "https://push.example.com/u1",
		P256DH:   "key",
		Auth:     "auth",
	}); err != nil {
		t.Fatalf("upsert target: %v", err)
	}
	if _, err := conn.ExecContext(ctx, `INSERT INTO settings (key, value, updated_at) VALUES ('timezone', 'America/New_York', ?)`, db.NowUTC()); err != nil {
		t.Fatalf("persist timezone: %v", err)
	}

	mock := &mockChannel{}
	sched := notify.NewScheduler(store, notify.NewDispatcher(store, mock))

	// 08:30 UTC is 03:30 in New York (EST) in December: not due.
	sched.RunOnceAt(ctx, time.Date(2026, 12, 1, 8, 30, 0, 0, time.UTC))
	if msgs := mock.messages(); len(msgs) != 0 {
		t.Fatalf("digest fired at 03:30 local: %+v", msgs)
	}

	// 13:30 UTC is 08:30 in New York: due.
	sched.RunOnceAt(ctx, time.Date(2026, 12, 1, 13, 30, 0, 0, time.UTC))
	if msgs := mock.messages(); len(msgs) != 1 {
		t.Fatalf("expected one expiration digest at 08:30 local, got %d", len(msgs))
	}
}

func TestNotificationScheduleSnapshot(t *testing.T) {
	conn, u1, u2 := openTestDB(t)
	store := notify.NewStore(conn)
	ctx := context.Background()
	if _, err := store.UpdatePreferences(ctx, u1, notify.PreferencesUpdate{
		ExpirationEnabled:      boolPtr(true),
		ExpirationDigestTime:   strPtr("08:30"),
		ExpirationDays:         intsPtr(1, 3, 5),
		ShoppingListEnabled:    boolPtr(true),
		ShoppingListDigestTime: strPtr("17:00"),
		ShoppingListDays:       intsPtr(5, 6),
	}); err != nil {
		t.Fatalf("prefs u1: %v", err)
	}
	if _, err := store.UpdatePreferences(ctx, u2, notify.PreferencesUpdate{
		ExpirationEnabled:      boolPtr(false),
		ShoppingListEnabled:    boolPtr(true),
		ShoppingListDigestTime: strPtr("17:00"),
		ShoppingListDays:       intsPtr(0, 6),
	}); err != nil {
		t.Fatalf("prefs u2: %v", err)
	}
	if _, err := conn.ExecContext(ctx, `INSERT INTO settings (key, value, updated_at) VALUES ('timezone', 'Europe/Paris', ?)`, db.NowUTC()); err != nil {
		t.Fatalf("persist timezone: %v", err)
	}
	snap, err := store.NotificationSchedule(ctx)
	if err != nil {
		t.Fatalf("NotificationSchedule: %v", err)
	}
	if snap.Timezone != "Europe/Paris" || snap.ActiveUserCount != 2 || snap.EarliestDigest != "08:30" {
		t.Fatalf("unexpected snapshot: %+v", snap)
	}
	wantTimes := []string{"08:30", "17:00"}
	if !reflect.DeepEqual(snap.DigestTimes, wantTimes) {
		t.Fatalf("digest times = %v, want %v", snap.DigestTimes, wantTimes)
	}
	wantSchedules := []notify.DigestSchedule{
		{Time: "08:30", Days: []int{1, 3, 5}},
		{Time: "17:00", Days: []int{0, 5, 6}},
	}
	if !reflect.DeepEqual(snap.DigestSchedules, wantSchedules) {
		t.Fatalf("digest schedules = %+v, want %+v", snap.DigestSchedules, wantSchedules)
	}
}

func TestLocalTimezoneNameIsUsable(t *testing.T) {
	name := notify.LocalTimezoneName()
	if name == "" {
		t.Fatalf("LocalTimezoneName returned empty string")
	}
	if name != "Local" {
		if _, err := time.LoadLocation(name); err != nil {
			t.Fatalf("LocalTimezoneName = %q is not a loadable location: %v", name, err)
		}
	}
}

func TestValidateTimezone(t *testing.T) {
	if err := notify.ValidateTimezone(""); err != nil {
		t.Fatalf("empty timezone should be allowed: %v", err)
	}
	if err := notify.ValidateTimezone("America/New_York"); err != nil {
		t.Fatalf("valid timezone rejected: %v", err)
	}
	for _, invalid := range []string{"Local", "local", "Mars/Olympus"} {
		if err := notify.ValidateTimezone(invalid); err == nil {
			t.Fatalf("ValidateTimezone(%q) = nil, want error", invalid)
		}
	}
}

func TestGetBaseURLIsolationForEmbeddedStores(t *testing.T) {
	conn, _, _ := openTestDB(t)
	ctx := context.Background()

	t.Setenv("BASE_URL", "https://env.example.com/")

	isolated := notify.NewStore(conn)
	isolated.BaseURLOverride = "https://managed.example.com/"
	isolated.DisableEnvFallback = true
	if got := isolated.GetBaseURL(ctx); got != "https://managed.example.com" {
		t.Fatalf("isolated GetBaseURL = %q, want managed override", got)
	}

	envStore := notify.NewStore(conn)
	if got := envStore.GetBaseURL(ctx); got != "https://env.example.com" {
		t.Fatalf("envStore GetBaseURL = %q, want env fallback", got)
	}

	// Persisted settings.base_url is used when env fallback is disabled and no
	// override is supplied.
	fallback := notify.NewStore(conn)
	fallback.DisableEnvFallback = true
	if _, err := conn.ExecContext(ctx, `INSERT INTO settings (key, value, updated_at) VALUES ('base_url', ?, ?)`, "https://persisted.example.com/", db.NowUTC()); err != nil {
		t.Fatalf("persist base_url: %v", err)
	}
	if got := fallback.GetBaseURL(ctx); got != "https://persisted.example.com" {
		t.Fatalf("fallback GetBaseURL = %q, want persisted value", got)
	}
}

func TestGetBaseURLPrefersEnvForVAPIDSubscriber(t *testing.T) {
	conn, u1, _ := openTestDB(t)
	store := notify.NewStore(conn)
	store.AllowInsecureEndpointsForTest = true
	ctx := context.Background()

	t.Setenv("BASE_URL", "https://pantry.example.com/")
	if got := store.GetBaseURL(ctx); got != "https://pantry.example.com" {
		t.Fatalf("GetBaseURL = %q, want trimmed BASE_URL env value", got)
	}

	var authHeader string
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		authHeader = r.Header.Get("Authorization")
		w.WriteHeader(http.StatusCreated)
	}))
	t.Cleanup(ts.Close)

	validP256DH := "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U"
	validAuth := "BTBZMqHH6r4Tts7J_aSIgg"
	_, err := store.UpsertWebPushTarget(ctx, u1, "Device", notify.WebPushConfig{
		Endpoint: ts.URL + "/push",
		P256DH:   validP256DH,
		Auth:     validAuth,
	})
	if err != nil {
		t.Fatalf("upsert target: %v", err)
	}
	targets, err := store.ListTargets(ctx, u1)
	if err != nil || len(targets) != 1 {
		t.Fatalf("list targets: %v (%d)", err, len(targets))
	}

	ch := notify.NewWebPushChannel(store)
	ch.HTTPClient = ts.Client()
	ch.AllowInsecureEndpointsForTest = true
	if err := ch.Send(ctx, targets[0], notify.Message{
		Topic: notify.TopicTest, Title: "Test", Body: "Hello", URL: "/",
	}); err != nil {
		t.Fatalf("Send: %v", err)
	}

	// Authorization is "vapid t=<jwt>,k=<key>"; inspect the JWT subject claim.
	parts := strings.Split(authHeader, ",")
	if len(parts) == 0 || !strings.HasPrefix(parts[0], "vapid t=") {
		t.Fatalf("unexpected Authorization header %q", authHeader)
	}
	jwt := strings.TrimPrefix(parts[0], "vapid t=")
	segments := strings.Split(jwt, ".")
	if len(segments) < 2 {
		t.Fatalf("unexpected JWT %q", jwt)
	}
	payload, err := base64.RawURLEncoding.DecodeString(segments[1])
	if err != nil {
		t.Fatalf("decode JWT payload: %v", err)
	}
	if !strings.Contains(string(payload), "noreply@pantry.example.com") {
		t.Fatalf("VAPID subject does not use BASE_URL host: %s", payload)
	}
}

func TestPreferencesDefaultsUpdateAndValidation(t *testing.T) {
	conn, u1, u2 := openTestDB(t)
	store := notify.NewStore(conn)
	ctx := context.Background()

	p1, err := store.GetPreferences(ctx, u1)
	if err != nil {
		t.Fatalf("GetPreferences default: %v", err)
	}
	if p1.ExpirationDigestTime != notify.DefaultDigestTime ||
		p1.ShoppingListDigestTime != notify.DefaultDigestTime ||
		!reflect.DeepEqual(p1.ExpirationDays, notify.AllDigestDays()) ||
		!reflect.DeepEqual(p1.ShoppingListDays, notify.AllDigestDays()) ||
		p1.ExpirationEnabled || p1.ShoppingListEnabled {
		t.Fatalf("unexpected defaults: %+v", p1)
	}

	if _, err := store.UpdatePreferences(ctx, u1, notify.PreferencesUpdate{
		ExpirationDigestTime: strPtr("25:99"),
	}); !errors.Is(err, notify.ErrInvalidDigestTime) {
		t.Fatalf("expected ErrInvalidDigestTime for expiration, got %v", err)
	}
	if _, err := store.UpdatePreferences(ctx, u1, notify.PreferencesUpdate{
		ShoppingListDigestTime: strPtr("8:30 AM"),
	}); !errors.Is(err, notify.ErrInvalidDigestTime) {
		t.Fatalf("expected ErrInvalidDigestTime for shopping list, got %v", err)
	}
	for _, bad := range [][]int{{-1}, {7}, {0, 8}} {
		if _, err := store.UpdatePreferences(ctx, u1, notify.PreferencesUpdate{
			ExpirationDays: intsPtr(bad...),
		}); !errors.Is(err, notify.ErrInvalidDigestDays) {
			t.Fatalf("expected ErrInvalidDigestDays for %v, got %v", bad, err)
		}
	}

	// Update with unsorted duplicates -> normalized sorted unique slice.
	updated, err := store.UpdatePreferences(ctx, u1, notify.PreferencesUpdate{
		ExpirationEnabled:      boolPtr(true),
		ExpirationDigestTime:   strPtr("08:00"),
		ExpirationDays:         intsPtr(1, 3, 5),
		ShoppingListEnabled:    boolPtr(true),
		ShoppingListDigestTime: strPtr("17:30"),
		ShoppingListDays:       intsPtr(6, 5, 5),
	})
	if err != nil {
		t.Fatalf("UpdatePreferences: %v", err)
	}
	if !updated.ExpirationEnabled || updated.ExpirationDigestTime != "08:00" || !reflect.DeepEqual(updated.ExpirationDays, []int{1, 3, 5}) {
		t.Fatalf("unexpected expiration preferences: %+v", updated)
	}
	if !updated.ShoppingListEnabled || updated.ShoppingListDigestTime != "17:30" || !reflect.DeepEqual(updated.ShoppingListDays, []int{5, 6}) {
		t.Fatalf("unexpected shopping list preferences: %+v", updated)
	}

	// Disabling via toggle preserves prior selected days across re-enable.
	disabled, err := store.UpdatePreferences(ctx, u1, notify.PreferencesUpdate{
		ShoppingListEnabled: boolPtr(false),
	})
	if err != nil {
		t.Fatalf("disable shopping list: %v", err)
	}
	if disabled.ShoppingListEnabled || !reflect.DeepEqual(disabled.ShoppingListDays, []int{5, 6}) {
		t.Fatalf("expected days preserved on disable, got %+v", disabled)
	}
	reenabled, err := store.UpdatePreferences(ctx, u1, notify.PreferencesUpdate{
		ShoppingListEnabled: boolPtr(true),
	})
	if err != nil {
		t.Fatalf("re-enable shopping list: %v", err)
	}
	if !reenabled.ShoppingListEnabled || !reflect.DeepEqual(reenabled.ShoppingListDays, []int{5, 6}) {
		t.Fatalf("expected days restored on re-enable, got %+v", reenabled)
	}

	// Passing empty days forces enabled=false even when enabled=true is requested.
	cleared, err := store.UpdatePreferences(ctx, u1, notify.PreferencesUpdate{
		ShoppingListEnabled: boolPtr(true),
		ShoppingListDays:    emptyIntsPtr(),
	})
	if err != nil {
		t.Fatalf("clear shopping list days: %v", err)
	}
	if cleared.ShoppingListEnabled || len(cleared.ShoppingListDays) != 0 {
		t.Fatalf("expected empty days to disable digest, got %+v", cleared)
	}

	// Re-enabling from empty days restores all 7 days.
	restored, err := store.UpdatePreferences(ctx, u1, notify.PreferencesUpdate{
		ShoppingListEnabled: boolPtr(true),
	})
	if err != nil {
		t.Fatalf("restore from empty days: %v", err)
	}
	if !restored.ShoppingListEnabled || !reflect.DeepEqual(restored.ShoppingListDays, notify.AllDigestDays()) {
		t.Fatalf("expected all 7 days restored, got %+v", restored)
	}

	// User 2 must remain unaffected.
	p2, err := store.GetPreferences(ctx, u2)
	if err != nil {
		t.Fatalf("GetPreferences u2: %v", err)
	}
	if p2.ExpirationDigestTime != notify.DefaultDigestTime || p2.ShoppingListDigestTime != notify.DefaultDigestTime || p2.ExpirationEnabled || p2.ShoppingListEnabled {
		t.Fatalf("user 2 preferences unexpectedly changed: %+v", p2)
	}
}

func TestTargetsUpsertIdempotencyAndUserScoping(t *testing.T) {
	conn, u1, u2 := openTestDB(t)
	store := notify.NewStore(conn)
	ctx := context.Background()

	cfg := notify.WebPushConfig{
		Endpoint: "https://push.example.com/sub/abc",
		P256DH:   "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
		Auth:     "tBHItJI5svbpez7KI4CCXg",
	}

	t1, err := store.UpsertWebPushTarget(ctx, u1, "iPhone", cfg)
	if err != nil {
		t.Fatalf("UpsertWebPushTarget 1: %v", err)
	}
	// Re-subscribing same endpoint updates idempotently
	cfg.Auth = "updatedAuthSecretValue"
	t1Again, err := store.UpsertWebPushTarget(ctx, u1, "iPhone 16", cfg)
	if err != nil {
		t.Fatalf("UpsertWebPushTarget 2: %v", err)
	}
	if t1.ID != t1Again.ID {
		t.Fatalf("expected idempotent upsert ID %d, got %d", t1.ID, t1Again.ID)
	}
	if t1Again.Label != "iPhone 16" {
		t.Fatalf("expected updated label, got %q", t1Again.Label)
	}

	// User 2 cannot delete User 1's target
	if err := store.DeleteTarget(ctx, u2, t1.ID); !errors.Is(err, notify.ErrTargetNotFound) {
		t.Fatalf("expected ErrTargetNotFound when deleting another user's target, got %v", err)
	}

	list, err := store.ListTargetSummaries(ctx, u1)
	if err != nil || len(list) != 1 {
		t.Fatalf("expected 1 target for u1, got %d (err=%v)", len(list), err)
	}

	if err := store.DeleteTarget(ctx, u1, t1.ID); err != nil {
		t.Fatalf("DeleteTarget own: %v", err)
	}
}

func TestWebPushChannelAndDispatcherPruning(t *testing.T) {
	conn, u1, _ := openTestDB(t)
	store := notify.NewStore(conn)
	store.AllowInsecureEndpointsForTest = true
	ctx := context.Background()

	var mu sync.Mutex
	received := 0
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		received++
		mu.Unlock()
		switch r.URL.Path {
		case "/ok":
			w.WriteHeader(http.StatusCreated)
		case "/gone":
			w.WriteHeader(http.StatusGone)
		default:
			w.WriteHeader(http.StatusInternalServerError)
		}
	}))
	t.Cleanup(ts.Close)

	// Valid P-256 uncompressed public key (65 bytes, 0x04 prefix) & 16-byte auth secret in base64url
	validP256DH := "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U"
	validAuth := "BTBZMqHH6r4Tts7J_aSIgg"

	_, err := store.UpsertWebPushTarget(ctx, u1, "Good Device", notify.WebPushConfig{
		Endpoint: ts.URL + "/ok",
		P256DH:   validP256DH,
		Auth:     validAuth,
	})
	if err != nil {
		t.Fatalf("upsert ok target: %v", err)
	}
	_, err = store.UpsertWebPushTarget(ctx, u1, "Gone Device", notify.WebPushConfig{
		Endpoint: ts.URL + "/gone",
		P256DH:   validP256DH,
		Auth:     validAuth,
	})
	if err != nil {
		t.Fatalf("upsert gone target: %v", err)
	}

	ch := notify.NewWebPushChannel(store)
	ch.HTTPClient = ts.Client()
	ch.AllowInsecureEndpointsForTest = true
	disp := notify.NewDispatcher(store, ch)

	res, err := disp.SendToUser(ctx, u1, notify.Message{
		Topic: notify.TopicTest,
		Title: "Test",
		Body:  "Hello",
		URL:   "/",
	})
	if err != nil {
		t.Fatalf("SendToUser: %v", err)
	}
	if res.Sent != 1 || res.Pruned != 1 || res.Failed != 0 {
		t.Fatalf("unexpected delivery result: %+v", res)
	}

	remaining, err := store.ListTargetSummaries(ctx, u1)
	if err != nil {
		t.Fatalf("ListTargetSummaries: %v", err)
	}
	if len(remaining) != 1 || remaining[0].Label != "Good Device" {
		t.Fatalf("expected only Good Device remaining, got %+v", remaining)
	}
	if remaining[0].LastUsedAt == nil {
		t.Fatalf("expected LastUsedAt to be recorded on Good Device")
	}
}

type mockChannel struct {
	mu   sync.Mutex
	sent []notify.Message
}

func (m *mockChannel) Type() string { return notify.ChannelWebPush }
func (m *mockChannel) Send(_ context.Context, _ notify.Target, msg notify.Message) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.sent = append(m.sent, msg)
	return nil
}
func (m *mockChannel) messages() []notify.Message {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]notify.Message, len(m.sent))
	copy(out, m.sent)
	return out
}

func seedDigestInventory(t *testing.T, conn *sql.DB, dueSoon bool, shopping bool) {
	t.Helper()
	now := db.NowUTC()
	resCat, err := conn.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Pantry', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert category: %v", err)
	}
	catID, _ := resCat.LastInsertId()
	resLoc, err := conn.Exec(`INSERT INTO locations (name, created_at, updated_at) VALUES ('Fridge', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert location: %v", err)
	}
	locID, _ := resLoc.LastInsertId()

	if dueSoon {
		resProd, err := conn.Exec(`INSERT INTO products (name, category_id, default_location_id, created_at, updated_at) VALUES ('Milk', ?, ?, ?, ?)`, catID, locID, now, now)
		if err != nil {
			t.Fatalf("insert Milk: %v", err)
		}
		pid, _ := resProd.LastInsertId()
		if _, err := conn.Exec(`INSERT INTO items (product_id, location_id, due_on_date, created_at, updated_at) VALUES (?, ?, '2026-11-30', ?, ?)`, pid, locID, now, now); err != nil {
			t.Fatalf("insert Milk item: %v", err)
		}
	}
	if shopping {
		if _, err := conn.Exec(`INSERT INTO products (name, category_id, default_location_id, manually_added_to_shopping_list, created_at, updated_at) VALUES ('Eggs', ?, ?, 1, ?, ?)`, catID, locID, now, now); err != nil {
			t.Fatalf("insert Eggs: %v", err)
		}
	}
}

func TestSchedulerSeparateDigestsDeduplicationAndSkipping(t *testing.T) {
	conn, u1, u2 := openTestDB(t)
	seedDigestInventory(t, conn, true, true)

	store := notify.NewStore(conn)
	store.DefaultTimezone = time.UTC
	ctx := context.Background()

	// u1: both enabled + enrolled target
	if _, err := store.UpdatePreferences(ctx, u1, notify.PreferencesUpdate{
		ExpirationEnabled:      boolPtr(true),
		ExpirationDigestTime:   strPtr("08:30"),
		ShoppingListEnabled:    boolPtr(true),
		ShoppingListDigestTime: strPtr("08:30"),
	}); err != nil {
		t.Fatalf("update prefs u1: %v", err)
	}
	if _, err := store.UpsertWebPushTarget(ctx, u1, "Phone", notify.WebPushConfig{
		Endpoint: "https://push.example.com/u1",
		P256DH:   "key",
		Auth:     "auth",
	}); err != nil {
		t.Fatalf("upsert u1: %v", err)
	}

	// u2: enabled but zero targets -> skipped
	if _, err := store.UpdatePreferences(ctx, u2, notify.PreferencesUpdate{
		ExpirationEnabled:      boolPtr(true),
		ExpirationDigestTime:   strPtr("08:30"),
		ShoppingListEnabled:    boolPtr(true),
		ShoppingListDigestTime: strPtr("08:30"),
	}); err != nil {
		t.Fatalf("update prefs u2: %v", err)
	}

	mock := &mockChannel{}
	disp := notify.NewDispatcher(store, mock)

	// Before 08:30 -> nothing sent
	currentTime := time.Date(2026, 11, 28, 8, 29, 0, 0, time.UTC)
	sched := notify.NewScheduler(store, disp)
	sched.Now = func() time.Time { return currentTime }

	sched.RunOnce(ctx)
	if len(mock.messages()) != 0 {
		t.Fatalf("expected 0 messages before 08:30, got %d", len(mock.messages()))
	}

	// At 08:30 -> 2 separate notifications (expiration + shopping_list)
	currentTime = time.Date(2026, 11, 28, 8, 30, 0, 0, time.UTC)
	sched.RunOnce(ctx)
	msgs := mock.messages()
	if len(msgs) != 2 {
		t.Fatalf("expected 2 separate messages at 08:30, got %d: %+v", len(msgs), msgs)
	}
	if msgs[0].Topic != notify.TopicExpiration || msgs[0].URL != "/?status=due_soon" || !strings.Contains(msgs[0].Body, "Milk") {
		t.Fatalf("unexpected expiration message: %+v", msgs[0])
	}
	if msgs[1].Topic != notify.TopicShoppingList || msgs[1].URL != "/?status=shopping_list" || !strings.Contains(msgs[1].Body, "Eggs") {
		t.Fatalf("unexpected shopping list message: %+v", msgs[1])
	}

	// Re-running later the same day (simulating restart) -> deduplicated, no duplicates
	currentTime = time.Date(2026, 11, 28, 8, 45, 0, 0, time.UTC)
	sched.RunOnce(ctx)
	if len(mock.messages()) != 2 {
		t.Fatalf("expected no duplicate sends on same day, got %d total", len(mock.messages()))
	}

	// Outside grace window on next day (e.g. 12:00 when digest_time is 08:30) -> skipped
	currentTime = time.Date(2026, 11, 29, 12, 0, 0, 0, time.UTC)
	sched.RunOnce(ctx)
	if len(mock.messages()) != 2 {
		t.Fatalf("expected no sends outside grace window, got %d total", len(mock.messages()))
	}
}

func TestSchedulerSkipsEmptyDigest(t *testing.T) {
	conn, u1, _ := openTestDB(t)
	seedDigestInventory(t, conn, false, true) // only shopping list, no expiring items

	store := notify.NewStore(conn)
	store.DefaultTimezone = time.UTC
	ctx := context.Background()
	_, _ = store.UpdatePreferences(ctx, u1, notify.PreferencesUpdate{
		ExpirationEnabled:      boolPtr(true),
		ExpirationDigestTime:   strPtr("08:30"),
		ShoppingListEnabled:    boolPtr(true),
		ShoppingListDigestTime: strPtr("08:30"),
	})
	_, _ = store.UpsertWebPushTarget(ctx, u1, "Phone", notify.WebPushConfig{
		Endpoint: "https://push.example.com/u1",
		P256DH:   "key",
		Auth:     "auth",
	})

	mock := &mockChannel{}
	sched := notify.NewScheduler(store, notify.NewDispatcher(store, mock))
	sched.Now = func() time.Time { return time.Date(2026, 11, 28, 8, 30, 0, 0, time.UTC) }

	sched.RunOnce(ctx)
	msgs := mock.messages()
	if len(msgs) != 1 || msgs[0].Topic != notify.TopicShoppingList {
		t.Fatalf("expected only shopping_list digest when expiration is empty, got %+v", msgs)
	}
}

func TestSchedulerIndependentTimesAndWeekdayTimezoneBoundary(t *testing.T) {
	conn, u1, _ := openTestDB(t)
	seedDigestInventory(t, conn, true, true)

	store := notify.NewStore(conn)
	ctx := context.Background()
	if _, err := conn.ExecContext(ctx, `INSERT INTO settings (key, value, updated_at) VALUES ('timezone', 'America/New_York', ?)`, db.NowUTC()); err != nil {
		t.Fatalf("persist timezone: %v", err)
	}
	if _, err := store.UpsertWebPushTarget(ctx, u1, "Phone", notify.WebPushConfig{
		Endpoint: "https://push.example.com/u1",
		P256DH:   "key",
		Auth:     "auth",
	}); err != nil {
		t.Fatalf("upsert target: %v", err)
	}

	// Expiration daily at 08:00 local; Shopping List Fridays only (5) at 20:00 local.
	if _, err := store.UpdatePreferences(ctx, u1, notify.PreferencesUpdate{
		ExpirationEnabled:      boolPtr(true),
		ExpirationDigestTime:   strPtr("08:00"),
		ExpirationDays:         intsPtr(0, 1, 2, 3, 4, 5, 6),
		ShoppingListEnabled:    boolPtr(true),
		ShoppingListDigestTime: strPtr("20:00"),
		ShoppingListDays:       intsPtr(5),
	}); err != nil {
		t.Fatalf("update prefs: %v", err)
	}

	mock := &mockChannel{}
	sched := notify.NewScheduler(store, notify.NewDispatcher(store, mock))

	// Friday 2026-12-04 01:00 UTC is Thursday 2026-12-03 20:00 EST: shopping list must NOT fire.
	sched.RunOnceAt(ctx, time.Date(2026, 12, 4, 1, 0, 0, 0, time.UTC))
	if msgs := mock.messages(); len(msgs) != 0 {
		t.Fatalf("expected 0 messages on Thursday 20:00 local (Friday UTC), got %+v", msgs)
	}

	// Friday 2026-12-04 13:00 UTC is Friday 2026-12-04 08:00 EST: only expiration fires.
	sched.RunOnceAt(ctx, time.Date(2026, 12, 4, 13, 0, 0, 0, time.UTC))
	msgs := mock.messages()
	if len(msgs) != 1 || msgs[0].Topic != notify.TopicExpiration {
		t.Fatalf("expected only expiration at 08:00 local, got %+v", msgs)
	}

	// Saturday 2026-12-05 01:00 UTC is Friday 2026-12-04 20:00 EST: only shopping list fires.
	sched.RunOnceAt(ctx, time.Date(2026, 12, 5, 1, 0, 0, 0, time.UTC))
	msgs = mock.messages()
	if len(msgs) != 2 || msgs[1].Topic != notify.TopicShoppingList {
		t.Fatalf("expected shopping list at Friday 20:00 local (Saturday UTC), got %+v", msgs)
	}

	// Re-running shortly after does not re-send either digest on the same local date.
	sched.RunOnceAt(ctx, time.Date(2026, 12, 5, 1, 15, 0, 0, time.UTC))
	if msgs := mock.messages(); len(msgs) != 2 {
		t.Fatalf("expected same-day deduplication, got %d messages", len(msgs))
	}
}

func TestSchedulerSkipsEmptyDaySet(t *testing.T) {
	conn, u1, _ := openTestDB(t)
	seedDigestInventory(t, conn, true, true)
	store := notify.NewStore(conn)
	store.DefaultTimezone = time.UTC
	ctx := context.Background()

	// Force a direct DB row with enabled=1 and empty days to verify scheduler/query guards.
	now := db.NowUTC()
	if _, err := conn.ExecContext(ctx, `
		INSERT INTO notification_preferences (
			user_id, expiration_enabled, expiration_digest_time, expiration_days,
			shopping_list_enabled, shopping_list_digest_time, shopping_list_days, updated_at
		) VALUES (?, 1, '08:30', '[]', 1, '08:30', '[]', ?)
	`, u1, now); err != nil {
		t.Fatalf("insert prefs: %v", err)
	}
	if _, err := store.UpsertWebPushTarget(ctx, u1, "Phone", notify.WebPushConfig{
		Endpoint: "https://push.example.com/u1",
		P256DH:   "key",
		Auth:     "auth",
	}); err != nil {
		t.Fatalf("upsert target: %v", err)
	}

	snap, err := store.NotificationSchedule(ctx)
	if err != nil {
		t.Fatalf("NotificationSchedule: %v", err)
	}
	if snap.ActiveUserCount != 0 || len(snap.DigestTimes) != 0 || len(snap.DigestSchedules) != 0 {
		t.Fatalf("expected empty schedule for empty days, got %+v", snap)
	}

	mock := &mockChannel{}
	sched := notify.NewScheduler(store, notify.NewDispatcher(store, mock))
	sched.RunOnceAt(ctx, time.Date(2026, 11, 28, 8, 30, 0, 0, time.UTC))
	if msgs := mock.messages(); len(msgs) != 0 {
		t.Fatalf("expected 0 messages for empty day sets, got %+v", msgs)
	}
}

func TestLoadDigestSnapshotNamedItems(t *testing.T) {
	conn, _, _ := openTestDB(t)
	now := db.NowUTC()
	ctx := context.Background()

	resCat, _ := conn.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Prepared', ?, ?)`, now, now)
	catID, _ := resCat.LastInsertId()
	resLoc, _ := conn.Exec(`INSERT INTO locations (name, created_at, updated_at) VALUES ('Freezer', ?, ?)`, now, now)
	locID, _ := resLoc.LastInsertId()

	resLeft, err := conn.Exec(`
		INSERT INTO products (name, category_id, default_location_id, use_item_names, manually_added_to_shopping_list, created_at, updated_at)
		VALUES ('Leftovers', ?, ?, 1, 1, ?, ?)
	`, catID, locID, now, now)
	if err != nil {
		t.Fatalf("insert Leftovers: %v", err)
	}
	leftID, _ := resLeft.LastInsertId()

	resMilk, err := conn.Exec(`
		INSERT INTO products (name, category_id, default_location_id, created_at, updated_at)
		VALUES ('Milk, Whole', ?, ?, ?, ?)
	`, catID, locID, now, now)
	if err != nil {
		t.Fatalf("insert Milk: %v", err)
	}
	milkID, _ := resMilk.LastInsertId()

	// Seed two identically named due-soon items (should deduplicate), one distinct overdue named item,
	// one unnamed due-soon item under Leftovers, and one unnamed overdue Milk item.
	inserts := []struct {
		pid  int64
		due  string
		name *string
	}{
		{leftID, "2026-11-30", strPtr("Chicken Soup")},
		{leftID, "2026-12-01", strPtr("Chicken Soup")},
		{leftID, "2026-11-26", strPtr("Beef Chili")},
		{leftID, "2026-12-02", nil},
		{milkID, "2026-11-25", nil},
	}
	for _, it := range inserts {
		if _, err := conn.Exec(`INSERT INTO items (product_id, location_id, due_on_date, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
			it.pid, locID, it.due, it.name, now, now); err != nil {
			t.Fatalf("insert item: %v", err)
		}
	}

	today := time.Date(2026, 11, 28, 0, 0, 0, 0, time.UTC)
	snap, err := notify.LoadDigestSnapshot(ctx, conn, today)
	if err != nil {
		t.Fatalf("LoadDigestSnapshot: %v", err)
	}

	if len(snap.Overdue) != 2 {
		t.Fatalf("expected 2 overdue entries, got %+v", snap.Overdue)
	}
	if snap.Overdue[0].Name != "Milk, Whole" || snap.Overdue[1].Name != "Leftovers (Beef Chili)" {
		t.Fatalf("unexpected overdue entries: %+v", snap.Overdue)
	}

	if len(snap.DueSoon) != 2 {
		t.Fatalf("expected 2 deduplicated due_soon entries, got %+v", snap.DueSoon)
	}
	if snap.DueSoon[0].Name != "Leftovers (Chicken Soup)" || *snap.DueSoon[0].NextDueOnDate != "2026-11-30" || snap.DueSoon[1].Name != "Leftovers" {
		t.Fatalf("unexpected due_soon entries: %+v", snap.DueSoon)
	}

	if len(snap.ShoppingList) != 1 || snap.ShoppingList[0].Name != "Leftovers" {
		t.Fatalf("expected shopping list to keep product name only, got %+v", snap.ShoppingList)
	}

	msg, ok := notify.FormatExpirationMessage(snap)
	if !ok {
		t.Fatalf("expected expiration message")
	}
	if !strings.Contains(msg.Body, "Leftovers (Beef Chili)") || !strings.Contains(msg.Body, "Leftovers (Chicken Soup)") || !strings.Contains(msg.Body, "Milk, Whole") {
		t.Fatalf("unexpected formatted message body: %q", msg.Body)
	}
}

func TestLoadDigestSnapshotDisabledDueDate(t *testing.T) {
	conn, _, _ := openTestDB(t)
	now := db.NowUTC()
	ctx := context.Background()

	resCat, _ := conn.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Household', ?, ?)`, now, now)
	catID, _ := resCat.LastInsertId()
	resLoc, _ := conn.Exec(`INSERT INTO locations (name, created_at, updated_at) VALUES ('Closet', ?, ?)`, now, now)
	locID, _ := resLoc.LastInsertId()

	// Disabled due date product with low stock (min=2, 1 overdue legacy item).
	resProd, err := conn.Exec(`
		INSERT INTO products (name, category_id, default_location_id, minimum_value, disable_due_date, created_at, updated_at)
		VALUES ('Paper Towels', ?, ?, 2, 1, ?, ?)
	`, catID, locID, now, now)
	if err != nil {
		t.Fatalf("insert Paper Towels: %v", err)
	}
	prodID, _ := resProd.LastInsertId()
	if _, err := conn.Exec(`INSERT INTO items (product_id, location_id, due_on_date, created_at, updated_at) VALUES (?, ?, '2026-11-20', ?, ?)`,
		prodID, locID, now, now); err != nil {
		t.Fatalf("insert item: %v", err)
	}

	today := time.Date(2026, 11, 28, 0, 0, 0, 0, time.UTC)
	snap, err := notify.LoadDigestSnapshot(ctx, conn, today)
	if err != nil {
		t.Fatalf("LoadDigestSnapshot: %v", err)
	}
	if len(snap.Overdue) != 0 || len(snap.DueSoon) != 0 {
		t.Fatalf("expected disabled product excluded from expiration digest, got overdue=%+v dueSoon=%+v", snap.Overdue, snap.DueSoon)
	}
	if len(snap.ShoppingList) != 1 || snap.ShoppingList[0].Name != "Paper Towels" {
		t.Fatalf("expected disabled product still eligible for shopping list digest, got %+v", snap.ShoppingList)
	}
}

func TestLoadDigestSnapshotDepletingTrackedProduct(t *testing.T) {
	conn, _, _ := openTestDB(t)
	now := db.NowUTC()
	ctx := context.Background()

	resCat, _ := conn.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Staples', ?, ?)`, now, now)
	catID, _ := resCat.LastInsertId()
	resLoc, _ := conn.Exec(`INSERT INTO locations (name, created_at, updated_at) VALUES ('Pantry', ?, ?)`, now, now)
	locID, _ := resLoc.LastInsertId()

	resProd, err := conn.Exec(`
		INSERT INTO products (
			name, category_id, default_location_id, minimum_value,
			track_partial_stock, replenish_lead_days, created_at, updated_at
		) VALUES ('Flour', ?, ?, 1, 1, 7, ?, ?)
	`, catID, locID, now, now)
	if err != nil {
		t.Fatalf("insert Flour: %v", err)
	}
	prodID, _ := resProd.LastInsertId()

	// Historical 'used' item lasted 30d.
	if _, err := conn.Exec(`
		INSERT INTO items (product_id, location_id, opened_on_date, consumed_on_date, consumed_reason, created_at, updated_at)
		VALUES (?, ?, '2026-10-01', '2026-10-31', 'used', ?, ?)
	`, prodID, locID, now, now); err != nil {
		t.Fatalf("insert historical item: %v", err)
	}
	// Opened item opened 25d ago -> 5d remaining (within 7d lead window).
	if _, err := conn.Exec(`
		INSERT INTO items (product_id, location_id, opened_on_date, created_at, updated_at)
		VALUES (?, ?, '2026-12-01', ?, ?)
	`, prodID, locID, now, now); err != nil {
		t.Fatalf("insert opened item: %v", err)
	}

	today := time.Date(2026, 12, 26, 0, 0, 0, 0, time.UTC)
	snap, err := notify.LoadDigestSnapshot(ctx, conn, today)
	if err != nil {
		t.Fatalf("LoadDigestSnapshot: %v", err)
	}
	if len(snap.ShoppingList) != 1 || snap.ShoppingList[0].Name != "Flour" {
		t.Fatalf("expected depleting Flour in shopping list digest, got %+v", snap.ShoppingList)
	}
}

func strPtr(s string) *string { return &s }
