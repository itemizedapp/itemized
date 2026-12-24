package api

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"sort"
	"strconv"
	"strings"

	"itemized/internal/auth"
	"itemized/internal/db"
	"itemized/internal/domain"
	"itemized/internal/llm"
	"itemized/internal/printer"
)

type Category struct {
	ID                                int64  `json:"id"`
	Name                              string `json:"name"`
	ParentID                          *int64 `json:"parent_id"`
	HierarchyName                     string `json:"hierarchy_name,omitempty"`
	DefaultLocationID                 *int64 `json:"default_location_id"`
	DefaultLocationName               string `json:"default_location_name,omitempty"`
	EffectiveDefaultLocationID        *int64 `json:"effective_default_location_id"`
	EffectiveDefaultLocationName      string `json:"effective_default_location_name,omitempty"`
	DefaultLocationInherited          bool   `json:"default_location_inherited"`
	DefaultLocationSourceCategoryID   *int64 `json:"default_location_source_category_id,omitempty"`
	DefaultLocationSourceCategoryName string `json:"default_location_source_category_name,omitempty"`
	CreatedAt                         string `json:"created_at"`
	UpdatedAt                         string `json:"updated_at"`
}

type Location struct {
	ID            int64   `json:"id"`
	LegacyUUID    *string `json:"legacy_uuid,omitempty"`
	Name          string  `json:"name"`
	ParentID      *int64  `json:"parent_id"`
	IsFreezer     bool    `json:"is_freezer"`
	LastAuditedAt *string `json:"last_audited_at"`
	ItemCount     int     `json:"item_count"`
	HierarchyName string  `json:"hierarchy_name,omitempty"`
	CreatedAt     string  `json:"created_at"`
	UpdatedAt     string  `json:"updated_at"`
}

type Barcode struct {
	ID              int64  `json:"id"`
	VariantID       int64  `json:"variant_id"`
	Barcode         string `json:"barcode"`
	DefaultQuantity int    `json:"default_quantity"`
	CreatedAt       string `json:"created_at"`
	UpdatedAt       string `json:"updated_at"`
}

type Variant struct {
	ID                 int64          `json:"id"`
	ProductID          int64          `json:"product_id"`
	Name               string         `json:"name"`
	VolumeValue        *float64       `json:"volume_value"`
	VolumeUnit         *string        `json:"volume_unit"`
	WeightValue        *float64       `json:"weight_value"`
	WeightUnit         *string        `json:"weight_unit"`
	LengthValue        *float64       `json:"length_value"`
	LengthUnit         *string        `json:"length_unit"`
	CountValue         *float64       `json:"count_value"`
	CountUnit          *string        `json:"count_unit"`
	Barcodes           []Barcode      `json:"barcodes"`
	CustomFields       map[string]any `json:"custom_fields"`
	SensitiveFieldsSet []string       `json:"sensitive_fields_set,omitempty"`
	CreatedAt          string         `json:"created_at"`
	UpdatedAt          string         `json:"updated_at"`
}

type Product struct {
	ID                          int64          `json:"id"`
	LegacyUUID                  *string        `json:"legacy_uuid,omitempty"`
	Name                        string         `json:"name"`
	CategoryID                  int64          `json:"category_id"`
	CategoryName                string         `json:"category_name,omitempty"`
	DefaultLocationID           int64          `json:"default_location_id"`
	DefaultLocationName         string         `json:"default_location_name,omitempty"`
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
	ShoppingListQuantity        *int           `json:"shopping_list_quantity"`
	VolumeValue                 *float64       `json:"volume_value"`
	VolumeUnit                  *string        `json:"volume_unit"`
	WeightValue                 *float64       `json:"weight_value"`
	WeightUnit                  *string        `json:"weight_unit"`
	LengthValue                 *float64       `json:"length_value"`
	LengthUnit                  *string        `json:"length_unit"`
	CountValue                  *float64       `json:"count_value"`
	CountUnit                   *string        `json:"count_unit"`
	InStockCount                int            `json:"in_stock_count"`
	UnopenedCount               int            `json:"unopened_count"`
	NextDueOnDate               *string        `json:"next_due_on_date"`
	NextLocationName            string         `json:"next_location_name,omitempty"`
	NextItemID                  *int64         `json:"-"`
	MatchedVariantNames         []string       `json:"matched_variant_names,omitempty"`
	MatchedItemNames            []string       `json:"matched_item_names,omitempty"`
	OnShoppingList              bool           `json:"on_shopping_list"`
	LowStock                    bool           `json:"low_stock"`
	LowStockAmount              *int           `json:"low_stock_amount"`
	DueSoon                     bool           `json:"due_soon"`
	Overdue                     bool           `json:"overdue"`
	CustomFields                map[string]any `json:"custom_fields"`
	SensitiveFieldsSet          []string       `json:"sensitive_fields_set,omitempty"`
	CreatedAt                   string         `json:"created_at"`
	UpdatedAt                   string         `json:"updated_at"`
}

// --- Categories ---

func (s *Server) listAllCategories(ctx context.Context) ([]Category, map[int64]Category, error) {
	return listAllCategoriesWith(ctx, s.DB)
}

func listAllCategoriesWith(ctx context.Context, q sqlQuerier) ([]Category, map[int64]Category, error) {
	rows, err := q.QueryContext(ctx, `SELECT id, name, parent_id, default_location_id, created_at, updated_at FROM categories ORDER BY name COLLATE NOCASE ASC`)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()

	var list []Category
	byID := make(map[int64]Category)
	for rows.Next() {
		var c Category
		var pid, defLocID sql.NullInt64
		if err := rows.Scan(&c.ID, &c.Name, &pid, &defLocID, &c.CreatedAt, &c.UpdatedAt); err != nil {
			return nil, nil, err
		}
		if pid.Valid {
			v := pid.Int64
			c.ParentID = &v
		}
		if defLocID.Valid {
			v := defLocID.Int64
			c.DefaultLocationID = &v
		}
		list = append(list, c)
		byID[c.ID] = c
	}
	if err := rows.Err(); err != nil {
		return nil, nil, err
	}

	locPaths, err := locationHierarchyMap(ctx, q)
	if err != nil {
		return nil, nil, err
	}

	for i := range list {
		list[i].HierarchyName = buildCategoryPath(list[i].ID, byID)
		if list[i].DefaultLocationID != nil {
			list[i].DefaultLocationName = locPaths[*list[i].DefaultLocationID]
		}
		byID[list[i].ID] = list[i]
	}

	for i := range list {
		chain := categoryAncestorChain(list[i].ID, byID)
		for idx := len(chain) - 1; idx >= 0; idx-- {
			anc := byID[chain[idx]]
			if anc.DefaultLocationID != nil {
				locID := *anc.DefaultLocationID
				list[i].EffectiveDefaultLocationID = &locID
				list[i].EffectiveDefaultLocationName = locPaths[locID]
				if anc.ID != list[i].ID {
					srcID := anc.ID
					list[i].DefaultLocationInherited = true
					list[i].DefaultLocationSourceCategoryID = &srcID
					list[i].DefaultLocationSourceCategoryName = anc.Name
				}
				break
			}
		}
		byID[list[i].ID] = list[i]
	}
	return list, byID, nil
}

func locationExistsWith(ctx context.Context, q sqlQuerier, id int64) (bool, error) {
	rows, err := q.QueryContext(ctx, `SELECT 1 FROM locations WHERE id = ? LIMIT 1`, id)
	if err != nil {
		return false, err
	}
	defer rows.Close()
	if !rows.Next() {
		return false, rows.Err()
	}
	return true, rows.Err()
}

func validateOptionalLocationID(ctx context.Context, q sqlQuerier, locID *int64) error {
	if locID == nil {
		return nil
	}
	if *locID <= 0 {
		return errors.New("default_location_id must be a positive integer")
	}
	exists, err := locationExistsWith(ctx, q, *locID)
	if err != nil {
		return err
	}
	if !exists {
		return errors.New("default_location_id does not exist")
	}
	return nil
}

func resolveCategoryEffectiveDefaultLocationTx(ctx context.Context, q sqlQuerier, categoryID int64) (*int64, error) {
	_, byID, err := listAllCategoriesWith(ctx, q)
	if err != nil {
		return nil, err
	}
	c, ok := byID[categoryID]
	if !ok {
		return nil, nil
	}
	return c.EffectiveDefaultLocationID, nil
}

func resolveProductDefaultLocationTx(ctx context.Context, q sqlQuerier, categoryID int64, requestedLocID int64) (int64, error) {
	if requestedLocID < 0 {
		return 0, errors.New("invalid default_location_id")
	}
	if requestedLocID > 0 {
		exists, err := locationExistsWith(ctx, q, requestedLocID)
		if err != nil {
			return 0, err
		}
		if !exists {
			return 0, errors.New("default_location_id does not exist")
		}
		return requestedLocID, nil
	}
	if categoryID <= 0 {
		return 0, errors.New("default_location_id is required")
	}
	effID, err := resolveCategoryEffectiveDefaultLocationTx(ctx, q, categoryID)
	if err != nil {
		return 0, err
	}
	if effID == nil {
		return 0, errors.New("default_location_id is required")
	}
	return *effID, nil
}

func buildCategoryPath(id int64, byID map[int64]Category) string {
	var parts []string
	seen := map[int64]bool{}
	curr := id
	for !seen[curr] {
		seen[curr] = true
		c, ok := byID[curr]
		if !ok {
			break
		}
		parts = append([]string{c.Name}, parts...)
		if c.ParentID == nil {
			break
		}
		curr = *c.ParentID
	}
	return strings.Join(parts, " > ")
}

func collectDescendantCategoryIDs(rootID int64, list []Category) map[int64]bool {
	out := map[int64]bool{rootID: true}
	changed := true
	for changed {
		changed = false
		for _, c := range list {
			if c.ParentID != nil && out[*c.ParentID] && !out[c.ID] {
				out[c.ID] = true
				changed = true
			}
		}
	}
	return out
}

func (s *Server) handleListCategories(w http.ResponseWriter, r *http.Request) {
	cats, err := s.ListCategories(r.Context())
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"categories": cats})
}

func (s *Server) handleCreateCategory(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name              string `json:"name"`
		ParentID          *int64 `json:"parent_id"`
		DefaultLocationID *int64 `json:"default_location_id"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	c, err := s.CreateCategory(r.Context(), CategoryInput{Name: req.Name, ParentID: req.ParentID, DefaultLocationID: req.DefaultLocationID})
	if err != nil {
		if writeApiError(w, err) {
			return
		}
		writeInternalError(w, "create category", err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"category": c})
}

func (s *Server) handleGetCategory(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	c, err := s.GetCategory(r.Context(), id)
	if err != nil {
		if writeApiError(w, err) {
			return
		}
		writeInternalError(w, "catalog internal error", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"category": c})
}

func (s *Server) handleUpdateCategory(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	var req struct {
		Name              string          `json:"name"`
		ParentID          *int64          `json:"parent_id"`
		DefaultLocationID json.RawMessage `json:"default_location_id"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	var defaultLocVal *int64
	hasDefaultLoc := false
	if len(req.DefaultLocationID) > 0 {
		trimmed := bytes.TrimSpace(req.DefaultLocationID)
		hasDefaultLoc = true
		if !bytes.Equal(trimmed, []byte("null")) {
			var locID int64
			if err := json.Unmarshal(trimmed, &locID); err != nil {
				writeError(w, http.StatusUnprocessableEntity, "default_location_id must be an integer or null")
				return
			}
			defaultLocVal = &locID
		}
	}
	c, err := s.UpdateCategory(r.Context(), id, CategoryInput{
		Name: req.Name, ParentID: req.ParentID,
		DefaultLocationID: defaultLocVal, HasDefaultLocationID: hasDefaultLoc,
	})
	if err != nil {
		if writeApiError(w, err) {
			return
		}
		writeInternalError(w, "update category", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"category": c})
}

func (s *Server) handleDeleteCategory(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	if err := s.DeleteCategory(r.Context(), id); err != nil {
		if writeApiError(w, err) {
			return
		}
		writeInternalError(w, "delete category", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// --- Locations ---

func (s *Server) listAllLocations(ctx context.Context) ([]Location, map[int64]Location, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT id, legacy_uuid, name, parent_id, is_freezer, last_audited_at, created_at, updated_at FROM locations ORDER BY name COLLATE NOCASE ASC`)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()

	var list []Location
	byID := make(map[int64]Location)
	for rows.Next() {
		var l Location
		var pid sql.NullInt64
		var lu sql.NullString
		var lastAudited sql.NullString
		var freezer int
		if err := rows.Scan(&l.ID, &lu, &l.Name, &pid, &freezer, &lastAudited, &l.CreatedAt, &l.UpdatedAt); err != nil {
			return nil, nil, err
		}
		if pid.Valid {
			v := pid.Int64
			l.ParentID = &v
		}
		if lu.Valid {
			l.LegacyUUID = &lu.String
		}
		if lastAudited.Valid {
			v := lastAudited.String
			l.LastAuditedAt = &v
		}
		l.IsFreezer = freezer != 0
		list = append(list, l)
		byID[l.ID] = l
	}
	if err := rows.Err(); err != nil {
		return nil, nil, err
	}

	// Attach direct in-stock item counts per location.
	if len(list) > 0 {
		counts := make(map[int64]int)
		countRows, err := s.DB.QueryContext(ctx, `
			SELECT location_id, COUNT(*)
			FROM items
			WHERE consumed_on_date IS NULL AND location_id IS NOT NULL
			GROUP BY location_id
		`)
		if err != nil {
			return nil, nil, err
		}
		for countRows.Next() {
			var locID int64
			var n int
			if err := countRows.Scan(&locID, &n); err != nil {
				countRows.Close()
				return nil, nil, err
			}
			counts[locID] = n
		}
		if err := countRows.Err(); err != nil {
			countRows.Close()
			return nil, nil, err
		}
		countRows.Close()
		for i := range list {
			list[i].ItemCount = counts[list[i].ID]
			byID[list[i].ID] = list[i]
		}
	}

	for i := range list {
		list[i].HierarchyName = buildLocationPath(list[i].ID, byID)
		byID[list[i].ID] = list[i]
	}
	return list, byID, rows.Err()
}

func buildLocationPath(id int64, byID map[int64]Location) string {
	var parts []string
	seen := map[int64]bool{}
	curr := id
	for !seen[curr] {
		seen[curr] = true
		l, ok := byID[curr]
		if !ok {
			break
		}
		parts = append([]string{l.Name}, parts...)
		if l.ParentID == nil {
			break
		}
		curr = *l.ParentID
	}
	return strings.Join(parts, " > ")
}

func collectDescendantLocationIDs(rootID int64, list []Location) map[int64]bool {
	out := map[int64]bool{rootID: true}
	changed := true
	for changed {
		changed = false
		for _, l := range list {
			if l.ParentID != nil && out[*l.ParentID] && !out[l.ID] {
				out[l.ID] = true
				changed = true
			}
		}
	}
	return out
}

func (s *Server) handleListLocations(w http.ResponseWriter, r *http.Request) {
	locs, err := s.ListLocations(r.Context(), r.URL.Query().Get("q"))
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"locations": locs})
}

func (s *Server) handleCreateLocation(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name      string `json:"name"`
		ParentID  *int64 `json:"parent_id"`
		IsFreezer bool   `json:"is_freezer"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	l, err := s.CreateLocation(r.Context(), LocationInput{Name: req.Name, ParentID: req.ParentID, IsFreezer: req.IsFreezer})
	if err != nil {
		if writeApiError(w, err) {
			return
		}
		writeInternalError(w, "create location", err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"location": l})
}

func (s *Server) handleGetLocation(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	result, err := s.GetLocation(r.Context(), id)
	if err != nil {
		if writeApiError(w, err) {
			return
		}
		writeInternalError(w, "catalog internal error", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"location": result.Location, "items": result.Items})
}

func (s *Server) handleUpdateLocation(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	var req struct {
		Name      string `json:"name"`
		ParentID  *int64 `json:"parent_id"`
		IsFreezer bool   `json:"is_freezer"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	l, err := s.UpdateLocation(r.Context(), id, LocationInput{Name: req.Name, ParentID: req.ParentID, IsFreezer: req.IsFreezer})
	if err != nil {
		if writeApiError(w, err) {
			return
		}
		writeInternalError(w, "update location", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"location": l})
}

func (s *Server) handleDeleteLocation(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	if err := s.DeleteLocation(r.Context(), id); err != nil {
		if writeApiError(w, err) {
			return
		}
		writeInternalError(w, "delete location", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handlePrintLocationLabel(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	_, byID, err := s.listAllLocations(r.Context())
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	loc, ok := byID[id]
	if !ok {
		writeError(w, http.StatusNotFound, "location not found")
		return
	}
	parentName := ""
	if loc.ParentID != nil {
		if p, ok := byID[*loc.ParentID]; ok {
			parentName = p.HierarchyName
		}
	}
	payload := printer.LabelPayload{
		EntityType:         printer.EntityLocation,
		LocationID:         loc.ID,
		LocationName:       loc.Name,
		ParentLocationName: parentName,
		IsFreezer:          loc.IsFreezer,
		Barcode:            fmt.Sprintf("%s/go/l/%d", s.baseURL(r.Context(), r), loc.ID),
	}
	warnings := s.printToActivePrinters(r.Context(), printer.EntityLocation, payload)
	pdfURLs := s.browserPDFURLs(r.Context(), printer.EntityLocation, loc.ID)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "print_warnings": warnings, "pdf_urls": pdfURLs})
}

// --- Products, Variants, Barcodes ---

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

func (p *ProductInput) validate() error {
	p.Name = strings.TrimSpace(p.Name)
	if p.Name == "" {
		return errors.New("name is required")
	}
	if p.CategoryID <= 0 {
		return errors.New("category_id is required")
	}
	if p.DefaultLocationID <= 0 {
		return errors.New("default_location_id is required")
	}
	if p.LabelPrintMode == "" {
		p.LabelPrintMode = "per_item"
	}
	if p.LabelPrintMode != "none" && p.LabelPrintMode != "single" && p.LabelPrintMode != "per_item" {
		return errors.New("invalid label_print_mode")
	}
	return domain.ValidateProductMeasurement(domain.Measurement{
		VolumeValue: p.VolumeValue, VolumeUnit: p.VolumeUnit,
		WeightValue: p.WeightValue, WeightUnit: p.WeightUnit,
		LengthValue: p.LengthValue, LengthUnit: p.LengthUnit,
		CountValue: p.CountValue, CountUnit: p.CountUnit,
	}, p.UseItemMeasurements)
}

func (s *Server) loadProducts(ctx context.Context, searchQuery string) ([]Product, error) {
	_, catMap, err := s.listAllCategories(ctx)
	if err != nil {
		return nil, err
	}
	_, locMap, err := s.listAllLocations(ctx)
	if err != nil {
		return nil, err
	}

	const selectProductCols = `
			SELECT p.id, p.legacy_uuid, p.name, p.category_id, p.default_location_id,
			       p.default_due_days, p.default_due_days_on_open, p.default_due_days_on_freeze, p.default_due_days_on_thaw,
			       p.use_average_for_due_date, p.disable_due_date, p.use_item_names, p.use_item_measurements, p.label_print_mode, p.minimum_value, p.manually_added_to_shopping_list,
			       p.shopping_list_quantity,
			       p.volume_value, p.volume_unit, p.weight_value, p.weight_unit, p.length_value, p.length_unit,
			       p.count_value, p.count_unit,
			       p.created_at, p.updated_at
			FROM products p`

	q := strings.TrimSpace(searchQuery)
	var rows *sql.Rows
	var cleanQ string
	var keywords []string
	fuzzyFilter := false

	var variantNames map[int64][]string
	var activeItemNames map[int64][]string
	if q == "" {
		rows, err = s.DB.QueryContext(ctx, selectProductCols+` ORDER BY p.name COLLATE NOCASE ASC`)
	} else if domain.IsBarcodeQuery(q) {
		candidates := domain.BarcodeCandidates(q)
		placeholders := strings.TrimRight(strings.Repeat("?,", len(candidates)), ",")
		args := make([]any, len(candidates))
		for i, c := range candidates {
			args[i] = c
		}
		bcRows, bcErr := s.DB.QueryContext(ctx, `
			SELECT DISTINCT v.product_id
			FROM barcodes b
			JOIN variants v ON v.id = b.variant_id
			WHERE b.barcode IN (`+placeholders+`)
		`, args...)
		if bcErr != nil {
			return nil, bcErr
		}
		var matchedIDs []any
		for bcRows.Next() {
			var pid int64
			if scanErr := bcRows.Scan(&pid); scanErr != nil {
				bcRows.Close()
				return nil, scanErr
			}
			matchedIDs = append(matchedIDs, pid)
		}
		bcErr = bcRows.Err()
		bcRows.Close()
		if bcErr != nil {
			return nil, bcErr
		}
		if len(matchedIDs) > 0 {
			idPlaceholders := strings.TrimRight(strings.Repeat("?,", len(matchedIDs)), ",")
			rows, err = s.DB.QueryContext(ctx, selectProductCols+`
			WHERE p.id IN (`+idPlaceholders+`)
			ORDER BY p.name COLLATE NOCASE ASC`, matchedIDs...)
		} else {
			rows, err = s.DB.QueryContext(ctx, selectProductCols+`
			WHERE p.name LIKE ? COLLATE NOCASE
			ORDER BY p.name COLLATE NOCASE ASC`, "%"+q+"%")
		}
	} else {
		exactRows, exactErr := s.DB.QueryContext(ctx, `
			SELECT DISTINCT v.product_id
			FROM barcodes b
			JOIN variants v ON v.id = b.variant_id
			WHERE b.barcode = ?
		`, q)
		if exactErr != nil {
			return nil, exactErr
		}
		var exactMatchedIDs []any
		for exactRows.Next() {
			var pid int64
			if scanErr := exactRows.Scan(&pid); scanErr != nil {
				exactRows.Close()
				return nil, scanErr
			}
			exactMatchedIDs = append(exactMatchedIDs, pid)
		}
		exactErr = exactRows.Err()
		exactRows.Close()
		if exactErr != nil {
			return nil, exactErr
		}
		if len(exactMatchedIDs) > 0 {
			idPlaceholders := strings.TrimRight(strings.Repeat("?,", len(exactMatchedIDs)), ",")
			rows, err = s.DB.QueryContext(ctx, selectProductCols+`
			WHERE p.id IN (`+idPlaceholders+`)
			ORDER BY p.name COLLATE NOCASE ASC`, exactMatchedIDs...)
		} else {
			cleanQ = domain.NormalizeSearchQuery(q)
			if cleanQ == "" {
				return []Product{}, nil
			}
			keywords = domain.SearchKeywords(cleanQ)
			fuzzyFilter = true
			variantNames = make(map[int64][]string)
			vnRows, vnErr := s.DB.QueryContext(ctx, `
				SELECT product_id, name
				FROM variants
				WHERE name IS NOT NULL AND TRIM(name) != ''
			`)
			if vnErr != nil {
				return nil, vnErr
			}
			for vnRows.Next() {
				var pid int64
				var vname string
				if scanErr := vnRows.Scan(&pid, &vname); scanErr != nil {
					vnRows.Close()
					return nil, scanErr
				}
				variantNames[pid] = append(variantNames[pid], vname)
			}
			if err := vnRows.Err(); err != nil {
				vnRows.Close()
				return nil, err
			}
			vnRows.Close()
			activeItemNames = make(map[int64][]string)
			inRows, inErr := s.DB.QueryContext(ctx, `
				SELECT product_id, name
				FROM items
				WHERE consumed_on_date IS NULL AND name IS NOT NULL AND TRIM(name) != ''
			`)
			if inErr != nil {
				return nil, inErr
			}
			for inRows.Next() {
				var pid int64
				var iname string
				if scanErr := inRows.Scan(&pid, &iname); scanErr != nil {
					inRows.Close()
					return nil, scanErr
				}
				activeItemNames[pid] = append(activeItemNames[pid], iname)
			}
			if err := inRows.Err(); err != nil {
				inRows.Close()
				return nil, err
			}
			inRows.Close()
			rows, err = s.DB.QueryContext(ctx, selectProductCols+` ORDER BY p.name COLLATE NOCASE ASC`)
		}
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	type scoredProduct struct {
		product Product
		match   domain.SearchMatch
	}
	var products []Product
	var scored []scoredProduct
	for rows.Next() {
		p, err := scanProduct(rows)
		if err != nil {
			return nil, err
		}
		if fuzzyFilter {
			m := domain.MatchProductSearch(p.Name, cleanQ, keywords)
			type childNameMatch struct {
				name  string
				match domain.SearchMatch
			}
			matchChildren := func(names []string) []string {
				matchedByKey := make(map[string]childNameMatch)
				for _, childName := range names {
					trimmedName := strings.TrimSpace(childName)
					if trimmedName == "" {
						continue
					}
					cm := domain.MatchProductChildSearch(p.Name, trimmedName, cleanQ, keywords)
					if cm.Matched {
						if !m.Matched || cm.Tier > m.Tier || (cm.Tier == m.Tier && cm.Similarity > m.Similarity) {
							m = cm
						}
						key := strings.ToLower(trimmedName)
						prev, exists := matchedByKey[key]
						if !exists || cm.Tier > prev.match.Tier || (cm.Tier == prev.match.Tier && cm.Similarity > prev.match.Similarity) {
							matchedByKey[key] = childNameMatch{name: trimmedName, match: cm}
						}
					}
				}
				if len(matchedByKey) == 0 {
					return nil
				}
				matched := make([]childNameMatch, 0, len(matchedByKey))
				for _, entry := range matchedByKey {
					matched = append(matched, entry)
				}
				sort.SliceStable(matched, func(i, j int) bool {
					if matched[i].match.Tier != matched[j].match.Tier {
						return matched[i].match.Tier > matched[j].match.Tier
					}
					if matched[i].match.Similarity != matched[j].match.Similarity {
						return matched[i].match.Similarity > matched[j].match.Similarity
					}
					return strings.ToLower(matched[i].name) < strings.ToLower(matched[j].name)
				})
				out := make([]string, len(matched))
				for i, entry := range matched {
					out[i] = entry.name
				}
				return out
			}
			p.MatchedVariantNames = matchChildren(variantNames[p.ID])
			p.MatchedItemNames = matchChildren(activeItemNames[p.ID])
			if !m.Matched {
				continue
			}
			if c, ok := catMap[p.CategoryID]; ok {
				p.CategoryName = c.HierarchyName
			}
			if l, ok := locMap[p.DefaultLocationID]; ok {
				p.DefaultLocationName = l.HierarchyName
			}
			scored = append(scored, scoredProduct{product: p, match: m})
			continue
		}
		if c, ok := catMap[p.CategoryID]; ok {
			p.CategoryName = c.HierarchyName
		}
		if l, ok := locMap[p.DefaultLocationID]; ok {
			p.DefaultLocationName = l.HierarchyName
		}
		products = append(products, p)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if fuzzyFilter {
		sort.SliceStable(scored, func(i, j int) bool {
			if scored[i].match.Tier != scored[j].match.Tier {
				return scored[i].match.Tier > scored[j].match.Tier
			}
			if scored[i].match.Similarity != scored[j].match.Similarity {
				return scored[i].match.Similarity > scored[j].match.Similarity
			}
			return strings.ToLower(scored[i].product.Name) < strings.ToLower(scored[j].product.Name)
		})
		products = make([]Product, len(scored))
		for i, sp := range scored {
			products[i] = sp.product
		}
	}

	// Aggregate unconsumed item stats per product (ordered so first row per product is the next-due item, tie-broken by first entered).
	type stockStat struct {
		count         int
		unopenedCount int
		nextDue       *string
		nextLocName   string
		nextItemID    *int64
	}
	stats := make(map[int64]*stockStat)
	statRows, err := s.DB.QueryContext(ctx, `
		SELECT i.product_id, i.id, i.location_id, i.due_on_date, i.opened_on_date
		FROM items i
		JOIN products p ON p.id = i.product_id
		WHERE i.consumed_on_date IS NULL
		ORDER BY
			i.product_id ASC,
			CASE WHEN p.disable_due_date != 0 OR i.due_on_date IS NULL OR i.due_on_date = '' THEN 1 ELSE 0 END ASC,
			CASE WHEN p.disable_due_date != 0 THEN '' ELSE COALESCE(i.due_on_date, '') END ASC,
			i.id ASC
	`)
	if err != nil {
		return nil, err
	}
	defer statRows.Close()
	for statRows.Next() {
		var pid, itemID int64
		var locID sql.NullInt64
		var due sql.NullString
		var opened sql.NullString
		if err := statRows.Scan(&pid, &itemID, &locID, &due, &opened); err != nil {
			return nil, err
		}
		st, ok := stats[pid]
		if !ok {
			st = &stockStat{}
			nextID := itemID
			st.nextItemID = &nextID
			if due.Valid && due.String != "" {
				v := due.String
				st.nextDue = &v
			}
			if locID.Valid {
				if l, exists := locMap[locID.Int64]; exists {
					st.nextLocName = l.HierarchyName
				}
			}
			stats[pid] = st
		}
		st.count++
		if !opened.Valid || opened.String == "" {
			st.unopenedCount++
		}
	}
	if err := statRows.Err(); err != nil {
		return nil, err
	}

	today := todayUTC()
	for i := range products {
		p := &products[i]
		if st, ok := stats[p.ID]; ok {
			p.InStockCount = st.count
			p.UnopenedCount = st.unopenedCount
			if !p.DisableDueDate {
				p.NextDueOnDate = st.nextDue
			}
			p.NextLocationName = st.nextLocName
			p.NextItemID = st.nextItemID
		}
		p.LowStock = domain.IsLowStock(p.InStockCount, p.MinimumValue)
		p.LowStockAmount = domain.LowStockAmount(p.InStockCount, p.MinimumValue)
		p.OnShoppingList = domain.IsOnShoppingList(p.InStockCount, p.MinimumValue, p.ManuallyAddedToShoppingList, p.ShoppingListQuantity)
		if p.DisableDueDate {
			p.NextDueOnDate = nil
			p.DueSoon = false
			p.Overdue = false
			p.CalculatedDueDays = nil
		} else {
			if p.NextDueOnDate != nil {
				if t, err := domain.ParseDate(*p.NextDueOnDate); err == nil && t != nil {
					p.DueSoon = domain.IsDueSoon(t, today, 7)
					p.Overdue = domain.IsOverdue(t, today)
				}
			}
			if p.UseAverageForDueDate {
				p.CalculatedDueDays = s.productRollingAverageDueDays(ctx, p.ID)
			}
		}
	}
	if err := s.attachProductListCustomFields(ctx, products, catMap); err != nil {
		return nil, err
	}
	return products, nil
}

type rowScanner interface {
	Scan(dest ...any) error
}

func scanProduct(r rowScanner) (Product, error) {
	var p Product
	var lu, volU, wtU, lenU, cntU sql.NullString
	var defDue, openDue, frzDue, thawDue, minVal, shopQty sql.NullInt64
	var volV, wtV, lenV, cntV sql.NullFloat64
	var useAvg, disableDue, useItemNames, useItemMeasurements, manShop int
	err := r.Scan(
		&p.ID, &lu, &p.Name, &p.CategoryID, &p.DefaultLocationID,
		&defDue, &openDue, &frzDue, &thawDue,
		&useAvg, &disableDue, &useItemNames, &useItemMeasurements, &p.LabelPrintMode, &minVal, &manShop,
		&shopQty,
		&volV, &volU, &wtV, &wtU, &lenV, &lenU,
		&cntV, &cntU,
		&p.CreatedAt, &p.UpdatedAt,
	)
	if err != nil {
		return p, err
	}
	if lu.Valid {
		p.LegacyUUID = &lu.String
	}
	p.DefaultDueDays = nullIntPtr(defDue)
	p.DefaultDueDaysOnOpen = nullIntPtr(openDue)
	p.DefaultDueDaysOnFreeze = nullIntPtr(frzDue)
	p.DefaultDueDaysOnThaw = nullIntPtr(thawDue)
	p.MinimumValue = nullIntPtr(minVal)
	p.ShoppingListQuantity = nullIntPtr(shopQty)
	p.UseAverageForDueDate = useAvg != 0
	p.DisableDueDate = disableDue != 0
	p.UseItemNames = useItemNames != 0
	p.UseItemMeasurements = useItemMeasurements != 0
	p.ManuallyAddedToShoppingList = manShop != 0
	p.VolumeValue, p.VolumeUnit = nullFloatPtr(volV), nullStrPtr(volU)
	p.WeightValue, p.WeightUnit = nullFloatPtr(wtV), nullStrPtr(wtU)
	p.LengthValue, p.LengthUnit = nullFloatPtr(lenV), nullStrPtr(lenU)
	p.CountValue, p.CountUnit = nullFloatPtr(cntV), nullStrPtr(cntU)
	p.CustomFields = map[string]any{}
	return p, nil
}

func (s *Server) handleListProducts(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	q := r.URL.Query()

	var categoryID, locationID int64
	if rawCat := q.Get("category_id"); rawCat != "" {
		categoryID, _ = strconv.ParseInt(rawCat, 10, 64)
	}
	if rawLoc := q.Get("location_id"); rawLoc != "" {
		locationID, _ = strconv.ParseInt(rawLoc, 10, 64)
	}

	result, err := s.ListProducts(ctx, ListProductsParams{
		Query:      q.Get("q"),
		Status:     q.Get("status"),
		CategoryID: categoryID,
		LocationID: locationID,
		Sort:       q.Get("sort"),
	})
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"products":      result.Products,
		"status_counts": result.StatusCounts,
	})
}

func (s *Server) getProductByID(ctx context.Context, id int64) (*Product, error) {
	all, err := s.loadProducts(ctx, "")
	if err != nil {
		return nil, err
	}
	for i := range all {
		if all[i].ID == id {
			return &all[i], nil
		}
	}
	return nil, sql.ErrNoRows
}

// scanVariantRow scans one row of the standard variant column list into a
// Variant with empty barcodes and custom fields.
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

func (s *Server) listVariantsWithBarcodes(ctx context.Context, productID int64) ([]Variant, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT id, product_id, name, volume_value, volume_unit, weight_value, weight_unit, length_value, length_unit, count_value, count_unit, created_at, updated_at
		FROM variants WHERE product_id = ? ORDER BY id ASC
	`, productID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []Variant
	for rows.Next() {
		v, err := scanVariantRow(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, v)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	for i := range list {
		barcodes, err := s.loadVariantBarcodes(ctx, list[i].ID)
		if err != nil {
			return nil, err
		}
		list[i].Barcodes = barcodes
	}
	if list == nil {
		list = []Variant{}
	}
	return list, nil
}

func (s *Server) handleGetProduct(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	includeSensitive := r.URL.Query().Get("include_sensitive") == "true"
	if includeSensitive && auth.IsAPITokenAuth(r.Context()) {
		writeError(w, http.StatusForbidden, "personal api tokens cannot reveal sensitive custom fields")
		return
	}
	p, err := s.getProductByID(r.Context(), id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "product not found")
		return
	}
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	variants, err := s.listVariantsWithBarcodes(r.Context(), id)
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	items, err := s.listItemsByProduct(r.Context(), id, r.URL.Query().Get("include_consumed") == "true")
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	priceHistory, err := s.buildProductPriceHistory(r.Context(), p, variants)
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	recentConsumed, err := s.listRecentConsumedByProduct(r.Context(), id)
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	categoryCustomFields, err := s.attachProductDetailCustomFields(r.Context(), p, variants, items, recentConsumed, includeSensitive)
	if err != nil {
		writeInternalError(w, "catalog custom fields error", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"product":                p,
		"variants":               variants,
		"items":                  items,
		"price_history":          priceHistory,
		"recent_consumed":        recentConsumed,
		"category_custom_fields": categoryCustomFields,
	})
}

func (s *Server) findProductByNormalizedName(ctx context.Context, exec sqlExecer, name string, excludeID int64) (int64, string, bool, error) {
	norm := strings.ToLower(strings.TrimSpace(name))
	if norm == "" {
		return 0, "", false, nil
	}
	var id int64
	var existingName string
	err := exec.QueryRowContext(ctx, `
		SELECT id, name FROM products
		WHERE LOWER(TRIM(name)) = ? AND id != ?
		ORDER BY id ASC
		LIMIT 1
	`, norm, excludeID).Scan(&id, &existingName)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, "", false, nil
	}
	if err != nil {
		return 0, "", false, err
	}
	return id, existingName, true, nil
}

func (s *Server) handleCreateProduct(w http.ResponseWriter, r *http.Request) {
	var req ProductInput
	if !decodeJSON(w, r, &req) {
		return
	}
	p, err := s.CreateProduct(r.Context(), req)
	if err != nil {
		if writeApiError(w, err) {
			return
		}
		writeInternalError(w, "create product", err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"product": p})
}

type sqlExecer interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

func (s *Server) insertProduct(ctx context.Context, exec sqlExecer, req ProductInput) (int64, error) {
	var nextID int64
	if err := exec.QueryRowContext(ctx, `
		SELECT COALESCE(MAX(id), 0) + 1 FROM (
			SELECT MAX(id) AS id FROM products
			UNION ALL
			SELECT MAX(source_product_id) AS id FROM product_merges
		)
	`).Scan(&nextID); err != nil {
		return 0, err
	}
	now := db.NowUTC()
	res, err := exec.ExecContext(ctx, `
		INSERT INTO products (
			id, name, category_id, default_location_id,
			default_due_days, default_due_days_on_open, default_due_days_on_freeze, default_due_days_on_thaw,
			use_average_for_due_date, disable_due_date, use_item_names, use_item_measurements, label_print_mode, minimum_value, manually_added_to_shopping_list,
			volume_value, volume_unit, weight_value, weight_unit, length_value, length_unit,
			count_value, count_unit,
			created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, nextID, req.Name, req.CategoryID, req.DefaultLocationID,
		req.DefaultDueDays, req.DefaultDueDaysOnOpen, req.DefaultDueDaysOnFreeze, req.DefaultDueDaysOnThaw,
		boolToInt(req.UseAverageForDueDate), boolToInt(req.DisableDueDate), boolToInt(req.UseItemNames), boolToInt(req.UseItemMeasurements), req.LabelPrintMode, req.MinimumValue, boolToInt(req.ManuallyAddedToShoppingList),
		req.VolumeValue, req.VolumeUnit, req.WeightValue, req.WeightUnit, req.LengthValue, req.LengthUnit,
		req.CountValue, req.CountUnit,
		now, now)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

func (s *Server) resolveProductIDByToken(ctx context.Context, token string) (int64, error) {
	var id int64
	if parsed, err := strconv.ParseInt(token, 10, 64); err == nil {
		if err := s.DB.QueryRowContext(ctx, `SELECT id FROM products WHERE id = ?`, parsed).Scan(&id); err == nil {
			return id, nil
		} else if !errors.Is(err, sql.ErrNoRows) {
			return 0, err
		}
		if err := s.DB.QueryRowContext(ctx, `SELECT target_product_id FROM product_merges WHERE source_product_id = ?`, parsed).Scan(&id); err != nil {
			return 0, err
		}
		return id, nil
	}
	lower := strings.ToLower(token)
	if err := s.DB.QueryRowContext(ctx, `SELECT id FROM products WHERE legacy_uuid = ?`, lower).Scan(&id); err == nil {
		return id, nil
	} else if !errors.Is(err, sql.ErrNoRows) {
		return 0, err
	}
	if err := s.DB.QueryRowContext(ctx, `SELECT target_product_id FROM product_merges WHERE source_legacy_uuid = ?`, lower).Scan(&id); err != nil {
		return 0, err
	}
	return id, nil
}

var (
	errMergeTargetNotFound = errors.New("target product not found")
	errMergeSourceNotFound = errors.New("one or more source products not found")
)

func (s *Server) mergeProductsTx(ctx context.Context, tx *sql.Tx, targetProductID int64, sourceIDs []int64, now string) (int, error) {
	if len(sourceIDs) == 0 {
		return 0, nil
	}
	var targetCheck int64
	if err := tx.QueryRowContext(ctx, `SELECT id FROM products WHERE id = ?`, targetProductID).Scan(&targetCheck); errors.Is(err, sql.ErrNoRows) {
		return 0, errMergeTargetNotFound
	} else if err != nil {
		return 0, fmt.Errorf("check target: %w", err)
	}

	placeholders := strings.TrimRight(strings.Repeat("?,", len(sourceIDs)), ",")
	sourceArgs := make([]any, len(sourceIDs))
	for i, id := range sourceIDs {
		sourceArgs[i] = id
	}

	type sourceRecord struct {
		id         int64
		legacyUUID *string
	}
	rows, err := tx.QueryContext(ctx, `SELECT id, legacy_uuid FROM products WHERE id IN (`+placeholders+`)`, sourceArgs...)
	if err != nil {
		return 0, fmt.Errorf("load sources: %w", err)
	}
	var sources []sourceRecord
	for rows.Next() {
		var sr sourceRecord
		var lu sql.NullString
		if err := rows.Scan(&sr.id, &lu); err != nil {
			rows.Close()
			return 0, fmt.Errorf("scan source: %w", err)
		}
		if lu.Valid && strings.TrimSpace(lu.String) != "" {
			v := strings.ToLower(strings.TrimSpace(lu.String))
			sr.legacyUUID = &v
		}
		sources = append(sources, sr)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return 0, fmt.Errorf("iterate sources: %w", err)
	}
	rows.Close()

	if len(sources) != len(sourceIDs) {
		return 0, errMergeSourceNotFound
	}

	// Preserve shopping-list intent from merged sources: if any source was pinned
	// manually or carried a target quantity, carry the pin and the largest target
	// onto the destination before the sources are deleted.
	var sourceManual int
	var sourceQuantity sql.NullInt64
	if err := tx.QueryRowContext(ctx, `
		SELECT COALESCE(MAX(manually_added_to_shopping_list), 0), MAX(shopping_list_quantity)
		FROM products WHERE id IN (`+placeholders+`)
	`, sourceArgs...).Scan(&sourceManual, &sourceQuantity); err != nil {
		return 0, fmt.Errorf("load source shopping list state: %w", err)
	}
	if sourceManual != 0 || sourceQuantity.Valid {
		if _, err := tx.ExecContext(ctx, `
			UPDATE products
			SET manually_added_to_shopping_list = CASE WHEN ? != 0 THEN 1 ELSE manually_added_to_shopping_list END,
			    shopping_list_quantity = CASE WHEN ? IS NOT NULL
			        THEN MAX(COALESCE(shopping_list_quantity, 0), ?)
			        ELSE shopping_list_quantity END,
			    updated_at = ?
			WHERE id = ?
		`, sourceManual, sourceQuantity, sourceQuantity, now, targetProductID); err != nil {
			return 0, fmt.Errorf("carry shopping list state: %w", err)
		}
	}

	updateArgs := append([]any{targetProductID, now}, sourceArgs...)
	if _, err := tx.ExecContext(ctx, `UPDATE variants SET product_id = ?, updated_at = ? WHERE product_id IN (`+placeholders+`)`, updateArgs...); err != nil {
		return 0, fmt.Errorf("move variants: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `UPDATE items SET product_id = ?, updated_at = ? WHERE product_id IN (`+placeholders+`)`, updateArgs...); err != nil {
		return 0, fmt.Errorf("move items: %w", err)
	}

	repointArgs := append([]any{targetProductID}, sourceArgs...)
	if _, err := tx.ExecContext(ctx, `UPDATE product_merges SET target_product_id = ? WHERE target_product_id IN (`+placeholders+`)`, repointArgs...); err != nil {
		return 0, fmt.Errorf("repoint aliases: %w", err)
	}

	for _, sr := range sources {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO product_merges (source_product_id, source_legacy_uuid, target_product_id, merged_at)
			VALUES (?, ?, ?, ?)
		`, sr.id, sr.legacyUUID, targetProductID, now); err != nil {
			return 0, fmt.Errorf("insert alias: %w", err)
		}
	}

	if _, err := tx.ExecContext(ctx, `DELETE FROM products WHERE id IN (`+placeholders+`)`, sourceArgs...); err != nil {
		return 0, fmt.Errorf("delete sources: %w", err)
	}

	return len(sources), nil
}

func (s *Server) handleMergeProducts(w http.ResponseWriter, r *http.Request) {
	var req struct {
		TargetProductID  int64   `json:"target_product_id"`
		SourceProductIDs []int64 `json:"source_product_ids"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.TargetProductID <= 0 {
		writeError(w, http.StatusUnprocessableEntity, "target_product_id is required")
		return
	}

	seen := make(map[int64]bool, len(req.SourceProductIDs))
	sourceIDs := make([]int64, 0, len(req.SourceProductIDs))
	for _, id := range req.SourceProductIDs {
		if id <= 0 {
			writeError(w, http.StatusUnprocessableEntity, "source_product_ids must contain positive integers")
			return
		}
		if id == req.TargetProductID {
			writeError(w, http.StatusUnprocessableEntity, "target product cannot be included in source_product_ids")
			return
		}
		if !seen[id] {
			seen[id] = true
			sourceIDs = append(sourceIDs, id)
		}
	}
	if len(sourceIDs) == 0 {
		writeError(w, http.StatusUnprocessableEntity, "at least one source product is required")
		return
	}

	ctx := r.Context()
	detachedImages, err := s.imageIDsForDeleteCandidates(ctx, s.DB, "product_custom_field_values", "product_id", sourceIDs)
	if err != nil {
		writeInternalError(w, "merge products load image candidates", err)
		return
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		writeInternalError(w, "merge products begin tx", err)
		return
	}
	defer tx.Rollback()

	mergedCount, err := s.mergeProductsTx(ctx, tx, req.TargetProductID, sourceIDs, db.NowUTC())
	if errors.Is(err, errMergeTargetNotFound) {
		writeError(w, http.StatusNotFound, "target product not found")
		return
	}
	if errors.Is(err, errMergeSourceNotFound) {
		writeError(w, http.StatusNotFound, "one or more source products not found")
		return
	}
	if err != nil {
		writeInternalError(w, "merge products tx", err)
		return
	}

	if err := tx.Commit(); err != nil {
		writeInternalError(w, "merge products commit", err)
		return
	}
	s.cleanupUnreferencedImageIDs(ctx, detachedImages)

	p, err := s.getProductByID(ctx, req.TargetProductID)
	if err != nil {
		writeInternalError(w, "merge products load target", err)
		return
	}
	s.publishInventoryChanged()
	writeJSON(w, http.StatusOK, map[string]any{
		"product":      p,
		"merged_count": mergedCount,
	})
}

var broadTaxonomyPrefixes = map[string]bool{
	"meat":           true,
	"produce":        true,
	"bakery":         true,
	"baked goods":    true,
	"beverage":       true,
	"beverages":      true,
	"snack":          true,
	"snacks":         true,
	"prepared foods": true,
	"prepared meals": true,
	"groceries":      true,
	"household":      true,
	"miscellaneous":  true,
	"frozen foods":   true,
	"canned goods":   true,
	"dairy":          true,
	"condiments":     true,
}

func leadingCommaPrefix(s string) string {
	if idx := strings.Index(s, ","); idx > 0 {
		return strings.ToLower(strings.TrimSpace(s[:idx]))
	}
	return ""
}

func prefixMatches(a, b string) bool {
	if a == "" || b == "" {
		return false
	}
	return a == b || a+"s" == b || b+"s" == a || a+"es" == b || b+"es" == a
}

func (s *Server) loadCatalogNamingContext(ctx context.Context, queries []string, excludeIDs map[int64]bool) ([]llm.ProductCandidate, []string, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT id, name FROM products ORDER BY id ASC`)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()

	var all []llm.ProductCandidate
	prefixCounts := make(map[string]int)
	prefixDisplay := make(map[string]string)

	for rows.Next() {
		var p llm.ProductCandidate
		if err := rows.Scan(&p.ID, &p.Name); err != nil {
			return nil, nil, err
		}
		all = append(all, p)
		if idx := strings.Index(p.Name, ","); idx > 0 {
			rawPrefix := strings.TrimSpace(p.Name[:idx])
			lowerPrefix := strings.ToLower(rawPrefix)
			if rawPrefix != "" && !broadTaxonomyPrefixes[lowerPrefix] {
				prefixCounts[lowerPrefix]++
				if _, exists := prefixDisplay[lowerPrefix]; !exists {
					prefixDisplay[lowerPrefix] = rawPrefix
				}
			}
		}
	}
	if err := rows.Err(); err != nil {
		return nil, nil, err
	}

	// Prepare normalized query sets and extract any leading prefixes from queries.
	type parsedQuery struct {
		clean         string
		leadingPrefix string
		keywords      []string
		wordSet       map[string]bool
	}
	var pQueries []parsedQuery
	var queryLeadingPrefixes []string
	for _, q := range queries {
		lp := leadingCommaPrefix(q)
		if lp != "" && !broadTaxonomyPrefixes[lp] {
			queryLeadingPrefixes = append(queryLeadingPrefixes, lp)
		}
		clean := domain.NormalizeSearchQuery(q)
		kws := domain.SearchKeywords(clean)
		if len(kws) == 0 {
			continue
		}
		ws := make(map[string]bool, len(kws))
		for _, w := range kws {
			ws[w] = true
		}
		pQueries = append(pQueries, parsedQuery{
			clean:         clean,
			leadingPrefix: lp,
			keywords:      kws,
			wordSet:       ws,
		})
	}

	type prefixEntry struct {
		lower   string
		display string
		count   int
	}
	var pEntries []prefixEntry
	for k, cnt := range prefixCounts {
		pEntries = append(pEntries, prefixEntry{lower: k, display: prefixDisplay[k], count: cnt})
	}
	sort.Slice(pEntries, func(i, j int) bool {
		if pEntries[i].count != pEntries[j].count {
			return pEntries[i].count > pEntries[j].count
		}
		return pEntries[i].display < pEntries[j].display
	})

	// Guarantee inclusion of any existing non-department catalog prefix matching a query's leading prefix,
	// even if it falls outside the global top 30.
	prefixes := make([]string, 0, 35)
	addedPrefix := make(map[string]bool)
	for _, qlp := range queryLeadingPrefixes {
		for _, entry := range pEntries {
			if !addedPrefix[entry.lower] && prefixMatches(qlp, entry.lower) {
				addedPrefix[entry.lower] = true
				prefixes = append(prefixes, entry.display)
			}
		}
	}
	for _, entry := range pEntries {
		if len(prefixes) >= 30 {
			break
		}
		if !addedPrefix[entry.lower] {
			addedPrefix[entry.lower] = true
			prefixes = append(prefixes, entry.display)
		}
	}

	if len(pQueries) == 0 {
		return nil, prefixes, nil
	}

	type scoredCandidate struct {
		cand  llm.ProductCandidate
		score float64
	}
	var scored []scoredCandidate
	for _, prod := range all {
		if excludeIDs != nil && excludeIDs[prod.ID] {
			continue
		}
		bestScore := 0.0
		prodClean := domain.NormalizeSearchQuery(prod.Name)
		prodWords := domain.SearchKeywords(prodClean)
		prodPrefix := leadingCommaPrefix(prod.Name)
		for _, pq := range pQueries {
			leadingBonus := 0.0
			if prefixMatches(prodPrefix, pq.leadingPrefix) {
				leadingBonus = 35.0
			}
			if m := domain.MatchProductSearch(prod.Name, pq.clean, pq.keywords); m.Matched {
				s := float64(m.Tier)*10.0 + m.Similarity + leadingBonus
				if s > bestScore {
					bestScore = s
				}
			}
			// Token containment: handles brand-heavy UPC titles like "Burman's Dijon Mustard"
			// matching generic "Mustard, Dijon" where all product words appear in the title.
			if len(prodWords) > 0 {
				hits := 0
				for _, pw := range prodWords {
					if len([]rune(pw)) < 3 {
						continue
					}
					if pq.wordSet[pw] {
						hits++
						continue
					}
					// Also match simple plural/singular suffix or substring
					for qw := range pq.wordSet {
						if len([]rune(qw)) >= 3 && (strings.HasPrefix(qw, pw) || strings.HasPrefix(pw, qw)) {
							hits++
							break
						}
					}
				}
				if hits > 0 {
					coverage := float64(hits) / float64(len(prodWords))
					tokenScore := coverage*25.0 + float64(hits)*2.0 + leadingBonus
					if tokenScore > bestScore {
						bestScore = tokenScore
					}
				}
			} else if leadingBonus > bestScore {
				bestScore = leadingBonus
			}
		}
		if bestScore > 0 {
			scored = append(scored, scoredCandidate{cand: prod, score: bestScore})
		}
	}

	sort.Slice(scored, func(i, j int) bool {
		if scored[i].score != scored[j].score {
			return scored[i].score > scored[j].score
		}
		return scored[i].cand.Name < scored[j].cand.Name
	})
	maxCandidates := 20
	if len(scored) < maxCandidates {
		maxCandidates = len(scored)
	}
	candidates := make([]llm.ProductCandidate, 0, maxCandidates)
	for i := 0; i < maxCandidates; i++ {
		candidates = append(candidates, scored[i].cand)
	}
	return candidates, prefixes, nil
}

func (s *Server) handleReclassifySuggest(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ProductIDs []int64 `json:"product_ids"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	cfg := s.llmConfig(r.Context())
	if !cfg.Enabled() {
		writeError(w, http.StatusBadRequest, "llm classification is not configured")
		return
	}
	seen := make(map[int64]bool, len(req.ProductIDs))
	ids := make([]int64, 0, len(req.ProductIDs))
	for _, id := range req.ProductIDs {
		if id <= 0 {
			writeError(w, http.StatusUnprocessableEntity, "product_ids must contain positive integers")
			return
		}
		if !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		writeError(w, http.StatusUnprocessableEntity, "at least one product_id is required")
		return
	}
	if len(ids) > 100 {
		writeError(w, http.StatusUnprocessableEntity, "at most 100 products may be reclassified per request")
		return
	}
	if s.DemoMode && len(ids) > llm.MaxReclassifyBatchSize {
		writeError(w, http.StatusUnprocessableEntity, fmt.Sprintf("at most %d products may be reclassified per request in demo mode", llm.MaxReclassifyBatchSize))
		return
	}
	// Charge one token per upstream provider batch, not per HTTP request, so a
	// single call cannot fan out into unbounded paid work in demo mode.
	if s.DemoMode && s.DemoLLMLimiter != nil {
		batches := (len(ids) + llm.MaxReclassifyBatchSize - 1) / llm.MaxReclassifyBatchSize
		if !s.DemoLLMLimiter.AllowN("ip:"+clientIP(r, s.TrustProxy), batches) {
			writeError(w, http.StatusTooManyRequests, "LLM rate limit exceeded (5 per minute in demo mode)")
			return
		}
	}

	ctx := r.Context()
	placeholders := strings.TrimRight(strings.Repeat("?,", len(ids)), ",")
	args := make([]any, len(ids))
	for i, id := range ids {
		args[i] = id
	}

	rows, err := s.DB.QueryContext(ctx, `SELECT id, name, category_id FROM products WHERE id IN (`+placeholders+`)`, args...)
	if err != nil {
		writeInternalError(w, "reclassify suggest load products", err)
		return
	}
	nameByID := make(map[int64]string, len(ids))
	catIDByProd := make(map[int64]int64, len(ids))
	for rows.Next() {
		var id int64
		var name string
		var catID int64
		if err := rows.Scan(&id, &name, &catID); err != nil {
			rows.Close()
			writeInternalError(w, "reclassify suggest scan product", err)
			return
		}
		nameByID[id] = name
		catIDByProd[id] = catID
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		writeInternalError(w, "reclassify suggest iterate products", err)
		return
	}
	rows.Close()

	if len(nameByID) != len(ids) {
		writeError(w, http.StatusNotFound, "one or more products not found")
		return
	}

	_, catMap, err := s.listAllCategories(ctx)
	if err != nil {
		writeInternalError(w, "reclassify suggest load categories", err)
		return
	}

	vRows, err := s.DB.QueryContext(ctx, `SELECT product_id, name FROM variants WHERE product_id IN (`+placeholders+`) ORDER BY id ASC`, args...)
	if err != nil {
		writeInternalError(w, "reclassify suggest load variants", err)
		return
	}
	variantsByProd := make(map[int64][]string)
	for vRows.Next() {
		var pid int64
		var vName string
		if err := vRows.Scan(&pid, &vName); err != nil {
			vRows.Close()
			writeInternalError(w, "reclassify suggest scan variant", err)
			return
		}
		vName = strings.TrimSpace(vName)
		if vName != "" &&
			!strings.EqualFold(vName, "default") &&
			!strings.EqualFold(vName, "default variant") &&
			!strings.EqualFold(vName, strings.TrimSpace(nameByID[pid])) {
			variantsByProd[pid] = append(variantsByProd[pid], vName)
		}
	}
	if err := vRows.Err(); err != nil {
		vRows.Close()
		writeInternalError(w, "reclassify suggest iterate variants", err)
		return
	}
	vRows.Close()

	inputs := make([]llm.ReclassifyInput, 0, len(ids))
	queries := make([]string, 0, len(ids)*2)
	for _, id := range ids {
		name := nameByID[id]
		vNames := variantsByProd[id]
		catName := ""
		if c, ok := catMap[catIDByProd[id]]; ok {
			catName = c.HierarchyName
		}
		inputs = append(inputs, llm.ReclassifyInput{
			ProductID:    id,
			CurrentName:  name,
			CategoryName: catName,
			VariantNames: vNames,
		})
		queries = append(queries, name)
		queries = append(queries, vNames...)
	}

	candidates, prefixes, err := s.loadCatalogNamingContext(ctx, queries, seen)
	if err != nil {
		writeInternalError(w, "reclassify suggest catalog context", err)
		return
	}

	lang := s.resolveDefaultLanguage(ctx).Language
	suggestions, err := s.LLM.ReclassifyNamesWithLanguage(ctx, cfg, inputs, candidates, prefixes, lang)
	if err != nil {
		log.Printf("reclassify suggest warning (provider=%s model=%s): %v", cfg.Provider, cfg.Model, err)
		writeError(w, http.StatusBadGateway, "classification unavailable")
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"suggestions": suggestions,
	})
}

func (s *Server) handleReclassifyApply(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Items []struct {
			ProductID int64  `json:"product_id"`
			NewName   string `json:"new_name"`
		} `json:"items"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if len(req.Items) == 0 {
		writeError(w, http.StatusUnprocessableEntity, "at least one item is required")
		return
	}

	type applyItem struct {
		productID int64
		newName   string
		normName  string
	}
	seenIDs := make(map[int64]bool, len(req.Items))
	items := make([]applyItem, 0, len(req.Items))
	for _, it := range req.Items {
		if it.ProductID <= 0 {
			writeError(w, http.StatusUnprocessableEntity, "product_id must be a positive integer")
			return
		}
		if seenIDs[it.ProductID] {
			writeError(w, http.StatusUnprocessableEntity, "duplicate product_id in items")
			return
		}
		trimmed := strings.TrimSpace(it.NewName)
		if trimmed == "" {
			writeError(w, http.StatusUnprocessableEntity, "new_name is required for every item")
			return
		}
		seenIDs[it.ProductID] = true
		items = append(items, applyItem{
			productID: it.ProductID,
			newName:   trimmed,
			normName:  strings.ToLower(trimmed),
		})
	}

	ctx := r.Context()
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		writeInternalError(w, "reclassify apply begin tx", err)
		return
	}
	defer tx.Rollback()

	// Load stats for all submitted products to validate existence and pick deterministic survivors.
	type prodStats struct {
		id           int64
		currentName  string
		inStockCount int
		variantCount int
	}
	statsByID := make(map[int64]prodStats, len(items))
	for _, it := range items {
		var st prodStats
		err := tx.QueryRowContext(ctx, `
			SELECT p.id, p.name,
				(SELECT COUNT(*) FROM items i WHERE i.product_id = p.id AND i.consumed_on_date IS NULL),
				(SELECT COUNT(*) FROM variants v WHERE v.product_id = p.id)
			FROM products p
			WHERE p.id = ?
		`, it.productID).Scan(&st.id, &st.currentName, &st.inStockCount, &st.variantCount)
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "one or more products not found")
			return
		}
		if err != nil {
			writeInternalError(w, "reclassify apply load product stats", err)
			return
		}
		statsByID[it.productID] = st
	}

	// Group submitted items by normalized target name (preserving stable group order).
	var groupOrder []string
	groups := make(map[string][]applyItem)
	for _, it := range items {
		if _, exists := groups[it.normName]; !exists {
			groupOrder = append(groupOrder, it.normName)
		}
		groups[it.normName] = append(groups[it.normName], it)
	}

	now := db.NowUTC()
	renamedCount := 0
	mergedCount := 0

	for _, normKey := range groupOrder {
		group := groups[normKey]

		// Check if an unselected existing product already has this normalized name.
		var unselectedID int64
		foundUnselected := false
		rows, err := tx.QueryContext(ctx, `SELECT id FROM products WHERE LOWER(TRIM(name)) = ? ORDER BY id ASC`, normKey)
		if err != nil {
			writeInternalError(w, "reclassify apply lookup existing", err)
			return
		}
		for rows.Next() {
			var existingID int64
			if err := rows.Scan(&existingID); err != nil {
				rows.Close()
				writeInternalError(w, "reclassify apply scan existing", err)
				return
			}
			if !seenIDs[existingID] {
				unselectedID = existingID
				foundUnselected = true
				break
			}
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			writeInternalError(w, "reclassify apply iterate existing", err)
			return
		}
		rows.Close()

		if foundUnselected {
			sourceIDs := make([]int64, 0, len(group))
			for _, it := range group {
				sourceIDs = append(sourceIDs, it.productID)
			}
			n, err := s.mergeProductsTx(ctx, tx, unselectedID, sourceIDs, now)
			if err != nil {
				writeInternalError(w, "reclassify apply merge into existing", err)
				return
			}
			mergedCount += n
			continue
		}

		// Pick deterministic survivor among the submitted group:
		// highest inStockCount, then highest variantCount, then lowest id.
		sort.Slice(group, func(i, j int) bool {
			si := statsByID[group[i].productID]
			sj := statsByID[group[j].productID]
			if si.inStockCount != sj.inStockCount {
				return si.inStockCount > sj.inStockCount
			}
			if si.variantCount != sj.variantCount {
				return si.variantCount > sj.variantCount
			}
			return si.id < sj.id
		})

		survivor := group[0]
		survivorStats := statsByID[survivor.productID]
		if survivorStats.currentName != survivor.newName {
			if _, err := tx.ExecContext(ctx, `UPDATE products SET name = ?, updated_at = ? WHERE id = ?`, survivor.newName, now, survivor.productID); err != nil {
				writeInternalError(w, "reclassify apply rename survivor", err)
				return
			}
			renamedCount++
		}

		if len(group) > 1 {
			sourceIDs := make([]int64, 0, len(group)-1)
			for _, it := range group[1:] {
				sourceIDs = append(sourceIDs, it.productID)
			}
			n, err := s.mergeProductsTx(ctx, tx, survivor.productID, sourceIDs, now)
			if err != nil {
				writeInternalError(w, "reclassify apply merge group", err)
				return
			}
			mergedCount += n
		}
	}

	if err := tx.Commit(); err != nil {
		writeInternalError(w, "reclassify apply commit", err)
		return
	}
	s.publishInventoryChanged()

	writeJSON(w, http.StatusOK, map[string]any{
		"renamed": renamedCount,
		"merged":  mergedCount,
	})
}

func (s *Server) handleUpdateProduct(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	var req ProductInput
	if !decodeJSON(w, r, &req) {
		return
	}
	p, err := s.UpdateProduct(r.Context(), id, req)
	if err != nil {
		if writeApiError(w, err) {
			return
		}
		writeInternalError(w, "update product", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"product": p})
}

func (s *Server) handleDeleteProduct(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	if err := s.DeleteProduct(r.Context(), id); err != nil {
		if writeApiError(w, err) {
			return
		}
		writeInternalError(w, "delete product", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleToggleShoppingList(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	now := db.NowUTC()
	res, err := s.DB.ExecContext(r.Context(), `
		UPDATE products
		SET manually_added_to_shopping_list = CASE WHEN manually_added_to_shopping_list = 0 THEN 1 ELSE 0 END,
		    shopping_list_quantity = CASE WHEN manually_added_to_shopping_list = 0 THEN shopping_list_quantity ELSE NULL END,
		    updated_at = ?
		WHERE id = ?
	`, now, id)
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "product not found")
		return
	}
	p, _ := s.getProductByID(r.Context(), id)
	s.publishShoppingChanged("shopping_updated")
	writeJSON(w, http.StatusOK, map[string]any{"product": p})
}

func (s *Server) handlePrintProductLabel(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	p, err := s.getProductByID(r.Context(), id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "product not found")
		return
	}
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	payload := printer.LabelPayload{
		EntityType:   printer.EntityProduct,
		ProductID:    p.ID,
		ProductName:  p.Name,
		CategoryName: p.CategoryName,
		LocationName: p.DefaultLocationName,
		Barcode:      fmt.Sprintf("%s/go/p/%d", s.baseURL(r.Context(), r), p.ID),
	}
	warnings := s.printToActivePrinters(r.Context(), printer.EntityProduct, payload)
	pdfURLs := s.browserPDFURLs(r.Context(), printer.EntityProduct, p.ID)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "print_warnings": warnings, "pdf_urls": pdfURLs})
}

func (s *Server) handleCreateVariant(w http.ResponseWriter, r *http.Request) {
	productID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid product id")
		return
	}
	var req VariantInput
	if !decodeJSON(w, r, &req) {
		return
	}
	v, err := s.CreateVariant(r.Context(), productID, req)
	if err != nil {
		if writeApiError(w, err) {
			return
		}
		writeInternalError(w, "create variant", err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"variant": v,
	})
}

func (s *Server) handleUpdateVariant(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid variant id")
		return
	}
	var req VariantInput
	if !decodeJSON(w, r, &req) {
		return
	}
	if err := s.UpdateVariant(r.Context(), id, req); err != nil {
		if writeApiError(w, err) {
			return
		}
		writeInternalError(w, "update variant", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleDeleteVariant(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid variant id")
		return
	}
	if err := s.DeleteVariant(r.Context(), id); err != nil {
		if writeApiError(w, err) {
			return
		}
		writeInternalError(w, "delete variant", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleCreateBarcode(w http.ResponseWriter, r *http.Request) {
	variantID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid variant id")
		return
	}
	var req BarcodeInput
	if !decodeJSON(w, r, &req) {
		return
	}
	b, err := s.CreateBarcode(r.Context(), variantID, req)
	if err != nil {
		if writeApiError(w, err) {
			return
		}
		writeInternalError(w, "create barcode", err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"barcode": b,
	})
}

func (s *Server) handleDeleteBarcode(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid barcode id")
		return
	}
	if err := s.DeleteBarcode(r.Context(), id); err != nil {
		if writeApiError(w, err) {
			return
		}
		writeInternalError(w, "delete barcode", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// --- Null helpers ---

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

func nullIntPtr(n sql.NullInt64) *int {
	if !n.Valid {
		return nil
	}
	v := int(n.Int64)
	return &v
}

func nullInt64Ptr(n sql.NullInt64) *int64 {
	if !n.Valid {
		return nil
	}
	v := n.Int64
	return &v
}

func nullFloatPtr(n sql.NullFloat64) *float64 {
	if !n.Valid {
		return nil
	}
	v := n.Float64
	return &v
}

func nullStrPtr(n sql.NullString) *string {
	if !n.Valid {
		return nil
	}
	v := n.String
	return &v
}
