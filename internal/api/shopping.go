package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net/http"
	"sort"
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

type ShoppingSessionSummary struct {
	ID                 int64  `json:"id"`
	StoreLayoutID      int64  `json:"store_layout_id"`
	StoreLayoutName    string `json:"store_layout_name"`
	Phase              string `json:"phase"`
	CartCount          int    `json:"cart_count"`
	UntransferredCount int    `json:"untransferred_count"`
	CreatedAt          string `json:"created_at"`
	UpdatedAt          string `json:"updated_at"`
}

type StoreLayout struct {
	ID            int64                     `json:"id"`
	Name          string                    `json:"name"`
	Categories    []StoreLayoutCategoryRule `json:"categories"`
	ActiveSession *ShoppingSessionSummary   `json:"active_session,omitempty"`
	CreatedAt     string                    `json:"created_at"`
	UpdatedAt     string                    `json:"updated_at"`
}

func (s *Server) listActiveSessionSummaries(ctx context.Context) ([]ShoppingSessionSummary, map[int64]ShoppingSessionSummary, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT ss.id, ss.store_layout_id, sl.name, ss.phase, ss.created_at, ss.updated_at,
		       COALESCE((SELECT SUM(quantity) FROM shopping_cart_items WHERE session_id = ss.id), 0) AS cart_count,
		       COALESCE((SELECT COUNT(1) FROM shopping_session_committed_items WHERE session_id = ss.id AND transferred_at IS NULL), 0) AS untransferred_count
		FROM shopping_sessions ss
		JOIN store_layouts sl ON sl.id = ss.store_layout_id
		WHERE ss.phase IN ('shopping', 'transferring')
		ORDER BY ss.updated_at DESC, ss.id DESC
	`)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()

	var list []ShoppingSessionSummary
	byLayout := make(map[int64]ShoppingSessionSummary)
	for rows.Next() {
		var sum ShoppingSessionSummary
		if err := rows.Scan(
			&sum.ID, &sum.StoreLayoutID, &sum.StoreLayoutName, &sum.Phase,
			&sum.CreatedAt, &sum.UpdatedAt, &sum.CartCount, &sum.UntransferredCount,
		); err != nil {
			return nil, nil, err
		}
		list = append(list, sum)
		byLayout[sum.StoreLayoutID] = sum
	}
	if list == nil {
		list = []ShoppingSessionSummary{}
	}
	return list, byLayout, rows.Err()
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
	_, byLayout, err := s.listActiveSessionSummaries(ctx)
	if err == nil {
		if active, ok := byLayout[sl.ID]; ok {
			copyActive := active
			sl.ActiveSession = &copyActive
		}
	}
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

	_, byLayout, _ := s.listActiveSessionSummaries(r.Context())
	for i := range layouts {
		rules, err := s.loadStoreLayoutRules(r.Context(), layouts[i].ID)
		if err != nil {
			writeInternalError(w, "load store layout rules", err)
			return
		}
		layouts[i].Categories = rules
		if active, ok := byLayout[layouts[i].ID]; ok {
			copyActive := active
			layouts[i].ActiveSession = &copyActive
		}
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

	sl, _ := s.getStoreLayoutByID(r.Context(), id)
	if sl != nil && sl.ActiveSession != nil {
		s.ShoppingBroker.Publish(sl.ActiveSession.ID, "session_updated", sl.ActiveSession.Phase)
	}
	writeJSON(w, http.StatusOK, map[string]any{"store_layout": sl})
}

func (s *Server) handleDeleteStoreLayout(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid store layout id")
		return
	}
	var activeCount int
	if err := s.DB.QueryRowContext(r.Context(), `
		SELECT COUNT(1) FROM shopping_sessions
		WHERE store_layout_id = ? AND phase IN ('shopping', 'transferring')
	`, id).Scan(&activeCount); err != nil {
		writeInternalError(w, "delete store layout check active", err)
		return
	}
	if activeCount > 0 {
		writeError(w, http.StatusConflict, "cannot delete a store layout while a shopping session is active")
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

// --- Shopping Sessions ---

type ShoppingListItemView struct {
	ProductID                   int64   `json:"product_id"`
	Name                        string  `json:"name"`
	CategoryID                  int64   `json:"category_id"`
	CategoryName                string  `json:"category_name"`
	DefaultLocationID           int64   `json:"default_location_id"`
	DefaultLocationName         string  `json:"default_location_name"`
	DefaultLocationIsFreezer    bool    `json:"default_location_is_freezer"`
	InStockCount                int     `json:"in_stock_count"`
	MinimumValue                *int    `json:"minimum_value"`
	ManuallyAddedToShoppingList bool    `json:"manually_added_to_shopping_list"`
	NeededQuantity              int     `json:"needed_quantity"`
	InCartQuantity              int     `json:"in_cart_quantity"`
	Captured                    bool    `json:"captured"`
	DefaultDueDays              *int    `json:"default_due_days"`
	CalculatedDueDays           *int    `json:"calculated_due_days"`
	DefaultDueDaysOnFreeze      *int    `json:"default_due_days_on_freeze"`
	LabelPrintMode              string  `json:"label_print_mode"`
}

type ShoppingCategoryGroup struct {
	CategoryID    int64                  `json:"category_id"`
	CategoryName  string                 `json:"category_name"`
	Unordered     bool                   `json:"unordered"`
	Items         []ShoppingListItemView `json:"items"`
}

type ShoppingDismissedItem struct {
	ProductID    int64  `json:"product_id"`
	Name         string `json:"name"`
	CategoryID   int64  `json:"category_id"`
	CategoryName string `json:"category_name"`
}

type ShoppingCartItem struct {
	ID                       int64   `json:"id"`
	SessionID                int64   `json:"session_id"`
	ProductID                int64   `json:"product_id"`
	ProductName              string  `json:"product_name"`
	CategoryName             string  `json:"category_name"`
	VariantID                *int64  `json:"variant_id"`
	VariantName              string  `json:"variant_name,omitempty"`
	DefaultLocationID        int64   `json:"default_location_id"`
	DefaultLocationName      string  `json:"default_location_name"`
	DefaultLocationIsFreezer bool    `json:"default_location_is_freezer"`
	Quantity                 int     `json:"quantity"`
	PurchasedOnDate          *string `json:"purchased_on_date"`
	DueOnDate                *string `json:"due_on_date"`
	EffectiveDueOnDate       *string `json:"effective_due_on_date"`
	GoingToFreezer           bool    `json:"going_to_freezer"`
	Notes                    *string `json:"notes"`
	LabelPrintMode           string  `json:"label_print_mode"`
	AddedByUserID            *int64  `json:"added_by_user_id"`
	CreatedAt                string  `json:"created_at"`
	UpdatedAt                string  `json:"updated_at"`
}

type ShoppingTransferItem struct {
	ItemID                   int64   `json:"item_id"`
	ProductID                int64   `json:"product_id"`
	ProductName              string  `json:"product_name"`
	VariantID                *int64  `json:"variant_id"`
	VariantName              string  `json:"variant_name,omitempty"`
	LocationID               *int64  `json:"location_id"`
	LocationName             string  `json:"location_name,omitempty"`
	DefaultLocationID        int64   `json:"default_location_id"`
	DefaultLocationName      string  `json:"default_location_name"`
	DefaultLocationIsFreezer bool    `json:"default_location_is_freezer"`
	DueOnDate                *string `json:"due_on_date"`
	GoingToFreezer           bool    `json:"going_to_freezer"`
	Notes                    *string `json:"notes"`
}

type ShoppingSessionDetail struct {
	ID              int64                   `json:"id"`
	StoreLayoutID   int64                   `json:"store_layout_id"`
	StoreLayoutName string                  `json:"store_layout_name"`
	Phase           string                  `json:"phase"`
	CommittedAt     *string                 `json:"committed_at"`
	CompletedAt     *string                 `json:"completed_at"`
	CreatedAt       string                  `json:"created_at"`
	UpdatedAt       string                  `json:"updated_at"`
	Groups          []ShoppingCategoryGroup `json:"groups"`
	DismissedItems  []ShoppingDismissedItem `json:"dismissed_items"`
	CartItems       []ShoppingCartItem      `json:"cart_items"`
	TransferItems   []ShoppingTransferItem  `json:"transfer_items"`
}

func (s *Server) handleListActiveShoppingSessions(w http.ResponseWriter, r *http.Request) {
	list, _, err := s.listActiveSessionSummaries(r.Context())
	if err != nil {
		writeInternalError(w, "list active shopping sessions", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sessions": list})
}

func (s *Server) handleStartOrJoinShoppingSession(w http.ResponseWriter, r *http.Request) {
	var req struct {
		StoreLayoutID int64 `json:"store_layout_id"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.StoreLayoutID <= 0 {
		writeError(w, http.StatusUnprocessableEntity, "store_layout_id is required")
		return
	}

	if _, err := s.getStoreLayoutByID(r.Context(), req.StoreLayoutID); errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "store layout not found")
		return
	} else if err != nil {
		writeInternalError(w, "start session load layout", err)
		return
	}

	// Auto-join active session if one already exists for this layout.
	var existingID int64
	err := s.DB.QueryRowContext(r.Context(), `
		SELECT id FROM shopping_sessions
		WHERE store_layout_id = ? AND phase IN ('shopping', 'transferring')
		LIMIT 1
	`, req.StoreLayoutID).Scan(&existingID)
	if err == nil {
		detail, err := s.loadShoppingSessionDetail(r.Context(), existingID)
		if err != nil {
			writeInternalError(w, "join session load", err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"session": detail, "joined": true})
		return
	}
	if !errors.Is(err, sql.ErrNoRows) {
		writeInternalError(w, "start session check existing", err)
		return
	}

	var userID *int64
	if u := auth.UserFromContext(r.Context()); u != nil {
		userID = &u.ID
	}
	now := db.NowUTC()
	res, err := s.DB.ExecContext(r.Context(), `
		INSERT INTO shopping_sessions (store_layout_id, phase, started_by_user_id, created_at, updated_at)
		VALUES (?, 'shopping', ?, ?, ?)
	`, req.StoreLayoutID, userID, now, now)
	if err != nil {
		// Handle concurrent creation race by joining the newly created active session.
		if err2 := s.DB.QueryRowContext(r.Context(), `
			SELECT id FROM shopping_sessions
			WHERE store_layout_id = ? AND phase IN ('shopping', 'transferring')
			LIMIT 1
		`, req.StoreLayoutID).Scan(&existingID); err2 == nil {
			detail, err3 := s.loadShoppingSessionDetail(r.Context(), existingID)
			if err3 != nil {
				writeInternalError(w, "join raced session load", err3)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"session": detail, "joined": true})
			return
		}
		writeInternalError(w, "create shopping session", err)
		return
	}

	newID, _ := res.LastInsertId()
	detail, err := s.loadShoppingSessionDetail(r.Context(), newID)
	if err != nil {
		writeInternalError(w, "load new shopping session", err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"session": detail, "joined": false})
}

func (s *Server) handleGetShoppingSession(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid session id")
		return
	}
	detail, err := s.loadShoppingSessionDetail(r.Context(), id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "shopping session not found")
		return
	}
	if err != nil {
		writeInternalError(w, "get shopping session", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"session": detail})
}

func (s *Server) loadShoppingSessionDetail(ctx context.Context, sessionID int64) (*ShoppingSessionDetail, error) {
	var detail ShoppingSessionDetail
	var committedAt, completedAt sql.NullString
	err := s.DB.QueryRowContext(ctx, `
		SELECT ss.id, ss.store_layout_id, sl.name, ss.phase, ss.committed_at, ss.completed_at, ss.created_at, ss.updated_at
		FROM shopping_sessions ss
		JOIN store_layouts sl ON sl.id = ss.store_layout_id
		WHERE ss.id = ?
	`, sessionID).Scan(
		&detail.ID, &detail.StoreLayoutID, &detail.StoreLayoutName, &detail.Phase,
		&committedAt, &completedAt, &detail.CreatedAt, &detail.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	detail.CommittedAt = nullStrPtr(committedAt)
	detail.CompletedAt = nullStrPtr(completedAt)

	cats, catMap, err := s.listAllCategories(ctx)
	if err != nil {
		return nil, err
	}
	_, locMap, err := s.listAllLocations(ctx)
	if err != nil {
		return nil, err
	}
	layoutRules, err := s.loadStoreLayoutRules(ctx, detail.StoreLayoutID)
	if err != nil {
		return nil, err
	}

	nodes := make([]domain.LayoutCategoryNode, 0, len(cats))
	for _, c := range cats {
		nodes = append(nodes, domain.LayoutCategoryNode{
			ID:            c.ID,
			ParentID:      c.ParentID,
			Name:          c.Name,
			HierarchyName: c.HierarchyName,
		})
	}
	domainRules := make([]domain.StoreLayoutRule, 0, len(layoutRules))
	for _, r := range layoutRules {
		domainRules = append(domainRules, domain.StoreLayoutRule{
			CategoryID: r.CategoryID,
			SortOrder:  r.SortOrder,
			Excluded:   r.Excluded,
		})
	}
	resolvedCats := domain.ResolveStoreLayoutCategories(nodes, domainRules)

	// Load dismissed product IDs for this session.
	dismissedSet := make(map[int64]bool)
	dRows, err := s.DB.QueryContext(ctx, `SELECT product_id FROM shopping_session_dismissals WHERE session_id = ?`, sessionID)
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

	// Load staged cart items and accumulate per-product cart quantities.
	cartItems, err := s.loadShoppingCartItems(ctx, sessionID, catMap, locMap)
	if err != nil {
		return nil, err
	}
	detail.CartItems = cartItems
	inCartByProduct := make(map[int64]int)
	for _, ci := range cartItems {
		inCartByProduct[ci.ProductID] += ci.Quantity
	}

	// Load all products on shopping list (or dismissed in this session).
	pRows, err := s.DB.QueryContext(ctx, `
		SELECT p.id, p.name, p.category_id, p.default_location_id,
		       p.default_due_days, p.default_due_days_on_freeze, p.use_average_for_due_date,
		       p.label_print_mode, p.minimum_value, p.manually_added_to_shopping_list,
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
		pid, catID, defLocID   int64
		name, printMode        string
		defDue, freezeDue      *int
		minVal                 *int
		useAvg, isManual       bool
		inStock                int
	}
	var productRows []scannedProductRow
	for pRows.Next() {
		var r scannedProductRow
		var defDue, freezeDue, minVal sql.NullInt64
		var useAvg, manual int
		if err := pRows.Scan(
			&r.pid, &r.name, &r.catID, &r.defLocID,
			&defDue, &freezeDue, &useAvg,
			&r.printMode, &minVal, &manual, &r.inStock,
		); err != nil {
			pRows.Close()
			return nil, err
		}
		r.defDue = nullIntPtr(defDue)
		r.freezeDue = nullIntPtr(freezeDue)
		r.minVal = nullIntPtr(minVal)
		r.useAvg = useAvg != 0
		r.isManual = manual != 0
		productRows = append(productRows, r)
	}
	if err := pRows.Err(); err != nil {
		pRows.Close()
		return nil, err
	}
	pRows.Close()

	groupMap := make(map[int64]*ShoppingCategoryGroup)
	var dismissedList []ShoppingDismissedItem

	for _, r := range productRows {
		onList := domain.IsOnShoppingList(r.inStock, r.minVal, r.isManual)
		if !onList {
			continue
		}

		resCat, ok := resolvedCats[r.catID]
		if ok && resCat.Excluded {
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

		needed := 1
		if shortage := domain.LowStockAmount(r.inStock, r.minVal); shortage != nil && *shortage > 0 {
			needed = *shortage
		}
		inCart := inCartByProduct[r.pid]

		var calcDue *int
		if r.useAvg {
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
			NeededQuantity:              needed,
			InCartQuantity:              inCart,
			Captured:                    inCart >= needed,
			DefaultDueDays:              r.defDue,
			CalculatedDueDays:           calcDue,
			DefaultDueDaysOnFreeze:      r.freezeDue,
			LabelPrintMode:              r.printMode,
		}

		grp, exists := groupMap[r.catID]
		if !exists {
			grp = &ShoppingCategoryGroup{
				CategoryID:   r.catID,
				CategoryName: catName,
				Unordered:    !resCat.HasOrder,
			}
			groupMap[r.catID] = grp
		}
		grp.Items = append(grp.Items, itemView)
	}

	groups := make([]ShoppingCategoryGroup, 0, len(groupMap))
	for _, g := range groupMap {
		groups = append(groups, *g)
	}
	sort.Slice(groups, func(i, j int) bool {
		a := resolvedCats[groups[i].CategoryID]
		b := resolvedCats[groups[j].CategoryID]
		return domain.CompareResolvedLayoutCategories(a, b) < 0
	})
	if dismissedList == nil {
		dismissedList = []ShoppingDismissedItem{}
	}
	detail.Groups = groups
	detail.DismissedItems = dismissedList

	transferItems, err := s.loadShoppingTransferItems(ctx, sessionID, locMap)
	if err != nil {
		return nil, err
	}
	detail.TransferItems = transferItems
	return &detail, nil
}

func (s *Server) loadShoppingCartItems(ctx context.Context, sessionID int64, catMap map[int64]Category, locMap map[int64]Location) ([]ShoppingCartItem, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT c.id, c.session_id, c.product_id, p.name, p.category_id, p.default_location_id,
		       p.default_due_days, p.default_due_days_on_freeze, p.use_average_for_due_date,
		       c.variant_id, COALESCE(v.name, ''), c.quantity, c.purchased_on_date, c.due_on_date,
		       c.going_to_freezer, c.notes, c.label_print_mode, c.added_by_user_id, c.created_at, c.updated_at
		FROM shopping_cart_items c
		JOIN products p ON p.id = c.product_id
		LEFT JOIN variants v ON v.id = c.variant_id
		WHERE c.session_id = ?
		ORDER BY c.created_at DESC, c.id DESC
	`, sessionID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	type rawCartRow struct {
		ci        ShoppingCartItem
		defDue    *int
		freezeDue *int
		useAvg    bool
	}
	var rawRows []rawCartRow
	for rows.Next() {
		var ci ShoppingCartItem
		var catID int64
		var defDue, freezeDue, varID, addedBy sql.NullInt64
		var useAvg, gtf int
		var purch, due, notes sql.NullString
		if err := rows.Scan(
			&ci.ID, &ci.SessionID, &ci.ProductID, &ci.ProductName, &catID, &ci.DefaultLocationID,
			&defDue, &freezeDue, &useAvg,
			&varID, &ci.VariantName, &ci.Quantity, &purch, &due,
			&gtf, &notes, &ci.LabelPrintMode, &addedBy, &ci.CreatedAt, &ci.UpdatedAt,
		); err != nil {
			rows.Close()
			return nil, err
		}
		ci.VariantID = nullInt64Ptr(varID)
		ci.PurchasedOnDate = nullStrPtr(purch)
		ci.DueOnDate = nullStrPtr(due)
		ci.GoingToFreezer = gtf != 0
		ci.Notes = nullStrPtr(notes)
		ci.AddedByUserID = nullInt64Ptr(addedBy)
		if c, ok := catMap[catID]; ok {
			ci.CategoryName = c.HierarchyName
		}
		if l, ok := locMap[ci.DefaultLocationID]; ok {
			ci.DefaultLocationName = l.HierarchyName
			ci.DefaultLocationIsFreezer = l.IsFreezer
		}
		rawRows = append(rawRows, rawCartRow{
			ci:        ci,
			defDue:    nullIntPtr(defDue),
			freezeDue: nullIntPtr(freezeDue),
			useAvg:    useAvg != 0,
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
		}
		effDue, _ := domain.CalculateStagedDueDates(
			purchDate, enteredDue, rr.defDue, rr.useAvg, offsets,
			ci.GoingToFreezer, rr.freezeDue,
		)
		ci.EffectiveDueOnDate = domain.FormatDate(effDue)
		list = append(list, ci)
	}
	return list, nil
}

func (s *Server) loadShoppingTransferItems(ctx context.Context, sessionID int64, locMap map[int64]Location) ([]ShoppingTransferItem, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT ci.item_id, i.product_id, p.name, i.variant_id, COALESCE(v.name, ''),
		       i.location_id, p.default_location_id, i.due_on_date, ci.going_to_freezer, i.notes
		FROM shopping_session_committed_items ci
		JOIN items i ON i.id = ci.item_id
		JOIN products p ON p.id = i.product_id
		LEFT JOIN variants v ON v.id = i.variant_id
		WHERE ci.session_id = ? AND ci.transferred_at IS NULL AND i.consumed_on_date IS NULL
		ORDER BY p.name COLLATE NOCASE ASC, ci.item_id ASC
	`, sessionID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []ShoppingTransferItem
	for rows.Next() {
		var ti ShoppingTransferItem
		var varID, locID sql.NullInt64
		var due, notes sql.NullString
		var gtf int
		if err := rows.Scan(
			&ti.ItemID, &ti.ProductID, &ti.ProductName, &varID, &ti.VariantName,
			&locID, &ti.DefaultLocationID, &due, &gtf, &notes,
		); err != nil {
			return nil, err
		}
		ti.VariantID = nullInt64Ptr(varID)
		ti.LocationID = nullInt64Ptr(locID)
		ti.DueOnDate = nullStrPtr(due)
		ti.GoingToFreezer = gtf != 0
		ti.Notes = nullStrPtr(notes)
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
		list = []ShoppingTransferItem{}
	}
	return list, rows.Err()
}

func (s *Server) requireSessionPhase(ctx context.Context, sessionID int64, wantPhase string) (int, string) {
	var phase string
	err := s.DB.QueryRowContext(ctx, `SELECT phase FROM shopping_sessions WHERE id = ?`, sessionID).Scan(&phase)
	if errors.Is(err, sql.ErrNoRows) {
		return http.StatusNotFound, "shopping session not found"
	}
	if err != nil {
		return http.StatusInternalServerError, "unable to load shopping session"
	}
	if phase != wantPhase {
		return http.StatusConflict, fmt.Sprintf("shopping session is in %q phase, expected %q", phase, wantPhase)
	}
	return 0, ""
}

func (s *Server) handleDismissShoppingProduct(w http.ResponseWriter, r *http.Request) {
	sessionID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid session id")
		return
	}
	if code, msg := s.requireSessionPhase(r.Context(), sessionID, "shopping"); code != 0 {
		writeError(w, code, msg)
		return
	}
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
		INSERT OR IGNORE INTO shopping_session_dismissals (session_id, product_id, dismissed_by_user_id, created_at)
		VALUES (?, ?, ?, ?)
	`, sessionID, req.ProductID, userID, now); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "unable to dismiss product")
		return
	}
	_, _ = s.DB.ExecContext(r.Context(), `UPDATE shopping_sessions SET updated_at = ? WHERE id = ?`, now, sessionID)
	s.ShoppingBroker.Publish(sessionID, "session_updated", "shopping")
	detail, _ := s.loadShoppingSessionDetail(r.Context(), sessionID)
	writeJSON(w, http.StatusOK, map[string]any{"session": detail})
}

func (s *Server) handleUndismissShoppingProduct(w http.ResponseWriter, r *http.Request) {
	sessionID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid session id")
		return
	}
	productID, err := parseIDParam(r, "productId")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid product id")
		return
	}
	if code, msg := s.requireSessionPhase(r.Context(), sessionID, "shopping"); code != 0 {
		writeError(w, code, msg)
		return
	}
	if _, err := s.DB.ExecContext(r.Context(), `
		DELETE FROM shopping_session_dismissals WHERE session_id = ? AND product_id = ?
	`, sessionID, productID); err != nil {
		writeInternalError(w, "undismiss product", err)
		return
	}
	now := db.NowUTC()
	_, _ = s.DB.ExecContext(r.Context(), `UPDATE shopping_sessions SET updated_at = ? WHERE id = ?`, now, sessionID)
	s.ShoppingBroker.Publish(sessionID, "session_updated", "shopping")
	detail, _ := s.loadShoppingSessionDetail(r.Context(), sessionID)
	writeJSON(w, http.StatusOK, map[string]any{"session": detail})
}

func (s *Server) handleAddShoppingCartItem(w http.ResponseWriter, r *http.Request) {
	sessionID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid session id")
		return
	}
	if code, msg := s.requireSessionPhase(r.Context(), sessionID, "shopping"); code != 0 {
		writeError(w, code, msg)
		return
	}

	var req struct {
		ProductID          *int64        `json:"product_id"`
		NewProduct         *productInput `json:"new_product"`
		VariantID          *int64        `json:"variant_id"`
		VariantName        string        `json:"variant_name"`
		VariantVolumeValue *float64      `json:"variant_volume_value"`
		VariantVolumeUnit  *string       `json:"variant_volume_unit"`
		VariantWeightValue *float64      `json:"variant_weight_value"`
		VariantWeightUnit  *string       `json:"variant_weight_unit"`
		VariantLengthValue *float64      `json:"variant_length_value"`
		VariantLengthUnit  *string       `json:"variant_length_unit"`
		Barcode            string        `json:"barcode"`
		BarcodeQuantity    int           `json:"barcode_quantity"`
		SecondBarcode      string        `json:"second_barcode"`
		SecondBarcodeQty   int           `json:"second_barcode_quantity"`
		PurchasedOnDate    *string       `json:"purchased_on_date"`
		DueOnDate          *string       `json:"due_on_date"`
		GoingToFreezer     *bool         `json:"going_to_freezer"`
		Quantity           int           `json:"quantity"`
		Notes              *string       `json:"notes"`
		LabelPrintMode     string        `json:"label_print_mode"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.ProductID == nil && req.NewProduct == nil {
		writeError(w, http.StatusUnprocessableEntity, "product_id or new_product is required")
		return
	}
	if req.NewProduct != nil {
		if err := req.NewProduct.validate(); err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
	}
	variantMeasurement := domain.Measurement{
		VolumeValue: req.VariantVolumeValue,
		VolumeUnit:  req.VariantVolumeUnit,
		WeightValue: req.VariantWeightValue,
		WeightUnit:  req.VariantWeightUnit,
		LengthValue: req.VariantLengthValue,
		LengthUnit:  req.VariantLengthUnit,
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

	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		writeInternalError(w, "add cart item tx", err)
		return
	}
	defer tx.Rollback()

	now := db.NowUTC()
	var productID int64
	if req.ProductID != nil && *req.ProductID > 0 {
		productID = *req.ProductID
	} else {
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
	}

	variantID := req.VariantID
	primaryBarcode := strings.TrimSpace(req.Barcode)
	secondBarcode := strings.TrimSpace(req.SecondBarcode)
	hasVariantMeasurement := req.VariantVolumeValue != nil || req.VariantWeightValue != nil || req.VariantLengthValue != nil
	if variantID == nil && (primaryBarcode != "" || secondBarcode != "" || strings.TrimSpace(req.VariantName) != "" || hasVariantMeasurement) {
		vName := strings.TrimSpace(req.VariantName)
		if vName == "" {
			vName = "Default"
		}
		res, err := tx.ExecContext(r.Context(), `
			INSERT INTO variants (product_id, name, volume_value, volume_unit, weight_value, weight_unit, length_value, length_unit, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, productID, vName, req.VariantVolumeValue, req.VariantVolumeUnit, req.VariantWeightValue, req.VariantWeightUnit, req.VariantLengthValue, req.VariantLengthUnit, now, now)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, "unable to create variant")
			return
		}
		vid, _ := res.LastInsertId()
		variantID = &vid
	}

	if variantID != nil && primaryBarcode != "" {
		qty := req.BarcodeQuantity
		if qty <= 0 {
			qty = 1
		}
		if _, err := tx.ExecContext(r.Context(), `
			INSERT OR IGNORE INTO barcodes (variant_id, barcode, default_quantity, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?)
		`, *variantID, primaryBarcode, qty, now, now); err != nil {
			writeError(w, http.StatusUnprocessableEntity, "unable to save barcode")
			return
		}
	}
	if variantID != nil && secondBarcode != "" {
		qty := req.SecondBarcodeQty
		if qty <= 0 {
			qty = 1
		}
		if _, err := tx.ExecContext(r.Context(), `
			INSERT OR IGNORE INTO barcodes (variant_id, barcode, default_quantity, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?)
		`, *variantID, secondBarcode, qty, now, now); err != nil {
			writeError(w, http.StatusUnprocessableEntity, "unable to save barcode")
			return
		}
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

	res, err := tx.ExecContext(r.Context(), `
		INSERT INTO shopping_cart_items (
			session_id, product_id, variant_id, quantity, purchased_on_date, due_on_date,
			going_to_freezer, notes, label_print_mode, added_by_user_id, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, sessionID, productID, variantID, req.Quantity, purchStr, dueStr,
		boolToInt(goingToFreezer), notes, printMode, userID, now, now)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, "unable to stage cart item")
		return
	}
	cartItemID, _ := res.LastInsertId()

	// Un-dismiss if the user explicitly scanned/added a previously dismissed product.
	_, _ = tx.ExecContext(r.Context(), `DELETE FROM shopping_session_dismissals WHERE session_id = ? AND product_id = ?`, sessionID, productID)
	_, _ = tx.ExecContext(r.Context(), `UPDATE shopping_sessions SET updated_at = ? WHERE id = ?`, now, sessionID)

	if err := tx.Commit(); err != nil {
		writeInternalError(w, "add cart item commit", err)
		return
	}

	s.ShoppingBroker.Publish(sessionID, "session_updated", "shopping")
	detail, _ := s.loadShoppingSessionDetail(r.Context(), sessionID)
	writeJSON(w, http.StatusCreated, map[string]any{
		"cart_item_id": cartItemID,
		"session":      detail,
	})
}

func (s *Server) handleUpdateShoppingCartItem(w http.ResponseWriter, r *http.Request) {
	sessionID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid session id")
		return
	}
	cartItemID, err := parseIDParam(r, "cartItemId")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid cart item id")
		return
	}
	if code, msg := s.requireSessionPhase(r.Context(), sessionID, "shopping"); code != 0 {
		writeError(w, code, msg)
		return
	}

	var curVarID sql.NullInt64
	var curQty, curGTF int
	var curPurch, curDue, curNotes sql.NullString
	var curMode string
	err = s.DB.QueryRowContext(r.Context(), `
		SELECT variant_id, quantity, purchased_on_date, due_on_date, going_to_freezer, notes, label_print_mode
		FROM shopping_cart_items
		WHERE id = ? AND session_id = ?
	`, cartItemID, sessionID).Scan(&curVarID, &curQty, &curPurch, &curDue, &curGTF, &curNotes, &curMode)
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

	purch := patchNullableString(req, "purchased_on_date", nullStrPtr(curPurch))
	due := patchNullableString(req, "due_on_date", nullStrPtr(curDue))
	notes := patchTrimmedNullableString(req, "notes", nullStrPtr(curNotes))
	gtf := curGTF != 0
	if v, ok := req["going_to_freezer"]; ok {
		if b, ok := v.(bool); ok {
			gtf = b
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

	now := db.NowUTC()
	if _, err := s.DB.ExecContext(r.Context(), `
		UPDATE shopping_cart_items
		SET variant_id = ?, quantity = ?, purchased_on_date = ?, due_on_date = ?, going_to_freezer = ?, notes = ?, label_print_mode = ?, updated_at = ?
		WHERE id = ? AND session_id = ?
	`, varID, qty, purch, due, boolToInt(gtf), notes, mode, now, cartItemID, sessionID); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "unable to update cart item")
		return
	}
	_, _ = s.DB.ExecContext(r.Context(), `UPDATE shopping_sessions SET updated_at = ? WHERE id = ?`, now, sessionID)
	s.ShoppingBroker.Publish(sessionID, "session_updated", "shopping")
	detail, _ := s.loadShoppingSessionDetail(r.Context(), sessionID)
	writeJSON(w, http.StatusOK, map[string]any{"session": detail})
}

func (s *Server) handleDeleteShoppingCartItem(w http.ResponseWriter, r *http.Request) {
	sessionID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid session id")
		return
	}
	cartItemID, err := parseIDParam(r, "cartItemId")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid cart item id")
		return
	}
	if code, msg := s.requireSessionPhase(r.Context(), sessionID, "shopping"); code != 0 {
		writeError(w, code, msg)
		return
	}
	res, err := s.DB.ExecContext(r.Context(), `DELETE FROM shopping_cart_items WHERE id = ? AND session_id = ?`, cartItemID, sessionID)
	if err != nil {
		writeInternalError(w, "delete cart item", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "cart item not found")
		return
	}
	now := db.NowUTC()
	_, _ = s.DB.ExecContext(r.Context(), `UPDATE shopping_sessions SET updated_at = ? WHERE id = ?`, now, sessionID)
	s.ShoppingBroker.Publish(sessionID, "session_updated", "shopping")
	detail, _ := s.loadShoppingSessionDetail(r.Context(), sessionID)
	writeJSON(w, http.StatusOK, map[string]any{"session": detail})
}

func (s *Server) handleCancelShoppingSession(w http.ResponseWriter, r *http.Request) {
	sessionID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid session id")
		return
	}
	if code, msg := s.requireSessionPhase(r.Context(), sessionID, "shopping"); code != 0 {
		writeError(w, code, msg)
		return
	}
	now := db.NowUTC()
	res, err := s.DB.ExecContext(r.Context(), `
		UPDATE shopping_sessions SET phase = 'cancelled', completed_at = ?, updated_at = ?
		WHERE id = ? AND phase = 'shopping'
	`, now, now, sessionID)
	if err != nil {
		writeInternalError(w, "cancel shopping session", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusConflict, "shopping session is no longer in shopping phase")
		return
	}
	s.ShoppingBroker.Publish(sessionID, "session_closed", "cancelled")
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "phase": "cancelled"})
}

func (s *Server) handleCommitShoppingSession(w http.ResponseWriter, r *http.Request) {
	sessionID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid session id")
		return
	}

	// Pre-load cart items and rolling due offsets before entering write transaction.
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
	cartItems, err := s.loadShoppingCartItems(r.Context(), sessionID, catMap, locMap)
	if err != nil {
		writeInternalError(w, "commit load cart", err)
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
		plans = append(plans, commitPlan{
			cart:            ci,
			product:         p,
			purchasedOnStr:  purchDate.Format(domain.DateLayout),
			effectiveDueStr: domain.FormatDate(effDue),
			nonFreezerDue:   domain.FormatDate(nonFreezeDue),
		})
	}

	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		writeInternalError(w, "commit shopping tx", err)
		return
	}
	defer tx.Rollback()

	now := db.NowUTC()
	nextPhase := "transferring"
	var completedAt *string
	if len(plans) == 0 {
		nextPhase = "completed"
		completedAt = &now
	}

	// Atomic phase transition guards against duplicate concurrent commits.
	res, err := tx.ExecContext(r.Context(), `
		UPDATE shopping_sessions
		SET phase = ?, committed_at = ?, completed_at = ?, updated_at = ?
		WHERE id = ? AND phase = 'shopping'
	`, nextPhase, now, completedAt, now, sessionID)
	if err != nil {
		writeInternalError(w, "commit update session", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		var exists int
		_ = tx.QueryRowContext(r.Context(), `SELECT COUNT(1) FROM shopping_sessions WHERE id = ?`, sessionID).Scan(&exists)
		if exists == 0 {
			writeError(w, http.StatusNotFound, "shopping session not found")
			return
		}
		writeError(w, http.StatusConflict, "shopping session has already been committed or closed")
		return
	}

	type createdBatch struct {
		product *Product
		mode    string
		itemIDs []int64
	}
	var batches []createdBatch
	clearedProducts := make(map[int64]bool)

	for _, pl := range plans {
		var ids []int64
		for i := 0; i < pl.cart.Quantity; i++ {
			ires, err := tx.ExecContext(r.Context(), `
				INSERT INTO items (product_id, variant_id, location_id, purchased_on_date, due_on_date, notes, created_at, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?)
			`, pl.product.ID, pl.cart.VariantID, pl.product.DefaultLocationID, pl.purchasedOnStr, pl.effectiveDueStr, pl.cart.Notes, now, now)
			if err != nil {
				writeInternalError(w, "commit insert item", err)
				return
			}
			itemID, _ := ires.LastInsertId()
			ids = append(ids, itemID)

			if _, err := tx.ExecContext(r.Context(), `
				INSERT INTO shopping_session_committed_items (session_id, item_id, going_to_freezer, non_freezer_due_on_date)
				VALUES (?, ?, ?, ?)
			`, sessionID, itemID, boolToInt(pl.cart.GoingToFreezer), pl.nonFreezerDue); err != nil {
				writeInternalError(w, "commit link item", err)
				return
			}
		}

		if !clearedProducts[pl.product.ID] {
			clearedProducts[pl.product.ID] = true
			if _, err := tx.ExecContext(r.Context(), `
				UPDATE products SET manually_added_to_shopping_list = 0, updated_at = ?
				WHERE id = ? AND manually_added_to_shopping_list != 0
			`, now, pl.product.ID); err != nil {
				writeInternalError(w, "commit clear shopping list", err)
				return
			}
			if _, err := tx.ExecContext(r.Context(), `DELETE FROM shopping_list_pending WHERE product_id = ?`, pl.product.ID); err != nil {
				writeInternalError(w, "commit clear pending shopping list", err)
				return
			}
		}

		batches = append(batches, createdBatch{
			product: pl.product,
			mode:    pl.cart.LabelPrintMode,
			itemIDs: ids,
		})
	}

	if err := tx.Commit(); err != nil {
		writeInternalError(w, "commit shopping finalize", err)
		return
	}

	// Deferred batch label printing after transaction commit.
	// Detach from client HTTP cancellation with a bounded server-side timeout so a mobile
	// disconnect or proxy timeout cannot abort remaining labels after items are committed.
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
		log.Printf("shopping session %d commit: client disconnected during batch print (%d labels, %d warnings)", sessionID, len(printJobs), len(warnings))
	}
	pdfURLs := s.browserMixedBatchPDFURLs(printCtx, pdfEntries)

	if nextPhase == "completed" {
		s.ShoppingBroker.Publish(sessionID, "session_closed", "completed")
	} else {
		s.ShoppingBroker.Publish(sessionID, "phase_changed", "transferring")
	}

	detail, _ := s.loadShoppingSessionDetail(r.Context(), sessionID)
	if allCreated == nil {
		allCreated = []Item{}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"session":         detail,
		"committed_items": allCreated,
		"print_warnings":  warnings,
		"pdf_urls":        pdfURLs,
	})
}

func (s *Server) handleTransferShoppingSessionItems(w http.ResponseWriter, r *http.Request) {
	sessionID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid session id")
		return
	}
	if code, msg := s.requireSessionPhase(r.Context(), sessionID, "transferring"); code != 0 {
		writeError(w, code, msg)
		return
	}

	var req struct {
		ItemIDs    []int64 `json:"item_ids"`
		LocationID int64   `json:"location_id"`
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
		writeInternalError(w, "shopping transfer load locations", err)
		return
	}
	toLoc, ok := locMap[req.LocationID]
	if !ok {
		writeError(w, http.StatusNotFound, "location not found")
		return
	}

	now := db.NowUTC()
	var warnings []string
	var reprintItemIDs []int64
	transferred := 0

	seen := make(map[int64]bool, len(req.ItemIDs))
	for _, itemID := range req.ItemIDs {
		if itemID <= 0 || seen[itemID] {
			continue
		}
		seen[itemID] = true

		var gtfInt int
		var nonFreezeDue sql.NullString
		var transferredAt sql.NullString
		err := s.DB.QueryRowContext(r.Context(), `
			SELECT going_to_freezer, non_freezer_due_on_date, transferred_at
			FROM shopping_session_committed_items
			WHERE session_id = ? AND item_id = ?
		`, sessionID, itemID).Scan(&gtfInt, &nonFreezeDue, &transferredAt)
		if errors.Is(err, sql.ErrNoRows) || transferredAt.Valid {
			continue
		}
		if err != nil {
			writeInternalError(w, "shopping transfer load committed item", err)
			return
		}

		prev, err := s.getItemByID(r.Context(), itemID)
		if err != nil {
			continue
		}
		p, err := s.getProductByID(r.Context(), prev.ProductID)
		if err != nil {
			continue
		}

		// Use staged going_to_freezer as the starting freeze baseline.
		wasFreezer := gtfInt != 0
		nextDue := prev.DueOnDate
		if !wasFreezer && toLoc.IsFreezer {
			var existingDue *time.Time
			if prev.DueOnDate != nil {
				existingDue, _ = domain.ParseDate(*prev.DueOnDate)
			}
			nextDue = domain.FormatDate(domain.CalculateTransferDueDate(todayUTC(), existingDue, false, true, p.DefaultDueDaysOnFreeze, p.DefaultDueDaysOnThaw))
		} else if wasFreezer && !toLoc.IsFreezer && nonFreezeDue.Valid && nonFreezeDue.String != "" {
			v := nonFreezeDue.String
			nextDue = &v
		}

		if _, err := s.DB.ExecContext(r.Context(), `
			UPDATE items SET location_id = ?, due_on_date = ?, updated_at = ? WHERE id = ?
		`, req.LocationID, nextDue, now, itemID); err != nil {
			writeInternalError(w, "shopping transfer update item", err)
			return
		}
		if _, err := s.DB.ExecContext(r.Context(), `
			UPDATE shopping_session_committed_items SET transferred_at = ? WHERE session_id = ? AND item_id = ?
		`, now, sessionID, itemID); err != nil {
			writeInternalError(w, "shopping transfer mark transferred", err)
			return
		}
		transferred++

		updated, err := s.getItemByID(r.Context(), itemID)
		if err == nil && p.LabelPrintMode == "per_item" && dueDateChanged(prev.DueOnDate, updated.DueOnDate) {
			warnings = append(warnings, s.printItemLabel(r.Context(), r, *updated)...)
			reprintItemIDs = append(reprintItemIDs, updated.ID)
		}
	}

	var remaining int
	if err := s.DB.QueryRowContext(r.Context(), `
		SELECT COUNT(1)
		FROM shopping_session_committed_items ci
		JOIN items i ON i.id = ci.item_id
		WHERE ci.session_id = ? AND ci.transferred_at IS NULL AND i.consumed_on_date IS NULL
	`, sessionID).Scan(&remaining); err != nil {
		writeInternalError(w, "shopping transfer count remaining", err)
		return
	}

	completed := false
	if remaining == 0 {
		completed = true
		_, _ = s.DB.ExecContext(r.Context(), `
			UPDATE shopping_sessions SET phase = 'completed', completed_at = ?, updated_at = ?
			WHERE id = ? AND phase = 'transferring'
		`, now, now, sessionID)
		s.ShoppingBroker.Publish(sessionID, "session_closed", "completed")
	} else {
		_, _ = s.DB.ExecContext(r.Context(), `UPDATE shopping_sessions SET updated_at = ? WHERE id = ?`, now, sessionID)
		s.ShoppingBroker.Publish(sessionID, "session_updated", "transferring")
	}

	pdfURLs := s.browserBatchPDFURLs(r.Context(), printer.EntityItem, reprintItemIDs)
	detail, _ := s.loadShoppingSessionDetail(r.Context(), sessionID)
	writeJSON(w, http.StatusOK, map[string]any{
		"session":        detail,
		"transferred":    transferred,
		"remaining":      remaining,
		"completed":      completed,
		"print_warnings": warnings,
		"pdf_urls":       pdfURLs,
	})
}

func (s *Server) handleCompleteShoppingSession(w http.ResponseWriter, r *http.Request) {
	sessionID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid session id")
		return
	}
	if code, msg := s.requireSessionPhase(r.Context(), sessionID, "transferring"); code != 0 {
		writeError(w, code, msg)
		return
	}
	now := db.NowUTC()
	res, err := s.DB.ExecContext(r.Context(), `
		UPDATE shopping_sessions SET phase = 'completed', completed_at = ?, updated_at = ?
		WHERE id = ? AND phase = 'transferring'
	`, now, now, sessionID)
	if err != nil {
		writeInternalError(w, "complete shopping session", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusConflict, "shopping session is no longer in transferring phase")
		return
	}
	s.ShoppingBroker.Publish(sessionID, "session_closed", "completed")
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "phase": "completed"})
}
