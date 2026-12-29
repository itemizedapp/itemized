package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"itemized/internal/db"
)

// TestDisableEnvFallbackIsolation verifies that process environment variables do
// not bleed into a server configured as an isolated embedded instance.
func TestDisableEnvFallbackIsolation(t *testing.T) {
	t.Setenv("BASE_URL", "https://env.example.com/")
	t.Setenv("OIDC_ISSUER", "https://oidc.env.example.com")
	t.Setenv("OIDC_CLIENT_ID", "env-client")
	t.Setenv("LLM_PROVIDER", "openai")
	t.Setenv("LLM_API_KEY", "env-secret")
	t.Setenv("TRUST_PROXY", "true")
	t.Setenv("TRUSTED_PROXIES", "10.0.0.1/32")

	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, nil)
	srv.DisableEnvFallback = true
	srv.BaseURLOverride = "https://managed.example.com/"
	srv.TrustProxy = false

	ctx := context.Background()
	req := httptest.NewRequest(http.MethodGet, "http://localhost/", nil)
	res := srv.resolveBaseURL(ctx, req)
	if res.URL != "https://managed.example.com" {
		t.Fatalf("resolveBaseURL URL = %q, want managed override", res.URL)
	}
	if res.Source != "managed" {
		t.Fatalf("resolveBaseURL Source = %q, want managed", res.Source)
	}

	if got := srv.getSetting(ctx, "oidc_issuer", "OIDC_ISSUER", ""); got != "" {
		t.Fatalf("oidc_issuer = %q, want empty when env fallback disabled", got)
	}
	if got := srv.getSetting(ctx, "oidc_client_id", "OIDC_CLIENT_ID", ""); got != "" {
		t.Fatalf("oidc_client_id = %q, want empty when env fallback disabled", got)
	}
	if got := srv.llmConfig(ctx).APIKey; got != "" {
		t.Fatalf("llm API key = %q, want empty when env fallback disabled", got)
	}
	if got := srv.llmConfig(ctx).Provider; got != "" {
		t.Fatalf("llm provider = %q, want empty when env fallback disabled", got)
	}
	if srv.TrustProxy {
		t.Fatalf("TRUST_PROXY env leaked into isolated server")
	}
	if len(srv.TrustedProxies) != 0 {
		t.Fatalf("TRUSTED_PROXIES env leaked into isolated server: %v", srv.TrustedProxies)
	}

	// Differing base_url updates are rejected with 409.
	body, _ := json.Marshal(map[string]any{"base_url": "https://other.example.com"})
	rec := httptest.NewRecorder()
	srv.handleUpdateSettings(rec, httptest.NewRequest(http.MethodPatch, "/api/settings", bytes.NewReader(body)))
	if rec.Code != http.StatusConflict {
		t.Fatalf("PATCH differing base_url = %d, want 409", rec.Code)
	}

	// Identical base_url updates are accepted (as a no-op).
	body, _ = json.Marshal(map[string]any{"base_url": "https://managed.example.com/"})
	rec = httptest.NewRecorder()
	srv.handleUpdateSettings(rec, httptest.NewRequest(http.MethodPatch, "/api/settings", bytes.NewReader(body)))
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH identical base_url = %d, want 200: %s", rec.Code, rec.Body.String())
	}
}

// TestEnvFallbackStillAppliesWhenEnabled documents that non-embedded servers keep
// reading process environment variables.
func TestEnvFallbackStillAppliesWhenEnabled(t *testing.T) {
	t.Setenv("BASE_URL", "https://env.example.com/")
	t.Setenv("OIDC_ISSUER", "https://oidc.env.example.com")

	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, nil)
	res := srv.resolveBaseURL(context.Background(), httptest.NewRequest(http.MethodGet, "http://localhost/", nil))
	if res.URL != "https://env.example.com" || res.Source != "env" {
		t.Fatalf("resolveBaseURL = %+v, want env fallback", res)
	}
	if got := srv.oidcConfig(context.Background(), nil).Issuer; got != "https://oidc.env.example.com" {
		t.Fatalf("oidc issuer = %q, want env value", got)
	}
}
