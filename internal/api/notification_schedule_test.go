package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"itemized/internal/auth"
	"itemized/internal/db"
	"itemized/internal/notify"
)

func TestNotificationPrefsCallbackOnSettingsTimezoneChange(t *testing.T) {
	srv := timezoneServer(t)
	var got *notify.NotificationScheduleSnapshot
	srv.OnNotificationPrefsChanged = func(_ context.Context, snap notify.NotificationScheduleSnapshot) {
		got = &snap
	}

	if rec := patchSettings(t, srv, map[string]any{"timezone": "Europe/Berlin"}); rec.Code != http.StatusOK {
		t.Fatalf("PATCH timezone = %d: %s", rec.Code, rec.Body.String())
	}
	if got == nil {
		t.Fatalf("expected OnNotificationPrefsChanged to fire for timezone change")
	}
	if got.Timezone != "Europe/Berlin" {
		t.Fatalf("callback timezone = %q, want Europe/Berlin", got.Timezone)
	}

	// Re-submitting the same value must not fire the callback.
	got = nil
	if rec := patchSettings(t, srv, map[string]any{"timezone": "Europe/Berlin"}); rec.Code != http.StatusOK {
		t.Fatalf("PATCH same timezone = %d", rec.Code)
	}
	if got != nil {
		t.Fatalf("callback fired for unchanged timezone")
	}
}

func TestNotificationPrefsCallbackOnPreferenceUpdate(t *testing.T) {
	srv := timezoneServer(t)
	now := db.NowUTC()
	res, err := srv.DB.Exec(`INSERT INTO users (email, password_hash, role, created_at, updated_at) VALUES ('member@example.com', 'hash', 'member', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert user: %v", err)
	}
	uid, _ := res.LastInsertId()

	var got *notify.NotificationScheduleSnapshot
	srv.OnNotificationPrefsChanged = func(_ context.Context, snap notify.NotificationScheduleSnapshot) {
		got = &snap
	}

	body, _ := json.Marshal(map[string]any{
		"digest_time":           "07:15",
		"expiration_enabled":    true,
		"shopping_list_enabled": false,
	})
	req := httptest.NewRequest(http.MethodPatch, "/api/notifications/preferences", bytes.NewReader(body))
	req = req.WithContext(auth.WithAuth(req.Context(), &auth.User{ID: uid}, nil))
	rec := httptest.NewRecorder()
	srv.handleUpdateNotificationPreferences(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH prefs = %d: %s", rec.Code, rec.Body.String())
	}
	if got == nil {
		t.Fatalf("expected callback after preference update")
	}
	if got.ActiveUserCount != 1 || len(got.DigestTimes) != 1 || got.DigestTimes[0] != "07:15" {
		t.Fatalf("unexpected snapshot: %+v", *got)
	}
}
