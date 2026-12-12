package api

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"itemized/internal/db"
	"itemized/internal/llm"
)

func llmOverrideServer(t *testing.T) (*Server, *sql.DB) {
	t.Helper()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	srv := NewServer(conn, nil)
	srv.LLMOverride = &llm.Config{
		Provider:     "openai",
		Model:        "gpt-4o-mini",
		ReceiptModel: "gpt-4o",
		APIKey:       "operator-secret",
		BaseURL:      "https://internal.llm.example.com",
	}
	return srv, conn
}

func decodeMap(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("decode response: %v (%s)", err, rec.Body.String())
	}
	return out
}

func TestLLMOverrideHidesSettingsAndStaysActive(t *testing.T) {
	srv, _ := llmOverrideServer(t)

	rec := httptest.NewRecorder()
	srv.handleGetSettings(rec, httptest.NewRequest(http.MethodGet, "/api/settings", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET settings = %d", rec.Code)
	}
	settings := decodeMap(t, rec)
	if settings["llm_managed"] != true {
		t.Fatalf("llm_managed = %v, want true", settings["llm_managed"])
	}
	for _, key := range []string{"llm_provider", "llm_model", "llm_receipt_model", "llm_base_url"} {
		if settings[key] != "" {
			t.Fatalf("%s = %v, want blank for managed config", key, settings[key])
		}
	}
	if settings["llm_has_api_key"] != true {
		t.Fatalf("llm_has_api_key = %v, want true", settings["llm_has_api_key"])
	}

	rec = httptest.NewRecorder()
	srv.handleAuthStatus(rec, httptest.NewRequest(http.MethodGet, "/api/auth/status", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET auth status = %d", rec.Code)
	}
	status := decodeMap(t, rec)
	if status["llm_enabled"] != true || status["receipt_scan_enabled"] != true {
		t.Fatalf("managed LLM features not active: %v", status)
	}
}

func TestLLMOverrideRejectsSettingMutations(t *testing.T) {
	srv, conn := llmOverrideServer(t)

	body, _ := json.Marshal(map[string]any{"llm_base_url": "https://evil.example.com"})
	rec := httptest.NewRecorder()
	srv.handleUpdateSettings(rec, httptest.NewRequest(http.MethodPatch, "/api/settings", bytes.NewReader(body)))
	if rec.Code != http.StatusForbidden {
		t.Fatalf("PATCH managed llm_base_url = %d, want 403: %s", rec.Code, rec.Body.String())
	}

	var count int
	if err := conn.QueryRow(`SELECT COUNT(1) FROM settings WHERE key LIKE 'llm_%'`).Scan(&count); err != nil {
		t.Fatalf("count settings: %v", err)
	}
	if count != 0 {
		t.Fatalf("managed override persisted %d llm_* settings, want 0", count)
	}

	testBody, _ := json.Marshal(map[string]any{"llm_provider": "openai", "llm_model": "gpt-4o-mini"})
	rec = httptest.NewRecorder()
	srv.handleTestLLMSettings(rec, httptest.NewRequest(http.MethodPost, "/api/settings/llm/test", bytes.NewReader(testBody)))
	if rec.Code != http.StatusForbidden {
		t.Fatalf("POST /api/settings/llm/test under LLMOverride = %d, want 403: %s", rec.Code, rec.Body.String())
	}
}
