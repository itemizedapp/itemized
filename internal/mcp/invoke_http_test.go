package mcp

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"itemized/internal/api"
	"itemized/internal/auth"
	"itemized/internal/demo"
)

// headerRoundTripper adds fixed headers to every request.
type headerRoundTripper struct {
	headers map[string]string
	base    http.RoundTripper
}

func (t *headerRoundTripper) RoundTrip(req *http.Request) (*http.Response, error) {
	for k, v := range t.headers {
		req.Header.Set(k, v)
	}
	return t.base.RoundTrip(req)
}

// callListProductsOverMCP connects a real MCP client to the test server and
// calls the list_products tool, which invokes GET /api/products in-process.
// It returns the structured content as compact JSON.
func callListProductsOverMCP(t *testing.T, ts *httptest.Server, rt http.RoundTripper) string {
	t.Helper()
	ctx := context.Background()
	client := mcp.NewClient(&mcp.Implementation{Name: "test-client", Version: "1.0"}, nil)
	transport := &mcp.StreamableClientTransport{
		Endpoint:   ts.URL + "/mcp",
		HTTPClient: &http.Client{Transport: rt},
	}
	session, err := client.Connect(ctx, transport, nil)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer session.Close()

	res, err := session.CallTool(ctx, &mcp.CallToolParams{
		Name:      "list_products",
		Arguments: map[string]any{},
	})
	if err != nil {
		t.Fatalf("call list_products: %v", err)
	}
	if res.IsError {
		t.Fatalf("list_products returned error: %s", structuredJSON(t, res))
	}
	return structuredJSON(t, res)
}

// TestMCPInProcessCallBearerToken runs an in-process tool call through the
// real /mcp endpoint authenticated with a Bearer token.
func TestMCPInProcessCallBearerToken(t *testing.T) {
	srv, user := setupTestServer(t)
	srv.MCPHandler = NewHandler(srv)
	raw, _, err := srv.Auth.CreateSession(context.Background(), user.ID, auth.SessionKindBearer, "test", "127.0.0.1", auth.DefaultSessionTTL)
	if err != nil {
		t.Fatalf("create session: %v", err)
	}
	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	got := callListProductsOverMCP(t, ts, &bearerRoundTripper{token: raw, base: http.DefaultTransport})
	if !strings.Contains(got, `"Milk"`) {
		t.Fatalf("expected seeded product Milk in result, got %s", got)
	}
}

// TestMCPInProcessCallSessionCookie runs an in-process tool call through the
// real /mcp endpoint authenticated with a session cookie.
func TestMCPInProcessCallSessionCookie(t *testing.T) {
	srv, user := setupTestServer(t)
	srv.MCPHandler = NewHandler(srv)
	raw, _, err := srv.Auth.CreateSession(context.Background(), user.ID, auth.SessionKindCookie, "test", "127.0.0.1", auth.DefaultSessionTTL)
	if err != nil {
		t.Fatalf("create session: %v", err)
	}
	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	got := callListProductsOverMCP(t, ts, &headerRoundTripper{
		headers: map[string]string{"Cookie": auth.SessionCookieName + "=" + raw},
		base:    http.DefaultTransport,
	})
	if !strings.Contains(got, `"Milk"`) {
		t.Fatalf("expected seeded product Milk in result, got %s", got)
	}
}

// TestMCPInProcessCallHAHeaders runs an in-process tool call through the real
// /mcp endpoint authenticated with Home Assistant trusted-proxy headers.
func TestMCPInProcessCallHAHeaders(t *testing.T) {
	srv, _ := setupTestServer(t)
	srv.AuthMode = api.AuthModeHomeAssistant
	var err error
	if srv.HATrustedProxies, err = api.ParseTrustedProxies("127.0.0.1/32"); err != nil {
		t.Fatalf("parse proxies: %v", err)
	}
	srv.MCPHandler = NewHandler(srv)
	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	got := callListProductsOverMCP(t, ts, &headerRoundTripper{
		headers: map[string]string{
			"X-Remote-User-Id":     "ha-user-1",
			"X-Remote-User-Name":   "hauser",
			"X-Remote-User-Groups": "system-admin",
		},
		base: http.DefaultTransport,
	})
	if !strings.Contains(got, `"Milk"`) {
		t.Fatalf("expected seeded product Milk in result, got %s", got)
	}
}

// TestMCPInProcessCallDemoMode runs an in-process tool call through the real
// /mcp endpoint in demo mode, where the middleware injects the demo user.
func TestMCPInProcessCallDemoMode(t *testing.T) {
	srv, _ := setupTestServer(t)
	mgr, err := demo.NewManagerWithClock(srv.DB, time.Hour, func() time.Time {
		return time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	})
	if err != nil {
		t.Fatalf("demo manager: %v", err)
	}
	srv.EnableDemoMode(mgr)
	srv.MCPHandler = NewHandler(srv)
	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	// No credentials at all: demo mode authenticates every request as the
	// demo user. The demo seed replaces the test seed, so only success and a
	// non-empty product list are asserted.
	got := callListProductsOverMCP(t, ts, http.DefaultTransport)
	if !strings.Contains(got, `"products"`) {
		t.Fatalf("expected products in result, got %s", got)
	}
}
