package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"sort"
	"strings"

	"itemized/internal/auth"
	"itemized/internal/db"
	"itemized/internal/domain"
)

// shoppingListPending is the aggregated view of a product's household-shared
// shopping_cart_items rows. A zero Quantity means no cart rows exist.
type shoppingListPending struct {
	ProductID       int64
	Quantity        int
	PurchasedOnDate *string
}

// ShoppingListItem is the pending-aware projection shared by every
// /api/shopping-list response. It embeds the product so current stock,
// category, and location aggregates stay identical to other catalog reads.
type ShoppingListItem struct {
	Product
	Reason                 *string `json:"reason"`
	NeededQuantity         int     `json:"needed_quantity"`
	PendingQuantity        int     `json:"pending_quantity"`
	PendingPurchasedOnDate *string `json:"pending_purchased_on_date"`
	Checked                bool    `json:"checked"`
}

func shoppingListBaseNeed(p Product) int {
	return domain.ShoppingListNeededQuantity(p.InStockCount, p.MinimumValue, p.ManuallyAddedToShoppingList, p.ShoppingListQuantity)
}

// buildShoppingListItem derives the shopping-list fields from a product and its
// aggregated cart rows, overwriting the embedded product's manual/low-stock-only
// on_shopping_list value so single-item responses reflect in-cart state too.
func buildShoppingListItem(p Product, pending shoppingListPending) ShoppingListItem {
	shortage := 0
	if p.MinimumValue != nil && p.InStockCount < *p.MinimumValue {
		shortage = *p.MinimumValue - p.InStockCount
	}

	needed := shoppingListBaseNeed(p) - pending.Quantity
	if needed < 0 {
		needed = 0
	}

	onList := p.ManuallyAddedToShoppingList || shortage > 0 || pending.Quantity > 0

	var reason *string
	switch {
	case p.ManuallyAddedToShoppingList:
		r := "manual"
		reason = &r
	case shortage > 0:
		r := "low_stock"
		reason = &r
	case pending.Quantity > 0:
		r := "pending"
		reason = &r
	}

	p.OnShoppingList = onList

	return ShoppingListItem{
		Product:                p,
		Reason:                 reason,
		NeededQuantity:         needed,
		PendingQuantity:        pending.Quantity,
		PendingPurchasedOnDate: pending.PurchasedOnDate,
		Checked:                pending.Quantity > 0,
	}
}

// loadPendingShoppingList aggregates all shopping_cart_items rows per product in
// one query so listing does not issue per-product lookups.
func (s *Server) loadPendingShoppingList(ctx context.Context) (map[int64]shoppingListPending, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT product_id, COALESCE(SUM(quantity), 0), MIN(NULLIF(purchased_on_date, ''))
		FROM shopping_cart_items
		GROUP BY product_id
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	pending := make(map[int64]shoppingListPending)
	for rows.Next() {
		var p shoppingListPending
		var purchased sql.NullString
		if err := rows.Scan(&p.ProductID, &p.Quantity, &purchased); err != nil {
			return nil, err
		}
		if purchased.Valid && purchased.String != "" {
			v := purchased.String
			p.PurchasedOnDate = &v
		}
		if p.Quantity > 0 {
			pending[p.ProductID] = p
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return pending, nil
}

func (s *Server) loadPendingForProduct(ctx context.Context, productID int64) (shoppingListPending, error) {
	var total int
	var purchased sql.NullString
	err := s.DB.QueryRowContext(ctx, `
		SELECT COALESCE(SUM(quantity), 0), MIN(NULLIF(purchased_on_date, ''))
		FROM shopping_cart_items
		WHERE product_id = ?
	`, productID).Scan(&total, &purchased)
	if err != nil {
		return shoppingListPending{}, err
	}
	p := shoppingListPending{
		ProductID: productID,
		Quantity:  total,
	}
	if purchased.Valid && purchased.String != "" {
		v := purchased.String
		p.PurchasedOnDate = &v
	}
	return p, nil
}

func (s *Server) handleListShoppingList(w http.ResponseWriter, r *http.Request) {
	products, err := s.loadProducts(r.Context(), "")
	if err != nil {
		writeInternalError(w, "shopping list load products", err)
		return
	}
	pending, err := s.loadPendingShoppingList(r.Context())
	if err != nil {
		writeInternalError(w, "shopping list load cart", err)
		return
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

	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

// normalizeRequestedQuantity validates the shared 1..maxBatchQuantity domain.
func normalizeRequestedQuantity(quantity int) bool {
	return quantity >= 1 && quantity <= maxBatchQuantity
}

func (s *Server) shoppingListItem(ctx context.Context, productID int64) (ShoppingListItem, error) {
	p, err := s.getProductByID(ctx, productID)
	if err != nil {
		return ShoppingListItem{}, err
	}
	pending, err := s.loadPendingForProduct(ctx, productID)
	if err != nil {
		return ShoppingListItem{}, err
	}
	return buildShoppingListItem(*p, pending), nil
}

type shoppingListCheckInput struct {
	checked         bool
	quantity        *int
	purchasedOnDate *string
}

func parseShoppingListCheckInput(raw map[string]json.RawMessage) (shoppingListCheckInput, error) {
	var in shoppingListCheckInput

	rawChecked, ok := raw["checked"]
	if !ok {
		return in, errors.New("checked is required")
	}
	if err := json.Unmarshal(rawChecked, &in.checked); err != nil {
		return in, errors.New("checked must be a boolean")
	}

	if rawQty, ok := raw["quantity"]; ok {
		var n json.Number
		if err := json.Unmarshal(rawQty, &n); err != nil {
			return in, errors.New("quantity must be an integer")
		}
		v, err := n.Int64()
		if err != nil {
			return in, errors.New("quantity must be an integer")
		}
		qty := int(v)
		if !normalizeRequestedQuantity(qty) {
			return in, errors.New("quantity must be between 1 and 500")
		}
		in.quantity = &qty
	}

	if rawDate, ok := raw["purchased_on_date"]; ok {
		var date string
		if err := json.Unmarshal(rawDate, &date); err != nil {
			return in, errors.New("purchased_on_date must be YYYY-MM-DD")
		}
		if date == "" {
			return in, errors.New("purchased_on_date must be YYYY-MM-DD")
		}
		if _, err := domain.ParseDate(date); err != nil {
			return in, errors.New("purchased_on_date must be YYYY-MM-DD")
		}
		in.purchasedOnDate = &date
	}

	return in, nil
}

func (s *Server) handleCheckShoppingListProduct(w http.ResponseWriter, r *http.Request) {
	productID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid product id")
		return
	}

	var raw map[string]json.RawMessage
	if !decodeJSON(w, r, &raw) {
		return
	}
	in, err := parseShoppingListCheckInput(raw)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}

	ctx := r.Context()
	product, err := s.getProductByID(ctx, productID)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "product not found")
		return
	}
	if err != nil {
		writeInternalError(w, "shopping list check load product", err)
		return
	}

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		writeInternalError(w, "shopping list check begin tx", err)
		return
	}
	defer tx.Rollback()

	now := db.NowUTC()
	if !in.checked {
		if _, err := tx.ExecContext(ctx, `DELETE FROM shopping_cart_items WHERE product_id = ?`, productID); err != nil {
			writeInternalError(w, "shopping list uncheck delete cart", err)
			return
		}
		if err := tx.Commit(); err != nil {
			writeInternalError(w, "shopping list check commit", err)
			return
		}
		s.publishShoppingChanged("shopping_updated")
		item, err := s.shoppingListItem(ctx, productID)
		if err != nil {
			writeInternalError(w, "shopping list check reload", err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"item": item})
		return
	}

	rows, err := tx.QueryContext(ctx, `
		SELECT id
		FROM shopping_cart_items
		WHERE product_id = ?
		ORDER BY details_confirmed ASC, id ASC
	`, productID)
	if err != nil {
		writeInternalError(w, "shopping list check load cart rows", err)
		return
	}
	var existingIDs []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			writeInternalError(w, "shopping list check scan cart row", err)
			return
		}
		existingIDs = append(existingIDs, id)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		writeInternalError(w, "shopping list check iterate cart rows", err)
		return
	}
	rows.Close()

	if len(existingIDs) == 0 {
		qty := shoppingListBaseNeed(*product)
		if qty < 1 {
			qty = 1
		}
		if in.quantity != nil {
			qty = *in.quantity
		}
		date := todayUTC().Format(domain.DateLayout)
		if in.purchasedOnDate != nil {
			date = *in.purchasedOnDate
		}
		var creator any
		if u := auth.UserFromContext(ctx); u != nil {
			creator = u.ID
		}
		var isFreezer int
		_ = tx.QueryRowContext(ctx, `SELECT is_freezer FROM locations WHERE id = ?`, product.DefaultLocationID).Scan(&isFreezer)
		printMode := product.LabelPrintMode
		if printMode == "" {
			printMode = "per_item"
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO shopping_cart_items (
				product_id, quantity, purchased_on_date, going_to_freezer,
				label_print_mode, details_confirmed, added_by_user_id, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)
		`, productID, qty, date, isFreezer, printMode, creator, now, now); err != nil {
			writeInternalError(w, "shopping list check insert cart", err)
			return
		}
	} else {
		if in.quantity != nil {
			if _, err := tx.ExecContext(ctx, `
				UPDATE shopping_cart_items SET quantity = ?, updated_at = ? WHERE id = ?
			`, *in.quantity, now, existingIDs[0]); err != nil {
				writeInternalError(w, "shopping list check update quantity", err)
				return
			}
			for _, extraID := range existingIDs[1:] {
				if _, err := tx.ExecContext(ctx, `DELETE FROM shopping_cart_items WHERE id = ?`, extraID); err != nil {
					writeInternalError(w, "shopping list check collapse rows", err)
					return
				}
			}
		}
		if in.purchasedOnDate != nil {
			if _, err := tx.ExecContext(ctx, `
				UPDATE shopping_cart_items SET purchased_on_date = ?, updated_at = ? WHERE product_id = ?
			`, *in.purchasedOnDate, now, productID); err != nil {
				writeInternalError(w, "shopping list check update purchase date", err)
				return
			}
		}
	}

	if err := tx.Commit(); err != nil {
		writeInternalError(w, "shopping list check commit", err)
		return
	}

	s.publishShoppingChanged("shopping_updated")
	item, err := s.shoppingListItem(ctx, productID)
	if err != nil {
		writeInternalError(w, "shopping list check reload", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"item": item})
}

type shoppingListAddInput struct {
	ProductID       *int64 `json:"product_id"`
	Name            string `json:"name"`
	CategoryID      int64  `json:"category_id"`
	DefaultLocation int64  `json:"default_location_id"`
	MinimumValue    *int   `json:"minimum_value"`
	Quantity        *int   `json:"quantity"`
}

func pinProductToShoppingListTx(ctx context.Context, tx *sql.Tx, productID int64, quantity *int, now string) error {
	if quantity != nil {
		_, err := tx.ExecContext(ctx, `
			UPDATE products
			SET manually_added_to_shopping_list = 1, shopping_list_quantity = ?, updated_at = ?
			WHERE id = ?
		`, *quantity, now, productID)
		return err
	}
	_, err := tx.ExecContext(ctx, `
		UPDATE products SET manually_added_to_shopping_list = 1, updated_at = ?
		WHERE id = ? AND manually_added_to_shopping_list != 1
	`, now, productID)
	return err
}

func (s *Server) handleAddShoppingListProduct(w http.ResponseWriter, r *http.Request) {
	var req shoppingListAddInput
	if !decodeJSON(w, r, &req) {
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	hasProduct := req.ProductID != nil
	hasName := req.Name != ""
	if hasProduct == hasName {
		writeError(w, http.StatusUnprocessableEntity, "provide exactly one of product_id or name")
		return
	}
	if hasProduct && *req.ProductID <= 0 {
		writeError(w, http.StatusUnprocessableEntity, "product_id must be positive")
		return
	}
	if req.Quantity != nil && !normalizeRequestedQuantity(*req.Quantity) {
		writeError(w, http.StatusUnprocessableEntity, "quantity must be between 1 and 500")
		return
	}

	ctx := r.Context()
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		writeInternalError(w, "shopping list add begin tx", err)
		return
	}
	defer tx.Rollback()

	now := db.NowUTC()
	status := http.StatusOK
	created := false
	var resolvedProductID int64

	if hasProduct {
		resolvedProductID = *req.ProductID
		var exists int64
		if err := tx.QueryRowContext(ctx, `SELECT id FROM products WHERE id = ?`, *req.ProductID).Scan(&exists); errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "product not found")
			return
		} else if err != nil {
			writeInternalError(w, "shopping list add load product", err)
			return
		}
		if err := pinProductToShoppingListTx(ctx, tx, *req.ProductID, req.Quantity, now); err != nil {
			writeInternalError(w, "shopping list add pin product", err)
			return
		}
	} else {
		if req.CategoryID < 0 || req.DefaultLocation < 0 {
			writeError(w, http.StatusUnprocessableEntity, "invalid category_id or default_location_id")
			return
		}
		existingID, _, found, err := s.findProductByNormalizedName(ctx, tx, req.Name, 0)
		if err != nil {
			writeInternalError(w, "shopping list add name lookup", err)
			return
		}
		if found {
			resolvedProductID = existingID
			if err := pinProductToShoppingListTx(ctx, tx, existingID, req.Quantity, now); err != nil {
				writeInternalError(w, "shopping list add pin existing name", err)
				return
			}
		} else {
			if req.CategoryID <= 0 || req.DefaultLocation <= 0 {
				writeError(w, http.StatusUnprocessableEntity, "category_id and default_location_id are required to create a product")
				return
			}
			var count int
			if err := tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM categories WHERE id = ?`, req.CategoryID).Scan(&count); err != nil {
				writeInternalError(w, "shopping list add check category", err)
				return
			}
			if count == 0 {
				writeError(w, http.StatusUnprocessableEntity, "category_id does not exist")
				return
			}
			if err := tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM locations WHERE id = ?`, req.DefaultLocation).Scan(&count); err != nil {
				writeInternalError(w, "shopping list add check location", err)
				return
			}
			if count == 0 {
				writeError(w, http.StatusUnprocessableEntity, "default_location_id does not exist")
				return
			}

			product := productInput{
				Name:                        req.Name,
				CategoryID:                  req.CategoryID,
				DefaultLocationID:           req.DefaultLocation,
				MinimumValue:                req.MinimumValue,
				LabelPrintMode:              "per_item",
				ManuallyAddedToShoppingList: true,
			}
			if err := product.validate(); err != nil {
				writeError(w, http.StatusUnprocessableEntity, err.Error())
				return
			}
			newID, err := s.insertProduct(ctx, tx, product)
			if err != nil {
				writeError(w, http.StatusUnprocessableEntity, "unable to create product")
				return
			}
			resolvedProductID = newID
			if req.Quantity != nil {
				if err := pinProductToShoppingListTx(ctx, tx, newID, req.Quantity, now); err != nil {
					writeInternalError(w, "shopping list add set quantity", err)
					return
				}
			}
			status = http.StatusCreated
			created = true
		}
	}

	if err := tx.Commit(); err != nil {
		writeInternalError(w, "shopping list add commit", err)
		return
	}

	s.publishShoppingChanged("shopping_updated")
	item, err := s.shoppingListItem(ctx, resolvedProductID)
	if err != nil {
		writeInternalError(w, "shopping list add load item", err)
		return
	}
	writeJSON(w, status, map[string]any{"item": item, "created": created})
}

func (s *Server) handlePutAwayShoppingListProduct(w http.ResponseWriter, r *http.Request) {
	productID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid product id")
		return
	}

	var req struct {
		Quantity             *int    `json:"quantity"`
		LocationID           *int64  `json:"location_id"`
		SetAsDefaultLocation bool    `json:"set_as_default_location"`
		PurchasedOnDate      *string `json:"purchased_on_date"`
		DueOnDate            *string `json:"due_on_date"`
		Notes                *string `json:"notes"`
		LabelPrintMode       *string `json:"label_print_mode"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}

	ctx := r.Context()
	product, err := s.getProductByID(ctx, productID)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "product not found")
		return
	}
	if err != nil {
		writeInternalError(w, "put away load product", err)
		return
	}

	snapshot, err := s.loadPendingForProduct(ctx, productID)
	if err != nil {
		writeInternalError(w, "put away load cart", err)
		return
	}
	if snapshot.Quantity <= 0 {
		writeError(w, http.StatusConflict, "no pending quantity to put away")
		return
	}

	requestQuantity := snapshot.Quantity
	if req.Quantity != nil {
		if *req.Quantity < 1 || *req.Quantity > maxBatchQuantity {
			writeError(w, http.StatusUnprocessableEntity, "quantity must be between 1 and 500")
			return
		}
		if *req.Quantity > snapshot.Quantity {
			writeError(w, http.StatusUnprocessableEntity, "quantity exceeds pending quantity")
			return
		}
		requestQuantity = *req.Quantity
	}

	locationID := product.DefaultLocationID
	if req.LocationID != nil {
		if *req.LocationID <= 0 {
			writeError(w, http.StatusUnprocessableEntity, "invalid location_id")
			return
		}
		var count int
		if err := s.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM locations WHERE id = ?`, *req.LocationID).Scan(&count); err != nil {
			writeInternalError(w, "put away check location", err)
			return
		}
		if count == 0 {
			writeError(w, http.StatusUnprocessableEntity, "location_id does not exist")
			return
		}
		locationID = *req.LocationID
	}

	purchDate := todayUTC()
	if req.PurchasedOnDate != nil {
		if *req.PurchasedOnDate == "" {
			writeError(w, http.StatusUnprocessableEntity, "purchased_on_date must be YYYY-MM-DD")
			return
		}
		parsed, err := domain.ParseDate(*req.PurchasedOnDate)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, "purchased_on_date must be YYYY-MM-DD")
			return
		}
		purchDate = *parsed
	} else if snapshot.PurchasedOnDate != nil && *snapshot.PurchasedOnDate != "" {
		parsed, err := domain.ParseDate(*snapshot.PurchasedOnDate)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, "pending purchase date is invalid")
			return
		}
		purchDate = *parsed
	}
	purchStr := purchDate.Format(domain.DateLayout)

	var dueStr *string
	if req.DueOnDate != nil && *req.DueOnDate != "" {
		if _, err := domain.ParseDate(*req.DueOnDate); err != nil {
			writeError(w, http.StatusUnprocessableEntity, "due_on_date must be YYYY-MM-DD")
			return
		}
		dueStr = req.DueOnDate
	} else {
		dueStr = s.computeProductDueDate(ctx, product, purchDate)
	}

	mode := product.LabelPrintMode
	if req.LabelPrintMode != nil {
		switch *req.LabelPrintMode {
		case "none", "single", "per_item":
			mode = *req.LabelPrintMode
		default:
			writeError(w, http.StatusUnprocessableEntity, "invalid label_print_mode")
			return
		}
	}

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		writeInternalError(w, "put away begin tx", err)
		return
	}
	defer tx.Rollback()

	now := db.NowUTC()
	rows, err := tx.QueryContext(ctx, `
		SELECT id, quantity, variant_id, store_id, item_price_cents
		FROM shopping_cart_items
		WHERE product_id = ?
		ORDER BY details_confirmed ASC, id ASC
	`, productID)
	if err != nil {
		writeInternalError(w, "put away reread cart", err)
		return
	}
	type cartSlice struct {
		id             int64
		qty            int
		variantID      *int64
		storeID        *int64
		itemPriceCents *int64
	}
	var slices []cartSlice
	txTotal := 0
	for rows.Next() {
		var sl cartSlice
		var varID, storeID, itemPrice sql.NullInt64
		if err := rows.Scan(&sl.id, &sl.qty, &varID, &storeID, &itemPrice); err != nil {
			rows.Close()
			writeInternalError(w, "put away scan cart", err)
			return
		}
		sl.variantID = nullInt64Ptr(varID)
		sl.storeID = nullInt64Ptr(storeID)
		sl.itemPriceCents = nullInt64Ptr(itemPrice)
		txTotal += sl.qty
		slices = append(slices, sl)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		writeInternalError(w, "put away iterate cart", err)
		return
	}
	rows.Close()

	if txTotal <= 0 {
		writeError(w, http.StatusConflict, "no pending quantity to put away")
		return
	}
	if requestQuantity > txTotal {
		writeError(w, http.StatusUnprocessableEntity, "quantity exceeds pending quantity")
		return
	}

	var createdIDs []int64
	remainingToPutAway := requestQuantity
	for _, sl := range slices {
		if remainingToPutAway <= 0 {
			break
		}
		take := sl.qty
		if take > remainingToPutAway {
			take = remainingToPutAway
		}
		ids, err := s.insertItemsTx(ctx, tx, productID, nil, sl.variantID, &locationID, sl.storeID, sl.itemPriceCents, purchStr, dueStr, req.Notes, domain.Measurement{}, take, now)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, "unable to create item")
			return
		}
		createdIDs = append(createdIDs, ids...)
		if take == sl.qty {
			if _, err := tx.ExecContext(ctx, `DELETE FROM shopping_cart_items WHERE id = ?`, sl.id); err != nil {
				writeInternalError(w, "put away delete cart row", err)
				return
			}
		} else {
			if _, err := tx.ExecContext(ctx, `
				UPDATE shopping_cart_items SET quantity = ?, updated_at = ? WHERE id = ?
			`, sl.qty-take, now, sl.id); err != nil {
				writeInternalError(w, "put away decrement cart row", err)
				return
			}
		}
		remainingToPutAway -= take
	}
	remaining := txTotal - requestQuantity

	if req.SetAsDefaultLocation && req.LocationID != nil && locationID != product.DefaultLocationID {
		if _, err := tx.ExecContext(ctx, `
			UPDATE products SET default_location_id = ?, manually_added_to_shopping_list = 0, shopping_list_quantity = NULL, updated_at = ?
			WHERE id = ?
		`, locationID, now, productID); err != nil {
			writeInternalError(w, "put away update default location", err)
			return
		}
	} else {
		if _, err := tx.ExecContext(ctx, `
			UPDATE products SET manually_added_to_shopping_list = 0, shopping_list_quantity = NULL, updated_at = ?
			WHERE id = ?
		`, now, productID); err != nil {
			writeInternalError(w, "put away clear manual flag", err)
			return
		}
	}

	if err := tx.Commit(); err != nil {
		writeInternalError(w, "put away commit", err)
		return
	}

	s.publishShoppingChanged("shopping_updated")
	s.publishInventoryChanged()

	created := make([]Item, 0, len(createdIDs))
	for _, id := range createdIDs {
		if it, err := s.getItemByID(ctx, id); err == nil {
			created = append(created, *it)
		}
	}
	warnings := s.printBatchForPurchase(ctx, r, product, created, mode)
	pdfURLs := s.purchasePDFURLs(ctx, product, created, mode)

	writeJSON(w, http.StatusOK, map[string]any{
		"items":                      created,
		"print_warnings":             warnings,
		"pdf_urls":                   pdfURLs,
		"remaining_pending_quantity": remaining,
	})
}

func (s *Server) handleRemoveShoppingListProduct(w http.ResponseWriter, r *http.Request) {
	productID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid product id")
		return
	}

	ctx := r.Context()
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		writeInternalError(w, "shopping list remove begin tx", err)
		return
	}
	defer tx.Rollback()

	var exists int64
	if err := tx.QueryRowContext(ctx, `SELECT id FROM products WHERE id = ?`, productID).Scan(&exists); errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "product not found")
		return
	} else if err != nil {
		writeInternalError(w, "shopping list remove load product", err)
		return
	}

	if _, err := tx.ExecContext(ctx, `DELETE FROM shopping_cart_items WHERE product_id = ?`, productID); err != nil {
		writeInternalError(w, "shopping list remove delete cart", err)
		return
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE products SET manually_added_to_shopping_list = 0, shopping_list_quantity = NULL, updated_at = ?
		WHERE id = ?
	`, db.NowUTC(), productID); err != nil {
		writeInternalError(w, "shopping list remove clear manual", err)
		return
	}

	if err := tx.Commit(); err != nil {
		writeInternalError(w, "shopping list remove commit", err)
		return
	}

	s.publishShoppingChanged("shopping_updated")
	item, err := s.shoppingListItem(ctx, productID)
	if err != nil {
		writeInternalError(w, "shopping list remove reload", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":            true,
		"still_on_list": item.OnShoppingList,
		"reason":        item.Reason,
	})
}
