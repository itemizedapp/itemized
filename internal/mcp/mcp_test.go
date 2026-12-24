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
	d := &toolDeps{server: srv}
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
	d := &toolDeps{server: srv}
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
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	_, _, err := d.getProduct(ctx, nil, getProductInput{ID: 999})
	if err == nil || !strings.Contains(err.Error(), "product not found") {
		t.Fatalf("expected product not found error, got %v", err)
	}
}

func TestListCategoriesTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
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
	d := &toolDeps{server: srv}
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
	d := &toolDeps{server: srv}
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
	d := &toolDeps{server: srv}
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
	d := &toolDeps{server: srv}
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
	d := &toolDeps{server: srv}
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
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	_, _, err := d.consumeItem(ctx, nil, consumeItemInput{ItemID: 1, Reason: "invalid"})
	if err == nil || !strings.Contains(err.Error(), "invalid reason") {
		t.Fatalf("expected invalid reason error, got %v", err)
	}
}

func TestPurchaseItemTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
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
	d := &toolDeps{server: srv}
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
	d := &toolDeps{server: srv}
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
	d := &toolDeps{server: srv}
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
	d := &toolDeps{server: srv}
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
	d := &toolDeps{server: srv}
	srv.DemoMode = true // after construction, as main.go does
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
	d := &toolDeps{server: srv}
	srv.DemoMode = true // after construction, as main.go does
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

	// A session ID would bind later calls to the user who opened it.
	if id := session.ID(); id != "" {
		t.Fatalf("expected no MCP session ID, got %q", id)
	}

	result, err := session.ListTools(ctx, nil)
	if err != nil {
		t.Fatalf("list tools: %v", err)
	}

	expected := map[string]bool{
		"list_products": true, "get_product": true, "list_categories": true,
		"list_locations": true, "search_products": true, "list_items": true,
		"consume_item": true, "purchase_item": true, "list_shopping_list": true,
		"add_to_shopping_list": true, "remove_from_shopping_list": true,
		"get_summary":     true,
		"create_category": true, "get_category": true, "update_category": true, "delete_category": true,
		"create_location": true, "get_location": true, "update_location": true, "delete_location": true,
		"create_product": true, "update_product": true, "delete_product": true,
		"consume_next_item": true, "consume_all_items": true,
		"create_variant": true, "update_variant": true, "delete_variant": true,
		"create_barcode": true, "delete_barcode": true,
		"create_items": true, "update_item": true, "delete_item": true,
		"open_item": true, "transfer_item": true,
	}

	if len(result.Tools) != 35 {
		t.Fatalf("expected 35 tools, got %d", len(result.Tools))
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

// --- Product tools: create, update, delete ---

func TestCreateProductTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	_, out, err := d.createProduct(ctx, nil, createProductInput{
		Name:              "Cheese",
		CategoryID:        1,
		DefaultLocationID: 1,
	})
	if err != nil {
		t.Fatalf("createProduct: %v", err)
	}
	p, ok := out.(*api.Product)
	if !ok {
		t.Fatalf("expected *api.Product, got %T", out)
	}
	if p.ID == 0 {
		t.Fatal("expected assigned ID, got 0")
	}
	if p.Name != "Cheese" {
		t.Fatalf("expected name 'Cheese', got %q", p.Name)
	}
}

func TestCreateProductDuplicateName(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	// Product 1 'Milk' is already seeded.
	_, _, err := d.createProduct(ctx, nil, createProductInput{
		Name:              "Milk",
		CategoryID:        1,
		DefaultLocationID: 1,
	})
	if err == nil {
		t.Fatal("expected duplicate name error")
	}
	// Error must include the existing product's ID and name.
	if !strings.Contains(err.Error(), "1") || !strings.Contains(err.Error(), "Milk") {
		t.Fatalf("expected error to mention existing product ID 1 and name 'Milk', got: %v", err)
	}
}

func TestUpdateProductPartialPreservesFields(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	// Seed a product with many fields set via SQL for full control.
	now := "2026-01-01T00:00:00Z"
	dueDays := 7
	dueOpen := 3
	minVal := 2
	volVal := 1.5
	volUnit := "l"
	_, err := srv.DB.ExecContext(ctx, `
		INSERT INTO products (id, name, category_id, default_location_id,
			default_due_days, default_due_days_on_open, label_print_mode, minimum_value,
			use_item_names, use_item_measurements, volume_value, volume_unit,
			created_at, updated_at)
		VALUES (2, 'Yogurt', 1, 1, ?, ?, 'single', ?, 1, 0, ?, ?, ?, ?)
	`, dueDays, dueOpen, minVal, volVal, volUnit, now, now)
	if err != nil {
		t.Fatalf("seed product: %v", err)
	}

	// Update ONLY the name — everything else must be preserved.
	_, out, err := d.updateProduct(ctx, nil, map[string]any{
		"id":   float64(2),
		"name": "Greek Yogurt",
	})
	if err != nil {
		t.Fatalf("updateProduct: %v", err)
	}
	p, ok := out.(*api.Product)
	if !ok {
		t.Fatalf("expected *api.Product, got %T", out)
	}
	if p.Name != "Greek Yogurt" {
		t.Fatalf("expected name 'Greek Yogurt', got %q", p.Name)
	}

	// Verify via the get_product tool that all other fields are preserved.
	_, gout, err := d.getProduct(ctx, nil, getProductInput{ID: 2})
	if err != nil {
		t.Fatalf("getProduct: %v", err)
	}
	gr := gout.(*api.GetProductResult)
	gp := gr.Product
	if gp.CategoryID != 1 {
		t.Errorf("category_id: expected 1, got %d", gp.CategoryID)
	}
	if gp.DefaultLocationID != 1 {
		t.Errorf("default_location_id: expected 1, got %d", gp.DefaultLocationID)
	}
	if gp.DefaultDueDays == nil || *gp.DefaultDueDays != 7 {
		t.Errorf("default_due_days: expected 7, got %v", gp.DefaultDueDays)
	}
	if gp.DefaultDueDaysOnOpen == nil || *gp.DefaultDueDaysOnOpen != 3 {
		t.Errorf("default_due_days_on_open: expected 3, got %v", gp.DefaultDueDaysOnOpen)
	}
	if gp.LabelPrintMode != "single" {
		t.Errorf("label_print_mode: expected 'single', got %q", gp.LabelPrintMode)
	}
	if gp.MinimumValue == nil || *gp.MinimumValue != 2 {
		t.Errorf("minimum_value: expected 2, got %v", gp.MinimumValue)
	}
	if !gp.UseItemNames {
		t.Error("use_item_names: expected true")
	}
	if gp.UseItemMeasurements {
		t.Error("use_item_measurements: expected false")
	}
	if gp.VolumeValue == nil || *gp.VolumeValue != 1.5 {
		t.Errorf("volume_value: expected 1.5, got %v", gp.VolumeValue)
	}
	if gp.VolumeUnit == nil || *gp.VolumeUnit != "l" {
		t.Errorf("volume_unit: expected 'l', got %v", gp.VolumeUnit)
	}
}

func TestUpdateProductNullClearsField(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	// Seed a product with default_due_days set.
	now := "2026-01-01T00:00:00Z"
	_, err := srv.DB.ExecContext(ctx, `
		INSERT INTO products (id, name, category_id, default_location_id, default_due_days, created_at, updated_at)
		VALUES (2, 'Butter', 1, 1, 14, ?, ?)
	`, now, now)
	if err != nil {
		t.Fatalf("seed product: %v", err)
	}

	// Clear default_due_days with explicit null.
	_, _, err = d.updateProduct(ctx, nil, map[string]any{
		"id":               float64(2),
		"default_due_days": nil,
	})
	if err != nil {
		t.Fatalf("updateProduct: %v", err)
	}

	_, gout, err := d.getProduct(ctx, nil, getProductInput{ID: 2})
	if err != nil {
		t.Fatalf("getProduct: %v", err)
	}
	gr := gout.(*api.GetProductResult)
	if gr.Product.DefaultDueDays != nil {
		t.Errorf("expected default_due_days to be cleared (nil), got %v", *gr.Product.DefaultDueDays)
	}
	// Name should be unchanged.
	if gr.Product.Name != "Butter" {
		t.Errorf("expected name 'Butter', got %q", gr.Product.Name)
	}
}

func TestUpdateProductDuplicateName(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	// Rename product 1 'Milk' to a name that conflicts with a new product.
	now := "2026-01-01T00:00:00Z"
	_, err := srv.DB.ExecContext(ctx, `
		INSERT INTO products (id, name, category_id, default_location_id, created_at, updated_at)
		VALUES (2, 'Cheese', 1, 1, ?, ?)
	`, now, now)
	if err != nil {
		t.Fatalf("seed product: %v", err)
	}

	_, _, err = d.updateProduct(ctx, nil, map[string]any{
		"id":   float64(1),
		"name": "Cheese",
	})
	if err == nil {
		t.Fatal("expected duplicate name error")
	}
	if !strings.Contains(err.Error(), "2") || !strings.Contains(err.Error(), "Cheese") {
		t.Fatalf("expected error to mention existing product ID 2 and name 'Cheese', got: %v", err)
	}
}

func TestUpdateProductNotFound(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	_, _, err := d.updateProduct(ctx, nil, map[string]any{
		"id":   float64(999),
		"name": "Ghost",
	})
	if err == nil {
		t.Fatal("expected not-found error")
	}
	if !strings.Contains(err.Error(), "not found") {
		t.Fatalf("expected 'not found' in error, got: %v", err)
	}
}

func TestDeleteProductTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	_, out, err := d.deleteProduct(ctx, nil, deleteProductInput{ID: 1})
	if err != nil {
		t.Fatalf("deleteProduct: %v", err)
	}
	m, ok := out.(map[string]any)
	if !ok {
		t.Fatalf("expected map, got %T", out)
	}
	if m["deleted"] != true {
		t.Fatalf("expected deleted=true, got %v", m["deleted"])
	}

	// Verify the product is gone.
	_, _, err = d.getProduct(ctx, nil, getProductInput{ID: 1})
	if err == nil {
		t.Fatal("expected product to be deleted")
	}
}

func TestDeleteProductNotFound(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	_, _, err := d.deleteProduct(ctx, nil, deleteProductInput{ID: 999})
	if err == nil {
		t.Fatal("expected not-found error")
	}
	if !strings.Contains(err.Error(), "not found") {
		t.Fatalf("expected 'not found' in error, got: %v", err)
	}
}

// --- Product-level consume tools ---

func TestConsumeNextItemTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	// Item 1 (product 1, in stock) is seeded.
	_, out, err := d.consumeNextItem(ctx, nil, consumeNextItemInput{ProductID: 1})
	if err != nil {
		t.Fatalf("consumeNextItem: %v", err)
	}
	result, ok := out.(*api.ConsumeNextItemResult)
	if !ok {
		t.Fatalf("expected *api.ConsumeNextItemResult, got %T", out)
	}
	if result.Item == nil || result.Item.ID != 1 {
		t.Fatalf("expected item ID 1, got %+v", result.Item)
	}
	if result.Item.ConsumedOnDate == nil {
		t.Fatal("expected ConsumedOnDate to be set")
	}
	if result.Previous == nil || result.Previous.ID != 1 {
		t.Fatalf("expected previous item ID 1, got %+v", result.Previous)
	}
	if result.Previous.ConsumedOnDate != nil {
		t.Fatal("expected previous item to be unconsumed")
	}

	// Second call should fail — no more in-stock items.
	_, _, err = d.consumeNextItem(ctx, nil, consumeNextItemInput{ProductID: 1})
	if err == nil {
		t.Fatal("expected 'no in-stock items' error on second call")
	}
	if !strings.Contains(err.Error(), "no in-stock items to consume") {
		t.Fatalf("expected 'no in-stock items to consume', got: %v", err)
	}
}

func TestConsumeNextItemProductNotFound(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	_, _, err := d.consumeNextItem(ctx, nil, consumeNextItemInput{ProductID: 999})
	if err == nil {
		t.Fatal("expected product not found error")
	}
	if !strings.Contains(err.Error(), "product not found") {
		t.Fatalf("expected 'product not found', got: %v", err)
	}
}

func TestConsumeAllItemsTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	// Seed two more in-stock items for product 1 (item 1 already exists).
	now := "2026-01-01T00:00:00Z"
	_, err := srv.DB.ExecContext(ctx, `
		INSERT INTO items (id, product_id, location_id, purchased_on_date, due_on_date, created_at, updated_at)
		VALUES (2, 1, 1, '2026-01-02', '2026-01-09', ?, ?),
		       (3, 1, 1, '2026-01-03', '2026-01-10', ?, ?)
	`, now, now, now, now)
	if err != nil {
		t.Fatalf("seed items: %v", err)
	}

	_, out, err := d.consumeAllItems(ctx, nil, consumeAllItemsInput{ProductID: 1, Reason: "spoiled"})
	if err != nil {
		t.Fatalf("consumeAllItems: %v", err)
	}
	result, ok := out.(*api.ConsumeAllItemsResult)
	if !ok {
		t.Fatalf("expected *api.ConsumeAllItemsResult, got %T", out)
	}
	if result.ConsumedCount != 3 {
		t.Fatalf("expected consumed_count 3, got %d", result.ConsumedCount)
	}
	if len(result.Items) != 3 {
		t.Fatalf("expected 3 items, got %d", len(result.Items))
	}
	for _, item := range result.Items {
		if item.ConsumedReason == nil || *item.ConsumedReason != "spoiled" {
			t.Errorf("expected reason 'spoiled' for item %d, got %v", item.ID, item.ConsumedReason)
		}
	}
}

func TestConsumeAllItemsNoStock(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	// Consume the one seeded item first.
	_, _, err := d.consumeNextItem(ctx, nil, consumeNextItemInput{ProductID: 1})
	if err != nil {
		t.Fatalf("consumeNextItem: %v", err)
	}

	// Now consume_all should fail.
	_, _, err = d.consumeAllItems(ctx, nil, consumeAllItemsInput{ProductID: 1})
	if err == nil {
		t.Fatal("expected 'no in-stock items' error")
	}
	if !strings.Contains(err.Error(), "no in-stock items to consume") {
		t.Fatalf("expected 'no in-stock items to consume', got: %v", err)
	}
}

// --- Demo mode: all five new mutating tools rejected ---

func TestDemoModeProductToolsRejected(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	srv.DemoMode = true // after construction, as main.go does
	ctx := authCtx(user)

	_, _, err := d.createProduct(ctx, nil, createProductInput{Name: "X", CategoryID: 1, DefaultLocationID: 1})
	if err == nil || !strings.Contains(err.Error(), "disabled in demo mode") {
		t.Fatalf("expected demo mode error for createProduct, got %v", err)
	}

	_, _, err = d.updateProduct(ctx, nil, map[string]any{"id": float64(1), "name": "X"})
	if err == nil || !strings.Contains(err.Error(), "disabled in demo mode") {
		t.Fatalf("expected demo mode error for updateProduct, got %v", err)
	}

	_, _, err = d.deleteProduct(ctx, nil, deleteProductInput{ID: 1})
	if err == nil || !strings.Contains(err.Error(), "disabled in demo mode") {
		t.Fatalf("expected demo mode error for deleteProduct, got %v", err)
	}

	_, _, err = d.consumeNextItem(ctx, nil, consumeNextItemInput{ProductID: 1})
	if err == nil || !strings.Contains(err.Error(), "disabled in demo mode") {
		t.Fatalf("expected demo mode error for consumeNextItem, got %v", err)
	}

	_, _, err = d.consumeAllItems(ctx, nil, consumeAllItemsInput{ProductID: 1})
	if err == nil || !strings.Contains(err.Error(), "disabled in demo mode") {
		t.Fatalf("expected demo mode error for consumeAllItems, got %v", err)
	}
}

// --- Item tools tests ---

func TestCreateItemsTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	_, out, err := d.createItems(ctx, nil, createItemsInput{ProductID: 1, Quantity: 2})
	if err != nil {
		t.Fatalf("createItems: %v", err)
	}
	m, ok := out.(map[string]any)
	if !ok {
		t.Fatalf("expected map, got %T", out)
	}
	items, ok := m["items"].([]api.Item)
	if !ok {
		t.Fatalf("expected []api.Item, got %T", m["items"])
	}
	if len(items) != 2 {
		t.Fatalf("expected 2 items, got %d", len(items))
	}
	for _, it := range items {
		if it.ProductID != 1 {
			t.Fatalf("expected product 1, got %d", it.ProductID)
		}
		if it.LocationID == nil || *it.LocationID != 1 {
			t.Fatalf("expected default location 1 applied, got %v", it.LocationID)
		}
	}
}

func TestCreateItemsToolProductNotFound(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	_, _, err := d.createItems(ctx, nil, createItemsInput{ProductID: 999})
	if err == nil || !strings.Contains(err.Error(), "product not found") {
		t.Fatalf("expected product not found error, got %v", err)
	}
}

// TestUpdateItemLifecycleOnlySkipsRequiredCustomFields verifies that a
// lifecycle-only patch (design decision 4) skips required-custom-field
// validation: the handler drops the client-sent "id" key before the check, so
// an item with an unset required field can still be opened or restored.
func TestUpdateItemLifecycleOnlySkipsRequiredCustomFields(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)
	now := "2026-01-01T00:00:00Z"

	// Required item-scoped field on category 1; seeded item 1 has no value.
	if _, err := srv.DB.ExecContext(ctx, `INSERT INTO category_custom_fields (category_id, key, name, scope, field_type, required, created_at, updated_at) VALUES (1, 'tested', 'Tested', 'item', 'boolean', 1, ?, ?)`, now, now); err != nil {
		t.Fatalf("seed required field: %v", err)
	}

	_, _, err := d.updateItem(ctx, nil, map[string]any{"id": float64(1), "opened_on_date": "2026-01-02"})
	if err != nil {
		t.Fatalf("lifecycle-only update with unset required field: %v", err)
	}
	var opened string
	if err := srv.DB.QueryRowContext(ctx, `SELECT opened_on_date FROM items WHERE id = 1`).Scan(&opened); err != nil {
		t.Fatalf("load item: %v", err)
	}
	if opened != "2026-01-02" {
		t.Fatalf("expected opened_on_date 2026-01-02, got %q", opened)
	}
}

func TestUpdateItemPartialPreservesFields(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	// Give item 1 measurements so preservation is observable.
	if _, err := srv.DB.ExecContext(ctx, `UPDATE items SET volume_value = 1.5, volume_unit = 'l', weight_value = 2, weight_unit = 'kg' WHERE id = 1`); err != nil {
		t.Fatalf("seed measurements: %v", err)
	}

	// Change ONLY notes; every other field must keep its value (task 8.2).
	_, out, err := d.updateItem(ctx, nil, map[string]any{"id": float64(1), "notes": "new notes"})
	if err != nil {
		t.Fatalf("updateItem: %v", err)
	}
	m, ok := out.(map[string]any)
	if !ok {
		t.Fatalf("expected map, got %T", out)
	}
	item, ok := m["item"].(*api.Item)
	if !ok {
		t.Fatalf("expected *api.Item, got %T", m["item"])
	}
	if item.Notes == nil || *item.Notes != "new notes" {
		t.Fatalf("expected notes updated, got %v", item.Notes)
	}
	if item.LocationID == nil || *item.LocationID != 1 {
		t.Fatalf("expected location_id preserved as 1, got %v", item.LocationID)
	}
	if item.DueOnDate == nil || *item.DueOnDate != "2026-01-08" {
		t.Fatalf("expected due_on_date preserved, got %v", item.DueOnDate)
	}
	if item.PurchasedOnDate == nil || *item.PurchasedOnDate != "2026-01-01" {
		t.Fatalf("expected purchased_on_date preserved, got %v", item.PurchasedOnDate)
	}
	if item.VolumeValue == nil || *item.VolumeValue != 1.5 || item.VolumeUnit == nil || *item.VolumeUnit != "l" {
		t.Fatalf("expected volume measurement preserved, got %v %v", item.VolumeValue, item.VolumeUnit)
	}
	if item.WeightValue == nil || *item.WeightValue != 2 || item.WeightUnit == nil || *item.WeightUnit != "kg" {
		t.Fatalf("expected weight measurement preserved, got %v %v", item.WeightValue, item.WeightUnit)
	}

	// Verify the partial update persisted via the shared read path.
	items, err := srv.ListItems(ctx, api.ListItemsParams{Status: "all"})
	if err != nil {
		t.Fatalf("listItems: %v", err)
	}
	if len(items) != 1 {
		t.Fatalf("expected 1 item, got %d", len(items))
	}
	if items[0].Notes == nil || *items[0].Notes != "new notes" {
		t.Fatalf("expected persisted notes, got %v", items[0].Notes)
	}
	if items[0].DueOnDate == nil || *items[0].DueOnDate != "2026-01-08" {
		t.Fatalf("expected persisted due_on_date, got %v", items[0].DueOnDate)
	}
	if items[0].LocationID == nil || *items[0].LocationID != 1 {
		t.Fatalf("expected persisted location_id, got %v", items[0].LocationID)
	}
}

func TestUpdateItemNullClearsField(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	// Spec scenario "Null clears a field": explicit null clears due_on_date.
	_, out, err := d.updateItem(ctx, nil, map[string]any{"id": float64(1), "due_on_date": nil})
	if err != nil {
		t.Fatalf("updateItem: %v", err)
	}
	item := out.(map[string]any)["item"].(*api.Item)
	if item.DueOnDate != nil {
		t.Fatalf("expected due_on_date cleared, got %q", *item.DueOnDate)
	}
	// Other fields are preserved.
	if item.PurchasedOnDate == nil || *item.PurchasedOnDate != "2026-01-01" {
		t.Fatalf("expected purchased_on_date preserved, got %v", item.PurchasedOnDate)
	}
	if item.LocationID == nil || *item.LocationID != 1 {
		t.Fatalf("expected location_id preserved, got %v", item.LocationID)
	}
}

func TestDeleteItemTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	_, out, err := d.deleteItem(ctx, nil, itemIDInput{ID: 1})
	if err != nil {
		t.Fatalf("deleteItem: %v", err)
	}
	m, ok := out.(map[string]any)
	if !ok {
		t.Fatalf("expected map, got %T", out)
	}
	if m["deleted"] != true {
		t.Fatalf("expected deleted=true, got %v", m["deleted"])
	}

	items, err := srv.ListItems(ctx, api.ListItemsParams{Status: "all"})
	if err != nil {
		t.Fatalf("listItems: %v", err)
	}
	if len(items) != 0 {
		t.Fatalf("expected no items after delete, got %d", len(items))
	}
}

func TestDeleteItemToolNotFound(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	_, _, err := d.deleteItem(ctx, nil, itemIDInput{ID: 999})
	if err == nil || !strings.Contains(err.Error(), "item not found") {
		t.Fatalf("expected item not found error, got %v", err)
	}
}

func TestOpenItemTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	// Make the due-date recalculation observable: clear the existing due date
	// and give the product a due-days-on-open rule.
	if _, err := srv.DB.ExecContext(ctx, `UPDATE items SET due_on_date = NULL WHERE id = 1`); err != nil {
		t.Fatalf("clear due date: %v", err)
	}
	if _, err := srv.DB.ExecContext(ctx, `UPDATE products SET default_due_days_on_open = 3 WHERE id = 1`); err != nil {
		t.Fatalf("set default_due_days_on_open: %v", err)
	}

	_, out, err := d.openItem(ctx, nil, itemIDInput{ID: 1})
	if err != nil {
		t.Fatalf("openItem: %v", err)
	}
	m, ok := out.(map[string]any)
	if !ok {
		t.Fatalf("expected map, got %T", out)
	}
	item := m["item"].(*api.Item)
	prev := m["previous"].(*api.Item)
	if m["already_opened"] != false {
		t.Fatalf("expected already_opened=false, got %v", m["already_opened"])
	}
	if prev.OpenedOnDate != nil {
		t.Fatalf("expected previous item not opened, got %v", prev.OpenedOnDate)
	}
	if item.OpenedOnDate == nil {
		t.Fatal("expected opened_on_date to be set")
	}
	if item.DueOnDate == nil {
		t.Fatal("expected due date to be recalculated")
	}
	// The recalculated due date is the opened date plus default_due_days_on_open.
	if *item.DueOnDate <= *item.OpenedOnDate {
		t.Fatalf("expected due date after opened date, got opened %q due %q", *item.OpenedOnDate, *item.DueOnDate)
	}

	// A second call reports already_opened.
	_, out2, err := d.openItem(ctx, nil, itemIDInput{ID: 1})
	if err != nil {
		t.Fatalf("second openItem: %v", err)
	}
	m2 := out2.(map[string]any)
	if m2["already_opened"] != true {
		t.Fatalf("expected already_opened=true on second call, got %v", m2["already_opened"])
	}
}

func TestTransferItemTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	now := "2026-01-01T00:00:00Z"
	if _, err := srv.DB.ExecContext(ctx, `INSERT INTO locations (id, name, is_freezer, created_at, updated_at) VALUES (2, 'Pantry', 0, ?, ?)`, now, now); err != nil {
		t.Fatalf("seed location 2: %v", err)
	}

	_, out, err := d.transferItem(ctx, nil, transferItemInput{ID: 1, LocationID: 2})
	if err != nil {
		t.Fatalf("transferItem: %v", err)
	}
	m, ok := out.(map[string]any)
	if !ok {
		t.Fatalf("expected map, got %T", out)
	}
	item := m["item"].(*api.Item)
	prev := m["previous"].(*api.Item)
	if item.LocationID == nil || *item.LocationID != 2 {
		t.Fatalf("expected item moved to location 2, got %v", item.LocationID)
	}
	if prev.LocationID == nil || *prev.LocationID != 1 {
		t.Fatalf("expected previous location 1, got %v", prev.LocationID)
	}
}

func TestTransferItemToolUnknownLocation(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	_, _, err := d.transferItem(ctx, nil, transferItemInput{ID: 1, LocationID: 999})
	if err == nil || !strings.Contains(err.Error(), "not found") {
		t.Fatalf("expected not found error, got %v", err)
	}
}

func TestDemoModeItemToolsRejected(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	srv.DemoMode = true // after construction, as main.go does
	ctx := authCtx(user)

	_, _, err := d.createItems(ctx, nil, createItemsInput{ProductID: 1})
	if err == nil || !strings.Contains(err.Error(), "disabled in demo mode") {
		t.Fatalf("expected demo mode error for createItems, got %v", err)
	}

	_, _, err = d.updateItem(ctx, nil, map[string]any{"id": float64(1), "notes": "x"})
	if err == nil || !strings.Contains(err.Error(), "disabled in demo mode") {
		t.Fatalf("expected demo mode error for updateItem, got %v", err)
	}

	_, _, err = d.deleteItem(ctx, nil, itemIDInput{ID: 1})
	if err == nil || !strings.Contains(err.Error(), "disabled in demo mode") {
		t.Fatalf("expected demo mode error for deleteItem, got %v", err)
	}

	_, _, err = d.openItem(ctx, nil, itemIDInput{ID: 1})
	if err == nil || !strings.Contains(err.Error(), "disabled in demo mode") {
		t.Fatalf("expected demo mode error for openItem, got %v", err)
	}

	_, _, err = d.transferItem(ctx, nil, transferItemInput{ID: 1, LocationID: 1})
	if err == nil || !strings.Contains(err.Error(), "disabled in demo mode") {
		t.Fatalf("expected demo mode error for transferItem, got %v", err)
	}
}

// --- Variant & barcode tool tests ---

// mustCreateVariantTool creates a variant under product 1 via the
// create_variant handler, with a volume measurement of 1.5 l.
func mustCreateVariantTool(t *testing.T, d *toolDeps, ctx context.Context, name string) *api.Variant {
	t.Helper()
	vol := 1.5
	unit := "l"
	_, out, err := d.createVariant(ctx, nil, createVariantInput{
		ProductID:   1,
		Name:        name,
		VolumeValue: &vol,
		VolumeUnit:  &unit,
	})
	if err != nil {
		t.Fatalf("createVariant: %v", err)
	}
	v, ok := out.(*api.Variant)
	if !ok {
		t.Fatalf("expected *api.Variant, got %T", out)
	}
	return v
}

func TestCreateVariantTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	vol := 1.5
	unit := "l"
	_, out, err := d.createVariant(ctx, nil, createVariantInput{
		ProductID:   1,
		Name:        "Whole Milk",
		VolumeValue: &vol,
		VolumeUnit:  &unit,
		Barcodes:    []api.BarcodeInput{{Barcode: "8712345678901", DefaultQuantity: 2}},
	})
	if err != nil {
		t.Fatalf("createVariant: %v", err)
	}
	v, ok := out.(*api.Variant)
	if !ok {
		t.Fatalf("expected *api.Variant, got %T", out)
	}
	if v.ID == 0 {
		t.Fatal("expected an assigned variant ID")
	}
	if v.ProductID != 1 {
		t.Fatalf("expected product_id 1, got %d", v.ProductID)
	}
	if v.Name != "Whole Milk" {
		t.Fatalf("expected name 'Whole Milk', got %q", v.Name)
	}
	if v.VolumeValue == nil || *v.VolumeValue != 1.5 || v.VolumeUnit == nil || *v.VolumeUnit != "l" {
		t.Fatalf("expected volume 1.5 l, got %+v", v)
	}
	if len(v.Barcodes) != 1 || v.Barcodes[0].Barcode != "8712345678901" || v.Barcodes[0].DefaultQuantity != 2 {
		t.Fatalf("expected 1 barcode with default_quantity 2, got %+v", v.Barcodes)
	}
}

func TestUpdateVariantPartialPreservesMeasurements(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	v := mustCreateVariantTool(t, d, ctx, "Original")

	// Change ONLY the name; every other field must keep its value.
	_, _, err := d.updateVariant(ctx, nil, map[string]any{"id": float64(v.ID), "name": "Renamed"})
	if err != nil {
		t.Fatalf("updateVariant: %v", err)
	}
	got, err := srv.GetVariant(ctx, v.ID)
	if err != nil {
		t.Fatalf("GetVariant: %v", err)
	}
	if got.Name != "Renamed" {
		t.Fatalf("expected name 'Renamed', got %q", got.Name)
	}
	if got.VolumeValue == nil || *got.VolumeValue != 1.5 || got.VolumeUnit == nil || *got.VolumeUnit != "l" {
		t.Fatalf("expected measurements preserved, got %+v", got)
	}
}

func TestUpdateVariantBlankNameRejected(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	v := mustCreateVariantTool(t, d, ctx, "Original")

	_, _, err := d.updateVariant(ctx, nil, map[string]any{"id": float64(v.ID), "name": "   "})
	if err == nil {
		t.Fatal("expected error for blank name")
	}
	got, gerr := srv.GetVariant(ctx, v.ID)
	if gerr != nil {
		t.Fatalf("GetVariant: %v", gerr)
	}
	if got.Name != "Original" {
		t.Fatalf("expected variant unchanged, got name %q", got.Name)
	}
	if got.VolumeValue == nil || *got.VolumeValue != 1.5 {
		t.Fatalf("expected measurements unchanged, got %+v", got)
	}
}

func TestUpdateVariantNullClearsMeasurement(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	v := mustCreateVariantTool(t, d, ctx, "Original")

	// Explicit null clears the nullable measurement fields (value and unit
	// are cleared together: a unit without a value fails validation).
	_, _, err := d.updateVariant(ctx, nil, map[string]any{
		"id":           float64(v.ID),
		"volume_value": nil,
		"volume_unit":  nil,
	})
	if err != nil {
		t.Fatalf("updateVariant: %v", err)
	}
	got, err := srv.GetVariant(ctx, v.ID)
	if err != nil {
		t.Fatalf("GetVariant: %v", err)
	}
	if got.VolumeValue != nil || got.VolumeUnit != nil {
		t.Fatalf("expected volume cleared, got %+v", got)
	}
	if got.Name != "Original" {
		t.Fatalf("expected name preserved, got %q", got.Name)
	}
}

func TestUpdateVariantNotFound(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	_, _, err := d.updateVariant(ctx, nil, map[string]any{"id": float64(999), "name": "X"})
	if err == nil || !strings.Contains(err.Error(), "variant not found") {
		t.Fatalf("expected variant not found error, got %v", err)
	}
}

func TestDeleteVariantTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	v := mustCreateVariantTool(t, d, ctx, "ToDelete")
	_, out, err := d.createBarcode(ctx, nil, createBarcodeInput{VariantID: v.ID, Barcode: "5411234567890"})
	if err != nil {
		t.Fatalf("createBarcode: %v", err)
	}
	bc := out.(*api.Barcode)

	_, _, err = d.deleteVariant(ctx, nil, deleteVariantInput{ID: v.ID})
	if err != nil {
		t.Fatalf("deleteVariant: %v", err)
	}

	// The variant is gone.
	if _, err := srv.GetVariant(ctx, v.ID); err == nil {
		t.Fatal("expected variant to be deleted")
	}
	// Its barcodes are deleted with it (ON DELETE CASCADE).
	var n int
	if err := srv.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM barcodes WHERE id = ?`, bc.ID).Scan(&n); err != nil {
		t.Fatalf("count barcodes: %v", err)
	}
	if n != 0 {
		t.Fatalf("expected barcode to be cascade-deleted, got %d rows", n)
	}

	// Deleting again returns a not-found error.
	_, _, err = d.deleteVariant(ctx, nil, deleteVariantInput{ID: v.ID})
	if err == nil || !strings.Contains(err.Error(), "variant not found") {
		t.Fatalf("expected variant not found error, got %v", err)
	}
}

func TestCreateBarcodeTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	v := mustCreateVariantTool(t, d, ctx, "Barcoded")

	_, out, err := d.createBarcode(ctx, nil, createBarcodeInput{VariantID: v.ID, Barcode: "987654321"})
	if err != nil {
		t.Fatalf("createBarcode: %v", err)
	}
	b, ok := out.(*api.Barcode)
	if !ok {
		t.Fatalf("expected *api.Barcode, got %T", out)
	}
	if b.ID == 0 {
		t.Fatal("expected an assigned barcode ID")
	}
	if b.VariantID != v.ID {
		t.Fatalf("expected variant_id %d, got %d", v.ID, b.VariantID)
	}
	if b.Barcode != "987654321" {
		t.Fatalf("expected barcode '987654321', got %q", b.Barcode)
	}
	if b.DefaultQuantity != 1 {
		t.Fatalf("expected default_quantity 1, got %d", b.DefaultQuantity)
	}

	// Duplicate value returns a conflict error.
	_, _, err = d.createBarcode(ctx, nil, createBarcodeInput{VariantID: v.ID, Barcode: "987654321"})
	if err == nil || !strings.Contains(err.Error(), "barcode already exists") {
		t.Fatalf("expected barcode already exists error, got %v", err)
	}
}

func TestDeleteBarcodeTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	v := mustCreateVariantTool(t, d, ctx, "Barcoded")
	_, out, err := d.createBarcode(ctx, nil, createBarcodeInput{VariantID: v.ID, Barcode: "123456789"})
	if err != nil {
		t.Fatalf("createBarcode: %v", err)
	}
	b := out.(*api.Barcode)

	_, _, err = d.deleteBarcode(ctx, nil, deleteBarcodeInput{ID: b.ID})
	if err != nil {
		t.Fatalf("deleteBarcode: %v", err)
	}

	// Deleting again returns a not-found error.
	_, _, err = d.deleteBarcode(ctx, nil, deleteBarcodeInput{ID: b.ID})
	if err == nil || !strings.Contains(err.Error(), "barcode not found") {
		t.Fatalf("expected barcode not found error, got %v", err)
	}
}

func TestDemoModeVariantBarcodeToolsRejected(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	srv.DemoMode = true // after construction, as main.go does
	ctx := authCtx(user)

	_, _, err := d.createVariant(ctx, nil, createVariantInput{ProductID: 1, Name: "X"})
	if err == nil || !strings.Contains(err.Error(), "disabled in demo mode") {
		t.Fatalf("expected demo mode error for createVariant, got %v", err)
	}

	_, _, err = d.updateVariant(ctx, nil, map[string]any{"id": float64(1), "name": "X"})
	if err == nil || !strings.Contains(err.Error(), "disabled in demo mode") {
		t.Fatalf("expected demo mode error for updateVariant, got %v", err)
	}

	_, _, err = d.deleteVariant(ctx, nil, deleteVariantInput{ID: 1})
	if err == nil || !strings.Contains(err.Error(), "disabled in demo mode") {
		t.Fatalf("expected demo mode error for deleteVariant, got %v", err)
	}

	_, _, err = d.createBarcode(ctx, nil, createBarcodeInput{VariantID: 1, Barcode: "X"})
	if err == nil || !strings.Contains(err.Error(), "disabled in demo mode") {
		t.Fatalf("expected demo mode error for createBarcode, got %v", err)
	}

	_, _, err = d.deleteBarcode(ctx, nil, deleteBarcodeInput{ID: 1})
	if err == nil || !strings.Contains(err.Error(), "disabled in demo mode") {
		t.Fatalf("expected demo mode error for deleteBarcode, got %v", err)
	}
}

// --- Category tools (tasks 5.1 / 8.2) ---

func TestCreateCategoryTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	parentID := int64(1)
	_, out, err := d.createCategory(ctx, nil, createCategoryInput{Name: "Cheese", ParentID: &parentID})
	if err != nil {
		t.Fatalf("createCategory: %v", err)
	}
	cat, ok := out.(*api.Category)
	if !ok {
		t.Fatalf("expected *api.Category, got %T", out)
	}
	if cat.Name != "Cheese" {
		t.Fatalf("expected name 'Cheese', got %q", cat.Name)
	}
	if cat.ParentID == nil || *cat.ParentID != 1 {
		t.Fatalf("expected parent_id 1, got %v", cat.ParentID)
	}
}

func TestCreateCategoryToolBlankName(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	_, _, err := d.createCategory(ctx, nil, createCategoryInput{Name: "  "})
	if err == nil || !strings.Contains(err.Error(), "name is required") {
		t.Fatalf("expected 'name is required' error, got %v", err)
	}
}

func TestGetCategoryTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)
	now := "2026-01-01T00:00:00Z"

	// Seed a custom field definition on category 1 and a child category that
	// inherits it.
	if _, err := srv.DB.ExecContext(ctx, `INSERT INTO category_custom_fields (category_id, key, name, scope, field_type, created_at, updated_at) VALUES (1, 'fat_pct', 'Fat %', 'product', 'number', ?, ?)`, now, now); err != nil {
		t.Fatalf("seed custom field: %v", err)
	}
	if _, err := srv.DB.ExecContext(ctx, `INSERT INTO categories (id, name, parent_id, created_at, updated_at) VALUES (2, 'Cheese', 1, ?, ?)`, now, now); err != nil {
		t.Fatalf("seed child category: %v", err)
	}

	_, out, err := d.getCategory(ctx, nil, getCategoryInput{ID: 2})
	if err != nil {
		t.Fatalf("getCategory: %v", err)
	}
	gr, ok := out.(*getCategoryResult)
	if !ok {
		t.Fatalf("expected *getCategoryResult, got %T", out)
	}
	if gr.Category.Name != "Cheese" {
		t.Fatalf("expected category 'Cheese', got %q", gr.Category.Name)
	}
	if len(gr.CustomFields) != 1 {
		t.Fatalf("expected 1 effective custom field, got %d", len(gr.CustomFields))
	}
	if gr.CustomFields[0].Key != "fat_pct" || !gr.CustomFields[0].Inherited {
		t.Fatalf("expected inherited custom field 'fat_pct', got %+v", gr.CustomFields[0])
	}
}

func TestGetCategoryNotFound(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	_, _, err := d.getCategory(ctx, nil, getCategoryInput{ID: 999})
	if err == nil || !strings.Contains(err.Error(), "category not found") {
		t.Fatalf("expected 'category not found' error, got %v", err)
	}
}

func TestUpdateCategoryTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)
	now := "2026-01-01T00:00:00Z"

	if _, err := srv.DB.ExecContext(ctx, `INSERT INTO categories (id, name, created_at, updated_at) VALUES (2, 'Cheese', ?, ?)`, now, now); err != nil {
		t.Fatalf("seed category 2: %v", err)
	}
	if _, err := srv.DB.ExecContext(ctx, `INSERT INTO categories (id, name, created_at, updated_at) VALUES (3, 'Snacks', ?, ?)`, now, now); err != nil {
		t.Fatalf("seed category 3: %v", err)
	}

	// JSON numbers arrive as float64 over the MCP protocol.
	_, out, err := d.updateCategory(ctx, nil, map[string]any{"id": float64(2), "name": "Gouda", "parent_id": float64(3)})
	if err != nil {
		t.Fatalf("updateCategory: %v", err)
	}
	cat, ok := out.(*api.Category)
	if !ok {
		t.Fatalf("expected *api.Category, got %T", out)
	}
	if cat.Name != "Gouda" {
		t.Fatalf("expected name 'Gouda', got %q", cat.Name)
	}
	if cat.ParentID == nil || *cat.ParentID != 3 {
		t.Fatalf("expected parent_id 3, got %v", cat.ParentID)
	}
}

func TestUpdateCategoryPartialPreservesParent(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)
	now := "2026-01-01T00:00:00Z"

	if _, err := srv.DB.ExecContext(ctx, `INSERT INTO categories (id, name, parent_id, created_at, updated_at) VALUES (2, 'Cheese', 1, ?, ?)`, now, now); err != nil {
		t.Fatalf("seed child category: %v", err)
	}

	// Change only the name; parent_id must be preserved (design decision 4).
	_, out, err := d.updateCategory(ctx, nil, map[string]any{"id": 2, "name": "Gouda"})
	if err != nil {
		t.Fatalf("updateCategory: %v", err)
	}
	cat, ok := out.(*api.Category)
	if !ok {
		t.Fatalf("expected *api.Category, got %T", out)
	}
	if cat.Name != "Gouda" {
		t.Fatalf("expected name 'Gouda', got %q", cat.Name)
	}
	if cat.ParentID == nil || *cat.ParentID != 1 {
		t.Fatalf("expected parent_id 1 to be preserved, got %v", cat.ParentID)
	}
}

func TestUpdateCategoryNullClearsParent(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)
	now := "2026-01-01T00:00:00Z"

	if _, err := srv.DB.ExecContext(ctx, `INSERT INTO categories (id, name, parent_id, created_at, updated_at) VALUES (2, 'Cheese', 1, ?, ?)`, now, now); err != nil {
		t.Fatalf("seed child category: %v", err)
	}

	// An explicit null clears parent_id; the name is preserved.
	_, out, err := d.updateCategory(ctx, nil, map[string]any{"id": 2, "parent_id": nil})
	if err != nil {
		t.Fatalf("updateCategory: %v", err)
	}
	cat, ok := out.(*api.Category)
	if !ok {
		t.Fatalf("expected *api.Category, got %T", out)
	}
	if cat.ParentID != nil {
		t.Fatalf("expected parent_id to be cleared, got %v", *cat.ParentID)
	}
	if cat.Name != "Cheese" {
		t.Fatalf("expected name 'Cheese' to be preserved, got %q", cat.Name)
	}
}

func TestUpdateCategoryNotFound(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	_, _, err := d.updateCategory(ctx, nil, map[string]any{"id": 999, "name": "X"})
	if err == nil || !strings.Contains(err.Error(), "category not found") {
		t.Fatalf("expected 'category not found' error, got %v", err)
	}
}

func TestDeleteCategoryTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)
	now := "2026-01-01T00:00:00Z"

	// Create a parent category with a child and a custom field definition.
	_, out, err := d.createCategory(ctx, nil, createCategoryInput{Name: "Snacks"})
	if err != nil {
		t.Fatalf("createCategory: %v", err)
	}
	parent := out.(*api.Category)
	res, err := srv.DB.ExecContext(ctx, `INSERT INTO categories (name, parent_id, created_at, updated_at) VALUES ('Chips', ?, ?, ?)`, parent.ID, now, now)
	if err != nil {
		t.Fatalf("seed child category: %v", err)
	}
	childID, _ := res.LastInsertId()
	if _, err := srv.DB.ExecContext(ctx, `INSERT INTO category_custom_fields (category_id, key, name, scope, field_type, created_at, updated_at) VALUES (?, 'kcal', 'kcal', 'item', 'number', ?, ?)`, parent.ID, now, now); err != nil {
		t.Fatalf("seed custom field: %v", err)
	}

	_, out, err = d.deleteCategory(ctx, nil, deleteCategoryInput{ID: parent.ID})
	if err != nil {
		t.Fatalf("deleteCategory: %v", err)
	}
	m, ok := out.(map[string]any)
	if !ok || m["ok"] != true {
		t.Fatalf("expected {ok: true}, got %v", out)
	}

	// The subcategory becomes top-level and the custom field is deleted.
	_, out, err = d.getCategory(ctx, nil, getCategoryInput{ID: childID})
	if err != nil {
		t.Fatalf("getCategory child: %v", err)
	}
	gr := out.(*getCategoryResult)
	if gr.Category.ParentID != nil {
		t.Fatalf("expected child category to become top-level, got parent_id %v", *gr.Category.ParentID)
	}
	if len(gr.CustomFields) != 0 {
		t.Fatalf("expected custom fields to be deleted with the parent, got %+v", gr.CustomFields)
	}

	// The deleted category is gone.
	_, _, err = d.getCategory(ctx, nil, getCategoryInput{ID: parent.ID})
	if err == nil || !strings.Contains(err.Error(), "category not found") {
		t.Fatalf("expected 'category not found' after delete, got %v", err)
	}
}

func TestCategoryToolsDemoMode(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	srv.DemoMode = true // after construction, as main.go does
	ctx := authCtx(user)

	_, _, err := d.createCategory(ctx, nil, createCategoryInput{Name: "X"})
	if err == nil || !strings.Contains(err.Error(), "disabled in demo mode") {
		t.Fatalf("expected demo mode error for createCategory, got %v", err)
	}
	_, _, err = d.updateCategory(ctx, nil, map[string]any{"id": 1, "name": "X"})
	if err == nil || !strings.Contains(err.Error(), "disabled in demo mode") {
		t.Fatalf("expected demo mode error for updateCategory, got %v", err)
	}
	_, _, err = d.deleteCategory(ctx, nil, deleteCategoryInput{ID: 1})
	if err == nil || !strings.Contains(err.Error(), "disabled in demo mode") {
		t.Fatalf("expected demo mode error for deleteCategory, got %v", err)
	}

	// Read-only get_category still works in demo mode.
	_, _, err = d.getCategory(ctx, nil, getCategoryInput{ID: 1})
	if err != nil {
		t.Fatalf("getCategory in demo mode: %v", err)
	}
}

// --- Location tools (tasks 5.2 / 8.2) ---

func TestCreateLocationTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	parentID := int64(1)
	_, out, err := d.createLocation(ctx, nil, createLocationInput{Name: "Freezer", ParentID: &parentID, IsFreezer: true})
	if err != nil {
		t.Fatalf("createLocation: %v", err)
	}
	loc, ok := out.(*api.Location)
	if !ok {
		t.Fatalf("expected *api.Location, got %T", out)
	}
	if loc.Name != "Freezer" {
		t.Fatalf("expected name 'Freezer', got %q", loc.Name)
	}
	if loc.ParentID == nil || *loc.ParentID != 1 {
		t.Fatalf("expected parent_id 1, got %v", loc.ParentID)
	}
	if !loc.IsFreezer {
		t.Fatal("expected is_freezer true")
	}
}

func TestGetLocationTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	// The seeded item 1 is stored at location 1.
	_, out, err := d.getLocation(ctx, nil, getLocationInput{ID: 1})
	if err != nil {
		t.Fatalf("getLocation: %v", err)
	}
	gr, ok := out.(*api.GetLocationResult)
	if !ok {
		t.Fatalf("expected *api.GetLocationResult, got %T", out)
	}
	if gr.Location.Name != "Fridge" {
		t.Fatalf("expected location 'Fridge', got %q", gr.Location.Name)
	}
	if len(gr.Items) != 1 || gr.Items[0].ID != 1 {
		t.Fatalf("expected the seeded item at the location, got %+v", gr.Items)
	}
}

func TestGetLocationNotFound(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	_, _, err := d.getLocation(ctx, nil, getLocationInput{ID: 999})
	if err == nil || !strings.Contains(err.Error(), "location not found") {
		t.Fatalf("expected 'location not found' error, got %v", err)
	}
}

func TestUpdateLocationTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)
	now := "2026-01-01T00:00:00Z"

	if _, err := srv.DB.ExecContext(ctx, `INSERT INTO locations (id, name, created_at, updated_at) VALUES (2, 'Pantry', ?, ?)`, now, now); err != nil {
		t.Fatalf("seed location 2: %v", err)
	}

	_, out, err := d.updateLocation(ctx, nil, map[string]any{"id": float64(2), "name": "Cellar", "parent_id": float64(1), "is_freezer": true})
	if err != nil {
		t.Fatalf("updateLocation: %v", err)
	}
	loc, ok := out.(*api.Location)
	if !ok {
		t.Fatalf("expected *api.Location, got %T", out)
	}
	if loc.Name != "Cellar" {
		t.Fatalf("expected name 'Cellar', got %q", loc.Name)
	}
	if loc.ParentID == nil || *loc.ParentID != 1 {
		t.Fatalf("expected parent_id 1, got %v", loc.ParentID)
	}
	if !loc.IsFreezer {
		t.Fatal("expected is_freezer true")
	}
}

func TestUpdateLocationPartialPreservesFields(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)
	now := "2026-01-01T00:00:00Z"

	// Seed a child freezer location under location 1.
	if _, err := srv.DB.ExecContext(ctx, `INSERT INTO locations (id, name, parent_id, is_freezer, created_at, updated_at) VALUES (2, 'Freezer', 1, 1, ?, ?)`, now, now); err != nil {
		t.Fatalf("seed child location: %v", err)
	}

	// Change only the name; parent_id and is_freezer must be preserved.
	_, out, err := d.updateLocation(ctx, nil, map[string]any{"id": 2, "name": "Deep Freezer"})
	if err != nil {
		t.Fatalf("updateLocation: %v", err)
	}
	loc, ok := out.(*api.Location)
	if !ok {
		t.Fatalf("expected *api.Location, got %T", out)
	}
	if loc.Name != "Deep Freezer" {
		t.Fatalf("expected name 'Deep Freezer', got %q", loc.Name)
	}
	if loc.ParentID == nil || *loc.ParentID != 1 {
		t.Fatalf("expected parent_id 1 to be preserved, got %v", loc.ParentID)
	}
	if !loc.IsFreezer {
		t.Fatal("expected is_freezer to be preserved")
	}
}

func TestUpdateLocationNullClearsParent(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)
	now := "2026-01-01T00:00:00Z"

	if _, err := srv.DB.ExecContext(ctx, `INSERT INTO locations (id, name, parent_id, is_freezer, created_at, updated_at) VALUES (2, 'Freezer', 1, 1, ?, ?)`, now, now); err != nil {
		t.Fatalf("seed child location: %v", err)
	}

	// An explicit null clears parent_id; name and is_freezer are preserved.
	_, out, err := d.updateLocation(ctx, nil, map[string]any{"id": 2, "parent_id": nil})
	if err != nil {
		t.Fatalf("updateLocation: %v", err)
	}
	loc, ok := out.(*api.Location)
	if !ok {
		t.Fatalf("expected *api.Location, got %T", out)
	}
	if loc.ParentID != nil {
		t.Fatalf("expected parent_id to be cleared, got %v", *loc.ParentID)
	}
	if loc.Name != "Freezer" {
		t.Fatalf("expected name 'Freezer' to be preserved, got %q", loc.Name)
	}
	if !loc.IsFreezer {
		t.Fatal("expected is_freezer to be preserved")
	}
}

func TestUpdateLocationNotFound(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	_, _, err := d.updateLocation(ctx, nil, map[string]any{"id": 999, "name": "X"})
	if err == nil || !strings.Contains(err.Error(), "location not found") {
		t.Fatalf("expected 'location not found' error, got %v", err)
	}
}

func TestDeleteLocationTool(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)
	now := "2026-01-01T00:00:00Z"

	// Create a location with a sublocation and an item stored there.
	_, out, err := d.createLocation(ctx, nil, createLocationInput{Name: "Pantry"})
	if err != nil {
		t.Fatalf("createLocation: %v", err)
	}
	loc := out.(*api.Location)
	if _, err := srv.DB.ExecContext(ctx, `INSERT INTO locations (name, parent_id, created_at, updated_at) VALUES ('Pantry Shelf', ?, ?, ?)`, loc.ID, now, now); err != nil {
		t.Fatalf("seed sublocation: %v", err)
	}
	res, err := srv.DB.ExecContext(ctx, `INSERT INTO items (product_id, location_id, purchased_on_date, due_on_date, created_at, updated_at) VALUES (1, ?, '2026-01-01', '2026-01-08', ?, ?)`, loc.ID, now, now)
	if err != nil {
		t.Fatalf("seed item: %v", err)
	}
	itemID, _ := res.LastInsertId()

	_, out, err = d.deleteLocation(ctx, nil, deleteLocationInput{ID: loc.ID})
	if err != nil {
		t.Fatalf("deleteLocation: %v", err)
	}
	m, ok := out.(map[string]any)
	if !ok || m["ok"] != true {
		t.Fatalf("expected {ok: true}, got %v", out)
	}

	// The item is left without a location.
	var itemLoc any
	if err := srv.DB.QueryRowContext(ctx, `SELECT location_id FROM items WHERE id = ?`, itemID).Scan(&itemLoc); err != nil {
		t.Fatalf("query item: %v", err)
	}
	if itemLoc != nil {
		t.Fatalf("expected item location_id to be NULL after delete, got %v", itemLoc)
	}

	// The sublocation becomes top-level.
	var subParent any
	if err := srv.DB.QueryRowContext(ctx, `SELECT parent_id FROM locations WHERE name = 'Pantry Shelf'`).Scan(&subParent); err != nil {
		t.Fatalf("query sublocation: %v", err)
	}
	if subParent != nil {
		t.Fatalf("expected sublocation to become top-level, got parent_id %v", subParent)
	}

	// The deleted location is gone.
	_, _, err = d.getLocation(ctx, nil, getLocationInput{ID: loc.ID})
	if err == nil || !strings.Contains(err.Error(), "location not found") {
		t.Fatalf("expected 'location not found' after delete, got %v", err)
	}
}

func TestLocationToolsDemoMode(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	srv.DemoMode = true // after construction, as main.go does
	ctx := authCtx(user)

	_, _, err := d.createLocation(ctx, nil, createLocationInput{Name: "X"})
	if err == nil || !strings.Contains(err.Error(), "disabled in demo mode") {
		t.Fatalf("expected demo mode error for createLocation, got %v", err)
	}
	_, _, err = d.updateLocation(ctx, nil, map[string]any{"id": 1, "name": "X"})
	if err == nil || !strings.Contains(err.Error(), "disabled in demo mode") {
		t.Fatalf("expected demo mode error for updateLocation, got %v", err)
	}
	_, _, err = d.deleteLocation(ctx, nil, deleteLocationInput{ID: 1})
	if err == nil || !strings.Contains(err.Error(), "disabled in demo mode") {
		t.Fatalf("expected demo mode error for deleteLocation, got %v", err)
	}

	// Read-only get_location still works in demo mode.
	_, _, err = d.getLocation(ctx, nil, getLocationInput{ID: 1})
	if err != nil {
		t.Fatalf("getLocation in demo mode: %v", err)
	}
}

// --- Protocol-level test: partial update through the MCP endpoint ---

func TestMCPUpdateCategoryOverHTTP(t *testing.T) {
	srv, user := setupTestServer(t)
	now := "2026-01-01T00:00:00Z"

	// Seed a child category under category 1.
	if _, err := srv.DB.ExecContext(context.Background(), `INSERT INTO categories (id, name, parent_id, created_at, updated_at) VALUES (2, 'Cheese', 1, ?, ?)`, now, now); err != nil {
		t.Fatalf("seed child category: %v", err)
	}

	srv.MCPHandler = NewHandler(srv)
	raw, _, err := srv.Auth.CreateSession(context.Background(), user.ID, auth.SessionKindBearer, "test", "127.0.0.1", auth.DefaultSessionTTL)
	if err != nil {
		t.Fatalf("create session: %v", err)
	}

	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	client := mcp.NewClient(&mcp.Implementation{Name: "test-client", Version: "1.0"}, nil)
	transport := &mcp.StreamableClientTransport{
		Endpoint: ts.URL + "/mcp",
		HTTPClient: &http.Client{
			Transport: &bearerRoundTripper{token: raw, base: http.DefaultTransport},
		},
	}
	session, err := client.Connect(context.Background(), transport, nil)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer session.Close()

	// Partial update over the protocol: only name changes, parent_id is preserved.
	res, err := session.CallTool(context.Background(), &mcp.CallToolParams{
		Name:      "update_category",
		Arguments: map[string]any{"id": 2, "name": "Gouda"},
	})
	if err != nil {
		t.Fatalf("call update_category: %v", err)
	}
	if res.IsError {
		t.Fatalf("update_category returned error: %s", res.StructuredContent)
	}
	got := structuredJSON(t, res)
	if !strings.Contains(got, `"name":"Gouda"`) || !strings.Contains(got, `"parent_id":1`) {
		t.Fatalf("expected updated category with preserved parent_id, got %s", got)
	}

	// An explicit null clears parent_id.
	res, err = session.CallTool(context.Background(), &mcp.CallToolParams{
		Name:      "update_category",
		Arguments: map[string]any{"id": 2, "parent_id": nil},
	})
	if err != nil {
		t.Fatalf("call update_category with null parent_id: %v", err)
	}
	if res.IsError {
		t.Fatalf("update_category with null parent_id returned error: %s", res.StructuredContent)
	}
	if got := structuredJSON(t, res); !strings.Contains(got, `"parent_id":null`) {
		t.Fatalf("expected parent_id to be cleared, got %s", got)
	}

	// Unknown properties are rejected by the explicit input schema.
	res, err = session.CallTool(context.Background(), &mcp.CallToolParams{
		Name:      "update_category",
		Arguments: map[string]any{"id": 2, "bogus": 1},
	})
	if err != nil {
		t.Fatalf("call update_category with unknown property: %v", err)
	}
	if !res.IsError {
		t.Fatalf("expected schema validation error for unknown property, got %s", res.StructuredContent)
	}
}

// structuredJSON returns the tool result's structured content as compact JSON
// for assertions. The client-side StructuredContent is an any.
func structuredJSON(t *testing.T, res *mcp.CallToolResult) string {
	t.Helper()
	b, err := json.Marshal(res.StructuredContent)
	if err != nil {
		t.Fatalf("marshal structured content: %v", err)
	}
	return string(b)
}

func TestMCPUpdateVariantOverHTTP(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	v := mustCreateVariantTool(t, d, ctx, "Original")

	srv.MCPHandler = NewHandler(srv)
	raw, _, err := srv.Auth.CreateSession(context.Background(), user.ID, auth.SessionKindBearer, "test", "127.0.0.1", auth.DefaultSessionTTL)
	if err != nil {
		t.Fatalf("create session: %v", err)
	}

	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	client := mcp.NewClient(&mcp.Implementation{Name: "test-client", Version: "1.0"}, nil)
	transport := &mcp.StreamableClientTransport{
		Endpoint: ts.URL + "/mcp",
		HTTPClient: &http.Client{
			Transport: &bearerRoundTripper{token: raw, base: http.DefaultTransport},
		},
	}
	session, err := client.Connect(context.Background(), transport, nil)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer session.Close()

	// Partial update over the protocol: only name changes, measurements are preserved.
	res, err := session.CallTool(context.Background(), &mcp.CallToolParams{
		Name:      "update_variant",
		Arguments: map[string]any{"id": v.ID, "name": "Renamed"},
	})
	if err != nil {
		t.Fatalf("call update_variant: %v", err)
	}
	if res.IsError {
		t.Fatalf("update_variant returned error: %s", structuredJSON(t, res))
	}
	got, err := srv.GetVariant(ctx, v.ID)
	if err != nil {
		t.Fatalf("GetVariant: %v", err)
	}
	if got.Name != "Renamed" {
		t.Fatalf("expected name 'Renamed', got %q", got.Name)
	}
	if got.VolumeValue == nil || *got.VolumeValue != 1.5 || got.VolumeUnit == nil || *got.VolumeUnit != "l" {
		t.Fatalf("expected measurements preserved, got %+v", got)
	}

	// An explicit null clears the nullable measurement fields.
	res, err = session.CallTool(context.Background(), &mcp.CallToolParams{
		Name:      "update_variant",
		Arguments: map[string]any{"id": v.ID, "volume_value": nil, "volume_unit": nil},
	})
	if err != nil {
		t.Fatalf("call update_variant with null measurement: %v", err)
	}
	if res.IsError {
		t.Fatalf("update_variant with null measurement returned error: %s", structuredJSON(t, res))
	}
	got, err = srv.GetVariant(ctx, v.ID)
	if err != nil {
		t.Fatalf("GetVariant: %v", err)
	}
	if got.VolumeValue != nil || got.VolumeUnit != nil {
		t.Fatalf("expected volume cleared, got %+v", got)
	}

	// Unknown properties are rejected by the explicit input schema.
	res, err = session.CallTool(context.Background(), &mcp.CallToolParams{
		Name:      "update_variant",
		Arguments: map[string]any{"id": v.ID, "bogus": 1},
	})
	if err != nil {
		t.Fatalf("call update_variant with unknown property: %v", err)
	}
	if !res.IsError {
		t.Fatalf("expected schema validation error for unknown property, got %s", structuredJSON(t, res))
	}
}

func TestItemToolsRejectBadInput(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	other := mustCreateVariantTool(t, d, ctx, "Mine")
	res, err := srv.DB.ExecContext(ctx, `INSERT INTO products (name, category_id, default_location_id, created_at, updated_at) VALUES ('Soap', 1, 1, '', '')`)
	if err != nil {
		t.Fatalf("seed product: %v", err)
	}
	soap, _ := res.LastInsertId()
	bad := "next week"
	if _, _, err := d.createItems(ctx, nil, createItemsInput{ProductID: other.ProductID, DueOnDate: &bad}); err == nil {
		t.Fatal("expected bad due date to be rejected on create")
	}
	if _, _, err := d.createItems(ctx, nil, createItemsInput{ProductID: soap, VariantID: &other.ID}); err == nil {
		t.Fatal("expected another product's variant to be rejected")
	}

	_, cOut, err := d.createItems(ctx, nil, createItemsInput{ProductID: soap})
	if err != nil {
		t.Fatalf("create item: %v", err)
	}
	id := cOut.(map[string]any)["items"].([]api.Item)[0].ID
	for _, patch := range []map[string]any{{"due_on_date": bad}, {"variant_id": float64(other.ID)}} {
		patch["id"] = float64(id)
		if _, _, err := d.updateItem(ctx, nil, patch); err == nil {
			t.Fatalf("expected update to be rejected: %v", patch)
		}
	}

	if _, _, err := d.consumeItem(ctx, nil, consumeItemInput{ItemID: id, Reason: "used"}); err != nil {
		t.Fatalf("consume: %v", err)
	}
	if _, _, err := d.openItem(ctx, nil, itemIDInput{ID: id}); err == nil {
		t.Fatal("expected open of consumed item to be rejected")
	}
	if _, _, err := d.transferItem(ctx, nil, transferItemInput{ID: id, LocationID: 1}); err == nil {
		t.Fatal("expected transfer of consumed item to be rejected")
	}
}

func TestUnknownIDsGiveClearErrors(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	_, _, consumeErr := d.consumeItem(ctx, nil, consumeItemInput{ItemID: 9999})
	_, _, barcodeErr := d.createBarcode(ctx, nil, createBarcodeInput{VariantID: 9999, Barcode: "123456"})
	for want, err := range map[string]error{"item not found": consumeErr, "variant not found": barcodeErr} {
		if err == nil || err.Error() != want {
			t.Errorf("expected %q, got %v", want, err)
		}
	}
}

// --- Protocol-level test: MCP guidance spec scenarios ---

func TestMCPGuidanceSpecScenarios(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := api.NewServer(conn, nil)
	srv.MCPHandler = NewHandler(srv)

	_, err = srv.Auth.SetupAdmin(context.Background(), "admin@test.local", "password123")
	if err != nil {
		t.Fatalf("setup admin: %v", err)
	}
	raw, _, err := srv.Auth.CreateSession(context.Background(), 1, auth.SessionKindBearer, "test", "127.0.0.1", auth.DefaultSessionTTL)
	if err != nil {
		t.Fatalf("create session: %v", err)
	}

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

	// Scenario: Client initializes a session — server instructions cover item units and freeze days.
	initResult := session.InitializeResult()
	if initResult == nil {
		t.Fatal("expected initialize result")
	}
	instr := initResult.Instructions
	if !strings.Contains(instr, "8 loose lemons are quantity 8, not count_value 8") {
		t.Error("instructions should state that 8 loose lemons are quantity 8, not count_value 8")
	}
	if !strings.Contains(instr, "Neither create_items nor purchase_item applies freeze days") {
		t.Error("instructions should state that neither create_items nor purchase_item applies freeze days")
	}

	// Scenario: Client lists tools — field descriptions and tool descriptions match the spec.
	toolsResult, err := session.ListTools(ctx, nil)
	if err != nil {
		t.Fatalf("list tools: %v", err)
	}

	toolMap := make(map[string]*mcp.Tool)
	for _, tool := range toolsResult.Tools {
		toolMap[tool.Name] = tool
	}

	// No count_unit field suggests a unit other than ct; count_value fields are described as pieces per item.
	for name, tool := range toolMap {
		schema, ok := tool.InputSchema.(map[string]any)
		if !ok {
			continue
		}
		props, ok := schema["properties"].(map[string]any)
		if !ok {
			continue
		}
		for _, field := range []string{"count_unit", "count_value"} {
			fieldSchema, ok := props[field].(map[string]any)
			if !ok {
				continue
			}
			desc, _ := fieldSchema["description"].(string)
			if field == "count_unit" && strings.Contains(desc, "pcs") {
				t.Errorf("tool %s: count_unit description should not suggest 'pcs', got %q", name, desc)
			}
			if field == "count_value" && !strings.Contains(desc, "Pieces per item") {
				t.Errorf("tool %s: count_value description should say 'Pieces per item', got %q", name, desc)
			}
		}
	}

	// delete_item description directs used or spoiled items to consume_item.
	deleteItem := toolMap["delete_item"]
	if deleteItem == nil {
		t.Fatal("delete_item tool not found")
	}
	if !strings.Contains(deleteItem.Description, "consume_item") {
		t.Error("delete_item description should direct used or spoiled items to consume_item")
	}

	// update_item.consumed_reason states that it is kept only when consumed_on_date is set.
	updateItem := toolMap["update_item"]
	if updateItem == nil {
		t.Fatal("update_item tool not found")
	}
	updateSchemaJSON, err := json.Marshal(updateItem.InputSchema)
	if err != nil {
		t.Fatalf("marshal update_item schema: %v", err)
	}
	if !strings.Contains(string(updateSchemaJSON), "Kept only when consumed_on_date is set") {
		t.Error("update_item.consumed_reason should state it is kept only when consumed_on_date is set")
	}
}
