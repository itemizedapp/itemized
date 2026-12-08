package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"itemized/internal/db"
)

func timezoneServer(t *testing.T) *Server {
	t.Helper()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	srv := NewServer(conn, nil)
	srv.NotifyStore.DefaultTimezone = time.UTC
	return srv
}

func patchSettings(t *testing.T, srv *Server, body map[string]any) *httptest.ResponseRecorder {
	t.Helper()
	raw, _ := json.Marshal(body)
	rec := httptest.NewRecorder()
	srv.handleUpdateSettings(rec, httptest.NewRequest(http.MethodPatch, "/api/settings", bytes.NewReader(raw)))
	return rec
}

func TestTimezoneSettingsPersistenceAndValidation(t *testing.T) {
	srv := timezoneServer(t)

	rec := patchSettings(t, srv, map[string]any{"timezone": "America/New_York"})
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH timezone = %d: %s", rec.Code, rec.Body.String())
	}
	settings := decodeMap(t, rec)
	if settings["timezone"] != "America/New_York" {
		t.Fatalf("timezone = %v, want America/New_York", settings["timezone"])
	}
	if settings["timezone_configured"] != "America/New_York" {
		t.Fatalf("timezone_configured = %v", settings["timezone_configured"])
	}

	for _, invalid := range []string{"Mars/Olympus", "Local", "local"} {
		rec = patchSettings(t, srv, map[string]any{"timezone": invalid})
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("PATCH timezone %q = %d, want 422", invalid, rec.Code)
		}
	}
	// Invalid submissions must not clobber the stored value.
	rec = httptest.NewRecorder()
	srv.handleGetSettings(rec, httptest.NewRequest(http.MethodGet, "/api/settings", nil))
	settings = decodeMap(t, rec)
	if settings["timezone"] != "America/New_York" {
		t.Fatalf("timezone after invalid patches = %v, want America/New_York", settings["timezone"])
	}

	// Clearing the override falls back to the configured default.
	rec = patchSettings(t, srv, map[string]any{"timezone": ""})
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH clear timezone = %d: %s", rec.Code, rec.Body.String())
	}
	settings = decodeMap(t, rec)
	if settings["timezone"] != "UTC" {
		t.Fatalf("timezone after clear = %v, want UTC fallback", settings["timezone"])
	}
	if settings["timezone_configured"] != "" {
		t.Fatalf("timezone_configured after clear = %v, want empty", settings["timezone_configured"])
	}
}

func TestNotificationEndpointsReportResolvedTimezone(t *testing.T) {
	srv := timezoneServer(t)
	if rec := patchSettings(t, srv, map[string]any{"timezone": "Asia/Tokyo"}); rec.Code != http.StatusOK {
		t.Fatalf("seed timezone = %d", rec.Code)
	}

	rec := httptest.NewRecorder()
	srv.handleGetNotificationConfig(rec, httptest.NewRequest(http.MethodGet, "/api/notifications/config", nil))
	var cfg map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &cfg)
	if cfg["timezone"] != "Asia/Tokyo" {
		t.Fatalf("notification config timezone = %v, want Asia/Tokyo", cfg["timezone"])
	}
}
