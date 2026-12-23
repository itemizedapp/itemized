package mcp

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"itemized/internal/api"
	"itemized/internal/auth"
	"itemized/internal/db"
)

// setupTestServer creates an api.Server with an in-memory DB, an admin user,
// and some seed data for testing.
func setupTestServer(t *testing.T) (*api.Server, *auth.User) {
	t.Helper()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	srv := api.NewServer(conn, nil)

	// Create admin user directly via auth service.
	user, err := srv.Auth.SetupAdmin(context.Background(), "admin@test.local", "password123")
	if err != nil {
		t.Fatalf("setup admin: %v", err)
	}

	// Seed some test data.
	ctx := context.Background()
	now := "2026-01-01T00:00:00Z"

	// Category
	_, err = conn.ExecContext(ctx, `INSERT INTO categories (id, name, created_at, updated_at) VALUES (1, 'Dairy', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("seed category: %v", err)
	}

	// Location
	_, err = conn.ExecContext(ctx, `INSERT INTO locations (id, name, is_freezer, created_at, updated_at) VALUES (1, 'Fridge', 0, ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("seed location: %v", err)
	}

	// Product
	_, err = conn.ExecContext(ctx, `INSERT INTO products (id, name, category_id, default_location_id, created_at, updated_at) VALUES (1, 'Milk', 1, 1, ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("seed product: %v", err)
	}

	// Item (in stock)
	_, err = conn.ExecContext(ctx, `INSERT INTO items (id, product_id, location_id, purchased_on_date, due_on_date, created_at, updated_at) VALUES (1, 1, 1, '2026-01-01', '2026-01-08', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("seed item: %v", err)
	}

	return srv, user
}

// authCtx returns a context with the given user attached.
func authCtx(user *auth.User) context.Context {
	return auth.WithAuth(context.Background(), user, nil)
}

func TestListProductsTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv, demoMode: false}
	ctx := authCtx(user)

	_, out, err := d.listProducts(ctx, nil, listProductsInput{})
	if err != nil {
		t.Fatalf("listProducts: %v", err)
	}
	rl, ok := out.(*api.ListProductsResult)
	if !ok {
		t.Fatalf("expected *api.ListProductsResult, got %T", out)
	}
	if len(rl.Products) != 1 {
		t.Fatalf("expected 1 product, got %d", len(rl.Products))
	}
	if rl.Products[0].Name != "Milk" {
		t.Fatalf("expected product 'Milk', got %q", rl.Products[0].Name)
	}
}

func TestGetProductTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv, demoMode: false}
	ctx := authCtx(user)

	_, out, err := d.getProduct(ctx, nil, getProductInput{ID: 1})
	if err != nil {
		t.Fatalf("getProduct: %v", err)
	}
	gr, ok := out.(*api.GetProductResult)
	if !ok {
		t.Fatalf("expected *api.GetProductResult, got %T", out)
	}
	if gr.Product.Name != "Milk" {
		t.Fatalf("expected product 'Milk', got %q", gr.Product.Name)
	}
	if len(gr.Items) != 1 {
		t.Fatalf("expected 1 item, got %d", len(gr.Items))
	}
}

func TestGetProductNotFound(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv, demoMode: false}
	ctx := authCtx(user)

	_, _, err := d.getProduct(ctx, nil, getProductInput{ID: 999})
	if err == nil {
		t.Fatal("expected error for non-existent product")
	}
}

func TestListCategoriesTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv, demoMode: false}
	ctx := authCtx(user)

	_, out, err := d.listCategories(ctx, nil, struct{}{})
	if err != nil {
		t.Fatalf("listCategories: %v", err)
	}
	m, ok := out.(map[string]any)
	if !ok {
		t.Fatalf("expected map, got %T", out)
	}
	cats, ok := m["categories"].([]api.Category)
	if !ok {
		t.Fatalf("expected []api.Category, got %T", m["categories"])
	}
	if len(cats) != 1 || cats[0].Name != "Dairy" {
		t.Fatalf("expected 1 category 'Dairy', got %+v", cats)
	}
}

func TestListLocationsTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv, demoMode: false}
	ctx := authCtx(user)

	_, out, err := d.listLocations(ctx, nil, listLocationsInput{})
	if err != nil {
		t.Fatalf("listLocations: %v", err)
	}
	m, ok := out.(map[string]any)
	if !ok {
		t.Fatalf("expected map, got %T", out)
	}
	locs, ok := m["locations"].([]api.Location)
	if !ok {
		t.Fatalf("expected []api.Location, got %T", m["locations"])
	}
	if len(locs) != 1 || locs[0].Name != "Fridge" {
		t.Fatalf("expected 1 location 'Fridge', got %+v", locs)
	}
}

func TestSearchProductsTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv, demoMode: false}
	ctx := authCtx(user)

	_, out, err := d.searchProducts(ctx, nil, searchProductsInput{Query: "Milk"})
	if err != nil {
		t.Fatalf("searchProducts: %v", err)
	}
	rl, ok := out.(*api.ListProductsResult)
	if !ok {
		t.Fatalf("expected *api.ListProductsResult, got %T", out)
	}
	if len(rl.Products) != 1 {
		t.Fatalf("expected 1 product, got %d", len(rl.Products))
	}
}

func TestListItemsTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv, demoMode: false}
	ctx := authCtx(user)

	_, out, err := d.listItems(ctx, nil, listItemsInput{})
	if err != nil {
		t.Fatalf("listItems: %v", err)
	}
	m, ok := out.(map[string]any)
	if !ok {
		t.Fatalf("expected map, got %T", out)
	}
	items, ok := m["items"].([]api.Item)
	if !ok {
		t.Fatalf("expected []api.Item, got %T", m["items"])
	}
	if len(items) != 1 {
		t.Fatalf("expected 1 item, got %d", len(items))
	}
}

func TestConsumeItemTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv, demoMode: false}
	ctx := authCtx(user)

	_, out, err := d.consumeItem(ctx, nil, consumeItemInput{ItemID: 1, Reason: "used"})
	if err != nil {
		t.Fatalf("consumeItem: %v", err)
	}
	cr, ok := out.(*api.ConsumeItemResult)
	if !ok {
		t.Fatalf("expected *api.ConsumeItemResult, got %T", out)
	}
	if cr.AlreadyConsumed {
		t.Fatal("expected AlreadyConsumed=false")
	}
	if cr.Item.ConsumedOnDate == nil {
		t.Fatal("expected ConsumedOnDate to be set")
	}
}

func TestConsumeItemAlreadyConsumed(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv, demoMode: false}
	ctx := authCtx(user)

	// Consume once.
	_, _, err := d.consumeItem(ctx, nil, consumeItemInput{ItemID: 1, Reason: "used"})
	if err != nil {
		t.Fatalf("first consumeItem: %v", err)
	}

	// Consume again — should return already_consumed=true.
	_, out, err := d.consumeItem(ctx, nil, consumeItemInput{ItemID: 1, Reason: "used"})
	if err != nil {
		t.Fatalf("second consumeItem: %v", err)
	}
	cr, ok := out.(*api.ConsumeItemResult)
	if !ok {
		t.Fatalf("expected *api.ConsumeItemResult, got %T", out)
	}
	if !cr.AlreadyConsumed {
		t.Fatal("expected AlreadyConsumed=true")
	}
}

func TestConsumeItemInvalidReason(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv, demoMode: false}
	ctx := authCtx(user)

	_, _, err := d.consumeItem(ctx, nil, consumeItemInput{ItemID: 1, Reason: "invalid"})
	if err == nil {
		t.Fatal("expected error for invalid reason")
	}
}

func TestPurchaseItemTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv, demoMode: false}
	ctx := authCtx(user)

	_, out, err := d.purchaseItem(ctx, nil, purchaseItemInput{ProductID: 1, Quantity: 3})
	if err != nil {
		t.Fatalf("purchaseItem: %v", err)
	}
	m, ok := out.(map[string]any)
	if !ok {
		t.Fatalf("expected map, got %T", out)
	}
	items, ok := m["items"].([]api.Item)
	if !ok {
		t.Fatalf("expected []api.Item, got %T", m["items"])
	}
	if len(items) != 3 {
		t.Fatalf("expected 3 items, got %d", len(items))
	}
}

func TestListShoppingListTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv, demoMode: false}
	ctx := authCtx(user)

	_, out, err := d.listShoppingList(ctx, nil, struct{}{})
	if err != nil {
		t.Fatalf("listShoppingList: %v", err)
	}
	m, ok := out.(map[string]any)
	if !ok {
		t.Fatalf("expected map, got %T", out)
	}
	_ = m["items"] // may be empty, that's fine
}

func TestAddToShoppingListTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv, demoMode: false}
	ctx := authCtx(user)

	_, out, err := d.addToShoppingList(ctx, nil, addToShoppingListInput{ProductID: 1})
	if err != nil {
		t.Fatalf("addToShoppingList: %v", err)
	}
	m, ok := out.(map[string]any)
	if !ok {
		t.Fatalf("expected map, got %T", out)
	}
	_ = m["item"]
}

func TestRemoveFromShoppingListTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv, demoMode: false}
	ctx := authCtx(user)

	// Add first, then remove.
	_, _, err := d.addToShoppingList(ctx, nil, addToShoppingListInput{ProductID: 1})
	if err != nil {
		t.Fatalf("addToShoppingList: %v", err)
	}

	_, out, err := d.removeFromShoppingList(ctx, nil, removeFromShoppingListInput{ProductID: 1})
	if err != nil {
		t.Fatalf("removeFromShoppingList: %v", err)
	}
	result, ok := out.(*api.RemoveFromShoppingListResult)
	if !ok {
		t.Fatalf("expected *api.RemoveFromShoppingListResult, got %T", out)
	}
	_ = result
}

func TestGetSummaryTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv, demoMode: false}
	ctx := authCtx(user)

	_, out, err := d.getSummary(ctx, nil, struct{}{})
	if err != nil {
		t.Fatalf("getSummary: %v", err)
	}
	sr, ok := out.(*api.SummaryResult)
	if !ok {
		t.Fatalf("expected *api.SummaryResult, got %T", out)
	}
	if sr.Counts.AllProducts != 1 {
		t.Fatalf("expected 1 product in summary, got %d", sr.Counts.AllProducts)
	}
}

// --- Demo mode tests ---

func TestDemoModeReadOnlyToolsWork(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv, demoMode: true}
	ctx := authCtx(user)

	// Read-only tools should work in demo mode.
	_, _, err := d.listProducts(ctx, nil, listProductsInput{})
	if err != nil {
		t.Fatalf("listProducts in demo mode: %v", err)
	}

	_, _, err = d.getProduct(ctx, nil, getProductInput{ID: 1})
	if err != nil {
		t.Fatalf("getProduct in demo mode: %v", err)
	}

	_, _, err = d.listCategories(ctx, nil, struct{}{})
	if err != nil {
		t.Fatalf("listCategories in demo mode: %v", err)
	}

	_, _, err = d.listLocations(ctx, nil, listLocationsInput{})
	if err != nil {
		t.Fatalf("listLocations in demo mode: %v", err)
	}

	_, _, err = d.listItems(ctx, nil, listItemsInput{})
	if err != nil {
		t.Fatalf("listItems in demo mode: %v", err)
	}

	_, _, err = d.listShoppingList(ctx, nil, struct{}{})
	if err != nil {
		t.Fatalf("listShoppingList in demo mode: %v", err)
	}

	_, _, err = d.getSummary(ctx, nil, struct{}{})
	if err != nil {
		t.Fatalf("getSummary in demo mode: %v", err)
	}
}

func TestDemoModeMutatingToolsRejected(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv, demoMode: true}
	ctx := authCtx(user)

	// Mutating tools should be rejected in demo mode.
	_, _, err := d.consumeItem(ctx, nil, consumeItemInput{ItemID: 1})
	if err == nil || !strings.Contains(err.Error(), "demo mode") {
		t.Fatalf("expected demo mode error for consumeItem, got %v", err)
	}

	_, _, err = d.purchaseItem(ctx, nil, purchaseItemInput{ProductID: 1})
	if err == nil || !strings.Contains(err.Error(), "demo mode") {
		t.Fatalf("expected demo mode error for purchaseItem, got %v", err)
	}

	_, _, err = d.addToShoppingList(ctx, nil, addToShoppingListInput{ProductID: 1})
	if err == nil || !strings.Contains(err.Error(), "demo mode") {
		t.Fatalf("expected demo mode error for addToShoppingList, got %v", err)
	}

	_, _, err = d.removeFromShoppingList(ctx, nil, removeFromShoppingListInput{ProductID: 1})
	if err == nil || !strings.Contains(err.Error(), "demo mode") {
		t.Fatalf("expected demo mode error for removeFromShoppingList, got %v", err)
	}
}

// --- HTTP-level tests ---

func TestMCPRouteRegistration(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>test</body></html>")},
	}
	srv := api.NewServer(conn, spaFS)
	srv.MCPHandler = NewHandler(srv)
	h := srv.Handler()

	// Unauthenticated request to /mcp should be rejected.
	req := httptest.NewRequest(http.MethodPost, "/mcp", strings.NewReader(`{}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for unauthenticated /mcp, got %d", rec.Code)
	}
}

func TestMCPRouteWithAuth(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	spaFS := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>test</body></html>")},
	}
	srv := api.NewServer(conn, spaFS)
	srv.MCPHandler = NewHandler(srv)

	// Setup admin and get a bearer token.
	_, err = srv.Auth.SetupAdmin(context.Background(), "admin@test.local", "password123")
	if err != nil {
		t.Fatalf("setup admin: %v", err)
	}
	raw, _, err := srv.Auth.CreateSession(context.Background(), 1, auth.SessionKindBearer, "test", "127.0.0.1", auth.DefaultSessionTTL)
	if err != nil {
		t.Fatalf("create session: %v", err)
	}

	h := srv.Handler()

	// Send an initialize request.
	initReq := map[string]any{
		"jsonrpc": "2.0",
		"id":      1,
		"method":  "initialize",
		"params": map[string]any{
			"protocolVersion": "2025-03-26",
			"capabilities":    map[string]any{},
			"clientInfo":      map[string]any{"name": "test", "version": "1.0"},
		},
	}
	body, _ := json.Marshal(initReq)
	req := httptest.NewRequest(http.MethodPost, "/mcp", strings.NewReader(string(body)))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	req.Header.Set("Authorization", "Bearer "+raw)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	// Should not be 401 — the auth middleware should pass it through to the MCP handler.
	if rec.Code == http.StatusUnauthorized {
		t.Fatalf("expected non-401 for authenticated /mcp, got 401: %s", rec.Body.String())
	}
}

// --- MCP protocol-level test: tools/list through HTTP ---

func TestMCPToolsList(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := api.NewServer(conn, nil)
	srv.MCPHandler = NewHandler(srv)

	// Setup admin and get a bearer token.
	_, err = srv.Auth.SetupAdmin(context.Background(), "admin@test.local", "password123")
	if err != nil {
		t.Fatalf("setup admin: %v", err)
	}
	raw, _, err := srv.Auth.CreateSession(context.Background(), 1, auth.SessionKindBearer, "test", "127.0.0.1", auth.DefaultSessionTTL)
	if err != nil {
		t.Fatalf("create session: %v", err)
	}

	// Start a real HTTP server so the SDK client can connect.
	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	ctx := context.Background()
	client := mcp.NewClient(&mcp.Implementation{Name: "test-client", Version: "1.0"}, nil)

	transport := &mcp.StreamableClientTransport{
		Endpoint: ts.URL + "/mcp",
		HTTPClient: &http.Client{
			Transport: &bearerRoundTripper{token: raw, base: http.DefaultTransport},
		},
	}

	session, err := client.Connect(ctx, transport, nil)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer session.Close()

	result, err := session.ListTools(ctx, nil)
	if err != nil {
		t.Fatalf("list tools: %v", err)
	}

	expected := map[string]bool{
		"list_products": true, "get_product": true, "list_categories": true,
		"list_locations": true, "search_products": true, "list_items": true,
		"consume_item": true, "purchase_item": true, "list_shopping_list": true,
		"add_to_shopping_list": true, "remove_from_shopping_list": true,
		"get_summary": true,
	}

	if len(result.Tools) != 12 {
		t.Fatalf("expected 12 tools, got %d", len(result.Tools))
	}
	for _, tool := range result.Tools {
		if !expected[tool.Name] {
			t.Errorf("unexpected tool: %s", tool.Name)
		}
		delete(expected, tool.Name)
	}
	for name := range expected {
		t.Errorf("missing tool: %s", name)
	}
}

// bearerRoundTripper adds an Authorization header to every request.
type bearerRoundTripper struct {
	token string
	base  http.RoundTripper
}

func (t *bearerRoundTripper) RoundTrip(req *http.Request) (*http.Response, error) {
	req = req.Clone(req.Context())
	req.Header.Set("Authorization", "Bearer "+t.token)
	return t.base.RoundTrip(req)
}
