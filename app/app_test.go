package app

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"io/fs"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"testing"
	"testing/fstest"
	"time"

	"itemized/internal/media"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

type countingTransport struct {
	calls int
}

func (c *countingTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	c.calls++
	return &http.Response{
		StatusCode: http.StatusNotFound,
		Status:     "404 Not Found",
		Header:     make(http.Header),
		Body:       http.NoBody,
		Request:    r,
	}, nil
}

func testFS() fs.FS {
	return fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>spa</body></html>")},
	}
}

func doJSON(t *testing.T, h http.Handler, method, path string, body any, token string) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode: %v", err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func setupAdmin(t *testing.T, h http.Handler) string {
	t.Helper()
	if rec := doJSON(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email": "admin@home.local", "password": "password123",
	}, ""); rec.Code != http.StatusCreated {
		t.Fatalf("setup = %d: %s", rec.Code, rec.Body.String())
	}
	rec := doJSON(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("login = %d: %s", rec.Code, rec.Body.String())
	}
	var out struct{ Token string }
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return out.Token
}

func decode(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("decode: %v (%s)", err, rec.Body.String())
	}
	return out
}

func TestOpenCheckpointAndUserCount(t *testing.T) {
	path := filepath.Join(t.TempDir(), "app.db")
	conn, err := OpenDB(path)
	if err != nil {
		t.Fatalf("OpenDB: %v", err)
	}

	inst, err := New(Config{DB: conn, StaticFS: testFS()})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	tok := setupAdmin(t, inst.Handler())

	count, err := inst.UserCount(context.Background())
	if err != nil {
		t.Fatalf("UserCount: %v", err)
	}
	if count != 1 {
		t.Fatalf("UserCount = %d, want 1", count)
	}
	if rec := doJSON(t, inst.Handler(), http.MethodGet, "/api/auth/me", nil, tok); rec.Code != http.StatusOK {
		t.Fatalf("GET me = %d", rec.Code)
	}

	if err := CheckpointAndClose(conn); err != nil {
		t.Fatalf("CheckpointAndClose: %v", err)
	}

	// Reopen to prove the checkpoint left a usable database.
	reopened, err := OpenDB(path)
	if err != nil {
		t.Fatalf("reopen: %v", err)
	}
	if err := reopened.Close(); err != nil {
		t.Fatalf("close reopened: %v", err)
	}
}

func TestHandlerIsCached(t *testing.T) {
	conn, err := OpenDB(":memory:")
	if err != nil {
		t.Fatalf("OpenDB: %v", err)
	}
	defer conn.Close()
	inst, err := New(Config{DB: conn, StaticFS: testFS()})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	h1, h2 := inst.Handler(), inst.Handler()
	if reflect.ValueOf(h1).Pointer() != reflect.ValueOf(h2).Pointer() {
		t.Fatalf("Handler() rebuilt the handler per call")
	}
}

func TestEmbeddedIsolationAndPolicies(t *testing.T) {
	t.Setenv("BASE_URL", "https://env.example.com")
	t.Setenv("OIDC_ISSUER", "https://oidc.env.example.com")
	t.Setenv("LLM_API_KEY", "env-secret")
	t.Setenv("TRUST_PROXY", "true")

	conn, err := OpenDB(":memory:")
	if err != nil {
		t.Fatalf("OpenDB: %v", err)
	}
	defer conn.Close()

	var snaps []NotificationScheduleSnapshot
	inst, err := New(Config{
		DB:                 conn,
		StaticFS:           testFS(),
		BaseURL:            "https://managed.example.com",
		DisableEnvFallback: true,
		TrustProxy:         false,
		Timezone:           time.UTC,
		LLMOverride: &LLMConfig{
			Provider:     "openai",
			Model:        "gpt-4o-mini",
			ReceiptModel: "gpt-4o",
			APIKey:       "managed-key",
		},
		DisableNetworkPrinters: true,
		OnNotificationPrefsChanged: func(_ context.Context, snap NotificationScheduleSnapshot) {
			snaps = append(snaps, snap)
		},
	})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	h := inst.Handler()
	tok := setupAdmin(t, h)

	rec := doJSON(t, h, http.MethodGet, "/api/settings", nil, tok)
	settings := decode(t, rec)
	if settings["base_url"] != "https://managed.example.com" || settings["base_url_source"] != "managed" {
		t.Fatalf("base URL isolation failed: %v", settings)
	}
	if settings["llm_managed"] != true || settings["llm_provider"] != "" || settings["llm_model"] != "" {
		t.Fatalf("LLM override not hidden: %v", settings)
	}
	if settings["update_check_enabled"] != false || settings["update_check_source"] != "managed" {
		t.Fatalf("update checks should be managed/disabled on embedded instances: %v", settings)
	}

	rec = doJSON(t, h, http.MethodPatch, "/api/settings", map[string]any{"update_check_enabled": true}, tok)
	if rec.Code != http.StatusConflict {
		t.Fatalf("conflicting update_check_enabled PATCH = %d, want 409", rec.Code)
	}
	rec = doJSON(t, h, http.MethodPost, "/api/settings/update-check", nil, tok)
	if rec.Code != http.StatusConflict {
		t.Fatalf("embedded POST update-check = %d, want 409", rec.Code)
	}
	var instanceIDCount int
	if err := conn.QueryRow(`SELECT COUNT(1) FROM settings WHERE key = 'instance_id'`).Scan(&instanceIDCount); err != nil {
		t.Fatalf("query instance_id: %v", err)
	}
	if instanceIDCount != 0 {
		t.Fatalf("embedded instance should never generate instance_id, got %d", instanceIDCount)
	}

	rec = doJSON(t, h, http.MethodGet, "/api/auth/status", nil, tok)
	status := decode(t, rec)
	if status["llm_enabled"] != true || status["receipt_scan_enabled"] != true {
		t.Fatalf("managed LLM not active: %v", status)
	}
	if status["network_printers_enabled"] != false {
		t.Fatalf("network printers not disabled: %v", status)
	}

	rec = doJSON(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Legacy", "driver": "ipp_zpl", "endpoint": "http://192.168.1.50:631/ipp/print",
	}, tok)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("create network printer = %d, want 403", rec.Code)
	}

	rec = doJSON(t, h, http.MethodPatch, "/api/settings", map[string]any{"timezone": "America/Chicago"}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH timezone = %d: %s", rec.Code, rec.Body.String())
	}
	if len(snaps) != 1 || snaps[0].Timezone != "America/Chicago" {
		t.Fatalf("OnNotificationPrefsChanged snapshots = %+v", snaps)
	}

	rec = doJSON(t, h, http.MethodPatch, "/api/notifications/preferences", map[string]any{
		"expiration_enabled":        true,
		"expiration_digest_time":    "08:30",
		"expiration_days":           []int{1, 3, 5},
		"shopping_list_enabled":     true,
		"shopping_list_digest_time": "17:00",
		"shopping_list_days":        []int{5, 6},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH notification prefs = %d: %s", rec.Code, rec.Body.String())
	}
	if len(snaps) != 2 {
		t.Fatalf("expected 2 OnNotificationPrefsChanged snapshots, got %+v", snaps)
	}
	last := snaps[len(snaps)-1]
	if last.Timezone != "America/Chicago" || last.ActiveUserCount != 1 || last.EarliestDigest != "08:30" {
		t.Fatalf("unexpected callback snapshot: %+v", last)
	}
	if len(last.DigestSchedules) != 2 || last.DigestSchedules[0].Time != "08:30" || last.DigestSchedules[1].Time != "17:00" {
		t.Fatalf("unexpected callback DigestSchedules: %+v", last.DigestSchedules)
	}

	schedule, err := inst.NotificationSchedule(context.Background())
	if err != nil {
		t.Fatalf("NotificationSchedule: %v", err)
	}
	if schedule.Timezone != "America/Chicago" || schedule.ActiveUserCount != 1 || schedule.EarliestDigest != "08:30" {
		t.Fatalf("unexpected schedule: %+v", schedule)
	}
	if len(schedule.DigestTimes) != 2 || schedule.DigestTimes[0] != "08:30" || schedule.DigestTimes[1] != "17:00" {
		t.Fatalf("unexpected DigestTimes: %+v", schedule.DigestTimes)
	}
	if len(schedule.DigestSchedules) != 2 ||
		schedule.DigestSchedules[0].Time != "08:30" || len(schedule.DigestSchedules[0].Days) != 3 ||
		schedule.DigestSchedules[1].Time != "17:00" || len(schedule.DigestSchedules[1].Days) != 2 {
		t.Fatalf("unexpected DigestSchedules: %+v", schedule.DigestSchedules)
	}

	inst.RunNotifications(context.Background(), time.Now())
}

func uploadImageMultipart(t *testing.T, h http.Handler, token string, data []byte) *httptest.ResponseRecorder {
	t.Helper()
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	fw, err := mw.CreateFormFile("file", "photo.png")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := fw.Write(data); err != nil {
		t.Fatal(err)
	}
	if err := mw.Close(); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodPost, "/api/custom-field-images", &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	req.Header.Set("Authorization", "Bearer "+token)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestMediaConfigIsolationAndEnvFallback(t *testing.T) {
	hostMediaPath := filepath.Join(t.TempDir(), "host-media")
	t.Setenv("MEDIA_PATH", hostMediaPath)
	t.Setenv("MEDIA_MAX_FILE_SIZE", "1MB")

	pngHeader := []byte{0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 'I', 'H', 'D', 'R'}

	conn, err := OpenDB(":memory:")
	if err != nil {
		t.Fatalf("OpenDB: %v", err)
	}
	defer conn.Close()

	store := media.NewMemoryStore()
	inst, err := New(Config{
		DB:                 conn,
		StaticFS:           testFS(),
		DisableEnvFallback: true,
		MediaStore:         store,
		MediaMaxFileSize:   123456,
	})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	h := inst.Handler()
	tok := setupAdmin(t, h)

	rec := doJSON(t, h, http.MethodGet, "/api/auth/status", nil, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("auth status = %d: %s", rec.Code, rec.Body.String())
	}
	status := decode(t, rec)
	if status["media_uploads_enabled"] != true {
		t.Fatalf("media_uploads_enabled = %v, want true", status["media_uploads_enabled"])
	}
	if status["media_max_file_size"] != float64(123456) {
		t.Fatalf("media_max_file_size = %v, want 123456", status["media_max_file_size"])
	}

	rec = uploadImageMultipart(t, h, tok, pngHeader)
	if rec.Code != http.StatusCreated {
		t.Fatalf("upload = %d: %s", rec.Code, rec.Body.String())
	}
	uploaded := decode(t, rec)
	image := uploaded["image"].(map[string]any)
	id := image["id"].(string)
	if image["mime_type"] != "image/png" {
		t.Fatalf("mime_type = %v", image["mime_type"])
	}

	rc, err := store.Open(context.Background(), id)
	if err != nil {
		t.Fatalf("custom MediaStore did not receive blob: %v", err)
	}
	stored, _ := io.ReadAll(rc)
	_ = rc.Close()
	if !bytes.Equal(stored, pngHeader) {
		t.Fatalf("stored bytes mismatch")
	}

	req := httptest.NewRequest(http.MethodGet, "/api/custom-field-images/"+id, nil)
	req.Header.Set("Authorization", "Bearer "+tok)
	getRec := httptest.NewRecorder()
	h.ServeHTTP(getRec, req)
	if getRec.Code != http.StatusOK || !bytes.Equal(getRec.Body.Bytes(), pngHeader) {
		t.Fatalf("GET image = %d body=%x", getRec.Code, getRec.Body.Bytes())
	}
	if _, err := os.Stat(hostMediaPath); !os.IsNotExist(err) {
		t.Fatalf("DisableEnvFallback should ignore MEDIA_PATH; stat err=%v", err)
	}

	// Without DisableEnvFallback, MEDIA_PATH and MEDIA_MAX_FILE_SIZE apply.
	conn2, err := OpenDB(":memory:")
	if err != nil {
		t.Fatalf("OpenDB 2: %v", err)
	}
	defer conn2.Close()
	inst2, err := New(Config{DB: conn2, StaticFS: testFS()})
	if err != nil {
		t.Fatalf("New env fallback: %v", err)
	}
	rec = doJSON(t, inst2.Handler(), http.MethodGet, "/api/auth/status", nil, "")
	status = decode(t, rec)
	if status["media_uploads_enabled"] != true {
		t.Fatalf("env MEDIA_PATH should enable uploads, got %v", status["media_uploads_enabled"])
	}
	if status["media_max_file_size"] != float64(1_000_000) {
		t.Fatalf("env media_max_file_size = %v, want 1000000", status["media_max_file_size"])
	}
	if _, err := os.Stat(hostMediaPath); err != nil {
		t.Fatalf("expected MEDIA_PATH directory to be created: %v", err)
	}
}

func TestHTTPClientInjection(t *testing.T) {
	conn, err := OpenDB(":memory:")
	if err != nil {
		t.Fatalf("OpenDB: %v", err)
	}
	defer conn.Close()

	base := &countingTransport{}
	llmTransport := &countingTransport{}
	inst, err := New(Config{
		DB:            conn,
		StaticFS:      testFS(),
		HTTPClient:    &http.Client{Transport: base},
		LLMHTTPClient: &http.Client{Transport: llmTransport},
	})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	h := inst.Handler()
	tok := setupAdmin(t, h)

	// UPC lookups must route through the injected base client.
	rec := doJSON(t, h, http.MethodPost, "/api/upc/lookup", map[string]any{"barcode": "012345678905"}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("upc lookup = %d: %s", rec.Code, rec.Body.String())
	}
	if base.calls == 0 {
		t.Fatalf("expected UPC lookup to use injected HTTPClient")
	}

	if inst.server.OIDC.HTTPClient == nil || inst.server.LLM.HTTPClient == nil {
		t.Fatalf("expected HTTPClient/LLMHTTPClient to be wired to OIDC and LLM")
	}
	if inst.server.LLM.HTTPClient.Transport != llmTransport {
		t.Fatalf("LLM client did not use LLMHTTPClient")
	}

	// The LLM client falls back to HTTPClient when LLMHTTPClient is nil.
	conn2, err := OpenDB(":memory:")
	if err != nil {
		t.Fatalf("OpenDB 2: %v", err)
	}
	defer conn2.Close()
	fallbackClient := &http.Client{Transport: &countingTransport{}}
	inst2, err := New(Config{DB: conn2, StaticFS: testFS(), HTTPClient: fallbackClient})
	if err != nil {
		t.Fatalf("New 2: %v", err)
	}
	if inst2.server.LLM.HTTPClient != fallbackClient {
		t.Fatalf("LLM client did not fall back to HTTPClient")
	}
	if inst2.server.OIDC.HTTPClient != fallbackClient {
		t.Fatalf("OIDC client not wired")
	}
	if inst2.server.UPC.HTTPClient != fallbackClient {
		t.Fatalf("UPC client not wired to injected client")
	}
}

func TestEmbeddedInstanceIgnoresDefaultLanguageEnvWhenIsolated(t *testing.T) {
	t.Setenv("DEFAULT_LANGUAGE", "de")

	conn, err := OpenDB(":memory:")
	if err != nil {
		t.Fatalf("OpenDB: %v", err)
	}
	defer conn.Close()

	inst, err := New(Config{
		DB:                 conn,
		StaticFS:           testFS(),
		DisableEnvFallback: true,
	})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	h := inst.Handler()
	tok := setupAdmin(t, h)

	status := decode(t, doJSON(t, h, http.MethodGet, "/api/auth/status", nil, tok))
	if status["default_language"] != "" {
		t.Fatalf("status default_language = %v, want empty string", status["default_language"])
	}

	settings := decode(t, doJSON(t, h, http.MethodGet, "/api/settings", nil, tok))
	if settings["default_language_source"] == "env" {
		t.Fatalf("default_language_source = env, want non-env when DisableEnvFallback=true")
	}
	if settings["default_language"] != "" {
		t.Fatalf("settings default_language = %v, want empty string", settings["default_language"])
	}

	rec := doJSON(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_language": "fr"}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH default_language = %d: %s", rec.Code, rec.Body.String())
	}
	updated := decode(t, rec)
	if updated["default_language"] != "fr" || updated["default_language_source"] != "db" {
		t.Fatalf("updated settings = %+v", updated)
	}
}
