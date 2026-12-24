package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"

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
		Instructions: `Itemized home inventory management. Mutating tools are disabled in demo mode.

- Use search_products before create_product, to avoid duplicates.
- An item is one unit and is consumed whole: 8 loose lemons are quantity 8, not count_value 8. count, weight, volume and length give the size of one unit or pack.
- purchase_item takes only quantity, location, notes and custom fields. Use create_items for anything else, such as a due date or price.
- Neither create_items nor purchase_item applies freeze days: when adding to a freezer, use create_items with due_on_date.
- create_items and purchase_item clear the product's manual and in-cart shopping list entries, whatever the quantity, so don't call remove_from_shopping_list afterwards. A product below its minimum stock stays listed.
- Barcodes belong to a variant. Don't save in-store weighing labels: they encode weight or price.
- Ask the user before creating a category or location; duplicate names are not rejected.`,
	})

	registerTools(server, s)

	// Stateless: with sessions, tools see the user who opened the session,
	// not the one making the call.
	return mcp.NewStreamableHTTPHandler(func(req *http.Request) *mcp.Server {
		return server
	}, &mcp.StreamableHTTPOptions{Stateless: true})
}

// toolDeps carries the dependencies shared by all tool handlers.
type toolDeps struct {
	server *api.Server
}

func registerTools(server *mcp.Server, s *api.Server) {
	d := &toolDeps{server: s}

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
		Name:        "create_product",
		Description: "Create a new product. Requires name, category_id, and default_location_id. Optionally set due date defaults, measurements, label print mode, and custom fields.",
	}, d.createProduct)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "update_product",
		Description: "Update a product. Only the fields provided are changed; explicit null clears a nullable field. Omitted fields keep their current values.",
		InputSchema: map[string]any{
			"type": "object",
			"properties": map[string]any{
				"id":                              map[string]any{"type": "integer", "description": "Product ID"},
				"name":                            map[string]any{"type": "string", "description": "Product name"},
				"category_id":                     map[string]any{"type": "integer", "description": "Category ID"},
				"default_location_id":             map[string]any{"type": "integer", "description": "Default storage location ID"},
				"default_due_days":                map[string]any{"type": []any{"integer", "null"}, "description": "Default due days for new items (null clears)"},
				"default_due_days_on_open":        map[string]any{"type": []any{"integer", "null"}, "description": "Due days after opening (null clears)"},
				"default_due_days_on_freeze":      map[string]any{"type": []any{"integer", "null"}, "description": "Due days after freezing (null clears)"},
				"default_due_days_on_thaw":        map[string]any{"type": []any{"integer", "null"}, "description": "Due days after thawing (null clears)"},
				"use_average_for_due_date":        map[string]any{"type": "boolean", "description": "Use average due date across items"},
				"use_item_names":                  map[string]any{"type": "boolean", "description": "Allow individual item names"},
				"use_item_measurements":           map[string]any{"type": "boolean", "description": "Allow individual item measurements"},
				"label_print_mode":                map[string]any{"type": "string", "description": "Label print mode: none, single, per_item"},
				"minimum_value":                   map[string]any{"type": []any{"integer", "null"}, "description": "Minimum stock value for low-stock alerts (null clears)"},
				"manually_added_to_shopping_list": map[string]any{"type": "boolean", "description": "Manually pin to shopping list"},
				"volume_value":                    map[string]any{"type": []any{"number", "null"}, "description": "Volume value (null clears)"},
				"volume_unit":                     map[string]any{"type": []any{"string", "null"}, "description": "Volume unit, e.g. l, ml (null clears)"},
				"weight_value":                    map[string]any{"type": []any{"number", "null"}, "description": "Weight value (null clears)"},
				"weight_unit":                     map[string]any{"type": []any{"string", "null"}, "description": "Weight unit, e.g. kg, g (null clears)"},
				"length_value":                    map[string]any{"type": []any{"number", "null"}, "description": "Length value (null clears)"},
				"length_unit":                     map[string]any{"type": []any{"string", "null"}, "description": "Length unit, e.g. cm, m (null clears)"},
				"count_value":                     map[string]any{"type": []any{"number", "null"}, "description": "Pieces per item (null clears)"},
				"count_unit":                      map[string]any{"type": []any{"string", "null"}, "description": "Count unit: ct (null clears)"},
				"custom_fields":                   map[string]any{"type": []any{"object", "null"}, "description": "Custom field values keyed by field key; passed only as sent"},
			},
			"required":             []any{"id"},
			"additionalProperties": false,
		},
	}, d.updateProduct)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "delete_product",
		Description: "Delete a product with its variants, barcodes and all items, including consumption and price history. Cannot be undone: confirm with the user first.",
	}, d.deleteProduct)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "list_categories",
		Description: "List all product categories with their hierarchy.",
	}, d.listCategories)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "create_category",
		Description: "Create a product category. Specify a name and optionally a parent category ID.",
	}, d.createCategory)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "get_category",
		Description: "Get a single category by ID, including its effective custom field definitions (including inherited ones).",
	}, d.getCategory)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "update_category",
		Description: "Update a category. Only the fields provided are changed; an explicit null for parent_id makes the category top-level.",
		InputSchema: map[string]any{
			"type": "object",
			"properties": map[string]any{
				"id":        map[string]any{"type": "integer", "description": "Category ID"},
				"name":      map[string]any{"type": "string", "description": "New category name"},
				"parent_id": map[string]any{"type": []any{"integer", "null"}, "description": "Parent category ID; null makes the category top-level"},
			},
			"required":             []string{"id"},
			"additionalProperties": false,
		},
	}, d.updateCategory)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "delete_category",
		Description: "Delete a category by ID. Subcategories become top-level, and the category's custom field definitions and their values are deleted. Fails if products use it.",
	}, d.deleteCategory)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "list_locations",
		Description: "List all storage locations with their hierarchy. Optionally filter by name query.",
	}, d.listLocations)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "create_location",
		Description: "Create a storage location. Specify a name, optionally a parent location ID, and whether it is a freezer.",
	}, d.createLocation)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "get_location",
		Description: "Get a single location by ID, including the items stored there.",
	}, d.getLocation)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "update_location",
		Description: "Update a location. Only the fields provided are changed; an explicit null for parent_id makes the location top-level.",
		InputSchema: map[string]any{
			"type": "object",
			"properties": map[string]any{
				"id":         map[string]any{"type": "integer", "description": "Location ID"},
				"name":       map[string]any{"type": "string", "description": "New location name"},
				"parent_id":  map[string]any{"type": []any{"integer", "null"}, "description": "Parent location ID; null makes the location top-level"},
				"is_freezer": map[string]any{"type": "boolean", "description": "Whether the location is a freezer"},
			},
			"required":             []string{"id"},
			"additionalProperties": false,
		},
	}, d.updateLocation)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "delete_location",
		Description: "Delete a location by ID. Items stored there are left without a location, and sublocations become top-level. Fails if it is a product's default location.",
	}, d.deleteLocation)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "search_products",
		Description: "Search products by name, barcode, or keywords. Returns matching products with stock information.",
	}, d.searchProducts)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "create_variant",
		Description: "Create a variant under a product. Requires product_id and name; optionally set measurements, barcodes, and custom field values. Returns the created variant.",
	}, d.createVariant)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "update_variant",
		Description: "Update a variant. Only the fields provided are changed; explicit null clears a nullable field (clear a measurement's value and unit together). Omitted fields keep their current values. Barcodes are managed with create_barcode and delete_barcode.",
		InputSchema: map[string]any{
			"type": "object",
			"properties": map[string]any{
				"id":            map[string]any{"type": "integer", "description": "Variant ID"},
				"name":          map[string]any{"type": "string", "description": "Variant name (must not be blank)"},
				"volume_value":  map[string]any{"type": []any{"number", "null"}, "description": "Volume value (null clears; clear volume_unit together)"},
				"volume_unit":   map[string]any{"type": []any{"string", "null"}, "description": "Volume unit, e.g. l, ml (null clears; clear volume_value together)"},
				"weight_value":  map[string]any{"type": []any{"number", "null"}, "description": "Weight value (null clears; clear weight_unit together)"},
				"weight_unit":   map[string]any{"type": []any{"string", "null"}, "description": "Weight unit, e.g. kg, g (null clears; clear weight_value together)"},
				"length_value":  map[string]any{"type": []any{"number", "null"}, "description": "Length value (null clears; clear length_unit together)"},
				"length_unit":   map[string]any{"type": []any{"string", "null"}, "description": "Length unit, e.g. cm, m (null clears; clear length_value together)"},
				"count_value":   map[string]any{"type": []any{"number", "null"}, "description": "Pieces per item (null clears; clear count_unit together)"},
				"count_unit":    map[string]any{"type": []any{"string", "null"}, "description": "Count unit: ct (null clears; clear count_value together)"},
				"custom_fields": map[string]any{"type": []any{"object", "null"}, "description": "Custom field values keyed by field key; passed only as sent"},
			},
			"required":             []any{"id"},
			"additionalProperties": false,
		},
	}, d.updateVariant)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "delete_variant",
		Description: "Delete a variant by ID. Its barcodes are deleted and items that referenced it keep no variant.",
	}, d.deleteVariant)

	// --- Stock tools ---

	mcp.AddTool(server, &mcp.Tool{
		Name:        "list_items",
		Description: "List stock items (individual units). Filter by status (in_stock, consumed, all), product, location, or due date range.",
	}, d.listItems)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "create_items",
		Description: "Create stock items for an existing product. Supports quantity, location, dates, measurements, price, and custom fields. Does not print labels.",
	}, d.createItems)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "update_item",
		Description: "Partially update a stock item: only the fields provided are changed, and an explicit null clears a nullable field. Requires the item ID.",
		InputSchema: map[string]any{
			"type": "object",
			"properties": map[string]any{
				"id":                map[string]any{"type": "integer", "description": "Item ID"},
				"name":              map[string]any{"type": []any{"string", "null"}, "description": "Item name (null clears)"},
				"variant_id":        map[string]any{"type": []any{"integer", "null"}, "description": "Variant ID (null clears)"},
				"location_id":       map[string]any{"type": []any{"integer", "null"}, "description": "Location ID (null clears). Does not recalculate the due date; use transfer_item to move"},
				"store_id":          map[string]any{"type": []any{"integer", "null"}, "description": "Store layout ID (null clears)"},
				"price_cents":       map[string]any{"type": []any{"integer", "null"}, "description": "Price in cents (null clears)"},
				"purchased_on_date": map[string]any{"type": []any{"string", "null"}, "description": "Purchase date YYYY-MM-DD (null clears)"},
				"opened_on_date":    map[string]any{"type": []any{"string", "null"}, "description": "Opened date YYYY-MM-DD (null clears). Does not recalculate the due date; use open_item"},
				"due_on_date":       map[string]any{"type": []any{"string", "null"}, "description": "Due date YYYY-MM-DD (null clears)"},
				"consumed_on_date":  map[string]any{"type": []any{"string", "null"}, "description": "Consumed date YYYY-MM-DD (null clears)"},
				"consumed_reason":   map[string]any{"type": []any{"string", "null"}, "description": "Consumption reason: used, spoiled or missing (null clears). Kept only when consumed_on_date is set; to consume an item, use consume_item"},
				"notes":             map[string]any{"type": []any{"string", "null"}, "description": "Notes (null clears)"},
				"volume_value":      map[string]any{"type": []any{"number", "null"}, "description": "Volume value (null clears)"},
				"volume_unit":       map[string]any{"type": []any{"string", "null"}, "description": "Volume unit, e.g. l, ml (null clears)"},
				"weight_value":      map[string]any{"type": []any{"number", "null"}, "description": "Weight value (null clears)"},
				"weight_unit":       map[string]any{"type": []any{"string", "null"}, "description": "Weight unit, e.g. kg, g (null clears)"},
				"length_value":      map[string]any{"type": []any{"number", "null"}, "description": "Length value (null clears)"},
				"length_unit":       map[string]any{"type": []any{"string", "null"}, "description": "Length unit, e.g. cm, m (null clears)"},
				"count_value":       map[string]any{"type": []any{"number", "null"}, "description": "Pieces per item (null clears)"},
				"count_unit":        map[string]any{"type": []any{"string", "null"}, "description": "Count unit: ct (null clears)"},
				"custom_fields":     map[string]any{"type": []any{"object", "null"}, "description": "Custom field values keyed by field key; applied only when sent"},
			},
			"required":             []string{"id"},
			"additionalProperties": false,
		},
	}, d.updateItem)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "delete_item",
		Description: "Permanently delete a stock item and its history. Only for mistakes; use consume_item for items that were used or spoiled.",
	}, d.deleteItem)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "open_item",
		Description: "Mark an item as opened. If the product has default_due_days_on_open, the due date becomes today plus those days, unless it is already earlier. An opened item is left unchanged. Does not print labels.",
	}, d.openItem)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "transfer_item",
		Description: "Move an item to another location. Into a freezer, the due date becomes today plus the product's default_due_days_on_freeze; out of one, today plus default_due_days_on_thaw. This replaces the old date, even an earlier one. Otherwise, or without that limit, the date is unchanged. Does not print labels.",
	}, d.transferItem)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "consume_item",
		Description: "Consume one specific item. An already consumed item is left unchanged.",
	}, d.consumeItem)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "consume_next_item",
		Description: "Consume one item of a product when it doesn't matter which: earliest due date first, undated items last. Opened items get no priority.",
	}, d.consumeNextItem)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "consume_all_items",
		Description: "Consume every in-stock item of a product. Fails when none are in stock.",
	}, d.consumeAllItems)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "purchase_item",
		Description: "Create stock items for an existing product (simple purchase).",
	}, d.purchaseItem)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "create_barcode",
		Description: "Add a barcode to a variant. Requires variant_id and the barcode value; default_quantity defaults to 1. Returns the created barcode.",
	}, d.createBarcode)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "delete_barcode",
		Description: "Delete a barcode by ID.",
	}, d.deleteBarcode)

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
	if d.server.DemoMode {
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
	ProductID    int64          `json:"product_id" jsonschema:"ID of the product to purchase"`
	Quantity     int            `json:"quantity,omitempty" jsonschema:"Number of items to create (default 1, max 500)"`
	LocationID   *int64         `json:"location_id,omitempty" jsonschema:"Location ID for the new items (defaults to product's default location)"`
	Notes        *string        `json:"notes,omitempty" jsonschema:"Optional notes for the new items"`
	CustomFields map[string]any `json:"custom_fields,omitempty" jsonschema:"Optional custom field values for the new items (required when the product's category defines required item custom fields)"`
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
	q := make(url.Values)
	if in.Query != "" {
		q.Set("q", in.Query)
	}
	if in.Status != "" {
		q.Set("status", in.Status)
	}
	if in.CategoryID > 0 {
		q.Set("category_id", strconv.FormatInt(in.CategoryID, 10))
	}
	if in.LocationID > 0 {
		q.Set("location_id", strconv.FormatInt(in.LocationID, 10))
	}
	if in.Sort != "" {
		q.Set("sort", in.Sort)
	}
	var result api.ListProductsResult
	if err := d.invoke(ctx, "list_products", http.MethodGet, "/api/products", q, nil, &result); err != nil {
		return nil, nil, err
	}
	return nil, &result, nil
}

func (d *toolDeps) getProduct(ctx context.Context, req *mcp.CallToolRequest, in getProductInput) (*mcp.CallToolResult, any, error) {
	// The route returns a superset (price history, recent consumed, field
	// definitions, detail custom fields); the tool keeps its {product,
	// variants, items} projection.
	var resp struct {
		Product  *api.Product  `json:"product"`
		Variants []api.Variant `json:"variants"`
		Items    []api.Item    `json:"items"`
	}
	if err := d.invoke(ctx, "get_product", http.MethodGet, fmt.Sprintf("/api/products/%d", in.ID), nil, nil, &resp); err != nil {
		return nil, nil, err
	}
	return nil, &api.GetProductResult{Product: resp.Product, Variants: resp.Variants, Items: resp.Items}, nil
}

func (d *toolDeps) listCategories(ctx context.Context, req *mcp.CallToolRequest, in struct{}) (*mcp.CallToolResult, any, error) {
	var resp struct {
		Categories []api.Category `json:"categories"`
	}
	if err := d.invoke(ctx, "list_categories", http.MethodGet, "/api/categories", nil, nil, &resp); err != nil {
		return nil, nil, err
	}
	cats := resp.Categories
	if cats == nil {
		cats = []api.Category{}
	}
	return nil, map[string]any{"categories": cats}, nil
}

func (d *toolDeps) listLocations(ctx context.Context, req *mcp.CallToolRequest, in listLocationsInput) (*mcp.CallToolResult, any, error) {
	q := make(url.Values)
	if in.Query != "" {
		q.Set("q", in.Query)
	}
	var resp struct {
		Locations []api.Location `json:"locations"`
	}
	if err := d.invoke(ctx, "list_locations", http.MethodGet, "/api/locations", q, nil, &resp); err != nil {
		return nil, nil, err
	}
	locs := resp.Locations
	if locs == nil {
		locs = []api.Location{}
	}
	return nil, map[string]any{"locations": locs}, nil
}

func (d *toolDeps) searchProducts(ctx context.Context, req *mcp.CallToolRequest, in searchProductsInput) (*mcp.CallToolResult, any, error) {
	q := make(url.Values)
	q.Set("q", in.Query)
	q.Set("status", "all")
	var result api.ListProductsResult
	if err := d.invoke(ctx, "search_products", http.MethodGet, "/api/products", q, nil, &result); err != nil {
		return nil, nil, err
	}
	return nil, &result, nil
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
	var result api.ConsumeItemResult
	body := map[string]any{"reason": in.Reason}
	if err := d.invoke(ctx, "consume_item", http.MethodPost, fmt.Sprintf("/api/items/%d/consume", in.ItemID), nil, body, &result); err != nil {
		return nil, nil, err
	}
	return nil, &result, nil
}

func (d *toolDeps) purchaseItem(ctx context.Context, req *mcp.CallToolRequest, in purchaseItemInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("purchase_item"); err != nil {
		return nil, nil, err
	}
	// Keep today's location semantics: a non-positive location_id falls back
	// to the product's default location, and a positive one must exist (the
	// route does not validate location existence).
	locID := in.LocationID
	if locID != nil && *locID <= 0 {
		locID = nil
	}
	if locID != nil {
		status, _, err := d.callRoute(ctx, http.MethodGet, fmt.Sprintf("/api/locations/%d", *locID), nil, nil)
		if err != nil {
			return nil, nil, err
		}
		if status == http.StatusNotFound {
			return nil, nil, fmt.Errorf("location_id does not exist")
		}
		if status >= 400 {
			return nil, nil, fmt.Errorf("purchase_item failed due to an internal error")
		}
	}
	body := map[string]any{
		"product_id":       in.ProductID,
		"quantity":         in.Quantity,
		"location_id":      locID,
		"notes":            in.Notes,
		"custom_fields":    in.CustomFields,
		"label_print_mode": "none",
	}
	var resp struct {
		Items []api.Item `json:"items"`
	}
	if err := d.invoke(ctx, "purchase_item", http.MethodPost, "/api/items", nil, body, &resp); err != nil {
		return nil, nil, err
	}
	items := resp.Items
	if items == nil {
		items = []api.Item{}
	}
	return nil, map[string]any{"items": items}, nil
}

// --- Tool handlers: Shopping list ---

func (d *toolDeps) listShoppingList(ctx context.Context, req *mcp.CallToolRequest, in struct{}) (*mcp.CallToolResult, any, error) {
	var resp struct {
		Items []api.ShoppingListItem `json:"items"`
	}
	if err := d.invoke(ctx, "list_shopping_list", http.MethodGet, "/api/shopping-list", nil, nil, &resp); err != nil {
		return nil, nil, err
	}
	items := resp.Items
	if items == nil {
		items = []api.ShoppingListItem{}
	}
	return nil, map[string]any{"items": items}, nil
}

func (d *toolDeps) addToShoppingList(ctx context.Context, req *mcp.CallToolRequest, in addToShoppingListInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("add_to_shopping_list"); err != nil {
		return nil, nil, err
	}
	body := map[string]any{"product_id": in.ProductID}
	if in.Quantity != nil {
		body["quantity"] = *in.Quantity
	}
	var resp struct {
		Item *api.ShoppingListItem `json:"item"`
	}
	if err := d.invoke(ctx, "add_to_shopping_list", http.MethodPost, "/api/shopping-list", nil, body, &resp); err != nil {
		return nil, nil, err
	}
	return nil, map[string]any{"item": resp.Item}, nil
}

func (d *toolDeps) removeFromShoppingList(ctx context.Context, req *mcp.CallToolRequest, in removeFromShoppingListInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("remove_from_shopping_list"); err != nil {
		return nil, nil, err
	}
	var resp struct {
		StillOnList bool    `json:"still_on_list"`
		Reason      *string `json:"reason"`
	}
	if err := d.invoke(ctx, "remove_from_shopping_list", http.MethodDelete, fmt.Sprintf("/api/shopping-list/%d", in.ProductID), nil, nil, &resp); err != nil {
		return nil, nil, err
	}
	return nil, &api.RemoveFromShoppingListResult{StillOnList: resp.StillOnList, Reason: resp.Reason}, nil
}

// --- Tool handlers: Summary ---

func (d *toolDeps) getSummary(ctx context.Context, req *mcp.CallToolRequest, in struct{}) (*mcp.CallToolResult, any, error) {
	var result api.SummaryResult
	if err := d.invoke(ctx, "get_summary", http.MethodGet, "/api/summary", nil, nil, &result); err != nil {
		return nil, nil, err
	}
	return nil, &result, nil
}

// --- Tool input types: Products & product-level consume ---

// createProductInput mirrors api.ProductInput fields (design decision 3).
type createProductInput struct {
	Name                        string         `json:"name" jsonschema:"Product name (required)"`
	CategoryID                  int64          `json:"category_id" jsonschema:"Category ID (required)"`
	DefaultLocationID           int64          `json:"default_location_id" jsonschema:"Default storage location ID (required)"`
	DefaultDueDays              *int           `json:"default_due_days,omitempty" jsonschema:"Default due days for new items"`
	DefaultDueDaysOnOpen        *int           `json:"default_due_days_on_open,omitempty" jsonschema:"Due days after opening"`
	DefaultDueDaysOnFreeze      *int           `json:"default_due_days_on_freeze,omitempty" jsonschema:"Due days after freezing"`
	DefaultDueDaysOnThaw        *int           `json:"default_due_days_on_thaw,omitempty" jsonschema:"Due days after thawing"`
	UseAverageForDueDate        bool           `json:"use_average_for_due_date,omitempty" jsonschema:"Use average due date across items"`
	UseItemNames                bool           `json:"use_item_names,omitempty" jsonschema:"Allow individual item names"`
	UseItemMeasurements         bool           `json:"use_item_measurements,omitempty" jsonschema:"Allow individual item measurements"`
	LabelPrintMode              string         `json:"label_print_mode,omitempty" jsonschema:"Label print mode: none, single, per_item (default)"`
	MinimumValue                *int           `json:"minimum_value,omitempty" jsonschema:"Minimum stock value for low-stock alerts"`
	ManuallyAddedToShoppingList bool           `json:"manually_added_to_shopping_list,omitempty" jsonschema:"Manually pin to shopping list"`
	VolumeValue                 *float64       `json:"volume_value,omitempty" jsonschema:"Volume value"`
	VolumeUnit                  *string        `json:"volume_unit,omitempty" jsonschema:"Volume unit, e.g. l, ml"`
	WeightValue                 *float64       `json:"weight_value,omitempty" jsonschema:"Weight value"`
	WeightUnit                  *string        `json:"weight_unit,omitempty" jsonschema:"Weight unit, e.g. kg, g"`
	LengthValue                 *float64       `json:"length_value,omitempty" jsonschema:"Length value"`
	LengthUnit                  *string        `json:"length_unit,omitempty" jsonschema:"Length unit, e.g. cm, m"`
	CountValue                  *float64       `json:"count_value,omitempty" jsonschema:"Pieces per item"`
	CountUnit                   *string        `json:"count_unit,omitempty" jsonschema:"Count unit: ct"`
	CustomFields                map[string]any `json:"custom_fields,omitempty" jsonschema:"Custom field values keyed by field key"`
}

type deleteProductInput struct {
	ID int64 `json:"id" jsonschema:"Product ID"`
}

type consumeNextItemInput struct {
	ProductID int64  `json:"product_id" jsonschema:"ID of the product whose next-due item to consume"`
	Reason    string `json:"reason,omitempty" jsonschema:"Reason for consumption: used (default) or spoiled"`
}

type consumeAllItemsInput struct {
	ProductID int64  `json:"product_id" jsonschema:"ID of the product whose items to consume"`
	Reason    string `json:"reason,omitempty" jsonschema:"Reason for consumption: used (default) or spoiled"`
}

// --- Tool handlers: Products & product-level consume ---

// mcpError converts a shared-method error into an MCP tool error per design
// decision 7: expected client errors (*api.apiError) surface their message
// (plus the existing product's ID and name on a duplicate-name conflict);
// internal errors are hidden behind a generic message.
func mcpError(tool string, err error) error {
	_, message, existing, ok := api.ApiErrorInfo(err)
	if !ok {
		log.Printf("mcp %s: %v", tool, err)
		return fmt.Errorf("%s failed due to an internal error", tool)
	}
	if existing != nil {
		return fmt.Errorf("%s (existing product ID %d, name %q)", message, existing.ID, existing.Name)
	}
	return fmt.Errorf("%s", message)
}

// normalizeConsumeReason defaults an empty reason to "used" and rejects
// anything else, matching the REST parseConsumeReason behavior.
func normalizeConsumeReason(reason string) (string, error) {
	switch strings.TrimSpace(reason) {
	case "":
		return "used", nil
	case "used", "spoiled":
		return strings.TrimSpace(reason), nil
	default:
		return "", fmt.Errorf("invalid reason: must be \"used\" or \"spoiled\"")
	}
}

func (d *toolDeps) createProduct(ctx context.Context, req *mcp.CallToolRequest, in createProductInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("create_product"); err != nil {
		return nil, nil, err
	}
	var resp struct {
		Product *api.Product `json:"product"`
	}
	if err := d.invoke(ctx, "create_product", http.MethodPost, "/api/products", nil, in, &resp); err != nil {
		return nil, nil, err
	}
	return nil, resp.Product, nil
}

func (d *toolDeps) updateProduct(ctx context.Context, req *mcp.CallToolRequest, in map[string]any) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("update_product"); err != nil {
		return nil, nil, err
	}
	id, err := patchIDArg(in, "update_product")
	if err != nil {
		return nil, nil, err
	}
	// PATCH is full-replace, so read the current product, merge the patch,
	// and write the merged result back.
	var getResp struct {
		Product *api.Product `json:"product"`
	}
	if err := d.invoke(ctx, "update_product", http.MethodGet, fmt.Sprintf("/api/products/%d", id), nil, nil, &getResp); err != nil {
		return nil, nil, err
	}
	if getResp.Product == nil {
		return nil, nil, fmt.Errorf("product not found")
	}
	var input api.ProductInput
	if err := overlayPatch("update_product", getResp.Product, in, &input); err != nil {
		return nil, nil, err
	}
	var patchResp struct {
		Product *api.Product `json:"product"`
	}
	if err := d.invoke(ctx, "update_product", http.MethodPatch, fmt.Sprintf("/api/products/%d", id), nil, input, &patchResp); err != nil {
		return nil, nil, err
	}
	return nil, patchResp.Product, nil
}

func (d *toolDeps) deleteProduct(ctx context.Context, req *mcp.CallToolRequest, in deleteProductInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("delete_product"); err != nil {
		return nil, nil, err
	}
	if err := d.invoke(ctx, "delete_product", http.MethodDelete, fmt.Sprintf("/api/products/%d", in.ID), nil, nil, nil); err != nil {
		return nil, nil, err
	}
	return nil, map[string]any{"deleted": true, "id": in.ID}, nil
}

func (d *toolDeps) consumeNextItem(ctx context.Context, req *mcp.CallToolRequest, in consumeNextItemInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("consume_next_item"); err != nil {
		return nil, nil, err
	}
	reason, err := normalizeConsumeReason(in.Reason)
	if err != nil {
		return nil, nil, err
	}
	var result api.ConsumeNextItemResult
	body := map[string]any{"reason": reason}
	if err := d.invoke(ctx, "consume_next_item", http.MethodPost, fmt.Sprintf("/api/products/%d/consume-next", in.ProductID), nil, body, &result); err != nil {
		return nil, nil, err
	}
	return nil, &result, nil
}

func (d *toolDeps) consumeAllItems(ctx context.Context, req *mcp.CallToolRequest, in consumeAllItemsInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("consume_all_items"); err != nil {
		return nil, nil, err
	}
	reason, err := normalizeConsumeReason(in.Reason)
	if err != nil {
		return nil, nil, err
	}
	var result api.ConsumeAllItemsResult
	body := map[string]any{"reason": reason}
	if err := d.invoke(ctx, "consume_all_items", http.MethodPost, fmt.Sprintf("/api/products/%d/consume-all", in.ProductID), nil, body, &result); err != nil {
		return nil, nil, err
	}
	return nil, &result, nil
}

// --- Tool input types: Categories & Locations ---

type createCategoryInput struct {
	Name     string `json:"name" jsonschema:"Category name (required)"`
	ParentID *int64 `json:"parent_id,omitempty" jsonschema:"Parent category ID (optional; omit for a top-level category)"`
}

type getCategoryInput struct {
	ID int64 `json:"id" jsonschema:"Category ID"`
}

// getCategoryResult is the get_category tool output: the category plus its
// effective custom field definitions (including inherited ones).
type getCategoryResult struct {
	Category     *api.Category             `json:"category"`
	CustomFields []api.CategoryCustomField `json:"custom_fields"`
}

type deleteCategoryInput struct {
	ID int64 `json:"id" jsonschema:"Category ID to delete"`
}

type createLocationInput struct {
	Name      string `json:"name" jsonschema:"Location name (required)"`
	ParentID  *int64 `json:"parent_id,omitempty" jsonschema:"Parent location ID (optional; omit for a top-level location)"`
	IsFreezer bool   `json:"is_freezer,omitempty" jsonschema:"Whether the location is a freezer"`
}

type getLocationInput struct {
	ID int64 `json:"id" jsonschema:"Location ID"`
}

type deleteLocationInput struct {
	ID int64 `json:"id" jsonschema:"Location ID to delete"`
}

// --- Shared helpers for the CRUD tools ---

// patchInt64 converts a number from a patch map to an int64. JSON numbers
// arrive as float64 over the MCP protocol; direct calls may pass int or int64.
func patchInt64(v any) (int64, error) {
	switch n := v.(type) {
	case float64:
		return int64(n), nil
	case float32:
		return int64(n), nil
	case int:
		return int64(n), nil
	case int32:
		return int64(n), nil
	case int64:
		return n, nil
	}
	return 0, fmt.Errorf("not an integer: %v", v)
}

// patchIDArg extracts the required "id" argument from a partial-update patch map.
func patchIDArg(patch map[string]any, tool string) (int64, error) {
	v, ok := patch["id"]
	if !ok || v == nil {
		return 0, fmt.Errorf("tool %q requires an \"id\" argument", tool)
	}
	id, err := patchInt64(v)
	if err != nil {
		return 0, fmt.Errorf("tool %q: \"id\" must be an integer", tool)
	}
	return id, nil
}

// overlayPatch loads the current record into out and overlays only the sent
// fields (design decision 4): absent keys keep their loaded values, an
// explicit null clears pointer fields. Custom fields (and variant barcodes)
// are cleared after loading so they are passed only as sent.
func overlayPatch(tool string, current any, sent map[string]any, out any) error {
	curJSON, err := json.Marshal(current)
	if err != nil {
		return fmt.Errorf("%s failed due to an internal error", tool)
	}
	if err := json.Unmarshal(curJSON, out); err != nil {
		return fmt.Errorf("%s failed due to an internal error", tool)
	}
	switch o := out.(type) {
	case *api.ProductInput:
		o.CustomFields = nil
	case *api.VariantInput:
		o.CustomFields = nil
		o.Barcodes = nil
	}
	patch := make(map[string]any, len(sent))
	for k, v := range sent {
		if k != "id" {
			patch[k] = v
		}
	}
	sentJSON, err := json.Marshal(patch)
	if err != nil {
		return fmt.Errorf("%s failed due to an internal error", tool)
	}
	if err := json.Unmarshal(sentJSON, out); err != nil {
		return fmt.Errorf("%s: invalid field values: %v", tool, err)
	}
	return nil
}

// --- Tool handlers: Categories ---

func (d *toolDeps) createCategory(ctx context.Context, req *mcp.CallToolRequest, in createCategoryInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("create_category"); err != nil {
		return nil, nil, err
	}
	var resp struct {
		Category *api.Category `json:"category"`
	}
	if err := d.invoke(ctx, "create_category", http.MethodPost, "/api/categories", nil, in, &resp); err != nil {
		return nil, nil, err
	}
	return nil, resp.Category, nil
}

func (d *toolDeps) getCategory(ctx context.Context, req *mcp.CallToolRequest, in getCategoryInput) (*mcp.CallToolResult, any, error) {
	// The category route returns only the Category; the effective
	// (inherited) custom field definitions come from the /fields route.
	var catResp struct {
		Category *api.Category `json:"category"`
	}
	if err := d.invoke(ctx, "get_category", http.MethodGet, fmt.Sprintf("/api/categories/%d", in.ID), nil, nil, &catResp); err != nil {
		return nil, nil, err
	}
	var fieldsResp struct {
		Fields []api.CategoryCustomField `json:"fields"`
	}
	if err := d.invoke(ctx, "get_category", http.MethodGet, fmt.Sprintf("/api/categories/%d/fields", in.ID), nil, nil, &fieldsResp); err != nil {
		return nil, nil, err
	}
	return nil, &getCategoryResult{Category: catResp.Category, CustomFields: fieldsResp.Fields}, nil
}

func (d *toolDeps) updateCategory(ctx context.Context, req *mcp.CallToolRequest, in map[string]any) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("update_category"); err != nil {
		return nil, nil, err
	}
	id, err := patchIDArg(in, "update_category")
	if err != nil {
		return nil, nil, err
	}
	var getResp struct {
		Category *api.Category `json:"category"`
	}
	if err := d.invoke(ctx, "update_category", http.MethodGet, fmt.Sprintf("/api/categories/%d", id), nil, nil, &getResp); err != nil {
		return nil, nil, err
	}
	if getResp.Category == nil {
		return nil, nil, fmt.Errorf("category not found")
	}
	var input api.CategoryInput
	if err := overlayPatch("update_category", getResp.Category, in, &input); err != nil {
		return nil, nil, err
	}
	var patchResp struct {
		Category *api.Category `json:"category"`
	}
	if err := d.invoke(ctx, "update_category", http.MethodPatch, fmt.Sprintf("/api/categories/%d", id), nil, input, &patchResp); err != nil {
		return nil, nil, err
	}
	return nil, patchResp.Category, nil
}

func (d *toolDeps) deleteCategory(ctx context.Context, req *mcp.CallToolRequest, in deleteCategoryInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("delete_category"); err != nil {
		return nil, nil, err
	}
	if err := d.invoke(ctx, "delete_category", http.MethodDelete, fmt.Sprintf("/api/categories/%d", in.ID), nil, nil, nil); err != nil {
		return nil, nil, err
	}
	return nil, map[string]any{"ok": true}, nil
}

// --- Tool handlers: Locations ---

func (d *toolDeps) createLocation(ctx context.Context, req *mcp.CallToolRequest, in createLocationInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("create_location"); err != nil {
		return nil, nil, err
	}
	var resp struct {
		Location *api.Location `json:"location"`
	}
	if err := d.invoke(ctx, "create_location", http.MethodPost, "/api/locations", nil, in, &resp); err != nil {
		return nil, nil, err
	}
	return nil, resp.Location, nil
}

func (d *toolDeps) getLocation(ctx context.Context, req *mcp.CallToolRequest, in getLocationInput) (*mcp.CallToolResult, any, error) {
	var result api.GetLocationResult
	if err := d.invoke(ctx, "get_location", http.MethodGet, fmt.Sprintf("/api/locations/%d", in.ID), nil, nil, &result); err != nil {
		return nil, nil, err
	}
	return nil, &result, nil
}

func (d *toolDeps) updateLocation(ctx context.Context, req *mcp.CallToolRequest, in map[string]any) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("update_location"); err != nil {
		return nil, nil, err
	}
	id, err := patchIDArg(in, "update_location")
	if err != nil {
		return nil, nil, err
	}
	var getResp struct {
		Location *api.Location `json:"location"`
	}
	if err := d.invoke(ctx, "update_location", http.MethodGet, fmt.Sprintf("/api/locations/%d", id), nil, nil, &getResp); err != nil {
		return nil, nil, err
	}
	if getResp.Location == nil {
		return nil, nil, fmt.Errorf("location not found")
	}
	var input api.LocationInput
	if err := overlayPatch("update_location", getResp.Location, in, &input); err != nil {
		return nil, nil, err
	}
	var patchResp struct {
		Location *api.Location `json:"location"`
	}
	if err := d.invoke(ctx, "update_location", http.MethodPatch, fmt.Sprintf("/api/locations/%d", id), nil, input, &patchResp); err != nil {
		return nil, nil, err
	}
	return nil, patchResp.Location, nil
}

func (d *toolDeps) deleteLocation(ctx context.Context, req *mcp.CallToolRequest, in deleteLocationInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("delete_location"); err != nil {
		return nil, nil, err
	}
	if err := d.invoke(ctx, "delete_location", http.MethodDelete, fmt.Sprintf("/api/locations/%d", in.ID), nil, nil, nil); err != nil {
		return nil, nil, err
	}
	return nil, map[string]any{"ok": true}, nil
}

// --- Tool input types: Variants & barcodes ---

// createVariantInput mirrors api.VariantInput fields (design decision 3).
type createVariantInput struct {
	ProductID    int64              `json:"product_id" jsonschema:"ID of the product to create the variant under"`
	Name         string             `json:"name" jsonschema:"Variant name"`
	VolumeValue  *float64           `json:"volume_value,omitempty" jsonschema:"Volume value (requires volume_unit)"`
	VolumeUnit   *string            `json:"volume_unit,omitempty" jsonschema:"Volume unit, e.g. l, ml (requires volume_value)"`
	WeightValue  *float64           `json:"weight_value,omitempty" jsonschema:"Weight value (requires weight_unit)"`
	WeightUnit   *string            `json:"weight_unit,omitempty" jsonschema:"Weight unit, e.g. kg, g (requires weight_value)"`
	LengthValue  *float64           `json:"length_value,omitempty" jsonschema:"Length value (requires length_unit)"`
	LengthUnit   *string            `json:"length_unit,omitempty" jsonschema:"Length unit, e.g. cm, m (requires length_value)"`
	CountValue   *float64           `json:"count_value,omitempty" jsonschema:"Pieces per item (requires count_unit)"`
	CountUnit    *string            `json:"count_unit,omitempty" jsonschema:"Count unit: ct (requires count_value)"`
	Barcodes     []api.BarcodeInput `json:"barcodes,omitempty" jsonschema:"Optional barcodes for the variant"`
	CustomFields map[string]any     `json:"custom_fields,omitempty" jsonschema:"Custom field values keyed by field key"`
}

type deleteVariantInput struct {
	ID int64 `json:"id" jsonschema:"Variant ID"`
}

type createBarcodeInput struct {
	VariantID       int64  `json:"variant_id" jsonschema:"ID of the variant to add the barcode to"`
	Barcode         string `json:"barcode" jsonschema:"Barcode value"`
	DefaultQuantity int    `json:"default_quantity,omitempty" jsonschema:"Default quantity (default 1)"`
}

type deleteBarcodeInput struct {
	ID int64 `json:"id" jsonschema:"Barcode ID"`
}

// --- Tool handlers: Variants & barcodes ---

func (d *toolDeps) createVariant(ctx context.Context, req *mcp.CallToolRequest, in createVariantInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("create_variant"); err != nil {
		return nil, nil, err
	}
	body := api.VariantInput{
		Name:         in.Name,
		VolumeValue:  in.VolumeValue,
		VolumeUnit:   in.VolumeUnit,
		WeightValue:  in.WeightValue,
		WeightUnit:   in.WeightUnit,
		LengthValue:  in.LengthValue,
		LengthUnit:   in.LengthUnit,
		CountValue:   in.CountValue,
		CountUnit:    in.CountUnit,
		Barcodes:     in.Barcodes,
		CustomFields: in.CustomFields,
	}
	var resp struct {
		Variant *api.Variant `json:"variant"`
	}
	if err := d.invoke(ctx, "create_variant", http.MethodPost, fmt.Sprintf("/api/products/%d/variants", in.ProductID), nil, body, &resp); err != nil {
		return nil, nil, err
	}
	return nil, resp.Variant, nil
}

func (d *toolDeps) updateVariant(ctx context.Context, req *mcp.CallToolRequest, in map[string]any) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("update_variant"); err != nil {
		return nil, nil, err
	}
	id, err := patchIDArg(in, "update_variant")
	if err != nil {
		return nil, nil, err
	}

	// Reject a blank name when the "name" key is present (design decision 4).
	if name, present := in["name"]; present {
		if s, ok := name.(string); ok && strings.TrimSpace(s) == "" {
			return nil, nil, fmt.Errorf("update_variant: name must not be blank")
		}
	}

	cur, err := d.server.GetVariant(ctx, id)
	if err != nil {
		return nil, nil, mcpError("update_variant", err)
	}
	var input api.VariantInput
	if err := overlayPatch("update_variant", cur, in, &input); err != nil {
		return nil, nil, err
	}
	if err := d.invoke(ctx, "update_variant", http.MethodPatch, fmt.Sprintf("/api/variants/%d", id), nil, input, nil); err != nil {
		return nil, nil, err
	}
	return nil, map[string]any{"updated": true, "id": id}, nil
}

func (d *toolDeps) deleteVariant(ctx context.Context, req *mcp.CallToolRequest, in deleteVariantInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("delete_variant"); err != nil {
		return nil, nil, err
	}
	if err := d.invoke(ctx, "delete_variant", http.MethodDelete, fmt.Sprintf("/api/variants/%d", in.ID), nil, nil, nil); err != nil {
		return nil, nil, err
	}
	return nil, map[string]any{"deleted": true, "id": in.ID}, nil
}

func (d *toolDeps) createBarcode(ctx context.Context, req *mcp.CallToolRequest, in createBarcodeInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("create_barcode"); err != nil {
		return nil, nil, err
	}
	body := api.BarcodeInput{Barcode: in.Barcode, DefaultQuantity: in.DefaultQuantity}
	var resp struct {
		Barcode *api.Barcode `json:"barcode"`
	}
	if err := d.invoke(ctx, "create_barcode", http.MethodPost, fmt.Sprintf("/api/variants/%d/barcodes", in.VariantID), nil, body, &resp); err != nil {
		return nil, nil, err
	}
	return nil, resp.Barcode, nil
}

func (d *toolDeps) deleteBarcode(ctx context.Context, req *mcp.CallToolRequest, in deleteBarcodeInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("delete_barcode"); err != nil {
		return nil, nil, err
	}
	if err := d.invoke(ctx, "delete_barcode", http.MethodDelete, fmt.Sprintf("/api/barcodes/%d", in.ID), nil, nil, nil); err != nil {
		return nil, nil, err
	}
	return nil, map[string]any{"deleted": true, "id": in.ID}, nil
}

// --- Tool input types: Items ---

// createItemsInput mirrors the POST /api/items request body (design decision 3).
type createItemsInput struct {
	ProductID            int64          `json:"product_id" jsonschema:"ID of the product to create items for (required)"`
	Quantity             int            `json:"quantity,omitempty" jsonschema:"Number of items to create (default 1, max 500)"`
	Name                 *string        `json:"name,omitempty" jsonschema:"Optional name for the new items"`
	VariantID            *int64         `json:"variant_id,omitempty" jsonschema:"Optional variant ID for the new items"`
	LocationID           *int64         `json:"location_id,omitempty" jsonschema:"Location ID for the new items (defaults to the product's default location)"`
	SetAsDefaultLocation bool           `json:"set_as_default_location,omitempty" jsonschema:"Set the given location as the product's default location"`
	StoreID              *int64         `json:"store_id,omitempty" jsonschema:"Optional store layout ID"`
	PriceCents           *int64         `json:"price_cents,omitempty" jsonschema:"Optional price in cents"`
	PurchasedOnDate      *string        `json:"purchased_on_date,omitempty" jsonschema:"Purchase date (YYYY-MM-DD, defaults to today)"`
	DueOnDate            *string        `json:"due_on_date,omitempty" jsonschema:"Due date (YYYY-MM-DD, defaults to the product's due date rule)"`
	Notes                *string        `json:"notes,omitempty" jsonschema:"Optional notes for the new items"`
	VolumeValue          *float64       `json:"volume_value,omitempty" jsonschema:"Volume value (requires volume_unit)"`
	VolumeUnit           *string        `json:"volume_unit,omitempty" jsonschema:"Volume unit, e.g. l, ml (requires volume_value)"`
	WeightValue          *float64       `json:"weight_value,omitempty" jsonschema:"Weight value (requires weight_unit)"`
	WeightUnit           *string        `json:"weight_unit,omitempty" jsonschema:"Weight unit, e.g. kg, g (requires weight_value)"`
	LengthValue          *float64       `json:"length_value,omitempty" jsonschema:"Length value (requires length_unit)"`
	LengthUnit           *string        `json:"length_unit,omitempty" jsonschema:"Length unit, e.g. cm, m (requires length_value)"`
	CountValue           *float64       `json:"count_value,omitempty" jsonschema:"Pieces per item (requires count_unit)"`
	CountUnit            *string        `json:"count_unit,omitempty" jsonschema:"Count unit: ct (requires count_value)"`
	CustomFields         map[string]any `json:"custom_fields,omitempty" jsonschema:"Custom field values for the new items (required when the product's category defines required item custom fields)"`
}

type itemIDInput struct {
	ID int64 `json:"id" jsonschema:"Item ID"`
}

type transferItemInput struct {
	ID         int64 `json:"id" jsonschema:"ID of the item to transfer"`
	LocationID int64 `json:"location_id" jsonschema:"ID of the target location"`
}

// --- Tool handlers: Items ---

func (d *toolDeps) createItems(ctx context.Context, req *mcp.CallToolRequest, in createItemsInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("create_items"); err != nil {
		return nil, nil, err
	}
	// The route prints labels unless told otherwise; MCP tools never print.
	body := struct {
		createItemsInput
		LabelPrintMode string `json:"label_print_mode"`
	}{createItemsInput: in, LabelPrintMode: "none"}
	var resp struct {
		Items []api.Item `json:"items"`
	}
	if err := d.invoke(ctx, "create_items", http.MethodPost, "/api/items", nil, body, &resp); err != nil {
		return nil, nil, err
	}
	items := resp.Items
	if items == nil {
		items = []api.Item{}
	}
	return nil, map[string]any{"items": items}, nil
}

// updateItem implements the partial update of design decision 4: the patch map
// goes straight to the PATCH route, which removes the "id" key itself and
// changes only the keys present (an explicit null clears a nullable field).
func (d *toolDeps) updateItem(ctx context.Context, req *mcp.CallToolRequest, in map[string]any) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("update_item"); err != nil {
		return nil, nil, err
	}
	id, err := patchIDArg(in, "update_item")
	if err != nil {
		return nil, nil, err
	}
	var resp struct {
		Item *api.Item `json:"item"`
	}
	if err := d.invoke(ctx, "update_item", http.MethodPatch, fmt.Sprintf("/api/items/%d", id), nil, in, &resp); err != nil {
		return nil, nil, err
	}
	return nil, map[string]any{"item": resp.Item}, nil
}

func (d *toolDeps) deleteItem(ctx context.Context, req *mcp.CallToolRequest, in itemIDInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("delete_item"); err != nil {
		return nil, nil, err
	}
	if err := d.invoke(ctx, "delete_item", http.MethodDelete, fmt.Sprintf("/api/items/%d", in.ID), nil, nil, nil); err != nil {
		return nil, nil, err
	}
	return nil, map[string]any{"deleted": true, "id": in.ID}, nil
}

func (d *toolDeps) openItem(ctx context.Context, req *mcp.CallToolRequest, in itemIDInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("open_item"); err != nil {
		return nil, nil, err
	}
	prev, updated, _, alreadyOpened, err := d.server.OpenItem(ctx, in.ID)
	if err != nil {
		return nil, nil, mcpError("open_item", err)
	}
	return nil, map[string]any{"item": updated, "previous": prev, "already_opened": alreadyOpened}, nil
}

func (d *toolDeps) transferItem(ctx context.Context, req *mcp.CallToolRequest, in transferItemInput) (*mcp.CallToolResult, any, error) {
	if err := d.checkDemoMode("transfer_item"); err != nil {
		return nil, nil, err
	}
	prev, updated, _, err := d.server.TransferItem(ctx, in.ID, in.LocationID)
	if err != nil {
		return nil, nil, mcpError("transfer_item", err)
	}
	return nil, map[string]any{"item": updated, "previous": prev}, nil
}
