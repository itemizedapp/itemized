package api

import (
	"context"
	"database/sql"
	"errors"
	"sort"
	"strings"

	"itemized/internal/db"
	"itemized/internal/domain"
)

// Shared business logic functions extracted from HTTP handlers.
// These take (ctx, params) and return (result, error) with no HTTP types,
// so both REST handlers and MCP tools can call them.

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
	Product  *Product   `json:"product"`
	Variants []Variant  `json:"variants"`
	Items    []Item     `json:"items"`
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
		SELECT i.id, i.legacy_uuid, i.product_id, p.name, i.name, i.variant_id, COALESCE(v.name, ''),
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
	Item           *Item `json:"item"`
	Previous       *Item `json:"previous"`
	AlreadyConsumed bool `json:"already_consumed"`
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
	ProductID  int64
	Quantity   int
	LocationID *int64
	Notes      *string
}

// PurchaseItem creates new in-stock items for an existing product.
// This is a simplified purchase workflow for MCP tools.
func (s *Server) PurchaseItem(ctx context.Context, params PurchaseItemParams) ([]Item, error) {
	if params.Quantity <= 0 {
		params.Quantity = 1
	}
	if params.Quantity > maxBatchQuantity {
		return nil, errors.New("quantity cannot exceed 500")
	}

	p, err := s.getProductByID(ctx, params.ProductID)
	if err != nil {
		return nil, err
	}

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	locID := p.DefaultLocationID
	if params.LocationID != nil && *params.LocationID > 0 {
		var count int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM locations WHERE id = ?`, *params.LocationID).Scan(&count); err != nil {
			return nil, err
		}
		if count == 0 {
			return nil, errors.New("location_id does not exist")
		}
		locID = *params.LocationID
	}

	now := db.NowUTC()
	purchDate := todayUTC()
	purchStr := purchDate.Format(domain.DateLayout)
	dueStr := s.computeProductDueDate(ctx, p, purchDate)

	ids, err := s.insertItemsTx(ctx, tx, params.ProductID, nil, nil, &locID, nil, nil, purchStr, dueStr, params.Notes, domain.Measurement{}, params.Quantity, now)
	if err != nil {
		return nil, err
	}

	// Clear shopping list flags for this product.
	if _, err := tx.ExecContext(ctx, `UPDATE products SET manually_added_to_shopping_list = 0, shopping_list_quantity = NULL, updated_at = ? WHERE id = ? AND (manually_added_to_shopping_list != 0 OR shopping_list_quantity IS NOT NULL)`, now, params.ProductID); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM shopping_cart_items WHERE product_id = ?`, params.ProductID); err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	s.publishShoppingChanged("shopping_updated")
	s.publishInventoryChanged()

	created := make([]Item, 0, len(ids))
	for _, id := range ids {
		if it, err := s.getItemByID(ctx, id); err == nil {
			created = append(created, *it)
		}
	}
	return created, nil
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
		return nil, errors.New("quantity must be between 1 and 500")
	}

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var exists int64
	if err := tx.QueryRowContext(ctx, `SELECT id FROM products WHERE id = ?`, productID).Scan(&exists); errors.Is(err, sql.ErrNoRows) {
		return nil, errors.New("product not found")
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
		return nil, errors.New("product not found")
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
	Counts              SummaryCounts    `json:"counts"`
	DueSoonProducts     []SummaryProduct `json:"due_soon_products"`
	OverdueProducts     []SummaryProduct `json:"overdue_products"`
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
