package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"itemized/internal/auth"
	"itemized/internal/db"
	"itemized/internal/domain"
	"itemized/internal/printer"
)

// --- Store Layouts ---

type StoreLayoutCategoryRule struct {
	CategoryID int64 `json:"category_id"`
	SortOrder  int   `json:"sort_order"`
	Excluded   bool  `json:"excluded"`
}

type StoreLayout struct {
	ID         int64                     `json:"id"`
	Name       string                    `json:"name"`
	Categories []StoreLayoutCategoryRule `json:"categories"`
	CreatedAt  string                    `json:"created_at"`
	UpdatedAt  string                    `json:"updated_at"`
}

func (s *Server) loadStoreLayoutRules(ctx context.Context, layoutID int64) ([]StoreLayoutCategoryRule, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT category_id, sort_order, excluded
		FROM store_layout_categories
		WHERE store_layout_id = ?
		ORDER BY sort_order ASC, category_id ASC
	`, layoutID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var rules []StoreLayoutCategoryRule
	for rows.Next() {
		var r StoreLayoutCategoryRule
		var excl int
		if err := rows.Scan(&r.CategoryID, &r.SortOrder, &excl); err != nil {
			return nil, err
		}
		r.Excluded = excl != 0
		rules = append(rules, r)
	}
	if rules == nil {
		rules = []StoreLayoutCategoryRule{}
	}
	return rules, rows.Err()
}

func (s *Server) getStoreLayoutByID(ctx context.Context, id int64) (*StoreLayout, error) {
	var sl StoreLayout
	err := s.DB.QueryRowContext(ctx, `SELECT id, name, created_at, updated_at FROM store_layouts WHERE id = ?`, id).
		Scan(&sl.ID, &sl.Name, &sl.CreatedAt, &sl.UpdatedAt)
	if err != nil {
		return nil, err
	}
	rules, err := s.loadStoreLayoutRules(ctx, id)
	if err != nil {
		return nil, err
	}
	sl.Categories = rules
	return &sl, nil
}

func (s *Server) handleListStoreLayouts(w http.ResponseWriter, r *http.Request) {
	rows, err := s.DB.QueryContext(r.Context(), `SELECT id, name, created_at, updated_at FROM store_layouts ORDER BY name COLLATE NOCASE ASC`)
	if err != nil {
		writeInternalError(w, "list store layouts", err)
		return
	}
	defer rows.Close()

	var layouts []StoreLayout
	for rows.Next() {
		var sl StoreLayout
		if err := rows.Scan(&sl.ID, &sl.Name, &sl.CreatedAt, &sl.UpdatedAt); err != nil {
			writeInternalError(w, "scan store layout", err)
			return
		}
		layouts = append(layouts, sl)
	}
	if err := rows.Err(); err != nil {
		writeInternalError(w, "iterate store layouts", err)
		return
	}

	for i := range layouts {
		rules, err := s.loadStoreLayoutRules(r.Context(), layouts[i].ID)
		if err != nil {
			writeInternalError(w, "load store layout rules", err)
			return
		}
		layouts[i].Categories = rules
	}
	if layouts == nil {
		layouts = []StoreLayout{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"store_layouts": layouts})
}

func (s *Server) handleGetStoreLayout(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid store layout id")
		return
	}
	sl, err := s.getStoreLayoutByID(r.Context(), id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "store layout not found")
		return
	}
	if err != nil {
		writeInternalError(w, "get store layout", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"store_layout": sl})
}

func (s *Server) handleCreateStoreLayout(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name       string                    `json:"name"`
		Categories []StoreLayoutCategoryRule `json:"categories"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		writeError(w, http.StatusUnprocessableEntity, "name is required")
		return
	}

	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		writeInternalError(w, "create store layout tx", err)
		return
	}
	defer tx.Rollback()

	now := db.NowUTC()
	res, err := tx.ExecContext(r.Context(), `INSERT INTO store_layouts (name, created_at, updated_at) VALUES (?, ?, ?)`, name, now, now)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			writeError(w, http.StatusConflict, "a store layout with that name already exists")
			return
		}
		writeError(w, http.StatusUnprocessableEntity, "unable to create store layout")
		return
	}
	id, _ := res.LastInsertId()

	if err := replaceStoreLayoutCategories(r.Context(), tx, id, req.Categories); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	if err := tx.Commit(); err != nil {
		writeInternalError(w, "create store layout commit", err)
		return
	}
	s.ShoppingBroker.Publish("store_layouts_updated")
	sl, _ := s.getStoreLayoutByID(r.Context(), id)
	writeJSON(w, http.StatusCreated, map[string]any{"store_layout": sl})
}

func (s *Server) handleUpdateStoreLayout(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid store layout id")
		return
	}
	existing, err := s.getStoreLayoutByID(r.Context(), id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "store layout not found")
		return
	}
	if err != nil {
		writeInternalError(w, "update store layout load", err)
		return
	}

	var req struct {
		Name       *string                    `json:"name"`
		Categories *[]StoreLayoutCategoryRule `json:"categories"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	name := existing.Name
	if req.Name != nil {
		name = strings.TrimSpace(*req.Name)
		if name == "" {
			writeError(w, http.StatusUnprocessableEntity, "name cannot be empty")
			return
		}
	}

	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		writeInternalError(w, "update store layout tx", err)
		return
	}
	defer tx.Rollback()

	now := db.NowUTC()
	if _, err := tx.ExecContext(r.Context(), `UPDATE store_layouts SET name = ?, updated_at = ? WHERE id = ?`, name, now, id); err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			writeError(w, http.StatusConflict, "a store layout with that name already exists")
			return
		}
		writeError(w, http.StatusUnprocessableEntity, "unable to update store layout")
		return
	}
	if req.Categories != nil {
		if err := replaceStoreLayoutCategories(r.Context(), tx, id, *req.Categories); err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
	}
	if err := tx.Commit(); err != nil {
		writeInternalError(w, "update store layout commit", err)
		return
	}

	s.ShoppingBroker.Publish("store_layouts_updated")
	sl, _ := s.getStoreLayoutByID(r.Context(), id)
	writeJSON(w, http.StatusOK, map[string]any{"store_layout": sl})
}

func (s *Server) handleDeleteStoreLayout(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid store layout id")
		return
	}

	res, err := s.DB.ExecContext(r.Context(), `DELETE FROM store_layouts WHERE id = ?`, id)
	if err != nil {
		writeInternalError(w, "delete store layout", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "store layout not found")
		return
	}
	s.ShoppingBroker.Publish("store_layouts_updated")
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func replaceStoreLayoutCategories(ctx context.Context, tx *sql.Tx, layoutID int64, rules []StoreLayoutCategoryRule) error {
	if _, err := tx.ExecContext(ctx, `DELETE FROM store_layout_categories WHERE store_layout_id = ?`, layoutID); err != nil {
		return errors.New("unable to clear store layout categories")
	}
	seen := make(map[int64]bool, len(rules))
	for i, rule := range rules {
		if rule.CategoryID <= 0 || seen[rule.CategoryID] {
			continue
		}
		seen[rule.CategoryID] = true
		sortOrder := rule.SortOrder
		if sortOrder == 0 && i > 0 {
			sortOrder = i
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO store_layout_categories (store_layout_id, category_id, sort_order, excluded)
			VALUES (?, ?, ?, ?)
		`, layoutID, rule.CategoryID, sortOrder, boolToInt(rule.Excluded)); err != nil {
			return errors.New("invalid category_id in store layout")
		}
	}
	return nil
}

// --- Unified Household Shopping State ---

type ShoppingListItemView struct {
	ProductID                   int64              `json:"product_id"`
	Name                        string             `json:"name"`
	CategoryID                  int64              `json:"category_id"`
	CategoryName                string             `json:"category_name"`
	DefaultLocationID           int64              `json:"default_location_id"`
	DefaultLocationName         string             `json:"default_location_name"`
	DefaultLocationIsFreezer    bool               `json:"default_location_is_freezer"`
	InStockCount                int                `json:"in_stock_count"`
	MinimumValue                *int               `json:"minimum_value"`
	ManuallyAddedToShoppingList bool               `json:"manually_added_to_shopping_list"`
	Reason                      *string            `json:"reason"`
	NeededQuantity              int                `json:"needed_quantity"`
	MinNeededQuantity           int                `json:"min_needed_quantity"`
	InCartQuantity              int                `json:"in_cart_quantity"`
	Captured                    bool               `json:"captured"`
	DefaultDueDays              *int               `json:"default_due_days"`
	CalculatedDueDays           *int               `json:"calculated_due_days"`
	DefaultDueDaysOnFreeze      *int               `json:"default_due_days_on_freeze"`
	DisableDueDate              bool               `json:"disable_due_date"`
	LabelPrintMode              string                    `json:"label_print_mode"`
	PriceHint                   *ShoppingPriceHint        `json:"price_hint"`
	DepletionForecast           *domain.DepletionForecast `json:"depletion_forecast"`
}

type ShoppingCategoryGroup struct {
	CategoryID   int64                  `json:"category_id"`
	CategoryName string                 `json:"category_name"`
	Unordered    bool                   `json:"unordered"`
	Items        []ShoppingListItemView `json:"items"`
}

type ShoppingDismissedItem struct {
	ProductID    int64  `json:"product_id"`
	Name         string `json:"name"`
	CategoryID   int64  `json:"category_id"`
	CategoryName string `json:"category_name"`
}

type ShoppingCartItem struct {
	ID                       int64              `json:"id"`
	ProductID                int64              `json:"product_id"`
	ProductName              string             `json:"product_name"`
	CategoryName             string             `json:"category_name"`
	VariantID                *int64             `json:"variant_id"`
	VariantName              string             `json:"variant_name,omitempty"`
	DefaultLocationID        int64              `json:"default_location_id"`
	DefaultLocationName      string             `json:"default_location_name"`
	DefaultLocationIsFreezer bool               `json:"default_location_is_freezer"`
	DefaultDueDays           *int               `json:"default_due_days"`
	CalculatedDueDays        *int               `json:"calculated_due_days"`
	DefaultDueDaysOnFreeze   *int               `json:"default_due_days_on_freeze"`
	DisableDueDate           bool               `json:"disable_due_date"`
	StoreID                  *int64             `json:"store_id"`
	StoreName                string             `json:"store_name,omitempty"`
	ItemPriceCents           *int64             `json:"item_price_cents"`
	VolumeValue              *float64           `json:"volume_value"`
	VolumeUnit               *string            `json:"volume_unit"`
	WeightValue              *float64           `json:"weight_value"`
	WeightUnit               *string            `json:"weight_unit"`
	LengthValue              *float64           `json:"length_value"`
	LengthUnit               *string            `json:"length_unit"`
	CountValue               *float64           `json:"count_value"`
	CountUnit                *string            `json:"count_unit"`
	UseItemMeasurements      bool               `json:"use_item_measurements"`
	ProductVolumeValue       *float64           `json:"product_volume_value"`
	ProductVolumeUnit        *string            `json:"product_volume_unit"`
	ProductWeightValue       *float64           `json:"product_weight_value"`
	ProductWeightUnit        *string            `json:"product_weight_unit"`
	ProductLengthValue       *float64           `json:"product_length_value"`
	ProductLengthUnit        *string            `json:"product_length_unit"`
	ProductCountValue        *float64           `json:"product_count_value"`
	ProductCountUnit         *string            `json:"product_count_unit"`
	Quantity                 int                `json:"quantity"`
	PurchasedOnDate          *string            `json:"purchased_on_date"`
	DueOnDate                *string            `json:"due_on_date"`
	EffectiveDueOnDate       *string            `json:"effective_due_on_date"`
	GoingToFreezer           bool               `json:"going_to_freezer"`
	Notes                    *string            `json:"notes"`
	LabelPrintMode           string             `json:"label_print_mode"`
	DetailsConfirmed         bool               `json:"details_confirmed"`
	AddedByUserID            *int64             `json:"added_by_user_id"`
	CreatedAt                string             `json:"created_at"`
	UpdatedAt                string             `json:"updated_at"`
	PriceHint                *ShoppingPriceHint `json:"price_hint"`
}

type ShoppingPutAwayItem struct {
	ItemID                   int64    `json:"item_id"`
	ProductID                int64    `json:"product_id"`
	ProductName              string   `json:"product_name"`
	VariantID                *int64   `json:"variant_id"`
	VariantName              string   `json:"variant_name,omitempty"`
	LocationID               *int64   `json:"location_id"`
	LocationName             string   `json:"location_name,omitempty"`
	DefaultLocationID        int64    `json:"default_location_id"`
	DefaultLocationName      string   `json:"default_location_name"`
	DefaultLocationIsFreezer bool     `json:"default_location_is_freezer"`
	DueOnDate                *string  `json:"due_on_date"`
	GoingToFreezer           bool     `json:"going_to_freezer"`
	Notes                    *string  `json:"notes"`
	VolumeValue              *float64 `json:"volume_value"`
	VolumeUnit               *string  `json:"volume_unit"`
	WeightValue              *float64 `json:"weight_value"`
	WeightUnit               *string  `json:"weight_unit"`
	LengthValue              *float64 `json:"length_value"`
	LengthUnit               *string  `json:"length_unit"`
	CountValue               *float64 `json:"count_value"`
	CountUnit                *string  `json:"count_unit"`
}

type ShoppingCounts struct {
	ToBuy        int `json:"to_buy"`
	InCart       int `json:"in_cart"`
	NeedsDetails int `json:"needs_details"`
	PutAway      int `json:"put_away"`
}

type ShoppingState struct {
	StoreLayout    *StoreLayout            `json:"store_layout"`
	Groups         []ShoppingCategoryGroup `json:"groups"`
	DismissedItems []ShoppingDismissedItem `json:"dismissed_items"`
	CartItems      []ShoppingCartItem      `json:"cart_items"`
	PutAwayItems   []ShoppingPutAwayItem   `json:"put_away_items"`
	Counts         ShoppingCounts          `json:"counts"`
}

func parseOptionalStoreLayoutID(r *http.Request) *int64 {
	raw := strings.TrimSpace(r.URL.Query().Get("store_layout_id"))
	if raw == "" {
		return nil
	}
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || id <= 0 {
		return nil
	}
	return &id
}

func (s *Server) handleGetShopping(w http.ResponseWriter, r *http.Request) {
	state, err := s.loadShoppingState(r.Context(), parseOptionalStoreLayoutID(r))
	if err != nil {
		writeInternalError(w, "load shopping state", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"shopping": state})
}

func (s *Server) loadShoppingState(ctx context.Context, storeLayoutID *int64) (*ShoppingState, error) {
	cats, catMap, err := s.listAllCategories(ctx)
	if err != nil {
		return nil, err
	}
	_, locMap, err := s.listAllLocations(ctx)
	if err != nil {
		return nil, err
	}

	var activeLayout *StoreLayout
	var resolvedCats map[int64]domain.ResolvedLayoutCategory
	if storeLayoutID != nil && *storeLayoutID > 0 {
		sl, err := s.getStoreLayoutByID(ctx, *storeLayoutID)
		if err == nil {
			activeLayout = sl
			nodes := make([]domain.LayoutCategoryNode, 0, len(cats))
			for _, c := range cats {
				nodes = append(nodes, domain.LayoutCategoryNode{
					ID:            c.ID,
					ParentID:      c.ParentID,
					Name:          c.Name,
					HierarchyName: c.HierarchyName,
				})
			}
			domainRules := make([]domain.StoreLayoutRule, 0, len(sl.Categories))
			for _, r := range sl.Categories {
				domainRules = append(domainRules, domain.StoreLayoutRule{
					CategoryID: r.CategoryID,
					SortOrder:  r.SortOrder,
					Excluded:   r.Excluded,
				})
			}
			resolvedCats = domain.ResolveStoreLayoutCategories(nodes, domainRules)
		} else if !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
	}

	// Load dismissed product IDs.
	dismissedSet := make(map[int64]bool)
	dRows, err := s.DB.QueryContext(ctx, `SELECT product_id FROM shopping_dismissals`)
	if err != nil {
		return nil, err
	}
	for dRows.Next() {
		var pid int64
		if err := dRows.Scan(&pid); err == nil {
			dismissedSet[pid] = true
		}
	}
	if err := dRows.Err(); err != nil {
		dRows.Close()
		return nil, err
	}
	dRows.Close()

	// Load cart items ordered unreviewed-first, then oldest-first.
	cartItems, err := s.loadShoppingCartItems(ctx, catMap, locMap)
	if err != nil {
		return nil, err
	}
	inCartByProduct := make(map[int64]int)
	needsDetailsCount := 0
	for _, ci := range cartItems {
		inCartByProduct[ci.ProductID] += ci.Quantity
		if !ci.DetailsConfirmed {
			needsDetailsCount++
		}
	}

	// Load all products on shopping list.
	pRows, err := s.DB.QueryContext(ctx, `
		SELECT p.id, p.name, p.category_id, p.default_location_id,
		       p.default_due_days, p.default_due_days_on_freeze, p.use_average_for_due_date, p.disable_due_date,
		       p.label_print_mode, p.minimum_value, p.manually_added_to_shopping_list,
		       p.shopping_list_quantity,
		       COUNT(i.id) AS in_stock_count
		FROM products p
		LEFT JOIN items i ON i.product_id = p.id AND i.consumed_on_date IS NULL
		GROUP BY p.id
		ORDER BY p.name COLLATE NOCASE ASC
	`)
	if err != nil {
		return nil, err
	}
	defer pRows.Close()

	type scannedProductRow struct {
		pid, catID, defLocID int64
		name, printMode      string
		defDue, freezeDue    *int
		minVal               *int
		shopQty              *int
		useAvg, isManual     bool
		disableDue           bool
		inStock              int
	}
	var productRows []scannedProductRow
	for pRows.Next() {
		var r scannedProductRow
		var defDue, freezeDue, minVal, shopQty sql.NullInt64
		var useAvg, disableDue, manual int
		if err := pRows.Scan(
			&r.pid, &r.name, &r.catID, &r.defLocID,
			&defDue, &freezeDue, &useAvg, &disableDue,
			&r.printMode, &minVal, &manual, &shopQty, &r.inStock,
		); err != nil {
			pRows.Close()
			return nil, err
		}
		r.defDue = nullIntPtr(defDue)
		r.freezeDue = nullIntPtr(freezeDue)
		r.minVal = nullIntPtr(minVal)
		r.shopQty = nullIntPtr(shopQty)
		r.useAvg = useAvg != 0
		r.disableDue = disableDue != 0
		r.isManual = manual != 0
		productRows = append(productRows, r)
	}
	if err := pRows.Err(); err != nil {
		pRows.Close()
		return nil, err
	}
	pRows.Close()

	// Load partial-stock forecasts once for all opted-in products.
	partialForecasts, err := db.LoadPartialStockForecasts(ctx, s.DB, nil, todayUTC())
	if err != nil {
		return nil, err
	}

	// Compute historical price hints for every product visible on the list or in the cart.
	priceProductIDs := make(map[int64]struct{}, len(productRows)+len(cartItems))
	for _, r := range productRows {
		effShortage := domain.ShoppingListShortage(r.inStock, r.minVal)
		if pf := partialForecasts[r.pid]; pf != nil && pf.ProjectedShortage > effShortage {
			effShortage = pf.ProjectedShortage
		}
		if domain.IsOnShoppingListWithShortage(effShortage, r.isManual, r.shopQty) {
			priceProductIDs[r.pid] = struct{}{}
		}
	}
	for _, ci := range cartItems {
		priceProductIDs[ci.ProductID] = struct{}{}
	}
	priceHintStoreID := storeLayoutID
	if activeLayout == nil {
		priceHintStoreID = nil
	}
	priceHints, err := s.buildShoppingPriceHints(ctx, priceProductIDs, priceHintStoreID)
	if err != nil {
		return nil, err
	}
	for i := range cartItems {
		cartItems[i].PriceHint = priceHints[cartItems[i].ProductID]
	}

	groupMap := make(map[int64]*ShoppingCategoryGroup)
	var dismissedList []ShoppingDismissedItem
	toBuyCount := 0

	for _, r := range productRows {
		physShortage := domain.ShoppingListShortage(r.inStock, r.minVal)
		effShortage := physShortage
		var prodForecast *domain.DepletionForecast
		if pf := partialForecasts[r.pid]; pf != nil {
			prodForecast = pf.ProductForecast
			if pf.ProjectedShortage > effShortage {
				effShortage = pf.ProjectedShortage
			}
		}

		onList := domain.IsOnShoppingListWithShortage(effShortage, r.isManual, r.shopQty)
		if !onList {
			continue
		}

		var resCat domain.ResolvedLayoutCategory
		if resolvedCats != nil {
			var ok bool
			resCat, ok = resolvedCats[r.catID]
			if ok && resCat.Excluded {
				continue
			}
		}

		needed := domain.ShoppingListNeededQuantityForShortage(effShortage, r.isManual, r.shopQty)
		inCart := inCartByProduct[r.pid]
		captured := inCart >= needed
		if captured {
			continue
		}

		catName := ""
		if c, ok := catMap[r.catID]; ok {
			catName = c.HierarchyName
		}

		if dismissedSet[r.pid] {
			dismissedList = append(dismissedList, ShoppingDismissedItem{
				ProductID:    r.pid,
				Name:         r.name,
				CategoryID:   r.catID,
				CategoryName: catName,
			})
			continue
		}

		locName := ""
		locFreezer := false
		if l, ok := locMap[r.defLocID]; ok {
			locName = l.HierarchyName
			locFreezer = l.IsFreezer
		}

		minNeeded := effShortage
		toBuyCount++

		var reason *string
		switch {
		case r.isManual:
			s := "manual"
			reason = &s
		case physShortage > 0:
			s := "low_stock"
			reason = &s
		case effShortage > physShortage:
			s := "depleting"
			reason = &s
		default:
			s := "manual"
			reason = &s
		}

		var calcDue *int
		if !r.disableDue && r.useAvg {
			calcDue = s.productRollingAverageDueDays(ctx, r.pid)
		}

		itemView := ShoppingListItemView{
			ProductID:                   r.pid,
			Name:                        r.name,
			CategoryID:                  r.catID,
			CategoryName:                catName,
			DefaultLocationID:           r.defLocID,
			DefaultLocationName:         locName,
			DefaultLocationIsFreezer:    locFreezer,
			InStockCount:                r.inStock,
			MinimumValue:                r.minVal,
			ManuallyAddedToShoppingList: r.isManual,
			Reason:                      reason,
			NeededQuantity:              needed,
			MinNeededQuantity:           minNeeded,
			InCartQuantity:              inCart,
			Captured:                    captured,
			DefaultDueDays:              r.defDue,
			CalculatedDueDays:           calcDue,
			DefaultDueDaysOnFreeze:      r.freezeDue,
			DisableDueDate:              r.disableDue,
			LabelPrintMode:              r.printMode,
			PriceHint:                   priceHints[r.pid],
			DepletionForecast:           prodForecast,
		}

		grp, exists := groupMap[r.catID]
		if !exists {
			unordered := resolvedCats != nil && !resCat.HasOrder
			grp = &ShoppingCategoryGroup{
				CategoryID:   r.catID,
				CategoryName: catName,
				Unordered:    unordered,
			}
			groupMap[r.catID] = grp
		}
		grp.Items = append(grp.Items, itemView)
	}

	groups := make([]ShoppingCategoryGroup, 0, len(groupMap))
	for _, g := range groupMap {
		groups = append(groups, *g)
	}
	if resolvedCats != nil {
		sort.Slice(groups, func(i, j int) bool {
			a := resolvedCats[groups[i].CategoryID]
			b := resolvedCats[groups[j].CategoryID]
			return domain.CompareResolvedLayoutCategories(a, b) < 0
		})
	} else {
		sort.Slice(groups, func(i, j int) bool {
			a, b := strings.ToLower(groups[i].CategoryName), strings.ToLower(groups[j].CategoryName)
			if a != b {
				return a < b
			}
			return groups[i].CategoryID < groups[j].CategoryID
		})
	}
	if dismissedList == nil {
		dismissedList = []ShoppingDismissedItem{}
	}

	putAwayItems, err := s.loadShoppingPutAwayItems(ctx, locMap)
	if err != nil {
		return nil, err
	}

	return &ShoppingState{
		StoreLayout:    activeLayout,
		Groups:         groups,
		DismissedItems: dismissedList,
		CartItems:      cartItems,
		PutAwayItems:   putAwayItems,
		Counts: ShoppingCounts{
			ToBuy:        toBuyCount,
			InCart:       len(cartItems),
			NeedsDetails: needsDetailsCount,
			PutAway:      len(putAwayItems),
		},
	}, nil
}

func (s *Server) loadShoppingCartItems(ctx context.Context, catMap map[int64]Category, locMap map[int64]Location) ([]ShoppingCartItem, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT c.id, c.product_id, p.name, p.category_id, p.default_location_id,
		       p.default_due_days, p.default_due_days_on_freeze, p.use_average_for_due_date, p.disable_due_date,
		       c.variant_id, COALESCE(v.name, ''), c.store_id, COALESCE(sl.name, ''), c.item_price_cents,
		       c.quantity, c.purchased_on_date, c.due_on_date,
		       c.going_to_freezer, c.notes, c.label_print_mode, c.details_confirmed,
		       c.added_by_user_id, c.created_at, c.updated_at,
		       c.volume_value, c.volume_unit, c.weight_value, c.weight_unit,
		       c.length_value, c.length_unit, c.count_value, c.count_unit,
		       p.use_item_measurements,
		       p.volume_value, p.volume_unit, p.weight_value, p.weight_unit,
		       p.length_value, p.length_unit, p.count_value, p.count_unit
		FROM shopping_cart_items c
		JOIN products p ON p.id = c.product_id
		LEFT JOIN variants v ON v.id = c.variant_id
		LEFT JOIN store_layouts sl ON sl.id = c.store_id
		ORDER BY c.details_confirmed ASC, c.id ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	type rawCartRow struct {
		ci     ShoppingCartItem
		useAvg bool
	}
	var rawRows []rawCartRow
	for rows.Next() {
		var ci ShoppingCartItem
		var catID int64
		var defDue, freezeDue, varID, storeID, itemPrice, addedBy sql.NullInt64
		var useAvg, disableDue, useItemMeas, gtf, confirmed int
		var purch, due, notes sql.NullString
		var cVolV, cWtV, cLenV, cCntV, pVolV, pWtV, pLenV, pCntV sql.NullFloat64
		var cVolU, cWtU, cLenU, cCntU, pVolU, pWtU, pLenU, pCntU sql.NullString
		if err := rows.Scan(
			&ci.ID, &ci.ProductID, &ci.ProductName, &catID, &ci.DefaultLocationID,
			&defDue, &freezeDue, &useAvg, &disableDue,
			&varID, &ci.VariantName, &storeID, &ci.StoreName, &itemPrice,
			&ci.Quantity, &purch, &due,
			&gtf, &notes, &ci.LabelPrintMode, &confirmed,
			&addedBy, &ci.CreatedAt, &ci.UpdatedAt,
			&cVolV, &cVolU, &cWtV, &cWtU, &cLenV, &cLenU, &cCntV, &cCntU,
			&useItemMeas,
			&pVolV, &pVolU, &pWtV, &pWtU, &pLenV, &pLenU, &pCntV, &pCntU,
		); err != nil {
			rows.Close()
			return nil, err
		}
		ci.VariantID = nullInt64Ptr(varID)
		ci.StoreID = nullInt64Ptr(storeID)
		ci.ItemPriceCents = nullInt64Ptr(itemPrice)
		cartMeas := measurementFromSQL(cVolV, cVolU, cWtV, cWtU, cLenV, cLenU, cCntV, cCntU)
		ci.VolumeValue, ci.VolumeUnit = cartMeas.VolumeValue, cartMeas.VolumeUnit
		ci.WeightValue, ci.WeightUnit = cartMeas.WeightValue, cartMeas.WeightUnit
		ci.LengthValue, ci.LengthUnit = cartMeas.LengthValue, cartMeas.LengthUnit
		ci.CountValue, ci.CountUnit = cartMeas.CountValue, cartMeas.CountUnit
		ci.UseItemMeasurements = useItemMeas != 0
		prodMeas := measurementFromSQL(pVolV, pVolU, pWtV, pWtU, pLenV, pLenU, pCntV, pCntU)
		ci.ProductVolumeValue, ci.ProductVolumeUnit = prodMeas.VolumeValue, prodMeas.VolumeUnit
		ci.ProductWeightValue, ci.ProductWeightUnit = prodMeas.WeightValue, prodMeas.WeightUnit
		ci.ProductLengthValue, ci.ProductLengthUnit = prodMeas.LengthValue, prodMeas.LengthUnit
		ci.ProductCountValue, ci.ProductCountUnit = prodMeas.CountValue, prodMeas.CountUnit
		ci.DefaultDueDays = nullIntPtr(defDue)
		ci.DefaultDueDaysOnFreeze = nullIntPtr(freezeDue)
		ci.DisableDueDate = disableDue != 0
		ci.PurchasedOnDate = nullStrPtr(purch)
		ci.DueOnDate = nullStrPtr(due)
		ci.GoingToFreezer = gtf != 0
		ci.Notes = nullStrPtr(notes)
		ci.DetailsConfirmed = confirmed != 0
		ci.AddedByUserID = nullInt64Ptr(addedBy)
		if c, ok := catMap[catID]; ok {
			ci.CategoryName = c.HierarchyName
		}
		if l, ok := locMap[ci.DefaultLocationID]; ok {
			ci.DefaultLocationName = l.HierarchyName
			ci.DefaultLocationIsFreezer = l.IsFreezer
		}
		rawRows = append(rawRows, rawCartRow{
			ci:     ci,
			useAvg: useAvg != 0,
		})
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	list := make([]ShoppingCartItem, 0, len(rawRows))
	for _, rr := range rawRows {
		ci := rr.ci
		if ci.DisableDueDate {
			ci.CalculatedDueDays = nil
			ci.EffectiveDueOnDate = nil
			list = append(list, ci)
			continue
		}
		purchDate := todayUTC()
		if ci.PurchasedOnDate != nil && *ci.PurchasedOnDate != "" {
			if parsed, err := domain.ParseDate(*ci.PurchasedOnDate); err == nil && parsed != nil {
				purchDate = *parsed
			}
		}
		var enteredDue *time.Time
		if ci.DueOnDate != nil && *ci.DueOnDate != "" {
			enteredDue, _ = domain.ParseDate(*ci.DueOnDate)
		}
		var offsets []int
		if rr.useAvg {
			offsets = s.productRecentDueOffsets(ctx, ci.ProductID)
			ci.CalculatedDueDays = s.productRollingAverageDueDays(ctx, ci.ProductID)
		}
		effDue, _ := domain.CalculateStagedDueDates(
			purchDate, enteredDue, ci.DefaultDueDays, rr.useAvg, offsets,
			ci.GoingToFreezer, ci.DefaultDueDaysOnFreeze,
		)
		ci.EffectiveDueOnDate = domain.FormatDate(effDue)
		list = append(list, ci)
	}
	return list, nil
}

func (s *Server) loadShoppingPutAwayItems(ctx context.Context, locMap map[int64]Location) ([]ShoppingPutAwayItem, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT pa.item_id, i.product_id, p.name, i.variant_id, COALESCE(v.name, ''),
		       i.location_id, p.default_location_id, i.due_on_date, pa.going_to_freezer, i.notes,
		       i.volume_value, i.volume_unit, i.weight_value, i.weight_unit,
		       i.length_value, i.length_unit, i.count_value, i.count_unit
		FROM shopping_put_away_items pa
		JOIN items i ON i.id = pa.item_id
		JOIN products p ON p.id = i.product_id
		LEFT JOIN variants v ON v.id = i.variant_id
		WHERE i.consumed_on_date IS NULL
		ORDER BY pa.item_id ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []ShoppingPutAwayItem
	for rows.Next() {
		var ti ShoppingPutAwayItem
		var varID, locID sql.NullInt64
		var due, notes sql.NullString
		var gtf int
		var volV, wtV, lenV, cntV sql.NullFloat64
		var volU, wtU, lenU, cntU sql.NullString
		if err := rows.Scan(
			&ti.ItemID, &ti.ProductID, &ti.ProductName, &varID, &ti.VariantName,
			&locID, &ti.DefaultLocationID, &due, &gtf, &notes,
			&volV, &volU, &wtV, &wtU, &lenV, &lenU, &cntV, &cntU,
		); err != nil {
			return nil, err
		}
		ti.VariantID = nullInt64Ptr(varID)
		ti.LocationID = nullInt64Ptr(locID)
		ti.DueOnDate = nullStrPtr(due)
		ti.GoingToFreezer = gtf != 0
		ti.Notes = nullStrPtr(notes)
		meas := measurementFromSQL(volV, volU, wtV, wtU, lenV, lenU, cntV, cntU)
		ti.VolumeValue, ti.VolumeUnit = meas.VolumeValue, meas.VolumeUnit
		ti.WeightValue, ti.WeightUnit = meas.WeightValue, meas.WeightUnit
		ti.LengthValue, ti.LengthUnit = meas.LengthValue, meas.LengthUnit
		ti.CountValue, ti.CountUnit = meas.CountValue, meas.CountUnit
		if ti.LocationID != nil {
			if l, ok := locMap[*ti.LocationID]; ok {
				ti.LocationName = l.HierarchyName
			}
		}
		if l, ok := locMap[ti.DefaultLocationID]; ok {
			ti.DefaultLocationName = l.HierarchyName
			ti.DefaultLocationIsFreezer = l.IsFreezer
		}
		list = append(list, ti)
	}
	if list == nil {
		list = []ShoppingPutAwayItem{}
	}
	return list, rows.Err()
}

func (s *Server) handleDismissShoppingProduct(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ProductID int64 `json:"product_id"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.ProductID <= 0 {
		writeError(w, http.StatusUnprocessableEntity, "product_id is required")
		return
	}
	var userID *int64
	if u := auth.UserFromContext(r.Context()); u != nil {
		userID = &u.ID
	}
	now := db.NowUTC()
	if _, err := s.DB.ExecContext(r.Context(), `
		INSERT OR IGNORE INTO shopping_dismissals (product_id, dismissed_by_user_id, created_at)
		VALUES (?, ?, ?)
	`, req.ProductID, userID, now); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "unable to dismiss product")
		return
	}
	s.publishShoppingChanged("shopping_updated")
	state, _ := s.loadShoppingState(r.Context(), parseOptionalStoreLayoutID(r))
	writeJSON(w, http.StatusOK, map[string]any{"shopping": state})
}

func (s *Server) handleUpdateShoppingListNeededQuantity(w http.ResponseWriter, r *http.Request) {
	productID, err := parseIDParam(r, "productId")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid product id")
		return
	}

	var req struct {
		NeededQuantity *int `json:"needed_quantity"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.NeededQuantity == nil {
		writeError(w, http.StatusUnprocessableEntity, "needed_quantity is required")
		return
	}
	needed := *req.NeededQuantity
	if needed < 0 || needed > maxBatchQuantity {
		writeError(w, http.StatusUnprocessableEntity, fmt.Sprintf("needed_quantity must be between 0 and %d", maxBatchQuantity))
		return
	}

	ctx := r.Context()
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		writeInternalError(w, "update list quantity begin tx", err)
		return
	}
	defer tx.Rollback()

	var minVal sql.NullInt64
	var manual, shopQty sql.NullInt64
	var inStock int
	err = tx.QueryRowContext(ctx, `
		SELECT p.minimum_value, p.manually_added_to_shopping_list, p.shopping_list_quantity,
		       COUNT(i.id) AS in_stock_count
		FROM products p
		LEFT JOIN items i ON i.product_id = p.id AND i.consumed_on_date IS NULL
		WHERE p.id = ?
		GROUP BY p.id
	`, productID).Scan(&minVal, &manual, &shopQty, &inStock)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "product not found")
		return
	}
	if err != nil {
		writeInternalError(w, "update list quantity load product", err)
		return
	}

	floor := domain.ShoppingListMinimumNeededQuantity(inStock, nullIntPtr(minVal))
	if partialForecasts, pfErr := db.LoadPartialStockForecasts(ctx, tx, []int64{productID}, todayUTC()); pfErr == nil {
		if pf := partialForecasts[productID]; pf != nil && pf.ProjectedShortage > floor {
			floor = pf.ProjectedShortage
		}
	} else {
		writeInternalError(w, "update list quantity load partial stock", pfErr)
		return
	}
	if needed < floor {
		writeError(w, http.StatusUnprocessableEntity, "needed_quantity must be at least the low-stock replenishment quantity")
		return
	}

	now := db.NowUTC()
	removed := false
	if needed == 0 {
		if _, err := tx.ExecContext(ctx, `DELETE FROM shopping_cart_items WHERE product_id = ?`, productID); err != nil {
			writeInternalError(w, "update list quantity delete cart", err)
			return
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE products
			SET manually_added_to_shopping_list = 0, shopping_list_quantity = NULL, updated_at = ?
			WHERE id = ?
		`, now, productID); err != nil {
			writeInternalError(w, "update list quantity remove", err)
			return
		}
		removed = true
	} else {
		// A purely low-stock item lowered back to its shortage clears the override;
		// a non-low-stock item keeps its pin so it stays on the list.
		newManual := manual.Int64 != 0
		if floor == 0 {
			newManual = true
		}
		var quantity any
		if floor > 0 && needed == floor {
			quantity = nil
		} else {
			quantity = needed
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE products
			SET shopping_list_quantity = ?, manually_added_to_shopping_list = ?, updated_at = ?
			WHERE id = ?
		`, quantity, boolToInt(newManual), now, productID); err != nil {
			writeInternalError(w, "update list quantity", err)
			return
		}
	}

	if err := tx.Commit(); err != nil {
		writeInternalError(w, "update list quantity commit", err)
		return
	}

	s.publishShoppingChanged("shopping_updated")
	state, _ := s.loadShoppingState(ctx, parseOptionalStoreLayoutID(r))
	writeJSON(w, http.StatusOK, map[string]any{
		"shopping": state,
		"removed":  removed,
	})
}

func (s *Server) handleUndismissShoppingProduct(w http.ResponseWriter, r *http.Request) {
	productID, err := parseIDParam(r, "productId")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid product id")
		return
	}
	if _, err := s.DB.ExecContext(r.Context(), `
		DELETE FROM shopping_dismissals WHERE product_id = ?
	`, productID); err != nil {
		writeInternalError(w, "undismiss product", err)
		return
	}
	s.publishShoppingChanged("shopping_updated")
	state, _ := s.loadShoppingState(r.Context(), parseOptionalStoreLayoutID(r))
	writeJSON(w, http.StatusOK, map[string]any{"shopping": state})
}

type variantBarcodeInput struct {
	VariantID              *int64
	VariantName            string
	VariantVolumeValue     *float64
	VariantVolumeUnit      *string
	VariantWeightValue     *float64
	VariantWeightUnit      *string
	VariantLengthValue     *float64
	VariantLengthUnit      *string
	VariantCountValue      *float64
	VariantCountUnit       *string
	Barcode                string
	BarcodeQuantity        int
	SecondBarcode          string
	SecondBarcodeQty       int
	HasVariantCustomFields bool
}

func resolveOrCreateVariantAndBarcodesTx(ctx context.Context, tx *sql.Tx, productID int64, in variantBarcodeInput, now string) (*int64, bool, error) {
	variantID := in.VariantID
	variantCreated := false
	if variantID != nil {
		var variantProductID int64
		err := tx.QueryRowContext(ctx, `SELECT product_id FROM variants WHERE id = ?`, *variantID).Scan(&variantProductID)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, false, errors.New("variant not found")
		}
		if err != nil {
			return nil, false, err
		}
		if variantProductID != productID {
			return nil, false, errors.New("variant does not belong to product")
		}
	}
	primaryBarcode := strings.TrimSpace(in.Barcode)
	secondBarcode := strings.TrimSpace(in.SecondBarcode)
	hasVariantMeasurement := in.VariantVolumeValue != nil || in.VariantWeightValue != nil || in.VariantLengthValue != nil || in.VariantCountValue != nil
	if variantID == nil && (primaryBarcode != "" || secondBarcode != "" || strings.TrimSpace(in.VariantName) != "" || hasVariantMeasurement || in.HasVariantCustomFields) {
		vName := strings.TrimSpace(in.VariantName)
		if vName == "" {
			vName = "Default"
		}
		res, err := tx.ExecContext(ctx, `
			INSERT INTO variants (product_id, name, volume_value, volume_unit, weight_value, weight_unit, length_value, length_unit, count_value, count_unit, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, productID, vName, in.VariantVolumeValue, in.VariantVolumeUnit, in.VariantWeightValue, in.VariantWeightUnit, in.VariantLengthValue, in.VariantLengthUnit, in.VariantCountValue, in.VariantCountUnit, now, now)
		if err != nil {
			return nil, false, errors.New("unable to create variant")
		}
		vid, _ := res.LastInsertId()
		variantID = &vid
		variantCreated = true
	}

	if variantID != nil && primaryBarcode != "" {
		qty := in.BarcodeQuantity
		if qty <= 0 {
			qty = 1
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT OR IGNORE INTO barcodes (variant_id, barcode, default_quantity, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?)
		`, *variantID, primaryBarcode, qty, now, now); err != nil {
			return nil, false, errors.New("unable to save barcode")
		}
	}
	if variantID != nil && secondBarcode != "" {
		qty := in.SecondBarcodeQty
		if qty <= 0 {
			qty = 1
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT OR IGNORE INTO barcodes (variant_id, barcode, default_quantity, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?)
		`, *variantID, secondBarcode, qty, now, now); err != nil {
			return nil, false, errors.New("unable to save barcode")
		}
	}
	return variantID, variantCreated, nil
}

// consumeUnreviewedCartRowsTx subtracts qty from existing details_confirmed=0 rows
// for productID in deterministic ID order so scanning enriches unreviewed entries
// instead of creating duplicates.
func consumeUnreviewedCartRowsTx(ctx context.Context, tx *sql.Tx, productID int64, qty int, now string) error {
	if qty <= 0 {
		return nil
	}
	rows, err := tx.QueryContext(ctx, `
		SELECT id, quantity
		FROM shopping_cart_items
		WHERE product_id = ? AND details_confirmed = 0
		ORDER BY id ASC
	`, productID)
	if err != nil {
		return err
	}
	type unreviewedRow struct {
		id  int64
		qty int
	}
	var existing []unreviewedRow
	for rows.Next() {
		var r unreviewedRow
		if err := rows.Scan(&r.id, &r.qty); err != nil {
			rows.Close()
			return err
		}
		existing = append(existing, r)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()

	remaining := qty
	for _, r := range existing {
		if remaining <= 0 {
			break
		}
		if r.qty <= remaining {
			if _, err := tx.ExecContext(ctx, `DELETE FROM shopping_cart_items WHERE id = ?`, r.id); err != nil {
				return err
			}
			remaining -= r.qty
		} else {
			if _, err := tx.ExecContext(ctx, `UPDATE shopping_cart_items SET quantity = ?, updated_at = ? WHERE id = ?`, r.qty-remaining, now, r.id); err != nil {
				return err
			}
			remaining = 0
		}
	}
	return nil
}

func (s *Server) handleAddShoppingCartItem(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ProductID           *int64         `json:"product_id"`
		NewProduct          *productInput  `json:"new_product"`
		VariantID           *int64         `json:"variant_id"`
		VariantName         string         `json:"variant_name"`
		VariantVolumeValue  *float64       `json:"variant_volume_value"`
		VariantVolumeUnit   *string        `json:"variant_volume_unit"`
		VariantWeightValue  *float64       `json:"variant_weight_value"`
		VariantWeightUnit   *string        `json:"variant_weight_unit"`
		VariantLengthValue  *float64       `json:"variant_length_value"`
		VariantLengthUnit   *string        `json:"variant_length_unit"`
		VariantCountValue   *float64       `json:"variant_count_value"`
		VariantCountUnit    *string        `json:"variant_count_unit"`
		Barcode             string         `json:"barcode"`
		BarcodeQuantity     int            `json:"barcode_quantity"`
		SecondBarcode       string         `json:"second_barcode"`
		SecondBarcodeQty    int            `json:"second_barcode_quantity"`
		StoreID             *int64         `json:"store_id"`
		ItemPriceCents      *int64         `json:"item_price_cents"`
		PurchasedOnDate     *string        `json:"purchased_on_date"`
		DueOnDate           *string        `json:"due_on_date"`
		GoingToFreezer      *bool          `json:"going_to_freezer"`
		Quantity            int            `json:"quantity"`
		Notes               *string        `json:"notes"`
		VolumeValue         *float64       `json:"volume_value"`
		VolumeUnit          *string        `json:"volume_unit"`
		WeightValue         *float64       `json:"weight_value"`
		WeightUnit          *string        `json:"weight_unit"`
		LengthValue         *float64       `json:"length_value"`
		LengthUnit          *string        `json:"length_unit"`
		CountValue          *float64       `json:"count_value"`
		CountUnit           *string        `json:"count_unit"`
		VariantCustomFields map[string]any `json:"variant_custom_fields,omitempty"`
		LabelPrintMode      string         `json:"label_print_mode"`
		DetailsConfirmed    *bool          `json:"details_confirmed"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.ProductID == nil && req.NewProduct == nil {
		writeError(w, http.StatusUnprocessableEntity, "product_id or new_product is required")
		return
	}
	if req.NewProduct != nil {
		if req.NewProduct.CategoryID > 0 || req.NewProduct.DefaultLocationID < 0 {
			resolvedLocID, err := resolveProductDefaultLocationTx(r.Context(), s.DB, req.NewProduct.CategoryID, req.NewProduct.DefaultLocationID)
			if err != nil {
				writeError(w, http.StatusUnprocessableEntity, err.Error())
				return
			}
			req.NewProduct.DefaultLocationID = resolvedLocID
		}
		if err := req.NewProduct.validateWithDefault(s.defaultLabelPrintMode(r.Context())); err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
	}
	itemMeasurement := domain.Measurement{
		VolumeValue: req.VolumeValue,
		VolumeUnit:  req.VolumeUnit,
		WeightValue: req.WeightValue,
		WeightUnit:  req.WeightUnit,
		LengthValue: req.LengthValue,
		LengthUnit:  req.LengthUnit,
		CountValue:  req.CountValue,
		CountUnit:   req.CountUnit,
	}
	if err := domain.ValidateMeasurement(itemMeasurement); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	variantMeasurement := domain.Measurement{
		VolumeValue: req.VariantVolumeValue,
		VolumeUnit:  req.VariantVolumeUnit,
		WeightValue: req.VariantWeightValue,
		WeightUnit:  req.VariantWeightUnit,
		LengthValue: req.VariantLengthValue,
		LengthUnit:  req.VariantLengthUnit,
		CountValue:  req.VariantCountValue,
		CountUnit:   req.VariantCountUnit,
	}
	if err := domain.ValidateMeasurement(variantMeasurement); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	if req.Quantity <= 0 {
		req.Quantity = 1
	}
	if req.Quantity > maxBatchQuantity {
		writeError(w, http.StatusUnprocessableEntity, fmt.Sprintf("quantity cannot exceed %d", maxBatchQuantity))
		return
	}
	if req.LabelPrintMode != "" && req.LabelPrintMode != "none" && req.LabelPrintMode != "single" && req.LabelPrintMode != "per_item" {
		writeError(w, http.StatusUnprocessableEntity, "invalid label_print_mode")
		return
	}
	if err := validateOptionalStoreAndPrice(r.Context(), s.DB, req.StoreID, req.ItemPriceCents); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}

	detailsConfirmed := true
	if req.DetailsConfirmed != nil {
		detailsConfirmed = *req.DetailsConfirmed
	}

	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		writeInternalError(w, "add cart item tx", err)
		return
	}
	defer tx.Rollback()

	now := db.NowUTC()
	var productID int64
	var prodCatID int64
	var prodCFOps []customFieldOp
	var detachedImages []string
	if req.ProductID != nil && *req.ProductID > 0 {
		productID = *req.ProductID
		if err := tx.QueryRowContext(r.Context(), `SELECT category_id FROM products WHERE id = ?`, productID).Scan(&prodCatID); err != nil {
			writeError(w, http.StatusNotFound, "product not found")
			return
		}
	} else {
		prodCatID = req.NewProduct.CategoryID
		prodCFOps, err = s.prepareCustomFieldOps(r.Context(), tx, prodCatID, "product_custom_field_values", "product_id", 0, customFieldScopeProduct, req.NewProduct.CustomFields)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
		if err := s.validateRequiredCustomFields(r.Context(), tx, prodCatID, "product_custom_field_values", "product_id", 0, 0, customFieldScopeProduct, prodCFOps); err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
		if existingID, existingName, found, err := s.findProductByNormalizedName(r.Context(), tx, req.NewProduct.Name, 0); err != nil {
			writeInternalError(w, "cart duplicate product check", err)
			return
		} else if found {
			writeJSON(w, http.StatusConflict, map[string]any{
				"error": fmt.Sprintf("A product named %q already exists.", existingName),
				"existing_product": map[string]any{
					"id":   existingID,
					"name": existingName,
				},
			})
			return
		}
		productID, err = s.insertProduct(r.Context(), tx, *req.NewProduct)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, "unable to create product")
			return
		}
		if len(prodCFOps) > 0 {
			if _, err := applyCustomFieldOpsTx(r.Context(), tx, "product_custom_field_values", "product_id", productID, prodCFOps, now); err != nil {
				writeError(w, http.StatusUnprocessableEntity, err.Error())
				return
			}
		}
	}

	var varCFOps []customFieldOp
	if len(req.VariantCustomFields) > 0 {
		var targetVarID int64
		if req.VariantID != nil {
			targetVarID = *req.VariantID
		}
		varCFOps, err = s.prepareCustomFieldOps(r.Context(), tx, prodCatID, "variant_custom_field_values", "variant_id", targetVarID, customFieldScopeProduct, req.VariantCustomFields)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
	}

	variantID, variantCreated, err := resolveOrCreateVariantAndBarcodesTx(r.Context(), tx, productID, variantBarcodeInput{
		VariantID:              req.VariantID,
		VariantName:            req.VariantName,
		VariantVolumeValue:     req.VariantVolumeValue,
		VariantVolumeUnit:      req.VariantVolumeUnit,
		VariantWeightValue:     req.VariantWeightValue,
		VariantWeightUnit:      req.VariantWeightUnit,
		VariantLengthValue:     req.VariantLengthValue,
		VariantLengthUnit:      req.VariantLengthUnit,
		VariantCountValue:      req.VariantCountValue,
		VariantCountUnit:       req.VariantCountUnit,
		Barcode:                req.Barcode,
		BarcodeQuantity:        req.BarcodeQuantity,
		SecondBarcode:          req.SecondBarcode,
		SecondBarcodeQty:       req.SecondBarcodeQty,
		HasVariantCustomFields: len(varCFOps) > 0,
	}, now)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	if variantCreated {
		if err := s.validateRequiredCustomFields(r.Context(), tx, prodCatID, "variant_custom_field_values", "variant_id", 0, productID, customFieldScopeProduct, varCFOps); err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
	} else if len(varCFOps) > 0 && variantID != nil && *variantID > 0 {
		if err := s.validateRequiredCustomFields(r.Context(), tx, prodCatID, "variant_custom_field_values", "variant_id", *variantID, productID, customFieldScopeProduct, varCFOps); err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
	}
	if len(varCFOps) > 0 && variantID != nil && *variantID > 0 {
		detached, err := applyCustomFieldOpsTx(r.Context(), tx, "variant_custom_field_values", "variant_id", *variantID, varCFOps, now)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
		detachedImages = append(detachedImages, detached...)
	}

	var defaultLocID int64
	var defaultPrintMode string
	var defaultLocFreezer int
	if err := tx.QueryRowContext(r.Context(), `
		SELECT p.default_location_id, p.label_print_mode, l.is_freezer
		FROM products p
		JOIN locations l ON l.id = p.default_location_id
		WHERE p.id = ?
	`, productID).Scan(&defaultLocID, &defaultPrintMode, &defaultLocFreezer); err != nil {
		writeError(w, http.StatusNotFound, "product not found")
		return
	}

	goingToFreezer := defaultLocFreezer != 0
	if req.GoingToFreezer != nil {
		goingToFreezer = *req.GoingToFreezer
	}

	printMode := req.LabelPrintMode
	if printMode == "" {
		printMode = defaultPrintMode
	}

	purchStr := todayUTC().Format(domain.DateLayout)
	if req.PurchasedOnDate != nil && *req.PurchasedOnDate != "" {
		parsed, err := domain.ParseDate(*req.PurchasedOnDate)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, "invalid purchased_on_date")
			return
		}
		if parsed != nil {
			purchStr = parsed.Format(domain.DateLayout)
		}
	}

	var dueStr *string
	if req.DueOnDate != nil && *req.DueOnDate != "" {
		parsed, err := domain.ParseDate(*req.DueOnDate)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, "invalid due_on_date")
			return
		}
		dueStr = domain.FormatDate(parsed)
	}

	var notes *string
	if req.Notes != nil {
		t := strings.TrimSpace(*req.Notes)
		if t != "" {
			notes = &t
		}
	}

	var userID *int64
	if u := auth.UserFromContext(r.Context()); u != nil {
		userID = &u.ID
	}

	if detailsConfirmed {
		if err := consumeUnreviewedCartRowsTx(r.Context(), tx, productID, req.Quantity, now); err != nil {
			writeInternalError(w, "auto-merge unreviewed cart rows", err)
			return
		}
	}

	cartInsertArgs := []any{productID, variantID, req.StoreID, req.ItemPriceCents, req.Quantity, purchStr, dueStr}
	cartInsertArgs = append(cartInsertArgs, measurementArgs(itemMeasurement)...)
	cartInsertArgs = append(cartInsertArgs, boolToInt(goingToFreezer), notes, printMode, boolToInt(detailsConfirmed), userID, now, now)
	res, err := tx.ExecContext(r.Context(), `
		INSERT INTO shopping_cart_items (
			product_id, variant_id, store_id, item_price_cents, quantity, purchased_on_date, due_on_date,
			volume_value, volume_unit, weight_value, weight_unit, length_value, length_unit, count_value, count_unit,
			going_to_freezer, notes, label_print_mode, details_confirmed,
			added_by_user_id, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, cartInsertArgs...)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, "unable to stage cart item")
		return
	}
	cartItemID, _ := res.LastInsertId()

	// Un-dismiss if the user explicitly scanned/added a previously hidden product.
	_, _ = tx.ExecContext(r.Context(), `DELETE FROM shopping_dismissals WHERE product_id = ?`, productID)

	if err := tx.Commit(); err != nil {
		writeInternalError(w, "add cart item commit", err)
		return
	}
	s.cleanupUnreferencedImageIDs(r.Context(), detachedImages)

	s.publishShoppingChanged("cart_updated")
	state, _ := s.loadShoppingState(r.Context(), parseOptionalStoreLayoutID(r))
	writeJSON(w, http.StatusCreated, map[string]any{
		"cart_item_id": cartItemID,
		"shopping":     state,
	})
}

func (s *Server) handleUpdateShoppingCartItem(w http.ResponseWriter, r *http.Request) {
	cartItemID, err := parseIDParam(r, "cartItemId")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid cart item id")
		return
	}

	var productID int64
	var curVarID, curStoreID, curItemPrice sql.NullInt64
	var curQty, curGTF, curConfirmed int
	var curPurch, curDue, curNotes sql.NullString
	var curVolV, curWtV, curLenV, curCntV sql.NullFloat64
	var curVolU, curWtU, curLenU, curCntU sql.NullString
	var curMode string
	err = s.DB.QueryRowContext(r.Context(), `
		SELECT product_id, variant_id, store_id, item_price_cents, quantity, purchased_on_date, due_on_date,
		       going_to_freezer, notes, label_print_mode, details_confirmed,
		       volume_value, volume_unit, weight_value, weight_unit,
		       length_value, length_unit, count_value, count_unit
		FROM shopping_cart_items
		WHERE id = ?
	`, cartItemID).Scan(&productID, &curVarID, &curStoreID, &curItemPrice, &curQty, &curPurch, &curDue, &curGTF, &curNotes, &curMode, &curConfirmed,
		&curVolV, &curVolU, &curWtV, &curWtU, &curLenV, &curLenU, &curCntV, &curCntU)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "cart item not found")
		return
	}
	if err != nil {
		writeInternalError(w, "load cart item", err)
		return
	}

	var req map[string]any
	if !decodeJSON(w, r, &req) {
		return
	}

	varID := nullInt64Ptr(curVarID)
	if v, ok := req["variant_id"]; ok {
		if v == nil {
			varID = nil
		} else if f, ok := v.(float64); ok {
			x := int64(f)
			varID = &x
		}
	}
	qty := curQty
	if v, ok := req["quantity"]; ok {
		if f, ok := v.(float64); ok {
			qty = int(f)
		}
	}
	if qty <= 0 || qty > maxBatchQuantity {
		writeError(w, http.StatusUnprocessableEntity, fmt.Sprintf("quantity must be between 1 and %d", maxBatchQuantity))
		return
	}

	storeID, err := patchOptionalStoreID(r.Context(), s.DB, req, "store_id", nullInt64Ptr(curStoreID))
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	itemPriceCents, err := patchOptionalPriceCents(req, "item_price_cents", nullInt64Ptr(curItemPrice))
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}

	purch := patchNullableString(req, "purchased_on_date", nullStrPtr(curPurch))
	due := patchNullableString(req, "due_on_date", nullStrPtr(curDue))
	notes := patchTrimmedNullableString(req, "notes", nullStrPtr(curNotes))
	currentMeas := measurementFromSQL(curVolV, curVolU, curWtV, curWtU, curLenV, curLenU, curCntV, curCntU)
	nextMeas, _, err := applyMeasurementPatch(req, currentMeas)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	gtf := curGTF != 0
	if v, ok := req["going_to_freezer"]; ok {
		if b, ok := v.(bool); ok {
			gtf = b
		}
	}
	confirmed := curConfirmed != 0
	if v, ok := req["details_confirmed"]; ok {
		if b, ok := v.(bool); ok {
			confirmed = b
		}
	}
	mode := curMode
	if v, ok := req["label_print_mode"]; ok {
		if str, ok := v.(string); ok && str != "" {
			if str != "none" && str != "single" && str != "per_item" {
				writeError(w, http.StatusUnprocessableEntity, "invalid label_print_mode")
				return
			}
			mode = str
		}
	}

	vbIn := variantBarcodeInput{VariantID: varID}
	if str, ok := req["variant_name"].(string); ok {
		vbIn.VariantName = str
	}
	if str, ok := req["barcode"].(string); ok {
		vbIn.Barcode = str
	}
	if f, ok := req["barcode_quantity"].(float64); ok {
		vbIn.BarcodeQuantity = int(f)
	}
	if str, ok := req["second_barcode"].(string); ok {
		vbIn.SecondBarcode = str
	}
	if f, ok := req["second_barcode_quantity"].(float64); ok {
		vbIn.SecondBarcodeQty = int(f)
	}
	vbIn.VariantVolumeValue = floatPtrFromAny(req["variant_volume_value"])
	vbIn.VariantVolumeUnit = strPtrFromAny(req["variant_volume_unit"])
	vbIn.VariantWeightValue = floatPtrFromAny(req["variant_weight_value"])
	vbIn.VariantWeightUnit = strPtrFromAny(req["variant_weight_unit"])
	vbIn.VariantLengthValue = floatPtrFromAny(req["variant_length_value"])
	vbIn.VariantLengthUnit = strPtrFromAny(req["variant_length_unit"])
	vbIn.VariantCountValue = floatPtrFromAny(req["variant_count_value"])
	vbIn.VariantCountUnit = strPtrFromAny(req["variant_count_unit"])
	if err := domain.ValidateMeasurement(domain.Measurement{
		VolumeValue: vbIn.VariantVolumeValue,
		VolumeUnit:  vbIn.VariantVolumeUnit,
		WeightValue: vbIn.VariantWeightValue,
		WeightUnit:  vbIn.VariantWeightUnit,
		LengthValue: vbIn.VariantLengthValue,
		LengthUnit:  vbIn.VariantLengthUnit,
		CountValue:  vbIn.VariantCountValue,
		CountUnit:   vbIn.VariantCountUnit,
	}); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}

	var varCFMap map[string]any
	if rawVCF, ok := req["variant_custom_fields"]; ok && rawVCF != nil {
		m, isMap := rawVCF.(map[string]any)
		if !isMap {
			writeError(w, http.StatusUnprocessableEntity, "variant_custom_fields must be an object")
			return
		}
		varCFMap = m
	}

	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		writeInternalError(w, "update cart item tx", err)
		return
	}
	defer tx.Rollback()

	var varCFOps []customFieldOp
	var prodCatID int64
	var detachedImages []string
	if len(varCFMap) > 0 {
		if err := tx.QueryRowContext(r.Context(), `SELECT category_id FROM products WHERE id = ?`, productID).Scan(&prodCatID); err != nil {
			writeError(w, http.StatusNotFound, "product not found")
			return
		}
		var targetVarID int64
		if varID != nil {
			targetVarID = *varID
		}
		varCFOps, err = s.prepareCustomFieldOps(r.Context(), tx, prodCatID, "variant_custom_field_values", "variant_id", targetVarID, customFieldScopeProduct, varCFMap)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
		vbIn.HasVariantCustomFields = len(varCFOps) > 0
	}

	now := db.NowUTC()
	resolvedVarID, variantCreated, err := resolveOrCreateVariantAndBarcodesTx(r.Context(), tx, productID, vbIn, now)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	if variantCreated || len(varCFOps) > 0 {
		if prodCatID == 0 {
			if err := tx.QueryRowContext(r.Context(), `SELECT category_id FROM products WHERE id = ?`, productID).Scan(&prodCatID); err != nil {
				writeError(w, http.StatusNotFound, "product not found")
				return
			}
		}
		if variantCreated {
			if err := s.validateRequiredCustomFields(r.Context(), tx, prodCatID, "variant_custom_field_values", "variant_id", 0, productID, customFieldScopeProduct, varCFOps); err != nil {
				writeError(w, http.StatusUnprocessableEntity, err.Error())
				return
			}
		} else if resolvedVarID != nil && *resolvedVarID > 0 {
			if err := s.validateRequiredCustomFields(r.Context(), tx, prodCatID, "variant_custom_field_values", "variant_id", *resolvedVarID, productID, customFieldScopeProduct, varCFOps); err != nil {
				writeError(w, http.StatusUnprocessableEntity, err.Error())
				return
			}
		}
	}
	if len(varCFOps) > 0 && resolvedVarID != nil && *resolvedVarID > 0 {
		detached, err := applyCustomFieldOpsTx(r.Context(), tx, "variant_custom_field_values", "variant_id", *resolvedVarID, varCFOps, now)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
		detachedImages = append(detachedImages, detached...)
	}

	cartUpdateArgs := []any{resolvedVarID, storeID, itemPriceCents, qty, purch, due}
	cartUpdateArgs = append(cartUpdateArgs, measurementArgs(nextMeas)...)
	cartUpdateArgs = append(cartUpdateArgs, boolToInt(gtf), notes, mode, boolToInt(confirmed), now, cartItemID)
	if _, err := tx.ExecContext(r.Context(), `
		UPDATE shopping_cart_items
		SET variant_id = ?, store_id = ?, item_price_cents = ?, quantity = ?, purchased_on_date = ?, due_on_date = ?,
		    volume_value = ?, volume_unit = ?, weight_value = ?, weight_unit = ?,
		    length_value = ?, length_unit = ?, count_value = ?, count_unit = ?,
		    going_to_freezer = ?, notes = ?, label_print_mode = ?, details_confirmed = ?, updated_at = ?
		WHERE id = ?
	`, cartUpdateArgs...); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "unable to update cart item")
		return
	}
	if err := tx.Commit(); err != nil {
		writeInternalError(w, "update cart item commit", err)
		return
	}
	s.cleanupUnreferencedImageIDs(r.Context(), detachedImages)

	s.publishShoppingChanged("cart_updated")
	state, _ := s.loadShoppingState(r.Context(), parseOptionalStoreLayoutID(r))
	writeJSON(w, http.StatusOK, map[string]any{"shopping": state})
}

func floatPtrFromAny(v any) *float64 {
	if f, ok := v.(float64); ok {
		return &f
	}
	return nil
}

func strPtrFromAny(v any) *string {
	if s, ok := v.(string); ok && s != "" {
		return &s
	}
	return nil
}

func (s *Server) handleDeleteShoppingCartItem(w http.ResponseWriter, r *http.Request) {
	cartItemID, err := parseIDParam(r, "cartItemId")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid cart item id")
		return
	}
	res, err := s.DB.ExecContext(r.Context(), `DELETE FROM shopping_cart_items WHERE id = ?`, cartItemID)
	if err != nil {
		writeInternalError(w, "delete cart item", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "cart item not found")
		return
	}
	s.publishShoppingChanged("cart_updated")
	state, _ := s.loadShoppingState(r.Context(), parseOptionalStoreLayoutID(r))
	writeJSON(w, http.StatusOK, map[string]any{"shopping": state})
}

func (s *Server) handleClearShoppingCart(w http.ResponseWriter, r *http.Request) {
	if _, err := s.DB.ExecContext(r.Context(), `DELETE FROM shopping_cart_items`); err != nil {
		writeInternalError(w, "clear shopping cart", err)
		return
	}
	s.publishShoppingChanged("cart_updated")
	state, _ := s.loadShoppingState(r.Context(), parseOptionalStoreLayoutID(r))
	writeJSON(w, http.StatusOK, map[string]any{"shopping": state})
}

func (s *Server) handleCommitShoppingCart(w http.ResponseWriter, r *http.Request) {
	_, catMap, err := s.listAllCategories(r.Context())
	if err != nil {
		writeInternalError(w, "commit load categories", err)
		return
	}
	_, locMap, err := s.listAllLocations(r.Context())
	if err != nil {
		writeInternalError(w, "commit load locations", err)
		return
	}
	cartItems, err := s.loadShoppingCartItems(r.Context(), catMap, locMap)
	if err != nil {
		writeInternalError(w, "commit load cart", err)
		return
	}
	if len(cartItems) == 0 {
		writeError(w, http.StatusConflict, "cart is empty")
		return
	}

	type commitPlan struct {
		cart            ShoppingCartItem
		product         *Product
		purchasedOnStr  string
		effectiveDueStr *string
		nonFreezerDue   *string
	}
	plans := make([]commitPlan, 0, len(cartItems))
	productCache := make(map[int64]*Product)
	for _, ci := range cartItems {
		p, ok := productCache[ci.ProductID]
		if !ok {
			p, err = s.getProductByID(r.Context(), ci.ProductID)
			if err != nil {
				writeInternalError(w, "commit load product", err)
				return
			}
			productCache[ci.ProductID] = p
		}
		purchDate := todayUTC()
		if ci.PurchasedOnDate != nil && *ci.PurchasedOnDate != "" {
			if parsed, err := domain.ParseDate(*ci.PurchasedOnDate); err == nil && parsed != nil {
				purchDate = *parsed
			}
		}
		var effectiveDueStr, nonFreezerDue *string
		if !p.DisableDueDate {
			var enteredDue *time.Time
			if ci.DueOnDate != nil && *ci.DueOnDate != "" {
				enteredDue, _ = domain.ParseDate(*ci.DueOnDate)
			}
			var offsets []int
			if p.UseAverageForDueDate {
				offsets = s.productRecentDueOffsets(r.Context(), p.ID)
			}
			effDue, nonFreezeDue := domain.CalculateStagedDueDates(
				purchDate, enteredDue, p.DefaultDueDays, p.UseAverageForDueDate, offsets,
				ci.GoingToFreezer, p.DefaultDueDaysOnFreeze,
			)
			effectiveDueStr = domain.FormatDate(effDue)
			nonFreezerDue = domain.FormatDate(nonFreezeDue)
		}
		plans = append(plans, commitPlan{
			cart:            ci,
			product:         p,
			purchasedOnStr:  purchDate.Format(domain.DateLayout),
			effectiveDueStr: effectiveDueStr,
			nonFreezerDue:   nonFreezerDue,
		})
	}

	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		writeInternalError(w, "commit shopping tx", err)
		return
	}
	defer tx.Rollback()

	// Guard against a concurrent commit draining the cart before this transaction began.
	var txCartCount int
	if err := tx.QueryRowContext(r.Context(), `SELECT COUNT(1) FROM shopping_cart_items`).Scan(&txCartCount); err != nil {
		writeInternalError(w, "commit verify cart", err)
		return
	}
	if txCartCount == 0 {
		writeError(w, http.StatusConflict, "cart is empty")
		return
	}

	now := db.NowUTC()
	type createdBatch struct {
		product *Product
		mode    string
		itemIDs []int64
	}
	var batches []createdBatch
	clearedProducts := make(map[int64]bool)

	for _, pl := range plans {
		var ids []int64
		cartMeas := domain.Measurement{
			VolumeValue: pl.cart.VolumeValue, VolumeUnit: pl.cart.VolumeUnit,
			WeightValue: pl.cart.WeightValue, WeightUnit: pl.cart.WeightUnit,
			LengthValue: pl.cart.LengthValue, LengthUnit: pl.cart.LengthUnit,
			CountValue: pl.cart.CountValue, CountUnit: pl.cart.CountUnit,
		}
		for i := 0; i < pl.cart.Quantity; i++ {
			insertArgs := append([]any{pl.product.ID, pl.cart.VariantID, pl.product.DefaultLocationID, pl.cart.StoreID, pl.cart.ItemPriceCents, pl.purchasedOnStr, pl.effectiveDueStr, pl.cart.Notes}, measurementArgs(cartMeas)...)
			insertArgs = append(insertArgs, now, now)
			ires, err := tx.ExecContext(r.Context(), `
				INSERT INTO items (product_id, variant_id, location_id, store_id, price_cents, purchased_on_date, due_on_date, notes,
					volume_value, volume_unit, weight_value, weight_unit, length_value, length_unit, count_value, count_unit,
					created_at, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			`, insertArgs...)
			if err != nil {
				writeInternalError(w, "commit insert item", err)
				return
			}
			itemID, _ := ires.LastInsertId()
			ids = append(ids, itemID)

			if _, err := tx.ExecContext(r.Context(), `
				INSERT OR IGNORE INTO shopping_put_away_items (item_id, going_to_freezer, non_freezer_due_on_date, created_at)
				VALUES (?, ?, ?, ?)
			`, itemID, boolToInt(pl.cart.GoingToFreezer), pl.nonFreezerDue, now); err != nil {
				writeInternalError(w, "commit link put-away item", err)
				return
			}
		}

		if !clearedProducts[pl.product.ID] {
			clearedProducts[pl.product.ID] = true
			if _, err := tx.ExecContext(r.Context(), `
				UPDATE products SET manually_added_to_shopping_list = 0, shopping_list_quantity = NULL, updated_at = ?
				WHERE id = ? AND (manually_added_to_shopping_list != 0 OR shopping_list_quantity IS NOT NULL)
			`, now, pl.product.ID); err != nil {
				writeInternalError(w, "commit clear shopping list", err)
				return
			}
		}

		batches = append(batches, createdBatch{
			product: pl.product,
			mode:    pl.cart.LabelPrintMode,
			itemIDs: ids,
		})
	}

	if _, err := tx.ExecContext(r.Context(), `DELETE FROM shopping_cart_items`); err != nil {
		writeInternalError(w, "commit clear cart", err)
		return
	}
	if _, err := tx.ExecContext(r.Context(), `DELETE FROM shopping_dismissals`); err != nil {
		writeInternalError(w, "commit clear dismissals", err)
		return
	}

	if err := tx.Commit(); err != nil {
		writeInternalError(w, "commit shopping finalize", err)
		return
	}

	// Deferred batch label printing after transaction commit.
	// Detach from client HTTP cancellation with a bounded server-side timeout.
	totalLabelCount := 0
	for _, b := range batches {
		if b.mode == "single" && len(b.itemIDs) > 0 {
			totalLabelCount++
		} else if b.mode != "none" {
			totalLabelCount += len(b.itemIDs)
		}
	}
	printTimeout := time.Duration(totalLabelCount) * 10 * time.Second
	if printTimeout < 30*time.Second {
		printTimeout = 30 * time.Second
	}
	if printTimeout > 2*time.Minute {
		printTimeout = 2 * time.Minute
	}
	printCtx, printCancel := context.WithTimeout(context.WithoutCancel(r.Context()), printTimeout)
	defer printCancel()

	var printJobs []printer.PrintJob
	var pdfEntries []batchLabelEntry
	var allCreated []Item
	for _, b := range batches {
		var created []Item
		for _, id := range b.itemIDs {
			if it, err := s.getItemByID(printCtx, id); err == nil {
				created = append(created, *it)
				allCreated = append(allCreated, *it)
			}
		}
		if b.mode == "none" || len(created) == 0 {
			continue
		}
		printJobs = append(printJobs, s.buildPurchasePrintJobs(printCtx, r, b.product, created, b.mode)...)
		if b.mode == "single" {
			pdfEntries = append(pdfEntries, batchLabelEntry{EntityType: printer.EntityProduct, ID: b.product.ID})
		} else {
			for _, it := range created {
				pdfEntries = append(pdfEntries, batchLabelEntry{EntityType: printer.EntityItem, ID: it.ID})
			}
		}
	}
	warnings := s.printBatchToActivePrinters(printCtx, printJobs)
	if r.Context().Err() != nil && len(printJobs) > 0 {
		log.Printf("shopping cart commit: client disconnected during batch print (%d labels, %d warnings)", len(printJobs), len(warnings))
	}
	pdfURLs := s.browserMixedBatchPDFURLs(printCtx, pdfEntries)

	s.publishShoppingChanged("cart_committed")
	s.publishInventoryChanged()

	state, _ := s.loadShoppingState(r.Context(), parseOptionalStoreLayoutID(r))
	if allCreated == nil {
		allCreated = []Item{}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"shopping":        state,
		"committed_items": allCreated,
		"created_count":   len(allCreated),
		"print_warnings":  warnings,
		"pdf_urls":        pdfURLs,
	})
}

type putAwayPlacementResult struct {
	placed                 int
	defaultLocationUpdated int
	inventoryChanged       bool
	warnings               []string
	pdfURLs                []string
}

// placePutAwayItems places the given put-away items into targetLocationID (or each
// item's product default location when targetLocationID is nil), reconciles their
// staged going_to_freezer baseline against the destination location's is_freezer,
// optionally updates products.default_location_id when setAsDefaultLocation is true,
// removes them from shopping_put_away_items, and batch-reprints per_item labels
// whenever due_on_date changes.
func (s *Server) placePutAwayItems(
	ctx context.Context,
	r *http.Request,
	itemIDs []int64,
	targetLocationID *int64,
	setAsDefaultLocation bool,
	locMap map[int64]Location,
) (putAwayPlacementResult, error) {
	var res putAwayPlacementResult
	now := db.NowUTC()

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return res, err
	}
	defer tx.Rollback()

	var reprintCandidateIDs []int64
	var placedProductIDs []int64
	placedProductSeen := make(map[int64]bool)

	seen := make(map[int64]bool, len(itemIDs))
	for _, itemID := range itemIDs {
		if itemID <= 0 || seen[itemID] {
			continue
		}
		seen[itemID] = true

		var gtfInt, disableDueInt int
		var nonFreezeDue, prevDue sql.NullString
		var productID, defaultLocID int64
		var prevLocID sql.NullInt64
		var defDueOnFreeze, defDueOnThaw sql.NullInt64
		var labelPrintMode string
		err := tx.QueryRowContext(ctx, `
			SELECT pa.going_to_freezer, pa.non_freezer_due_on_date,
			       i.product_id, i.location_id, i.due_on_date,
			       p.default_location_id, p.default_due_days_on_freeze, p.default_due_days_on_thaw, p.disable_due_date, p.label_print_mode
			FROM shopping_put_away_items pa
			JOIN items i ON i.id = pa.item_id
			JOIN products p ON p.id = i.product_id
			WHERE pa.item_id = ?
		`, itemID).Scan(
			&gtfInt, &nonFreezeDue,
			&productID, &prevLocID, &prevDue,
			&defaultLocID, &defDueOnFreeze, &defDueOnThaw, &disableDueInt, &labelPrintMode,
		)
		if errors.Is(err, sql.ErrNoRows) {
			continue
		}
		if err != nil {
			return res, err
		}

		destLocID := defaultLocID
		if targetLocationID != nil {
			destLocID = *targetLocationID
		}
		toLoc, locOK := locMap[destLocID]

		prevDuePtr := nullStrPtr(prevDue)
		nextDue := prevDuePtr
		if locOK && disableDueInt == 0 {
			// Use staged going_to_freezer as the starting freeze baseline.
			wasFreezer := gtfInt != 0
			if !wasFreezer && toLoc.IsFreezer {
				var existingDue *time.Time
				if prevDuePtr != nil {
					existingDue, _ = domain.ParseDate(*prevDuePtr)
				}
				nextDue = domain.FormatDate(domain.CalculateTransferDueDate(todayUTC(), existingDue, false, true, nullIntPtr(defDueOnFreeze), nullIntPtr(defDueOnThaw)))
			} else if wasFreezer && !toLoc.IsFreezer {
				if nonFreezeDue.Valid && nonFreezeDue.String != "" {
					v := nonFreezeDue.String
					nextDue = &v
				} else {
					nextDue = nil
				}
			}
		}

		dueChanged := dueDateChanged(prevDuePtr, nextDue)
		if targetLocationID != nil {
			if _, err := tx.ExecContext(ctx, `
				UPDATE items SET location_id = ?, due_on_date = ?, updated_at = ? WHERE id = ?
			`, *targetLocationID, nextDue, now, itemID); err != nil {
				return res, err
			}
			res.inventoryChanged = true
			if !placedProductSeen[productID] {
				placedProductSeen[productID] = true
				placedProductIDs = append(placedProductIDs, productID)
			}
		} else {
			locChanged := !prevLocID.Valid || prevLocID.Int64 != defaultLocID
			if locChanged || dueChanged {
				if _, err := tx.ExecContext(ctx, `
					UPDATE items SET location_id = ?, due_on_date = ?, updated_at = ? WHERE id = ?
				`, defaultLocID, nextDue, now, itemID); err != nil {
					return res, err
				}
				res.inventoryChanged = true
			}
		}

		if _, err := tx.ExecContext(ctx, `
			DELETE FROM shopping_put_away_items WHERE item_id = ?
		`, itemID); err != nil {
			return res, err
		}
		res.placed++

		if labelPrintMode == "per_item" && dueChanged {
			reprintCandidateIDs = append(reprintCandidateIDs, itemID)
		}
	}

	if targetLocationID != nil && setAsDefaultLocation && len(placedProductIDs) > 0 {
		for _, pid := range placedProductIDs {
			uRes, err := tx.ExecContext(ctx, `
				UPDATE products SET default_location_id = ?, updated_at = ?
				WHERE id = ? AND default_location_id != ?
			`, *targetLocationID, now, pid, *targetLocationID)
			if err != nil {
				return res, err
			}
			if n, _ := uRes.RowsAffected(); n > 0 {
				res.defaultLocationUpdated++
				res.inventoryChanged = true
			}
		}
	}

	if err := tx.Commit(); err != nil {
		return res, err
	}

	var printJobs []printer.PrintJob
	var reprintItemIDs []int64
	for _, itemID := range reprintCandidateIDs {
		if updated, err := s.getItemByID(ctx, itemID); err == nil {
			printJobs = append(printJobs, printer.PrintJob{
				EntityType: printer.EntityItem,
				Payload:    s.itemLabelPayload(ctx, r, *updated),
			})
			reprintItemIDs = append(reprintItemIDs, updated.ID)
		}
	}

	if len(printJobs) > 0 {
		res.warnings = s.printBatchToActivePrinters(ctx, printJobs)
	}
	res.pdfURLs = s.browserBatchPDFURLs(ctx, printer.EntityItem, reprintItemIDs)
	return res, nil
}

func (s *Server) handleTransferPutAwayItems(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ItemIDs              []int64 `json:"item_ids"`
		LocationID           int64   `json:"location_id"`
		SetAsDefaultLocation bool    `json:"set_as_default_location"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if len(req.ItemIDs) == 0 {
		writeError(w, http.StatusUnprocessableEntity, "item_ids is required")
		return
	}
	if req.LocationID <= 0 {
		writeError(w, http.StatusUnprocessableEntity, "location_id is required")
		return
	}

	_, locMap, err := s.listAllLocations(r.Context())
	if err != nil {
		writeInternalError(w, "put-away transfer load locations", err)
		return
	}
	if _, ok := locMap[req.LocationID]; !ok {
		writeError(w, http.StatusNotFound, "location not found")
		return
	}

	res, err := s.placePutAwayItems(r.Context(), r, req.ItemIDs, &req.LocationID, req.SetAsDefaultLocation, locMap)
	if err != nil {
		writeInternalError(w, "put-away transfer items", err)
		return
	}

	s.publishShoppingChanged("put_away_updated")
	if res.inventoryChanged || res.defaultLocationUpdated > 0 {
		s.publishInventoryChanged()
	}
	state, _ := s.loadShoppingState(r.Context(), parseOptionalStoreLayoutID(r))
	remaining := 0
	if state != nil {
		remaining = state.Counts.PutAway
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"shopping":                 state,
		"transferred":              res.placed,
		"default_location_updated": res.defaultLocationUpdated,
		"remaining":                remaining,
		"print_warnings":           res.warnings,
		"pdf_urls":                 res.pdfURLs,
	})
}

func (s *Server) handleCompletePutAway(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ItemIDs []int64 `json:"item_ids"`
	}
	if r.Body != nil {
		r.Body = http.MaxBytesReader(w, r.Body, maxJSONBodyBytes)
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil && !errors.Is(err, io.EOF) {
			var maxErr *http.MaxBytesError
			if errors.As(err, &maxErr) {
				writeError(w, http.StatusRequestEntityTooLarge, "request body too large")
				return
			}
			writeError(w, http.StatusBadRequest, "invalid json")
			return
		}
	}

	_, locMap, err := s.listAllLocations(r.Context())
	if err != nil {
		writeInternalError(w, "complete put-away load locations", err)
		return
	}

	targetIDs := req.ItemIDs
	if len(targetIDs) == 0 {
		rows, err := s.DB.QueryContext(r.Context(), `
			SELECT item_id FROM shopping_put_away_items ORDER BY item_id ASC
		`)
		if err != nil {
			writeInternalError(w, "complete put-away query items", err)
			return
		}
		for rows.Next() {
			var id int64
			if err := rows.Scan(&id); err != nil {
				rows.Close()
				writeInternalError(w, "complete put-away scan item", err)
				return
			}
			targetIDs = append(targetIDs, id)
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			writeInternalError(w, "complete put-away iterate items", err)
			return
		}
		rows.Close()
	}

	res, err := s.placePutAwayItems(r.Context(), r, targetIDs, nil, false, locMap)
	if err != nil {
		writeInternalError(w, "complete put-away place items", err)
		return
	}

	s.publishShoppingChanged("put_away_updated")
	if res.inventoryChanged {
		s.publishInventoryChanged()
	}
	state, _ := s.loadShoppingState(r.Context(), parseOptionalStoreLayoutID(r))
	remaining := 0
	if state != nil {
		remaining = state.Counts.PutAway
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"shopping":       state,
		"placed":         res.placed,
		"remaining":      remaining,
		"print_warnings": res.warnings,
		"pdf_urls":       res.pdfURLs,
	})
}
