package api

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"time"

	"itemized/internal/db"
	"itemized/internal/domain"
)

// apiError is an expected business-logic failure that maps to an HTTP status
// code. Bridge functions return it for client errors (400, 404, 409, 422);
// unexpected failures stay plain errors. It lives in the bridge file (fork-
// owned) since the shared layer that defined it is removed.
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
// reference from an expected business-logic error returned by the bridge
// functions. ok is false for internal (plain) errors, whose details must not
// be exposed to MCP clients.
func ApiErrorInfo(err error) (status int, message string, existing *ExistingProductRef, ok bool) {
	var ae *apiError
	if !errors.As(err, &ae) {
		return 0, "", nil, false
	}
	return ae.Status, ae.Message, ae.ExistingProduct, true
}

// ServeAuthed serves the protected API route table directly, without the
// authentication middleware: the request context already carries the
// authenticated user, set by the middleware in front of the /mcp endpoint.
// The route table is looked up at call time and built lazily, so it exists
// even when Handler was never called (tests) and honours the server's
// current state.
func (s *Server) ServeAuthed(w http.ResponseWriter, r *http.Request) {
	s.authedMu.Lock()
	if s.authedAPI == nil {
		s.authedAPI = s.authedRoutes()
	}
	h := s.authedAPI
	s.authedMu.Unlock()
	h.ServeHTTP(w, r)
}

// scanVariantRow scans one row of the standard variant column list into a
// Variant with empty barcodes and custom fields. It lives in the bridge file
// because upstream inlines this scanning in listVariantsWithBarcodes; the
// bridge needs it for GetVariant and keeps it across upstream restores.
func scanVariantRow(rows *sql.Rows) (Variant, error) {
	var v Variant
	var volV, wtV, lenV, cntV sql.NullFloat64
	var volU, wtU, lenU, cntU sql.NullString
	if err := rows.Scan(&v.ID, &v.ProductID, &v.Name, &volV, &volU, &wtV, &wtU, &lenV, &lenU, &cntV, &cntU, &v.CreatedAt, &v.UpdatedAt); err != nil {
		return v, err
	}
	v.VolumeValue, v.VolumeUnit = nullFloatPtr(volV), nullStrPtr(volU)
	v.WeightValue, v.WeightUnit = nullFloatPtr(wtV), nullStrPtr(wtU)
	v.LengthValue, v.LengthUnit = nullFloatPtr(lenV), nullStrPtr(lenU)
	v.CountValue, v.CountUnit = nullFloatPtr(cntV), nullStrPtr(cntU)
	v.Barcodes = []Barcode{}
	v.CustomFields = map[string]any{}
	return v, nil
}

// loadVariantBarcodes returns the barcodes of one variant, ordered by ID.
// Bridge-owned for the same reason as scanVariantRow.
func (s *Server) loadVariantBarcodes(ctx context.Context, variantID int64) ([]Barcode, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT id, variant_id, barcode, default_quantity, created_at, updated_at
		FROM barcodes WHERE variant_id = ? ORDER BY id ASC
	`, variantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	barcodes := []Barcode{}
	for rows.Next() {
		var b Barcode
		if err := rows.Scan(&b.ID, &b.VariantID, &b.Barcode, &b.DefaultQuantity, &b.CreatedAt, &b.UpdatedAt); err != nil {
			return nil, err
		}
		barcodes = append(barcodes, b)
	}
	return barcodes, rows.Err()
}

// GetVariant returns a single variant with its barcodes and custom fields.
// There is no GET /api/variants/{id} route, so MCP reads variants through
// this bridge function (design decision 3).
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

// OpenItem marks an item as opened and recalculates its due date. It returns
// the previous and updated item plus the product; label reprinting and PDF
// URLs stay in the HTTP handler, so this never prints. alreadyOpened reports
// the early path for an item that was already open (prev == updated, product
// nil). It lives in the bridge file because the MCP open_item tool uses it
// directly (design decision 3); the REST open route calls it and adds
// reprinting on top.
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
	// Fork fix (design decision 4): only open rows that are still unconsumed;
	// a concurrent consume between the pre-check and this UPDATE maps to 409.
	res, err := s.DB.ExecContext(ctx, `UPDATE items SET opened_on_date = ?, due_on_date = ?, updated_at = ? WHERE id = ? AND consumed_on_date IS NULL`, openStr, nextDue, now, id)
	if err != nil {
		return nil, nil, nil, false, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, nil, nil, false, &apiError{Status: http.StatusConflict, Message: "item is already consumed"}
	}
	updated, _ = s.getItemByID(ctx, id)
	s.publishInventoryChanged()
	return prev, updated, p, false, nil
}

// TransferItem moves an item to another location, recalculating its due date
// for freezer changes. It returns the previous and updated item plus the
// product; label reprinting and PDF URLs stay in the HTTP handler, so this
// never prints. It lives in the bridge file because the MCP transfer_item
// tool uses it directly (design decision 3); the REST transfer route calls
// it and adds reprinting on top.
func (s *Server) TransferItem(ctx context.Context, itemID, targetLocID int64) (prev *Item, updated *Item, p *Product, err error) {
	prev, updated, p, err = s.transferSingleItem(ctx, itemID, targetLocID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil, nil, &apiError{Status: http.StatusNotFound, Message: "item or location not found"}
	}
	if errors.Is(err, errItemConsumed) {
		return nil, nil, nil, &apiError{Status: http.StatusConflict, Message: "item is already consumed"}
	}
	if err != nil {
		return nil, nil, nil, err
	}
	s.publishInventoryChanged()
	return prev, updated, p, nil
}

// ListItemsParams holds filter parameters for listing items.
type ListItemsParams struct {
	Status     string // "in_stock" (default), "consumed", "all"
	ProductID  int64
	LocationID int64
	DueAfter   string
	DueBefore  string
}

// ListItems returns items matching the given filters, with the full Item
// projection the MCP list_items tool has always returned. GET /api/items
// returns a narrower integration projection (no price_cents, purchased_on_date
// or store fields, due_on_date nulled for disable_due_date products), so the
// tool keeps this bridge function instead of the route (design decision 3).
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
		       i.purchased_on_date, i.opened_on_date, i.due_on_date, i.consumed_on_date, i.consumed_reason, i.remaining_percent, i.remaining_updated_at, i.notes,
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

// --- Types shared with the MCP layer ---
// These lived in the deleted shared layer; the MCP tools decode route
// responses into them and build route request bodies from them, so they stay
// in this fork-owned file.

// ListProductsResult holds the result of listing products.
type ListProductsResult struct {
	Products     []Product      `json:"products"`
	StatusCounts map[string]int `json:"status_counts"`
}

// GetProductResult holds a product with its variants and items.
type GetProductResult struct {
	Product  *Product  `json:"product"`
	Variants []Variant `json:"variants"`
	Items    []Item    `json:"items"`
}

// ConsumeItemResult holds the result of consuming an item.
type ConsumeItemResult struct {
	Item            *Item `json:"item"`
	Previous        *Item `json:"previous"`
	AlreadyConsumed bool  `json:"already_consumed"`
}

// ConsumeNextItemResult holds the result of consuming the next-due unconsumed
// item of a product.
type ConsumeNextItemResult struct {
	Item     *Item `json:"item"`
	Previous *Item `json:"previous"`
}

// ConsumeAllItemsResult holds the result of consuming all unconsumed items of
// a product.
type ConsumeAllItemsResult struct {
	Items         []Item `json:"items"`
	ConsumedCount int64  `json:"consumed_count"`
}

// RemoveFromShoppingListResult holds the result of removing a product from the shopping list.
type RemoveFromShoppingListResult struct {
	StillOnList bool    `json:"still_on_list"`
	Reason      *string `json:"reason"`
}

// SummaryResult holds the inventory summary.
type SummaryResult struct {
	Counts               SummaryCounts    `json:"counts"`
	DueSoonProducts      []SummaryProduct `json:"due_soon_products"`
	OverdueProducts      []SummaryProduct `json:"overdue_products"`
	ShoppingListProducts []SummaryProduct `json:"shopping_list_products"`
}

// GetLocationResult holds a location with the items stored there.
type GetLocationResult struct {
	Location *Location `json:"location"`
	Items    []Item    `json:"items"`
}

// ProductInput is the product create/update body the MCP tools send. It
// mirrors upstream's unexported productInput (same JSON tags); it is exported
// here so the mcp package can build route bodies without renaming upstream
// types.
type ProductInput struct {
	Name                        string         `json:"name"`
	CategoryID                  int64          `json:"category_id"`
	DefaultLocationID           int64          `json:"default_location_id"`
	DefaultDueDays              *int           `json:"default_due_days"`
	CalculatedDueDays           *int           `json:"calculated_due_days"`
	DefaultDueDaysOnOpen        *int           `json:"default_due_days_on_open"`
	DefaultDueDaysOnFreeze      *int           `json:"default_due_days_on_freeze"`
	DefaultDueDaysOnThaw        *int           `json:"default_due_days_on_thaw"`
	UseAverageForDueDate        bool           `json:"use_average_for_due_date"`
	DisableDueDate              bool           `json:"disable_due_date"`
	UseItemNames                bool           `json:"use_item_names"`
	UseItemMeasurements         bool           `json:"use_item_measurements"`
	LabelPrintMode              string         `json:"label_print_mode"`
	MinimumValue                *int           `json:"minimum_value"`
	ManuallyAddedToShoppingList bool           `json:"manually_added_to_shopping_list"`
	VolumeValue                 *float64       `json:"volume_value"`
	VolumeUnit                  *string        `json:"volume_unit"`
	WeightValue                 *float64       `json:"weight_value"`
	WeightUnit                  *string        `json:"weight_unit"`
	LengthValue                 *float64       `json:"length_value"`
	LengthUnit                  *string        `json:"length_unit"`
	CountValue                  *float64       `json:"count_value"`
	CountUnit                   *string        `json:"count_unit"`
	CustomFields                map[string]any `json:"custom_fields,omitempty"`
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

// BarcodeInput holds the fields for creating a barcode.
type BarcodeInput struct {
	Barcode         string `json:"barcode"`
	DefaultQuantity int    `json:"default_quantity"`
}

// CategoryInput holds the fields for creating or replacing a category.
type CategoryInput struct {
	Name                 string `json:"name"`
	ParentID             *int64 `json:"parent_id"`
	DefaultLocationID    *int64 `json:"default_location_id,omitempty"`
	HasDefaultLocationID bool   `json:"-"`
}

// LocationInput holds the fields for creating or replacing a location.
type LocationInput struct {
	Name      string `json:"name"`
	ParentID  *int64 `json:"parent_id"`
	IsFreezer bool   `json:"is_freezer"`
}
