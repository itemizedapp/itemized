package mcp

import (
	"context"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"itemized/internal/auth"
)

// TestMapRouteErrorStatuses unit-tests the status mapping of design
// decision 6 for every status class.
func TestMapRouteErrorStatuses(t *testing.T) {
	cases := []struct {
		name    string
		status  int
		body    string
		wantSub string
		wantNot string
	}{
		{"400 surfaces message", 400, `{"error":"invalid json"}`, "invalid json", ""},
		{"404 surfaces message", 404, `{"error":"product not found"}`, "product not found", ""},
		{"409 surfaces message", 409, `{"error":"no in-stock items to consume"}`, "no in-stock items to consume", ""},
		{"422 surfaces message", 422, `{"error":"name is required"}`, "name is required", ""},
		{"409 duplicate includes existing product", 409, `{"error":"A product named \"Milk\" already exists.","existing_product":{"id":1,"name":"Milk"}}`, "existing product ID 1", ""},
		{"401 is an authorization error", 401, `{"error":"unauthorized"}`, "authorization error", ""},
		{"403 is an authorization error", 403, `{"error":"admin required"}`, "authorization error", ""},
		{"500 is generic", 500, `{"error":"internal server error"}`, "failed due to an internal error", "internal server error"},
		{"502 is generic", 502, `bad gateway`, "failed due to an internal error", "bad gateway"},
		{"empty body falls back to status text", 404, ``, "Not Found", ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := mapRouteError("test_tool", tc.status, []byte(tc.body))
			if err == nil {
				t.Fatal("expected error")
			}
			if !strings.Contains(err.Error(), tc.wantSub) {
				t.Fatalf("expected error to contain %q, got: %v", tc.wantSub, err)
			}
			if tc.wantNot != "" && strings.Contains(err.Error(), tc.wantNot) {
				t.Fatalf("expected error not to contain %q, got: %v", tc.wantNot, err)
			}
		})
	}
}

// TestInvokeThroughRoutes exercises invoke end-to-end through the real
// in-process route table for each reachable status class.
func TestInvokeThroughRoutes(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	// 200: list products.
	var list struct {
		Products []struct {
			Name string `json:"name"`
		} `json:"products"`
	}
	if err := d.invoke(ctx, "test", http.MethodGet, "/api/products", nil, nil, &list); err != nil {
		t.Fatalf("invoke GET /api/products: %v", err)
	}
	if len(list.Products) != 1 || list.Products[0].Name != "Milk" {
		t.Fatalf("expected 1 product Milk, got %+v", list.Products)
	}

	// 201: create a product.
	var created struct {
		Product struct {
			ID int64 `json:"id"`
		} `json:"product"`
	}
	body := map[string]any{"name": "Cheese", "category_id": 1, "default_location_id": 1}
	if err := d.invoke(ctx, "test", http.MethodPost, "/api/products", nil, body, &created); err != nil {
		t.Fatalf("invoke POST /api/products: %v", err)
	}
	if created.Product.ID == 0 {
		t.Fatal("expected created product ID")
	}

	// 400: body that fails to decode into the handler's struct.
	err := d.invoke(ctx, "test", http.MethodPost, "/api/products", nil, map[string]any{"name": 123}, nil)
	if err == nil || !strings.Contains(err.Error(), "invalid json") {
		t.Fatalf("expected 400 invalid json, got: %v", err)
	}

	// 404: missing product.
	err = d.invoke(ctx, "test", http.MethodGet, "/api/products/999", nil, nil, nil)
	if err == nil || !strings.Contains(err.Error(), "product not found") {
		t.Fatalf("expected 404 product not found, got: %v", err)
	}

	// 409: duplicate product name includes the existing product's ID and name.
	err = d.invoke(ctx, "test", http.MethodPost, "/api/products", nil, map[string]any{"name": "Milk", "category_id": 1, "default_location_id": 1}, nil)
	if err == nil || !strings.Contains(err.Error(), "1") || !strings.Contains(err.Error(), "Milk") {
		t.Fatalf("expected 409 mentioning existing product ID 1 and name Milk, got: %v", err)
	}

	// 422: validation failure.
	err = d.invoke(ctx, "test", http.MethodPost, "/api/categories", nil, map[string]any{"name": "  "}, nil)
	if err == nil || !strings.Contains(err.Error(), "name is required") {
		t.Fatalf("expected 422 name is required, got: %v", err)
	}

	// 403: admin-only route as a member.
	member, err := srv.Auth.CreateUser(context.Background(), "member@test.local", "password123", auth.RoleMember)
	if err != nil {
		t.Fatalf("create member: %v", err)
	}
	err = d.invoke(authCtx(member), "test", http.MethodGet, "/api/users", nil, nil, nil)
	if err == nil || !strings.Contains(err.Error(), "authorization error") {
		t.Fatalf("expected 403 authorization error, got: %v", err)
	}

	// 500: internal failure (closed database) stays generic.
	if err := srv.DB.Close(); err != nil {
		t.Fatalf("close db: %v", err)
	}
	err = d.invoke(ctx, "test", http.MethodGet, "/api/products", url.Values{}, nil, nil)
	if err == nil || !strings.Contains(err.Error(), "failed due to an internal error") {
		t.Fatalf("expected generic 500 error, got: %v", err)
	}
	if strings.Contains(err.Error(), "internal server error") {
		t.Fatalf("expected 500 details to stay hidden, got: %v", err)
	}
}
