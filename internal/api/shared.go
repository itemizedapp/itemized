package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"

	"itemized/internal/db"
	"itemized/internal/domain"
)

// Shared business logic functions extracted from HTTP handlers.
// These take (ctx, params) and return (result, error) with no HTTP types,
// so both REST handlers and MCP tools can call them.

// apiError is an expected business-logic failure that maps to an HTTP status
// code. Shared methods return it for client errors (400, 404, 409, 422);
// unexpected failures stay plain errors.
type apiError struct {
	Status          int
	Message         string
	ExistingProduct *ExistingProductRef
}

// ExistingProductRef identifies the conflicting product on a duplicate-name error.
type ExistingProductRef struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

func (e *apiError) Error() string { return e.Message }

// ApiErrorInfo extracts the HTTP status, message, and existing-product
// reference from an expected business-logic error returned by the shared
// methods. ok is false for internal (plain) errors, whose details must not be
// exposed to MCP clients.
func ApiErrorInfo(err error) (status int, message string, existing *ExistingProductRef, ok bool) {
	var ae *apiError
	if !errors.As(err, &ae) {
		return 0, "", nil, false
	}
	return ae.Status, ae.Message, ae.ExistingProduct, true
}

// writeApiError writes err with the status code and body the REST handlers
// used before the logic moved into shared methods. It reports whether err was
// an *apiError.
func writeApiError(w http.ResponseWriter, err error) bool {
	var ae *apiError
	if !errors.As(err, &ae) {
		return false
	}
	if ae.ExistingProduct != nil {
		writeJSON(w, ae.Status, map[string]any{
			"error":            ae.Message,
			"existing_product": ae.ExistingProduct,
		})
	} else {
		writeError(w, ae.Status, ae.Message)
	}
	return true
}

// ListProductsParams holds filter parameters for listing products.
type ListProductsParams struct {
	Query      string
	Status     string // "in_stock" (default), "shopping_list", "due_soon", "overdue", "all"
	CategoryID int64
	LocationID int64
	Sort       string // "", "category", "location", "stock", "due_date", "shopping_list"
}

// ListProductsResult holds the result of listing products.
type ListProductsResult struct {
	Products     []Product      `json:"products"`
	StatusCounts map[string]int `json:"status_counts"`
}

// ListProducts returns products matching the given filters, with status counts.
func (s *Server) ListProducts(ctx context.Context, params ListProductsParams) (*ListProductsResult, error) {
	status := params.Status
	if status == "" {
		status = "in_stock"
	}

	allProducts, err := s.loadProducts(ctx, params.Query)
	if err != nil {
		return nil, err
	}

	var allowedCats map[int64]bool
	if params.CategoryID > 0 {
		cats, _, _ := s.listAllCategories(ctx)
		allowedCats = collectDescendantCategoryIDs(params.CategoryID, cats)
	}

	var allowedLocProducts map[int64]bool
	var allowedLocs map[int64]bool
	if params.LocationID > 0 {
		locs, _, _ := s.listAllLocations(ctx)
		allowedLocs = collectDescendantLocationIDs(params.LocationID, locs)
		allowedLocProducts = make(map[int64]bool)
		rows, _ := s.DB.QueryContext(ctx, `SELECT DISTINCT product_id, location_id FROM items WHERE consumed_on_date IS NULL`)
		if rows != nil {
			for rows.Next() {
				var pid int64
				var ilid sql.NullInt64
				if rows.Scan(&pid, &ilid) == nil && ilid.Valid && allowedLocs[ilid.Int64] {
					allowedLocProducts[pid] = true
				}
			}
			rows.Close()
		}
	}

	statusCounts := map[string]int{
		"in_stock":      0,
		"shopping_list": 0,
		"due_soon":      0,
		"overdue":       0,
		"all":           0,
	}

	var filtered []Product
	for _, p := range allProducts {
		if allowedCats != nil && !allowedCats[p.CategoryID] {
			continue
		}
		if allowedLocs != nil && !allowedLocs[p.DefaultLocationID] && !allowedLocProducts[p.ID] {
			continue
		}
		statusCounts["all"]++
		if p.InStockCount > 0 {
			statusCounts["in_stock"]++
		}
		if p.OnShoppingList {
			statusCounts["shopping_list"]++
		}
		if p.DueSoon {
			statusCounts["due_soon"]++
		}
		if p.Overdue {
			statusCounts["overdue"]++
		}

		match := false
		switch status {
		case "in_stock":
			match = p.InStockCount > 0
		case "shopping_list":
			match = p.OnShoppingList
		case "due_soon":
			match = p.DueSoon
		case "overdue":
			match = p.Overdue
		case "all":
			match = true
		default:
			match = p.InStockCount > 0
		}
		if match {
			filtered = append(filtered, p)
		}
	}

	compareName := func(a, b Product) bool {
		return strings.ToLower(a.Name) < strings.ToLower(b.Name)
	}
	switch params.Sort {
	case "category":
		sort.SliceStable(filtered, func(i, j int) bool {
			a, b := strings.ToLower(filtered[i].CategoryName), strings.ToLower(filtered[j].CategoryName)
			if a == b {
				return compareName(filtered[i], filtered[j])
			}
			if a == "" {
				return false
			}
			if b == "" {
				return true
			}
			return a < b
		})
	case "location":
		sort.SliceStable(filtered, func(i, j int) bool {
			a, b := strings.ToLower(filtered[i].NextLocationName), strings.ToLower(filtered[j].NextLocationName)
			if a == b {
				return compareName(filtered[i], filtered[j])
			}
			if a == "" {
				return false
			}
			if b == "" {
				return true
			}
			return a < b
		})
	case "stock":
		sort.SliceStable(filtered, func(i, j int) bool {
			if filtered[i].InStockCount != filtered[j].InStockCount {
				return filtered[i].InStockCount > filtered[j].InStockCount
			}
			return compareName(filtered[i], filtered[j])
		})
	case "due_date":
		sort.SliceStable(filtered, func(i, j int) bool {
			a, b := filtered[i].NextDueOnDate, filtered[j].NextDueOnDate
			if a == nil && b == nil {
				return compareName(filtered[i], filtered[j])
			}
			if a == nil {
				return false
			}
			if b == nil {
				return true
			}
			if *a != *b {
				return *a < *b
			}
			return compareName(filtered[i], filtered[j])
		})
	case "shopping_list":
		sort.SliceStable(filtered, func(i, j int) bool {
			if filtered[i].OnShoppingList != filtered[j].OnShoppingList {
				return filtered[i].OnShoppingList
			}
			var aAmt, bAmt int
			if filtered[i].LowStockAmount != nil {
				aAmt = *filtered[i].LowStockAmount
			}
			if filtered[j].LowStockAmount != nil {
				bAmt = *filtered[j].LowStockAmount
			}
			if aAmt != bAmt {
				return aAmt > bAmt
			}
			return compareName(filtered[i], filtered[j])
		})
	}

	if filtered == nil {
		filtered = []Product{}
	}
	return &ListProductsResult{Products: filtered, StatusCounts: statusCounts}, nil
}

// GetProductResult holds a product with its variants and items.
type GetProductResult struct {
	Product  *Product  `json:"product"`
	Variants []Variant `json:"variants"`
	Items    []Item    `json:"items"`
}

// GetProduct returns a single product with its variants and in-stock items.
func (s *Server) GetProduct(ctx context.Context, id int64) (*GetProductResult, error) {
	p, err := s.getProductByID(ctx, id)
	if err != nil {
		return nil, err
	}
	variants, err := s.listVariantsWithBarcodes(ctx, id)
	if err != nil {
		return nil, err
	}
	items, err := s.listItemsByProduct(ctx, id, false)
	if err != nil {
		return nil, err
	}
	return &GetProductResult{Product: p, Variants: variants, Items: items}, nil
}

// ListCategories returns all categories.
func (s *Server) ListCategories(ctx context.Context) ([]Category, error) {
	cats, _, err := s.listAllCategories(ctx)
	if err != nil {
		return nil, err
	}
	if cats == nil {
		cats = []Category{}
	}
	return cats, nil
}

// ListLocations returns all locations, optionally filtered by a case-insensitive query.
func (s *Server) ListLocations(ctx context.Context, query string) ([]Location, error) {
	locs, _, err := s.listAllLocations(ctx)
	if err != nil {
		return nil, err
	}
	if q := strings.ToLower(strings.TrimSpace(query)); q != "" {
		var filtered []Location
		for _, l := range locs {
			if strings.Contains(strings.ToLower(l.HierarchyName), q) {
				filtered = append(filtered, l)
			}
		}
		locs = filtered
	}
	if locs == nil {
		locs = []Location{}
	}
	return locs, nil
}

// ListItemsParams holds filter parameters for listing items.
type ListItemsParams struct {
	Status     string // "in_stock" (default), "consumed", "all"
	ProductID  int64
	LocationID int64
	DueAfter   string
	DueBefore  string
}

// ListItems returns items matching the given filters.
func (s *Server) ListItems(ctx context.Context, params ListItemsParams) ([]Item, error) {
	status := strings.TrimSpace(params.Status)
	if status == "" {
		status = "in_stock"
	}

	// Validate date filters, matching the REST handler behavior.
	dueAfter := strings.TrimSpace(params.DueAfter)
	if dueAfter != "" {
		if _, err := domain.ParseDate(dueAfter); err != nil {
			return nil, errors.New("invalid due_after")
		}
	}
	dueBefore := strings.TrimSpace(params.DueBefore)
	if dueBefore != "" {
		if _, err := domain.ParseDate(dueBefore); err != nil {
			return nil, errors.New("invalid due_before")
		}
	}
	if dueAfter != "" && dueBefore != "" && dueAfter > dueBefore {
		return nil, errors.New("due_after must not be after due_before")
	}

	var wheres []string
	var args []any
	switch status {
	case "in_stock":
		wheres = append(wheres, `i.consumed_on_date IS NULL`)
	case "consumed":
		wheres = append(wheres, `i.consumed_on_date IS NOT NULL`)
	}
	if params.ProductID > 0 {
		wheres = append(wheres, `i.product_id = ?`)
		args = append(args, params.ProductID)
	}
	if params.LocationID > 0 {
		wheres = append(wheres, `i.location_id = ?`)
		args = append(args, params.LocationID)
	}
	if dueAfter != "" {
		wheres = append(wheres, `i.due_on_date IS NOT NULL AND i.due_on_date != '' AND i.due_on_date >= ?`)
		args = append(args, dueAfter)
	}
	if dueBefore != "" {
		wheres = append(wheres, `i.due_on_date IS NOT NULL AND i.due_on_date != '' AND i.due_on_date <= ?`)
		args = append(args, dueBefore)
	}

	query := `
		SELECT i.id, i.legacy_uuid, i.product_id, p.name, p.disable_due_date, i.name, i.variant_id, COALESCE(v.name, ''),
		       i.location_id, i.store_id, COALESCE(sl.name, ''), i.price_cents,
		       i.purchased_on_date, i.opened_on_date, i.due_on_date, i.consumed_on_date, i.consumed_reason, i.notes,
		       i.volume_value, i.volume_unit, i.weight_value, i.weight_unit,
		       i.length_value, i.length_unit, i.count_value, i.count_unit,
		       i.created_at, i.updated_at
		FROM items i
		JOIN products p ON p.id = i.product_id
		LEFT JOIN variants v ON v.id = i.variant_id
		LEFT JOIN store_layouts sl ON sl.id = i.store_id
	`
	if len(wheres) > 0 {
		query += " WHERE " + strings.Join(wheres, " AND ")
	}
	query += ` ORDER BY CASE WHEN i.due_on_date IS NULL OR i.due_on_date = '' THEN 1 ELSE 0 END, i.due_on_date ASC, i.id ASC`

	items, err := s.queryItems(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	if items == nil {
		items = []Item{}
	}
	return items, nil
}

// ConsumeItemResult holds the result of consuming an item.
type ConsumeItemResult struct {
	Item            *Item `json:"item"`
	Previous        *Item `json:"previous"`
	AlreadyConsumed bool  `json:"already_consumed"`
}

// ConsumeItem marks an item as consumed with the given reason ("used" or "spoiled").
func (s *Server) ConsumeItem(ctx context.Context, itemID int64, reason string) (*ConsumeItemResult, error) {
	if reason == "" {
		reason = "used"
	}
	if reason != "used" && reason != "spoiled" {
		return nil, errors.New("invalid reason: must be \"used\" or \"spoiled\"")
	}

	prev, err := s.getItemByID(ctx, itemID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, &apiError{Status: http.StatusNotFound, Message: "item not found"}
	}
	if err != nil {
		return nil, err
	}
	if prev.ConsumedOnDate != nil {
		return &ConsumeItemResult{Item: prev, Previous: prev, AlreadyConsumed: true}, nil
	}

	today := todayUTC().Format(domain.DateLayout)
	now := db.NowUTC()
	if _, err := s.DB.ExecContext(ctx, `UPDATE items SET consumed_on_date = ?, consumed_reason = ?, updated_at = ? WHERE id = ?`, today, reason, now, itemID); err != nil {
		return nil, err
	}
	updated, err := s.getItemByID(ctx, itemID)
	if err != nil {
		return nil, err
	}
	s.publishInventoryChanged()
	return &ConsumeItemResult{Item: updated, Previous: prev, AlreadyConsumed: false}, nil
}

// PurchaseItemParams holds parameters for purchasing items.
type PurchaseItemParams struct {
	ProductID    int64
	Quantity     int
	LocationID   *int64
	Notes        *string
	CustomFields map[string]any
}

// PurchaseItem creates new in-stock items for an existing product.
// This is a simplified purchase workflow for MCP tools. It delegates to
// CreateItems (design decision 9) so the same validation applies, including
// required custom fields; shopping-list clearing and event publishing happen
// there and are not duplicated here. Label printing never happens here.
func (s *Server) PurchaseItem(ctx context.Context, params PurchaseItemParams) ([]Item, error) {
	// Keep PurchaseItem's own location semantics: a nil or non-positive
	// LocationID falls back to the product's default location, and a positive
	// one must exist.
	var locID *int64
	if params.LocationID != nil && *params.LocationID > 0 {
		var count int
		if err := s.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM locations WHERE id = ?`, *params.LocationID).Scan(&count); err != nil {
			return nil, err
		}
		if count == 0 {
			return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: "location_id does not exist"}
		}
		locID = params.LocationID
	}

	result, err := s.CreateItems(ctx, CreateItemsInput{
		ProductID:    params.ProductID,
		LocationID:   locID,
		Notes:        params.Notes,
		CustomFields: params.CustomFields,
		Quantity:     params.Quantity,
	})
	if err != nil {
		return nil, err
	}
	return result.Items, nil
}

// ListShoppingList returns the current shopping list items.
func (s *Server) ListShoppingList(ctx context.Context) ([]ShoppingListItem, error) {
	products, err := s.loadProducts(ctx, "")
	if err != nil {
		return nil, err
	}
	pending, err := s.loadPendingShoppingList(ctx)
	if err != nil {
		return nil, err
	}

	items := make([]ShoppingListItem, 0)
	for _, p := range products {
		pendingRow := pending[p.ID]
		if !p.ManuallyAddedToShoppingList && !p.LowStock && pendingRow.Quantity == 0 {
			continue
		}
		items = append(items, buildShoppingListItem(p, pendingRow))
	}

	sort.SliceStable(items, func(i, j int) bool {
		if items[i].Checked != items[j].Checked {
			return !items[i].Checked
		}
		a, b := strings.ToLower(items[i].Name), strings.ToLower(items[j].Name)
		if a != b {
			return a < b
		}
		return items[i].ID < items[j].ID
	})

	return items, nil
}

// AddToShoppingList adds a product to the shopping list, optionally with a quantity.
func (s *Server) AddToShoppingList(ctx context.Context, productID int64, quantity *int) (*ShoppingListItem, error) {
	if quantity != nil && !normalizeRequestedQuantity(*quantity) {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: "quantity must be between 1 and 500"}
	}

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var exists int64
	if err := tx.QueryRowContext(ctx, `SELECT id FROM products WHERE id = ?`, productID).Scan(&exists); errors.Is(err, sql.ErrNoRows) {
		return nil, &apiError{Status: http.StatusNotFound, Message: "product not found"}
	} else if err != nil {
		return nil, err
	}

	now := db.NowUTC()
	if err := pinProductToShoppingListTx(ctx, tx, productID, quantity, now); err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	s.publishShoppingChanged("shopping_updated")
	item, err := s.shoppingListItem(ctx, productID)
	if err != nil {
		return nil, err
	}
	return &item, nil
}

// RemoveFromShoppingListResult holds the result of removing a product from the shopping list.
type RemoveFromShoppingListResult struct {
	StillOnList bool    `json:"still_on_list"`
	Reason      *string `json:"reason"`
}

// RemoveFromShoppingList removes a product from the shopping list.
func (s *Server) RemoveFromShoppingList(ctx context.Context, productID int64) (*RemoveFromShoppingListResult, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var exists int64
	if err := tx.QueryRowContext(ctx, `SELECT id FROM products WHERE id = ?`, productID).Scan(&exists); errors.Is(err, sql.ErrNoRows) {
		return nil, &apiError{Status: http.StatusNotFound, Message: "product not found"}
	} else if err != nil {
		return nil, err
	}

	if _, err := tx.ExecContext(ctx, `DELETE FROM shopping_cart_items WHERE product_id = ?`, productID); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE products SET manually_added_to_shopping_list = 0, shopping_list_quantity = NULL, updated_at = ?
		WHERE id = ?
	`, db.NowUTC(), productID); err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	s.publishShoppingChanged("shopping_updated")
	item, err := s.shoppingListItem(ctx, productID)
	if err != nil {
		return nil, err
	}
	return &RemoveFromShoppingListResult{StillOnList: item.OnShoppingList, Reason: item.Reason}, nil
}

// SummaryResult holds the inventory summary.
type SummaryResult struct {
	Counts               SummaryCounts    `json:"counts"`
	DueSoonProducts      []SummaryProduct `json:"due_soon_products"`
	OverdueProducts      []SummaryProduct `json:"overdue_products"`
	ShoppingListProducts []SummaryProduct `json:"shopping_list_products"`
}

// GetSummary returns the inventory summary with counts and product lists.
func (s *Server) GetSummary(ctx context.Context) (*SummaryResult, error) {
	allProducts, err := s.loadProducts(ctx, "")
	if err != nil {
		return nil, err
	}

	var counts SummaryCounts
	counts.AllProducts = len(allProducts)

	dueSoonProducts := []SummaryProduct{}
	overdueProducts := []SummaryProduct{}
	shoppingListProducts := []SummaryProduct{}

	for _, p := range allProducts {
		if p.InStockCount > 0 {
			counts.InStockProducts++
			counts.InStockItems += p.InStockCount
		}
		if p.Overdue {
			counts.Overdue++
			overdueProducts = append(overdueProducts, toSummaryProduct(p))
		}
		if p.DueSoon {
			counts.DueSoon++
			dueSoonProducts = append(dueSoonProducts, toSummaryProduct(p))
		}
		if p.LowStock {
			counts.LowStock++
		}
		if p.OnShoppingList {
			counts.ShoppingList++
			shoppingListProducts = append(shoppingListProducts, toSummaryProduct(p))
		}
	}

	sortSummaryByDueDate(overdueProducts)
	sortSummaryByDueDate(dueSoonProducts)

	return &SummaryResult{
		Counts:               counts,
		DueSoonProducts:      dueSoonProducts,
		OverdueProducts:      overdueProducts,
		ShoppingListProducts: shoppingListProducts,
	}, nil
}

// --- Categories ---

// CategoryInput holds the fields for creating or replacing a category.
type CategoryInput struct {
	Name                 string `json:"name"`
	ParentID             *int64 `json:"parent_id"`
	DefaultLocationID    *int64 `json:"default_location_id,omitempty"`
	HasDefaultLocationID bool   `json:"-"`
}

// CreateCategory inserts a category and returns it with its hierarchy name.
func (s *Server) CreateCategory(ctx context.Context, in CategoryInput) (*Category, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: "name is required"}
	}
	if err := validateOptionalLocationID(ctx, s.DB, in.DefaultLocationID); err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	now := db.NowUTC()
	res, err := s.DB.ExecContext(ctx, `
		INSERT INTO categories (name, parent_id, default_location_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
	`, name, in.ParentID, in.DefaultLocationID, now, now)
	if err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	id, _ := res.LastInsertId()
	_, byID, _ := s.listAllCategories(ctx)
	s.publishInventoryChanged()
	c := byID[id]
	return &c, nil
}

// GetCategory returns a single category.
func (s *Server) GetCategory(ctx context.Context, id int64) (*Category, error) {
	_, byID, err := s.listAllCategories(ctx)
	if err != nil {
		return nil, err
	}
	c, ok := byID[id]
	if !ok {
		return nil, &apiError{Status: http.StatusNotFound, Message: "category not found"}
	}
	return &c, nil
}

// EffectiveCategoryFields returns a category's effective custom field
// definitions, including inherited ones.
func (s *Server) EffectiveCategoryFields(ctx context.Context, categoryID int64) ([]CategoryCustomField, error) {
	_, byID, err := s.listAllCategories(ctx)
	if err != nil {
		return nil, err
	}
	return effectiveCategoryFields(ctx, s.DB, categoryID, byID)
}

// UpdateCategory replaces a category's name and parent (full-replace semantics).
func (s *Server) UpdateCategory(ctx context.Context, id int64, in CategoryInput) (*Category, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: "name is required"}
	}
	if in.ParentID != nil {
		if *in.ParentID == id {
			return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: "category cannot be its own parent"}
		}
		cats, catByID, err := s.listAllCategories(ctx)
		if err != nil {
			return nil, err
		}
		if collectDescendantCategoryIDs(id, cats)[*in.ParentID] {
			return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: "category cannot be moved under its own descendant"}
		}
		if collisionKey, err := findReparentFieldKeyCollision(ctx, s.DB, id, *in.ParentID, cats, catByID); err != nil {
			return nil, err
		} else if collisionKey != "" {
			return nil, &apiError{Status: http.StatusConflict, Message: fmt.Sprintf("moving this category would create a duplicate custom field key %q", collisionKey)}
		}
	}
	now := db.NowUTC()
	var res sql.Result
	var err error
	if in.HasDefaultLocationID {
		if in.DefaultLocationID != nil {
			if err := validateOptionalLocationID(ctx, s.DB, in.DefaultLocationID); err != nil {
				return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
			}
		}
		res, err = s.DB.ExecContext(ctx, `
			UPDATE categories SET name = ?, parent_id = ?, default_location_id = ?, updated_at = ? WHERE id = ?
		`, name, in.ParentID, in.DefaultLocationID, now, id)
	} else {
		res, err = s.DB.ExecContext(ctx, `
			UPDATE categories SET name = ?, parent_id = ?, updated_at = ? WHERE id = ?
		`, name, in.ParentID, now, id)
	}
	if err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, &apiError{Status: http.StatusNotFound, Message: "category not found"}
	}
	_, byID, _ := s.listAllCategories(ctx)
	s.publishInventoryChanged()
	c := byID[id]
	return &c, nil
}

// DeleteCategory deletes a category. Subcategories become top-level; its
// custom field definitions and their values are deleted (ON DELETE CASCADE).
func (s *Server) DeleteCategory(ctx context.Context, id int64) error {
	detached, err := s.imageIDCandidatesForCategoryDelete(ctx, id)
	if err != nil {
		return err
	}
	res, err := s.DB.ExecContext(ctx, `DELETE FROM categories WHERE id = ?`, id)
	if err != nil {
		return &apiError{Status: http.StatusConflict, Message: "category is in use by products"}
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return &apiError{Status: http.StatusNotFound, Message: "category not found"}
	}
	s.cleanupUnreferencedImageIDs(ctx, detached)
	s.publishInventoryChanged()
	return nil
}

// --- Locations ---

// LocationInput holds the fields for creating or replacing a location.
type LocationInput struct {
	Name      string `json:"name"`
	ParentID  *int64 `json:"parent_id"`
	IsFreezer bool   `json:"is_freezer"`
}

// GetLocationResult holds a location with the items stored there.
type GetLocationResult struct {
	Location *Location `json:"location"`
	Items    []Item    `json:"items"`
}

// CreateLocation inserts a location and returns it with its hierarchy name.
func (s *Server) CreateLocation(ctx context.Context, in LocationInput) (*Location, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: "name is required"}
	}
	now := db.NowUTC()
	res, err := s.DB.ExecContext(ctx, `
		INSERT INTO locations (name, parent_id, is_freezer, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
	`, name, in.ParentID, boolToInt(in.IsFreezer), now, now)
	if err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	id, _ := res.LastInsertId()
	_, byID, _ := s.listAllLocations(ctx)
	s.publishInventoryChanged()
	l := byID[id]
	return &l, nil
}

// GetLocation returns a location and the items stored at it.
func (s *Server) GetLocation(ctx context.Context, id int64) (*GetLocationResult, error) {
	_, byID, err := s.listAllLocations(ctx)
	if err != nil {
		return nil, err
	}
	loc, ok := byID[id]
	if !ok {
		return nil, &apiError{Status: http.StatusNotFound, Message: "location not found"}
	}
	items, err := s.listItemsByLocation(ctx, id)
	if err != nil {
		return nil, err
	}
	return &GetLocationResult{Location: &loc, Items: items}, nil
}

// UpdateLocation replaces a location's name, parent, and freezer flag
// (full-replace semantics).
func (s *Server) UpdateLocation(ctx context.Context, id int64, in LocationInput) (*Location, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: "name is required"}
	}
	if in.ParentID != nil {
		if *in.ParentID == id {
			return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: "location cannot be its own parent"}
		}
		locs, _, err := s.listAllLocations(ctx)
		if err != nil {
			return nil, err
		}
		if collectDescendantLocationIDs(id, locs)[*in.ParentID] {
			return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: "location cannot be moved under its own descendant"}
		}
	}
	now := db.NowUTC()
	res, err := s.DB.ExecContext(ctx, `
		UPDATE locations SET name = ?, parent_id = ?, is_freezer = ?, updated_at = ? WHERE id = ?
	`, name, in.ParentID, boolToInt(in.IsFreezer), now, id)
	if err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, &apiError{Status: http.StatusNotFound, Message: "location not found"}
	}
	_, byID, _ := s.listAllLocations(ctx)
	s.publishInventoryChanged()
	l := byID[id]
	return &l, nil
}

// DeleteLocation deletes a location. Items stored there are left without a
// location and sublocations become top-level (ON DELETE SET NULL).
func (s *Server) DeleteLocation(ctx context.Context, id int64) error {
	res, err := s.DB.ExecContext(ctx, `DELETE FROM locations WHERE id = ?`, id)
	if err != nil {
		return &apiError{Status: http.StatusConflict, Message: "location is in use by products"}
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return &apiError{Status: http.StatusNotFound, Message: "location not found"}
	}
	s.publishInventoryChanged()
	return nil
}

// --- Variants & Barcodes ---

// BarcodeInput holds the fields for creating a barcode.
type BarcodeInput struct {
	Barcode         string `json:"barcode"`
	DefaultQuantity int    `json:"default_quantity"`
}

// VariantInput holds the fields for creating or replacing a variant.
type VariantInput struct {
	Name         string         `json:"name"`
	VolumeValue  *float64       `json:"volume_value"`
	VolumeUnit   *string        `json:"volume_unit"`
	WeightValue  *float64       `json:"weight_value"`
	WeightUnit   *string        `json:"weight_unit"`
	LengthValue  *float64       `json:"length_value"`
	LengthUnit   *string        `json:"length_unit"`
	CountValue   *float64       `json:"count_value"`
	CountUnit    *string        `json:"count_unit"`
	Barcodes     []BarcodeInput `json:"barcodes"`
	CustomFields map[string]any `json:"custom_fields,omitempty"`
}

// CreateVariant inserts a variant under a product together with its barcodes
// and custom field values, and returns the created variant.
func (s *Server) CreateVariant(ctx context.Context, productID int64, in VariantInput) (*Variant, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: "name is required"}
	}
	if err := domain.ValidateMeasurement(domain.Measurement{
		VolumeValue: in.VolumeValue, VolumeUnit: in.VolumeUnit,
		WeightValue: in.WeightValue, WeightUnit: in.WeightUnit,
		LengthValue: in.LengthValue, LengthUnit: in.LengthUnit,
		CountValue: in.CountValue, CountUnit: in.CountUnit,
	}); err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	var prodCatID int64
	if err := s.DB.QueryRowContext(ctx, `SELECT category_id FROM products WHERE id = ?`, productID).Scan(&prodCatID); errors.Is(err, sql.ErrNoRows) {
		return nil, &apiError{Status: http.StatusNotFound, Message: "product not found"}
	} else if err != nil {
		return nil, err
	}
	cfOps, err := s.prepareCustomFieldOps(ctx, s.DB, prodCatID, "variant_custom_field_values", "variant_id", 0, customFieldScopeProduct, in.CustomFields)
	if err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	if err := s.validateRequiredCustomFields(ctx, s.DB, prodCatID, "variant_custom_field_values", "variant_id", 0, productID, customFieldScopeProduct, cfOps); err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	for i := range in.Barcodes {
		in.Barcodes[i].Barcode = strings.TrimSpace(in.Barcodes[i].Barcode)
		if in.Barcodes[i].Barcode == "" {
			return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: "barcode is required"}
		}
		if in.Barcodes[i].DefaultQuantity <= 0 {
			in.Barcodes[i].DefaultQuantity = 1
		}
	}

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	now := db.NowUTC()
	res, err := tx.ExecContext(ctx, `
		INSERT INTO variants (product_id, name, volume_value, volume_unit, weight_value, weight_unit, length_value, length_unit, count_value, count_unit, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, productID, name, in.VolumeValue, in.VolumeUnit, in.WeightValue, in.WeightUnit, in.LengthValue, in.LengthUnit, in.CountValue, in.CountUnit, now, now)
	if err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	vid, _ := res.LastInsertId()
	if len(cfOps) > 0 {
		if _, err := applyCustomFieldOpsTx(ctx, tx, "variant_custom_field_values", "variant_id", vid, cfOps, now); err != nil {
			return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
		}
	}

	createdBarcodes := make([]Barcode, 0, len(in.Barcodes))
	for _, b := range in.Barcodes {
		bRes, err := tx.ExecContext(ctx, `
			INSERT INTO barcodes (variant_id, barcode, default_quantity, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?)
		`, vid, b.Barcode, b.DefaultQuantity, now, now)
		if err != nil {
			if strings.Contains(strings.ToLower(err.Error()), "unique") {
				return nil, &apiError{Status: http.StatusConflict, Message: "barcode already exists"}
			}
			return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
		}
		bid, _ := bRes.LastInsertId()
		createdBarcodes = append(createdBarcodes, Barcode{
			ID:              bid,
			VariantID:       vid,
			Barcode:         b.Barcode,
			DefaultQuantity: b.DefaultQuantity,
			CreatedAt:       now,
			UpdatedAt:       now,
		})
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	createdVariant := Variant{
		ID: vid, ProductID: productID, Name: name,
		VolumeValue: in.VolumeValue, VolumeUnit: in.VolumeUnit,
		WeightValue: in.WeightValue, WeightUnit: in.WeightUnit,
		LengthValue: in.LengthValue, LengthUnit: in.LengthUnit,
		CountValue: in.CountValue, CountUnit: in.CountUnit,
		Barcodes: createdBarcodes, CustomFields: map[string]any{},
		CreatedAt: now, UpdatedAt: now,
	}
	if _, catByID, err := s.listAllCategories(ctx); err == nil {
		if eff, err := effectiveCategoryFields(ctx, s.DB, prodCatID, catByID); err == nil {
			if loaded, err := loadEntityCustomFieldsForFields(ctx, s.DB, "variant_custom_field_values", "variant_id", []int64{vid}, eff, customFieldScopeProduct, false); err == nil {
				if entry, ok := loaded[vid]; ok {
					if entry.values != nil {
						createdVariant.CustomFields = entry.values
					}
					createdVariant.SensitiveFieldsSet = entry.sensitiveSet
				}
			}
		}
	}
	s.publishInventoryChanged()
	return &createdVariant, nil
}

// UpdateVariant replaces a variant's name, measurements, and custom field
// values (full-replace semantics). A blank name is not rejected; it is only
// trimmed in the UPDATE, matching the REST handler.
func (s *Server) UpdateVariant(ctx context.Context, id int64, in VariantInput) error {
	if err := domain.ValidateMeasurement(domain.Measurement{
		VolumeValue: in.VolumeValue, VolumeUnit: in.VolumeUnit,
		WeightValue: in.WeightValue, WeightUnit: in.WeightUnit,
		LengthValue: in.LengthValue, LengthUnit: in.LengthUnit,
		CountValue: in.CountValue, CountUnit: in.CountUnit,
	}); err != nil {
		return &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	var prodID, prodCatID int64
	if err := s.DB.QueryRowContext(ctx, `
		SELECT v.product_id, p.category_id
		FROM variants v
		JOIN products p ON p.id = v.product_id
		WHERE v.id = ?
	`, id).Scan(&prodID, &prodCatID); errors.Is(err, sql.ErrNoRows) {
		return &apiError{Status: http.StatusNotFound, Message: "variant not found"}
	} else if err != nil {
		return err
	}
	cfOps, err := s.prepareCustomFieldOps(ctx, s.DB, prodCatID, "variant_custom_field_values", "variant_id", id, customFieldScopeProduct, in.CustomFields)
	if err != nil {
		return &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	if err := s.validateRequiredCustomFields(ctx, s.DB, prodCatID, "variant_custom_field_values", "variant_id", id, prodID, customFieldScopeProduct, cfOps); err != nil {
		return &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	now := db.NowUTC()
	res, err := tx.ExecContext(ctx, `
		UPDATE variants SET name = ?, volume_value = ?, volume_unit = ?, weight_value = ?, weight_unit = ?, length_value = ?, length_unit = ?, count_value = ?, count_unit = ?, updated_at = ?
		WHERE id = ?
	`, strings.TrimSpace(in.Name), in.VolumeValue, in.VolumeUnit, in.WeightValue, in.WeightUnit, in.LengthValue, in.LengthUnit, in.CountValue, in.CountUnit, now, id)
	if err != nil {
		return &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return &apiError{Status: http.StatusNotFound, Message: "variant not found"}
	}
	var detachedImages []string
	if len(cfOps) > 0 {
		detachedImages, err = applyCustomFieldOpsTx(ctx, tx, "variant_custom_field_values", "variant_id", id, cfOps, now)
		if err != nil {
			return &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	s.cleanupUnreferencedImageIDs(ctx, detachedImages)
	s.publishInventoryChanged()
	return nil
}

// DeleteVariant deletes a variant. Its barcodes are deleted (ON DELETE
// CASCADE) and items keep no variant (ON DELETE SET NULL).
func (s *Server) DeleteVariant(ctx context.Context, id int64) error {
	detached, err := s.imageIDsForDeleteCandidates(ctx, s.DB, "variant_custom_field_values", "variant_id", []int64{id})
	if err != nil {
		return err
	}
	res, err := s.DB.ExecContext(ctx, `DELETE FROM variants WHERE id = ?`, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return &apiError{Status: http.StatusNotFound, Message: "variant not found"}
	}
	s.cleanupUnreferencedImageIDs(ctx, detached)
	s.publishInventoryChanged()
	return nil
}

// CreateBarcode inserts a barcode on a variant and returns it.
func (s *Server) CreateBarcode(ctx context.Context, variantID int64, in BarcodeInput) (*Barcode, error) {
	barcode := strings.TrimSpace(in.Barcode)
	if barcode == "" {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: "barcode is required"}
	}
	defaultQuantity := in.DefaultQuantity
	if defaultQuantity <= 0 {
		defaultQuantity = 1
	}
	var exists int
	if err := s.DB.QueryRowContext(ctx, `SELECT 1 FROM variants WHERE id = ?`, variantID).Scan(&exists); errors.Is(err, sql.ErrNoRows) {
		return nil, &apiError{Status: http.StatusNotFound, Message: "variant not found"}
	} else if err != nil {
		return nil, err
	}
	now := db.NowUTC()
	res, err := s.DB.ExecContext(ctx, `
		INSERT INTO barcodes (variant_id, barcode, default_quantity, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?)
	`, variantID, barcode, defaultQuantity, now, now)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return nil, &apiError{Status: http.StatusConflict, Message: "barcode already exists"}
		}
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	id, _ := res.LastInsertId()
	s.publishInventoryChanged()
	return &Barcode{
		ID: id, VariantID: variantID, Barcode: barcode, DefaultQuantity: defaultQuantity,
		CreatedAt: now, UpdatedAt: now,
	}, nil
}

// DeleteBarcode deletes a barcode.
func (s *Server) DeleteBarcode(ctx context.Context, id int64) error {
	res, err := s.DB.ExecContext(ctx, `DELETE FROM barcodes WHERE id = ?`, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return &apiError{Status: http.StatusNotFound, Message: "barcode not found"}
	}
	s.publishInventoryChanged()
	return nil
}

// --- Products ---

// CreateProduct validates and inserts a product with its custom field values.
// It returns an *apiError for expected client failures (422 validation,
// 409 duplicate name) and a plain error for internal failures.
func (s *Server) CreateProduct(ctx context.Context, req ProductInput) (*Product, error) {
	if req.CategoryID > 0 || req.DefaultLocationID < 0 {
		resolvedLocID, err := resolveProductDefaultLocationTx(ctx, s.DB, req.CategoryID, req.DefaultLocationID)
		if err != nil {
			return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
		}
		req.DefaultLocationID = resolvedLocID
	}
	if err := req.validate(); err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	if existingID, existingName, found, err := s.findProductByNormalizedName(ctx, s.DB, req.Name, 0); err != nil {
		return nil, err
	} else if found {
		return nil, &apiError{
			Status:          http.StatusConflict,
			Message:         fmt.Sprintf("A product named %q already exists.", existingName),
			ExistingProduct: &ExistingProductRef{ID: existingID, Name: existingName},
		}
	}
	cfOps, err := s.prepareCustomFieldOps(ctx, s.DB, req.CategoryID, "product_custom_field_values", "product_id", 0, customFieldScopeProduct, req.CustomFields)
	if err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	if err := s.validateRequiredCustomFields(ctx, s.DB, req.CategoryID, "product_custom_field_values", "product_id", 0, 0, customFieldScopeProduct, cfOps); err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	id, err := s.insertProduct(ctx, tx, req)
	if err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	if len(cfOps) > 0 {
		if _, err := applyCustomFieldOpsTx(ctx, tx, "product_custom_field_values", "product_id", id, cfOps, db.NowUTC()); err != nil {
			return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	p, _ := s.getProductByID(ctx, id)
	if p != nil {
		_, _ = s.attachProductDetailCustomFields(ctx, p, nil, nil, nil, false)
	}
	s.publishInventoryChanged()
	return p, nil
}

// UpdateProduct replaces a product's fields (full-replace semantics), including
// the measurement backfill when use_item_measurements is enabled for a product
// that already carries a measurement, its custom field values, and image
// cleanup for detached custom field images.
func (s *Server) UpdateProduct(ctx context.Context, id int64, req ProductInput) (*Product, error) {
	if err := req.validate(); err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	var currentName string
	var currentUseMeasurements int
	var curVolV, curWtV, curLenV, curCntV sql.NullFloat64
	var curVolU, curWtU, curLenU, curCntU sql.NullString
	if err := s.DB.QueryRowContext(ctx, `
		SELECT name, use_item_measurements,
		       volume_value, volume_unit, weight_value, weight_unit,
		       length_value, length_unit, count_value, count_unit
		FROM products WHERE id = ?
	`, id).Scan(&currentName, &currentUseMeasurements,
		&curVolV, &curVolU, &curWtV, &curWtU, &curLenV, &curLenU, &curCntV, &curCntU); errors.Is(err, sql.ErrNoRows) {
		return nil, &apiError{Status: http.StatusNotFound, Message: "product not found"}
	} else if err != nil {
		return nil, err
	}

	var backfillPrior domain.Measurement
	backfillEnabled := false
	if currentUseMeasurements == 0 && req.UseItemMeasurements {
		prior := measurementFromSQL(curVolV, curVolU, curWtV, curWtU, curLenV, curLenU, curCntV, curCntU)
		if _, unit := firstPositiveMeasurementValueAndUnit(prior); unit != nil {
			backfillPrior = prior
			backfillEnabled = true
			cleared := preserveUnitClearValue(prior)
			req.VolumeValue, req.VolumeUnit = cleared.VolumeValue, cleared.VolumeUnit
			req.WeightValue, req.WeightUnit = cleared.WeightValue, cleared.WeightUnit
			req.LengthValue, req.LengthUnit = cleared.LengthValue, cleared.LengthUnit
			req.CountValue, req.CountUnit = cleared.CountValue, cleared.CountUnit
		}
	}
	if !strings.EqualFold(strings.TrimSpace(req.Name), strings.TrimSpace(currentName)) {
		if existingID, existingName, found, err := s.findProductByNormalizedName(ctx, s.DB, req.Name, id); err != nil {
			return nil, err
		} else if found {
			return nil, &apiError{
				Status:          http.StatusConflict,
				Message:         fmt.Sprintf("A product named %q already exists.", existingName),
				ExistingProduct: &ExistingProductRef{ID: existingID, Name: existingName},
			}
		}
	}
	cfOps, err := s.prepareCustomFieldOps(ctx, s.DB, req.CategoryID, "product_custom_field_values", "product_id", id, customFieldScopeProduct, req.CustomFields)
	if err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	now := db.NowUTC()
	res, err := tx.ExecContext(ctx, `
		UPDATE products SET
			name = ?, category_id = ?, default_location_id = ?,
			default_due_days = ?, default_due_days_on_open = ?, default_due_days_on_freeze = ?, default_due_days_on_thaw = ?,
			use_average_for_due_date = ?, disable_due_date = ?, use_item_names = ?, use_item_measurements = ?, label_print_mode = ?, minimum_value = ?, manually_added_to_shopping_list = ?,
			volume_value = ?, volume_unit = ?, weight_value = ?, weight_unit = ?, length_value = ?, length_unit = ?,
			count_value = ?, count_unit = ?,
			updated_at = ?
		WHERE id = ?
	`, req.Name, req.CategoryID, req.DefaultLocationID,
		req.DefaultDueDays, req.DefaultDueDaysOnOpen, req.DefaultDueDaysOnFreeze, req.DefaultDueDaysOnThaw,
		boolToInt(req.UseAverageForDueDate), boolToInt(req.DisableDueDate), boolToInt(req.UseItemNames), boolToInt(req.UseItemMeasurements), req.LabelPrintMode, req.MinimumValue, boolToInt(req.ManuallyAddedToShoppingList),
		req.VolumeValue, req.VolumeUnit, req.WeightValue, req.WeightUnit, req.LengthValue, req.LengthUnit,
		req.CountValue, req.CountUnit,
		now, id)
	if err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, &apiError{Status: http.StatusNotFound, Message: "product not found"}
	}
	if backfillEnabled {
		if err := backfillProductMeasurementTx(ctx, tx, id, backfillPrior, now); err != nil {
			return nil, err
		}
	}
	if err := s.validateRequiredCustomFields(ctx, tx, req.CategoryID, "product_custom_field_values", "product_id", id, 0, customFieldScopeProduct, cfOps); err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	var detachedImages []string
	if len(cfOps) > 0 {
		detachedImages, err = applyCustomFieldOpsTx(ctx, tx, "product_custom_field_values", "product_id", id, cfOps, now)
		if err != nil {
			return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	s.cleanupUnreferencedImageIDs(ctx, detachedImages)
	p, _ := s.getProductByID(ctx, id)
	if p != nil {
		_, _ = s.attachProductDetailCustomFields(ctx, p, nil, nil, nil, false)
	}
	s.publishInventoryChanged()
	return p, nil
}

// DeleteProduct deletes a product (its variants, barcodes and items go with it
// via ON DELETE CASCADE) and cleans up images that are no longer referenced.
func (s *Server) DeleteProduct(ctx context.Context, id int64) error {
	detached, err := s.imageIDCandidatesForProductDelete(ctx, id)
	if err != nil {
		return err
	}
	res, err := s.DB.ExecContext(ctx, `DELETE FROM products WHERE id = ?`, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return &apiError{Status: http.StatusNotFound, Message: "product not found"}
	}
	s.cleanupUnreferencedImageIDs(ctx, detached)
	s.publishInventoryChanged()
	return nil
}

// --- Product-level consume ---

// ConsumeNextItemResult holds the result of consuming the next-due unconsumed
// item of a product.
type ConsumeNextItemResult struct {
	Item     *Item `json:"item"`
	Previous *Item `json:"previous"`
}

// ConsumeNextItem marks the next-due unconsumed item of a product as consumed
// with the given reason. The UPDATE only claims rows that are still
// unconsumed; when a concurrent consumer took the selected item first
// (RowsAffected == 0), it selects the next unconsumed item again and retries.
func (s *Server) ConsumeNextItem(ctx context.Context, productID int64, reason string) (*ConsumeNextItemResult, error) {
	if _, err := s.getProductByID(ctx, productID); errors.Is(err, sql.ErrNoRows) {
		return nil, &apiError{Status: http.StatusNotFound, Message: "product not found"}
	} else if err != nil {
		return nil, err
	}

	for {
		var nextID int64
		err := s.DB.QueryRowContext(ctx, `
			SELECT i.id FROM items i
			JOIN products p ON p.id = i.product_id
			WHERE i.product_id = ? AND i.consumed_on_date IS NULL
			ORDER BY CASE WHEN p.disable_due_date != 0 OR i.due_on_date IS NULL OR i.due_on_date = '' THEN 1 ELSE 0 END, CASE WHEN p.disable_due_date != 0 THEN '' ELSE COALESCE(i.due_on_date, '') END ASC, i.id ASC
			LIMIT 1
		`, productID).Scan(&nextID)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, &apiError{Status: http.StatusConflict, Message: "no in-stock items to consume"}
		}
		if err != nil {
			return nil, err
		}

		prev, err := s.getItemByID(ctx, nextID)
		if err != nil {
			return nil, err
		}

		today := todayUTC().Format(domain.DateLayout)
		now := db.NowUTC()
		res, err := s.DB.ExecContext(ctx, `UPDATE items SET consumed_on_date = ?, consumed_reason = ?, updated_at = ? WHERE id = ? AND consumed_on_date IS NULL`, today, reason, now, nextID)
		if err != nil {
			return nil, err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			// A concurrent consumer claimed this item between our SELECT and
			// UPDATE; select the next unconsumed item and retry.
			continue
		}
		updated, err := s.getItemByID(ctx, nextID)
		if err != nil {
			return nil, err
		}
		s.publishInventoryChanged()
		return &ConsumeNextItemResult{Item: updated, Previous: prev}, nil
	}
}

// ConsumeAllItemsResult holds the result of consuming all unconsumed items of
// a product.
type ConsumeAllItemsResult struct {
	Items         []Item `json:"items"`
	ConsumedCount int64  `json:"consumed_count"`
}

// ConsumeAllItems marks every unconsumed item of a product as consumed with
// the given reason in a single transaction and returns the consumed items
// plus the consumed count.
func (s *Server) ConsumeAllItems(ctx context.Context, productID int64, reason string) (*ConsumeAllItemsResult, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var exists int
	if err := tx.QueryRowContext(ctx, `SELECT 1 FROM products WHERE id = ?`, productID).Scan(&exists); errors.Is(err, sql.ErrNoRows) {
		return nil, &apiError{Status: http.StatusNotFound, Message: "product not found"}
	} else if err != nil {
		return nil, err
	}

	updated, err := s.queryItemsWith(ctx, tx, `
		SELECT i.id, i.legacy_uuid, i.product_id, p.name, p.disable_due_date, i.name, i.variant_id, COALESCE(v.name, ''),
		       i.location_id, i.store_id, COALESCE(sl.name, ''), i.price_cents,
		       i.purchased_on_date, i.opened_on_date, i.due_on_date, i.consumed_on_date, i.consumed_reason, i.notes,
		       i.volume_value, i.volume_unit, i.weight_value, i.weight_unit,
		       i.length_value, i.length_unit, i.count_value, i.count_unit,
		       i.created_at, i.updated_at
		FROM items i
		JOIN products p ON p.id = i.product_id
		LEFT JOIN variants v ON v.id = i.variant_id
		LEFT JOIN store_layouts sl ON sl.id = i.store_id
		WHERE i.product_id = ? AND i.consumed_on_date IS NULL
		ORDER BY CASE WHEN p.disable_due_date != 0 OR i.due_on_date IS NULL OR i.due_on_date = '' THEN 1 ELSE 0 END, CASE WHEN p.disable_due_date != 0 THEN '' ELSE COALESCE(i.due_on_date, '') END ASC, i.id ASC
	`, productID)
	if err != nil {
		return nil, err
	}

	if len(updated) == 0 {
		return nil, &apiError{Status: http.StatusConflict, Message: "no in-stock items to consume"}
	}

	today := todayUTC().Format(domain.DateLayout)
	now := db.NowUTC()
	res, err := tx.ExecContext(ctx, `
		UPDATE items SET consumed_on_date = ?, consumed_reason = ?, updated_at = ?
		WHERE product_id = ? AND consumed_on_date IS NULL
	`, today, reason, now, productID)
	if err != nil {
		return nil, err
	}
	consumedCount, err := res.RowsAffected()
	if err != nil {
		return nil, err
	}
	if consumedCount == 0 {
		return nil, &apiError{Status: http.StatusConflict, Message: "no in-stock items to consume"}
	}

	// items has no UPDATE triggers or generated columns mutating other fields, so
	// projecting the written consumption columns onto the in-tx snapshot matches
	// the committed rows without a post-commit DB query.
	for i := range updated {
		d := today
		rsn := reason
		updated[i].ConsumedOnDate = &d
		updated[i].ConsumedReason = &rsn
		updated[i].UpdatedAt = now
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	if s.afterConsumeAllCommitHook != nil {
		s.afterConsumeAllCommitHook()
	}

	s.publishInventoryChanged()
	return &ConsumeAllItemsResult{Items: updated, ConsumedCount: consumedCount}, nil
}

// --- Items ---

// CreateItemsInput holds the fields for creating stock items. It mirrors the
// POST /api/items request body; label printing fields (label_print_mode) stay
// in the HTTP handler because printing needs *http.Request.
type CreateItemsInput struct {
	ProductID            int64
	Name                 *string
	VariantID            *int64
	LocationID           *int64
	SetAsDefaultLocation bool
	StoreID              *int64
	PriceCents           *int64
	PurchasedOnDate      *string
	DueOnDate            *string
	Notes                *string
	VolumeValue          *float64
	VolumeUnit           *string
	WeightValue          *float64
	WeightUnit           *string
	LengthValue          *float64
	LengthUnit           *string
	CountValue           *float64
	CountUnit            *string
	CustomFields         map[string]any
	Quantity             int
}

// CreateItemsResult holds the product and the created items. Label printing
// and PDF URLs stay in the HTTP handlers (design decision 8).
type CreateItemsResult struct {
	Product *Product
	Items   []Item
}

// validateItemDates rejects non-empty values that are not YYYY-MM-DD; due dates
// are compared as strings, so anything else breaks sorting and warnings.
func validateItemDates(dates map[string]*string) error {
	for field, v := range dates {
		if v == nil {
			continue
		}
		if _, err := domain.ParseDate(*v); err != nil {
			return &apiError{Status: http.StatusUnprocessableEntity, Message: "invalid " + field}
		}
	}
	return nil
}

func (s *Server) validateVariantOfProduct(ctx context.Context, variantID, productID int64) error {
	var owner int64
	err := s.DB.QueryRowContext(ctx, `SELECT product_id FROM variants WHERE id = ?`, variantID).Scan(&owner)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && owner != productID) {
		return &apiError{Status: http.StatusUnprocessableEntity, Message: "variant_id does not belong to this product"}
	}
	return err
}

// CreateItems validates and creates stock items for a product: measurement and
// quantity validation, store/price validation, product load, location
// defaulting, purchased/due date handling, required custom field enforcement,
// and the insert transaction with default-location update and shopping-list
// clearing. It publishes shopping and inventory changed events.
func (s *Server) CreateItems(ctx context.Context, in CreateItemsInput) (*CreateItemsResult, error) {
	if in.ProductID <= 0 {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: "product_id is required"}
	}
	itemMeas := domain.Measurement{
		VolumeValue: in.VolumeValue, VolumeUnit: in.VolumeUnit,
		WeightValue: in.WeightValue, WeightUnit: in.WeightUnit,
		LengthValue: in.LengthValue, LengthUnit: in.LengthUnit,
		CountValue: in.CountValue, CountUnit: in.CountUnit,
	}
	if err := domain.ValidateMeasurement(itemMeas); err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	quantity := in.Quantity
	if quantity <= 0 {
		quantity = 1
	}
	if quantity > maxBatchQuantity {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: fmt.Sprintf("quantity cannot exceed %d", maxBatchQuantity)}
	}
	if err := validateOptionalStoreAndPrice(ctx, s.DB, in.StoreID, in.PriceCents); err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}

	p, err := s.getProductByID(ctx, in.ProductID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, &apiError{Status: http.StatusNotFound, Message: "product not found"}
	}
	if err != nil {
		return nil, err
	}

	locID := in.LocationID
	if locID == nil {
		v := p.DefaultLocationID
		locID = &v
	}

	if in.VariantID != nil {
		if err := s.validateVariantOfProduct(ctx, *in.VariantID, p.ID); err != nil {
			return nil, err
		}
	}
	if err := validateItemDates(map[string]*string{"due_on_date": in.DueOnDate}); err != nil {
		return nil, err
	}

	purchDate := todayUTC()
	if in.PurchasedOnDate != nil && *in.PurchasedOnDate != "" {
		parsed, err := domain.ParseDate(*in.PurchasedOnDate)
		if err != nil {
			return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: "invalid purchased_on_date"}
		}
		if parsed != nil {
			purchDate = *parsed
		}
	}
	purchStr := purchDate.Format(domain.DateLayout)

	dueStr := in.DueOnDate
	if dueStr == nil || *dueStr == "" {
		dueStr = s.computeProductDueDate(ctx, p, purchDate)
	}

	cfOps, err := s.prepareCustomFieldOps(ctx, s.DB, p.CategoryID, "item_custom_field_values", "item_id", 0, customFieldScopeItem, in.CustomFields)
	if err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	if err := s.validateRequiredCustomFields(ctx, s.DB, p.CategoryID, "item_custom_field_values", "item_id", 0, 0, customFieldScopeItem, cfOps); err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	now := db.NowUTC()
	itemName := trimOptionalString(in.Name)
	createdIDs, err := s.insertItemsTx(ctx, tx, p.ID, itemName, in.VariantID, locID, in.StoreID, in.PriceCents, purchStr, dueStr, trimOptionalString(in.Notes), itemMeas, quantity, now)
	if err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: "unable to create item"}
	}
	if len(cfOps) > 0 {
		for _, itemID := range createdIDs {
			if _, err := applyCustomFieldOpsTx(ctx, tx, "item_custom_field_values", "item_id", itemID, cfOps, now); err != nil {
				return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
			}
		}
	}
	if in.SetAsDefaultLocation && in.LocationID != nil && *in.LocationID > 0 && *in.LocationID != p.DefaultLocationID {
		if _, err := tx.ExecContext(ctx, `UPDATE products SET default_location_id = ?, updated_at = ? WHERE id = ? AND default_location_id != ?`, *in.LocationID, now, p.ID, *in.LocationID); err != nil {
			return nil, err
		}
	}
	if _, err := tx.ExecContext(ctx, `UPDATE products SET manually_added_to_shopping_list = 0, shopping_list_quantity = NULL, updated_at = ? WHERE id = ? AND (manually_added_to_shopping_list != 0 OR shopping_list_quantity IS NOT NULL)`, now, p.ID); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM shopping_cart_items WHERE product_id = ?`, p.ID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	s.publishShoppingChanged("shopping_updated")
	s.publishInventoryChanged()

	var created []Item
	for _, id := range createdIDs {
		if it, err := s.getItemByID(ctx, id); err == nil {
			created = append(created, *it)
		}
	}
	if len(created) > 0 {
		_, _ = s.attachProductDetailCustomFields(ctx, p, nil, created, nil, false)
	}
	return &CreateItemsResult{Product: p, Items: created}, nil
}

// UpdateItem applies a partial update patch to an item, mirroring
// PATCH /api/items/{id}: only the keys present in the patch change, and an
// explicit null clears a nullable field. The "id" key is removed from the
// patch first. Custom field ops are applied only when the "custom_fields" key
// is present.
func (s *Server) UpdateItem(ctx context.Context, id int64, patch map[string]any) (*Item, error) {
	delete(patch, "id")
	existing, err := s.getItemByID(ctx, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, &apiError{Status: http.StatusNotFound, Message: "item not found"}
	}
	if err != nil {
		return nil, err
	}

	// Apply partial updates (allowing explicit null to clear dates for Undo!).
	locID := existing.LocationID
	if v, ok := patch["location_id"]; ok {
		if v == nil {
			locID = nil
		} else if f, ok := v.(float64); ok {
			x := int64(f)
			locID = &x
		}
	}
	varID := existing.VariantID
	if v, ok := patch["variant_id"]; ok {
		if v == nil {
			varID = nil
		} else if f, ok := v.(float64); ok {
			x := int64(f)
			varID = &x
		}
	}
	storeID, err := patchOptionalStoreID(ctx, s.DB, patch, "store_id", existing.StoreID)
	if err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	priceCents, err := patchOptionalPriceCents(patch, "price_cents", existing.PriceCents)
	if err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	purch := patchNullableString(patch, "purchased_on_date", existing.PurchasedOnDate)
	opened := patchNullableString(patch, "opened_on_date", existing.OpenedOnDate)
	due := patchNullableString(patch, "due_on_date", existing.DueOnDate)
	consumed := patchNullableString(patch, "consumed_on_date", existing.ConsumedOnDate)
	reason := existing.ConsumedReason
	if v, ok := patch["consumed_reason"]; ok {
		if v == nil {
			reason = nil
		} else if str, ok := v.(string); ok && str == "" {
			reason = nil
		} else if str, ok := v.(string); ok {
			reason = &str
		} else {
			return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: "invalid consumed_reason"}
		}
	}
	if err := validateConsumedReason(reason); err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}
	// Only values this patch changes are checked, so an item with older bad data stays editable.
	if varID != nil && (existing.VariantID == nil || *varID != *existing.VariantID) {
		if err := s.validateVariantOfProduct(ctx, *varID, existing.ProductID); err != nil {
			return nil, err
		}
	}
	changed := map[string]*string{}
	for field, v := range map[string]*string{"purchased_on_date": purch, "opened_on_date": opened, "due_on_date": due, "consumed_on_date": consumed} {
		if _, ok := patch[field]; ok {
			changed[field] = v
		}
	}
	if err := validateItemDates(changed); err != nil {
		return nil, err
	}
	// Restoring an item to stock also clears its disposition.
	if consumed == nil {
		reason = nil
	}
	name := patchTrimmedNullableString(patch, "name", existing.Name)
	notes := patchTrimmedNullableString(patch, "notes", existing.Notes)
	currentMeas := domain.Measurement{
		VolumeValue: existing.VolumeValue, VolumeUnit: existing.VolumeUnit,
		WeightValue: existing.WeightValue, WeightUnit: existing.WeightUnit,
		LengthValue: existing.LengthValue, LengthUnit: existing.LengthUnit,
		CountValue: existing.CountValue, CountUnit: existing.CountUnit,
	}
	nextMeas, _, err := applyMeasurementPatch(patch, currentMeas)
	if err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
	}

	var cfOps []customFieldOp
	var prodCatID int64
	if rawCF, ok := patch["custom_fields"]; ok && rawCF != nil {
		cfMap, isMap := rawCF.(map[string]any)
		if !isMap {
			return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: "custom_fields must be an object"}
		}
		if err := s.DB.QueryRowContext(ctx, `SELECT category_id FROM products WHERE id = ?`, existing.ProductID).Scan(&prodCatID); err != nil {
			return nil, err
		}
		cfOps, err = s.prepareCustomFieldOps(ctx, s.DB, prodCatID, "item_custom_field_values", "item_id", id, customFieldScopeItem, cfMap)
		if err != nil {
			return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
		}
	}
	if !isLifecycleOnlyItemPatch(patch) {
		if prodCatID == 0 {
			if err := s.DB.QueryRowContext(ctx, `SELECT category_id FROM products WHERE id = ?`, existing.ProductID).Scan(&prodCatID); err != nil {
				return nil, err
			}
		}
		if err := s.validateRequiredCustomFields(ctx, s.DB, prodCatID, "item_custom_field_values", "item_id", id, 0, customFieldScopeItem, cfOps); err != nil {
			return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
		}
	}

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	now := db.NowUTC()
	updateArgs := []any{name, varID, locID, storeID, priceCents, purch, opened, due, consumed, reason, notes}
	updateArgs = append(updateArgs, measurementArgs(nextMeas)...)
	updateArgs = append(updateArgs, now, id)
	_, err = tx.ExecContext(ctx, `
		UPDATE items SET name = ?, variant_id = ?, location_id = ?, store_id = ?, price_cents = ?, purchased_on_date = ?, opened_on_date = ?, due_on_date = ?, consumed_on_date = ?, consumed_reason = ?, notes = ?,
			volume_value = ?, volume_unit = ?, weight_value = ?, weight_unit = ?, length_value = ?, length_unit = ?, count_value = ?, count_unit = ?,
			updated_at = ?
		WHERE id = ?
	`, updateArgs...)
	if err != nil {
		return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: "unable to update item"}
	}
	var detachedImages []string
	if len(cfOps) > 0 {
		detachedImages, err = applyCustomFieldOpsTx(ctx, tx, "item_custom_field_values", "item_id", id, cfOps, now)
		if err != nil {
			return nil, &apiError{Status: http.StatusUnprocessableEntity, Message: err.Error()}
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	s.cleanupUnreferencedImageIDs(ctx, detachedImages)
	updated, _ := s.getItemByID(ctx, id)
	if updated != nil {
		if p, pErr := s.getProductByID(ctx, existing.ProductID); pErr == nil && p != nil {
			tmp := []Item{*updated}
			_, _ = s.attachProductDetailCustomFields(ctx, p, nil, tmp, nil, false)
			updated = &tmp[0]
		}
	}
	s.publishInventoryChanged()
	return updated, nil
}

// DeleteItem deletes an item and cleans up images referenced by its custom
// field values. It publishes an inventory changed event.
func (s *Server) DeleteItem(ctx context.Context, id int64) error {
	detached, err := s.imageIDsForDeleteCandidates(ctx, s.DB, "item_custom_field_values", "item_id", []int64{id})
	if err != nil {
		return err
	}
	res, err := s.DB.ExecContext(ctx, `DELETE FROM items WHERE id = ?`, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return &apiError{Status: http.StatusNotFound, Message: "item not found"}
	}
	s.cleanupUnreferencedImageIDs(ctx, detached)
	s.publishInventoryChanged()
	return nil
}

// OpenItem marks an item as opened and recalculates its due date. It returns
// the previous and updated item plus the product; label reprinting and PDF
// URLs stay in the HTTP handler. alreadyOpened reports the early path for an
// item that was already open (prev == updated, product nil).
func (s *Server) OpenItem(ctx context.Context, id int64) (prev *Item, updated *Item, p *Product, alreadyOpened bool, err error) {
	prev, err = s.getItemByID(ctx, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil, nil, false, &apiError{Status: http.StatusNotFound, Message: "item not found"}
	}
	if err != nil {
		return nil, nil, nil, false, err
	}
	if prev.OpenedOnDate != nil {
		return prev, prev, nil, true, nil
	}
	if prev.ConsumedOnDate != nil {
		return nil, nil, nil, false, &apiError{Status: http.StatusConflict, Message: "item is already consumed"}
	}
	p, err = s.getProductByID(ctx, prev.ProductID)
	if err != nil {
		return nil, nil, nil, false, err
	}

	today := todayUTC()
	var existingDue *time.Time
	if prev.DueOnDate != nil {
		existingDue, _ = domain.ParseDate(*prev.DueOnDate)
	}
	nextDue := domain.FormatDate(domain.CalculateOpenDueDate(today, existingDue, p.DefaultDueDaysOnOpen))
	openStr := today.Format(domain.DateLayout)
	now := db.NowUTC()
	if _, err := s.DB.ExecContext(ctx, `UPDATE items SET opened_on_date = ?, due_on_date = ?, updated_at = ? WHERE id = ?`, openStr, nextDue, now, id); err != nil {
		return nil, nil, nil, false, err
	}
	updated, _ = s.getItemByID(ctx, id)
	s.publishInventoryChanged()
	return prev, updated, p, false, nil
}

// TransferItem moves an item to another location, recalculating its due date
// for freezer changes. It returns the previous and updated item plus the
// product; label reprinting and PDF URLs stay in the HTTP handler.
func (s *Server) TransferItem(ctx context.Context, itemID, targetLocID int64) (prev *Item, updated *Item, p *Product, err error) {
	prev, updated, p, err = s.transferSingleItem(ctx, itemID, targetLocID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil, nil, &apiError{Status: http.StatusNotFound, Message: "item or location not found"}
	}
	if err != nil {
		return nil, nil, nil, err
	}
	s.publishInventoryChanged()
	return prev, updated, p, nil
}

// GetVariant returns a single variant with its barcodes and custom fields.
func (s *Server) GetVariant(ctx context.Context, id int64) (*Variant, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT id, product_id, name, volume_value, volume_unit, weight_value, weight_unit,
		       length_value, length_unit, count_value, count_unit, created_at, updated_at
		FROM variants WHERE id = ?
	`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	if !rows.Next() {
		if err := rows.Err(); err != nil {
			return nil, err
		}
		return nil, &apiError{Status: http.StatusNotFound, Message: "variant not found"}
	}
	v, err := scanVariantRow(rows)
	if err != nil {
		return nil, err
	}
	// Release the connection before the next query: the pool allows only one
	// open connection, and an unexhausted Rows holds it.
	rows.Close()
	v.Barcodes, err = s.loadVariantBarcodes(ctx, id)
	if err != nil {
		return nil, err
	}

	var prodCatID int64
	if err := s.DB.QueryRowContext(ctx, `SELECT category_id FROM products WHERE id = ?`, v.ProductID).Scan(&prodCatID); err != nil {
		return nil, err
	}
	if _, catByID, err := s.listAllCategories(ctx); err == nil {
		if eff, err := effectiveCategoryFields(ctx, s.DB, prodCatID, catByID); err == nil {
			if loaded, err := loadEntityCustomFieldsForFields(ctx, s.DB, "variant_custom_field_values", "variant_id", []int64{id}, eff, customFieldScopeProduct, false); err == nil {
				if entry, ok := loaded[id]; ok {
					if entry.values != nil {
						v.CustomFields = entry.values
					}
					v.SensitiveFieldsSet = entry.sensitiveSet
				}
			}
		}
	}
	return &v, nil
}
