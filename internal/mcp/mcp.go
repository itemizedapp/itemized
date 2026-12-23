package mcp

import (
	"context"
	"fmt"
	"net/http"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"itemized/internal/api"
)

// NewHandler creates an HTTP handler that serves the MCP server over
// streamable HTTP. It must be mounted behind the existing requireAuthMiddleware
// so that the authenticated user is available in the request context.
//
// The api.Server is passed as a dependency; this package imports api (not the
// other way around) to avoid a circular dependency.
func NewHandler(s *api.Server) http.Handler {
	server := mcp.NewServer(&mcp.Implementation{
		Name:    "itemized",
		Version: s.AppVersion,
	}, &mcp.ServerOptions{
		Instructions: "Itemized home inventory management. Use these tools to query and manage products, stock items, shopping lists, and inventory summaries.",
	})

	registerTools(server, s)

	return mcp.NewStreamableHTTPHandler(func(req *http.Request) *mcp.Server {
		return server
	}, nil)
}

// toolDeps carries the dependencies shared by all tool handlers.
type toolDeps struct {
	server   *api.Server
	demoMode bool
}

func registerTools(server *mcp.Server, s *api.Server) {
	d := &toolDeps{server: s, demoMode: s.DemoMode}

	// --- Inventory read tools ---

	mcp.AddTool(server, &mcp.Tool{
		Name:        "list_products",
		Description: "List products in the inventory. Filter by status (in_stock, shopping_list, due_soon, overdue, all), category, location, or search query. Returns products with stock counts, due dates, and shopping list status.",
	}, d.listProducts)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "get_product",
		Description: "Get detailed information about a single product by ID, including its variants and in-stock items.",
	}, d.getProduct)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "list_categories",
		Description: "List all product categories with their hierarchy.",
	}, d.listCategories)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "list_locations",
		Description: "List all storage locations with their hierarchy. Optionally filter by name query.",
	}, d.listLocations)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "search_products",
		Description: "Search products by name, barcode, or keywords. Returns matching products with stock information.",
	}, d.searchProducts)

	// --- Stock tools ---

	mcp.AddTool(server, &mcp.Tool{
		Name:        "list_items",
		Description: "List stock items (individual units). Filter by status (in_stock, consumed, all), product, location, or due date range.",
	}, d.listItems)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "consume_item",
		Description: "Mark a stock item as consumed (used or spoiled). Requires the item ID.",
	}, d.consumeItem)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "purchase_item",
		Description: "Record a purchase: create new in-stock items for an existing product. Specify product ID, quantity, and optionally location and notes.",
	}, d.purchaseItem)

	// --- Shopping list tools ---

	mcp.AddTool(server, &mcp.Tool{
		Name:        "list_shopping_list",
		Description: "List items on the shopping list, including low-stock products and manually added items.",
	}, d.listShoppingList)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "add_to_shopping_list",
		Description: "Add a product to the shopping list. Specify product ID and optionally a quantity.",
	}, d.addToShoppingList)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "remove_from_shopping_list",
		Description: "Remove a product from the shopping list by product ID.",
	}, d.removeFromShoppingList)

	// --- Summary tool ---

	mcp.AddTool(server, &mcp.Tool{
		Name:        "get_summary",
		Description: "Get an inventory summary with counts of in-stock products, items due soon, overdue items, low stock, and shopping list size.",
	}, d.getSummary)
}

// --- Helper functions ---

// checkDemoMode returns an error if demo mode is active and the tool is mutating.
func (d *toolDeps) checkDemoMode(toolName string) error {
	if d.demoMode {
		return fmt.Errorf("tool %q is disabled in demo mode", toolName)
	}
	return nil
}

// --- Tool input types ---

type listProductsInput struct {
	Query      string `json:"query,omitempty" jsonschema:"Search query for product names or barcodes"`
	Status     string `json:"status,omitempty" jsonschema:"Filter by status: in_stock (default), shopping_list, due_soon, overdue, all"`
	CategoryID int64  `json:"category_id,omitempty" jsonschema:"Filter by category ID (includes subcategories)"`
	LocationID int64  `json:"location_id,omitempty" jsonschema:"Filter by location ID (includes sublocations)"`
	Sort       string `json:"sort,omitempty" jsonschema:"Sort order: category, location, stock, due_date, shopping_list"`
}

type getProductInput struct {
	ID int64 `json:"id" jsonschema:"Product ID"`
}

type listLocationsInput struct {
	Query string `json:"query,omitempty" jsonschema:"Filter locations by name (case-insensitive)"`
}

type searchProductsInput struct {
	Query string `json:"query" jsonschema:"Search query (name, barcode, or keywords)"`
}

type listItemsInput struct {
	Status     string `json:"status,omitempty" jsonschema:"Filter by status: in_stock (default), consumed, all"`
	ProductID  int64  `json:"product_id,omitempty" jsonschema:"Filter by product ID"`
	LocationID int64  `json:"location_id,omitempty" jsonschema:"Filter by location ID"`
	DueAfter   string `json:"due_after,omitempty" jsonschema:"Filter items due on or after this date (YYYY-MM-DD)"`
	DueBefore  string `json:"due_before,omitempty" jsonschema:"Filter items due on or before this date (YYYY-MM-DD)"`
}

type consumeItemInput struct {
	ItemID int64  `json:"item_id" jsonschema:"ID of the item to consume"`
	Reason string `json:"reason,omitempty" jsonschema:"Reason for consumption: used (default) or spoiled"`
}

type purchaseItemInput struct {
	ProductID  int64   `json:"product_id" jsonschema:"ID of the product to purchase"`
	Quantity   int     `json:"quantity,omitempty" jsonschema:"Number of items to create (default 1, max 500)"`
	LocationID *int64  `json:"location_id,omitempty" jsonschema:"Location ID for the new items (defaults to product's default location)"`
	Notes      *string `json:"notes,omitempty" jsonschema:"Optional notes for the new items"`
}

type addToShoppingListInput struct {
	ProductID int64 `json:"product_id" jsonschema:"ID of the product to add to the shopping list"`
	Quantity  *int  `json:"quantity,omitempty" jsonschema:"Desired quantity (1-500)"`
}

type removeFromShoppingListInput struct {
	ProductID int64 `json:"product_id" jsonschema:"ID of the product to remove from the shopping list"`
}

// --- Tool handlers: Inventory ---

func (d *toolDeps) listProducts(ctx context.Context, req *mcp.CallToolRequest, in listProductsInput) (*mcp.CallToolResult, any, error) {
	result, err := d.server.ListProducts(ctx, api.ListProductsParams{
		Query:      in.Query,
		Status:     in.Status,
		CategoryID: in.CategoryID,
		LocationID: in.LocationID,
		Sort:       in.Sort,
	})
	if err != nil {
		return nil, nil, fmt.Errorf("failed to list products: %w", err)
	}
	return nil, result, nil
}

func (d *toolDeps) getProduct(ctx context.Context, req *mcp.CallToolRequest, in getProductInput) (*mcp.CallToolResult, any, error) {
	result, err := d.server.GetProduct(ctx, in.ID)
	if err != nil {
		return nil, nil, fmt.Errorf("failed to get product %d: %w", in.ID, err)
	}
	return nil, result, nil
}

func (d *toolDeps) listCategories(ctx context.Context, req *mcp.CallToolRequest, in struct{}) (*mcp.CallToolResult, any, error) {
	cats, err := d.server.ListCategories(ctx)
	if err != nil {
		return nil, nil, fmt.Errorf("failed to list categories: %w", err)
	}
	return nil, map[string]any{"categories": cats}, nil
}

func (d *toolDeps) listLocations(ctx context.Context, req *mcp.CallToolRequest, in listLocationsInput) (*mcp.CallToolResult, any, error) {
	locs, err := d.server.ListLocations(ctx, in.Query)
	if err != nil {
		return nil, nil, fmt.Errorf("failed to list locations: %w", err)
	}
	return nil, map[string]any{"locations": locs}, nil
}

func (d *toolDeps) searchProducts(ctx context.Context, req *mcp.CallToolRequest, in searchProductsInput) (*mcp.CallToolResult, any, error) {
	result, err := d.server.ListProducts(ctx, api.ListProductsParams{
		Query:  in.Query,
		Status: "all",
	})
	if err != nil {
		return nil, nil, fmt.Errorf("failed to search products: %w", err)
	}
	return nil, result, nil
}

// --- Tool handlers: Stock ---

func (d *toolDeps) listItems(ctx context.Context, req *mcp.CallToolRequest, in listItemsInput) (*mcp.CallToolResult, any, error) {
	items, err := d.server.ListItems(ctx, api.ListItemsParams{
		Status:     in.Status,
		ProductID:  in.ProductID,
		LocationID: in.LocationID,
		DueAfter:   in.DueAfter,
		DueBefore:  in.DueBefore,
	})
	if err != nil {
		return nil, nil, fmt.Errorf("failed to list items: %w", err)
	}
	return nil, map[string]any{"items": items}, nil
}

func (d *toolDeps) consumeItem(ctx context.Context, req *mcp.CallToolRequest, in consumeItemInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("consume_item"); err != nil {
		return nil, nil, err
	}
	result, err := d.server.ConsumeItem(ctx, in.ItemID, in.Reason)
	if err != nil {
		return nil, nil, fmt.Errorf("failed to consume item %d: %w", in.ItemID, err)
	}
	return nil, result, nil
}

func (d *toolDeps) purchaseItem(ctx context.Context, req *mcp.CallToolRequest, in purchaseItemInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("purchase_item"); err != nil {
		return nil, nil, err
	}
	items, err := d.server.PurchaseItem(ctx, api.PurchaseItemParams{
		ProductID:  in.ProductID,
		Quantity:   in.Quantity,
		LocationID: in.LocationID,
		Notes:      in.Notes,
	})
	if err != nil {
		return nil, nil, fmt.Errorf("failed to purchase item: %w", err)
	}
	return nil, map[string]any{"items": items}, nil
}

// --- Tool handlers: Shopping list ---

func (d *toolDeps) listShoppingList(ctx context.Context, req *mcp.CallToolRequest, in struct{}) (*mcp.CallToolResult, any, error) {
	items, err := d.server.ListShoppingList(ctx)
	if err != nil {
		return nil, nil, fmt.Errorf("failed to list shopping list: %w", err)
	}
	return nil, map[string]any{"items": items}, nil
}

func (d *toolDeps) addToShoppingList(ctx context.Context, req *mcp.CallToolRequest, in addToShoppingListInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("add_to_shopping_list"); err != nil {
		return nil, nil, err
	}
	item, err := d.server.AddToShoppingList(ctx, in.ProductID, in.Quantity)
	if err != nil {
		return nil, nil, fmt.Errorf("failed to add to shopping list: %w", err)
	}
	return nil, map[string]any{"item": item}, nil
}

func (d *toolDeps) removeFromShoppingList(ctx context.Context, req *mcp.CallToolRequest, in removeFromShoppingListInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("remove_from_shopping_list"); err != nil {
		return nil, nil, err
	}
	result, err := d.server.RemoveFromShoppingList(ctx, in.ProductID)
	if err != nil {
		return nil, nil, fmt.Errorf("failed to remove from shopping list: %w", err)
	}
	return nil, result, nil
}

// --- Tool handlers: Summary ---

func (d *toolDeps) getSummary(ctx context.Context, req *mcp.CallToolRequest, in struct{}) (*mcp.CallToolResult, any, error) {
	result, err := d.server.GetSummary(ctx)
	if err != nil {
		return nil, nil, fmt.Errorf("failed to get summary: %w", err)
	}
	return nil, result, nil
}
