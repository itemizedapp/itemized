package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"itemized/internal/auth"
	"itemized/internal/db"
	"itemized/internal/domain"
	"itemized/internal/llm"
	"itemized/internal/printer"
)

var (
	qrPathRegex = regexp.MustCompile(`(?i)/go/([ipl])/([0-9a-f-]+)(?:[/?#]|$)`)
	uuidRegex   = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
)

// --- Unified Scan Resolution ---

func (s *Server) handleScanResolve(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Input string `json:"input"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	raw := strings.TrimSpace(req.Input)
	if raw == "" {
		writeError(w, http.StatusUnprocessableEntity, "input is required")
		return
	}

	ctx := r.Context()

	// 1. Check for /go/{i,p,l}/{id-or-uuid} on any hostname
	if m := qrPathRegex.FindStringSubmatch(raw); len(m) == 3 {
		kindCode := strings.ToLower(m[1])
		token := m[2]
		switch kindCode {
		case "i":
			if it, err := s.resolveItemByToken(ctx, token); err == nil {
				items := []Item{*it}
				if fErr := s.hydrateScanItemForecasts(ctx, items); fErr != nil {
					writeInternalError(w, "scan partial stock error", fErr)
					return
				}
				it.DepletionForecast = items[0].DepletionForecast
				p, _ := s.getProductByID(ctx, it.ProductID)
				writeJSON(w, http.StatusOK, map[string]any{
					"kind":    "item",
					"item":    it,
					"product": p,
				})
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"kind": "unknown", "input": raw})
			return
		case "p":
			if p, err := s.resolveProductByToken(ctx, token); err == nil {
				items, _ := s.listItemsByProduct(ctx, p.ID, false)
				if fErr := s.hydrateScanItemForecasts(ctx, items); fErr != nil {
					writeInternalError(w, "scan partial stock error", fErr)
					return
				}
				writeJSON(w, http.StatusOK, map[string]any{
					"kind":    "product",
					"product": p,
					"items":   items,
				})
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"kind": "unknown", "input": raw})
			return
		case "l":
			if loc, err := s.resolveLocationByToken(ctx, token); err == nil {
				items, _ := s.listItemsByLocation(ctx, loc.ID)
				if fErr := s.hydrateScanItemForecasts(ctx, items); fErr != nil {
					writeInternalError(w, "scan partial stock error", fErr)
					return
				}
				writeJSON(w, http.StatusOK, map[string]any{
					"kind":     "location",
					"location": loc,
					"items":    items,
				})
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"kind": "unknown", "input": raw})
			return
		}
	}

	// 2. Bare UUID fallback across items -> products -> locations
	if uuidRegex.MatchString(raw) {
		if it, err := s.resolveItemByToken(ctx, raw); err == nil {
			items := []Item{*it}
			if fErr := s.hydrateScanItemForecasts(ctx, items); fErr != nil {
				writeInternalError(w, "scan partial stock error", fErr)
				return
			}
			it.DepletionForecast = items[0].DepletionForecast
			p, _ := s.getProductByID(ctx, it.ProductID)
			writeJSON(w, http.StatusOK, map[string]any{"kind": "item", "item": it, "product": p})
			return
		}
		if p, err := s.resolveProductByToken(ctx, raw); err == nil {
			items, _ := s.listItemsByProduct(ctx, p.ID, false)
			if fErr := s.hydrateScanItemForecasts(ctx, items); fErr != nil {
				writeInternalError(w, "scan partial stock error", fErr)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"kind": "product", "product": p, "items": items})
			return
		}
		if loc, err := s.resolveLocationByToken(ctx, raw); err == nil {
			items, _ := s.listItemsByLocation(ctx, loc.ID)
			if fErr := s.hydrateScanItemForecasts(ctx, items); fErr != nil {
				writeInternalError(w, "scan partial stock error", fErr)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"kind": "location", "location": loc, "items": items})
			return
		}
	}

	// 3. Retail barcode lookup in barcodes table (exact match first, then equivalent GTIN/UPC/EAN forms)
	for _, candidate := range retailBarcodeCandidates(raw) {
		var b Barcode
		var productID int64
		var variantName string
		var volV, wtV, lenV, cntV sql.NullFloat64
		var volU, wtU, lenU, cntU sql.NullString
		err := s.DB.QueryRowContext(ctx, `
			SELECT b.id, b.variant_id, b.barcode, b.default_quantity, b.created_at, b.updated_at,
			       v.product_id, v.name,
			       v.volume_value, v.volume_unit, v.weight_value, v.weight_unit,
			       v.length_value, v.length_unit, v.count_value, v.count_unit
			FROM barcodes b
			JOIN variants v ON v.id = b.variant_id
			WHERE b.barcode = ?
		`, candidate).Scan(
			&b.ID, &b.VariantID, &b.Barcode, &b.DefaultQuantity, &b.CreatedAt, &b.UpdatedAt,
			&productID, &variantName,
			&volV, &volU, &wtV, &wtU, &lenV, &lenU, &cntV, &cntU,
		)
		if err == nil {
			p, _ := s.getProductByID(ctx, productID)
			items, _ := s.listItemsByProduct(ctx, productID, false)
			if fErr := s.hydrateScanItemForecasts(ctx, items); fErr != nil {
				writeInternalError(w, "scan partial stock error", fErr)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{
				"kind":         "barcode",
				"barcode":      b,
				"variant_id":   b.VariantID,
				"variant_name": variantName,
				"variant": map[string]any{
					"id":           b.VariantID,
					"product_id":   productID,
					"name":         variantName,
					"volume_value": nullFloatPtr(volV),
					"volume_unit":  nullStrPtr(volU),
					"weight_value": nullFloatPtr(wtV),
					"weight_unit":  nullStrPtr(wtU),
					"length_value": nullFloatPtr(lenV),
					"length_unit":  nullStrPtr(lenU),
					"count_value":  nullFloatPtr(cntV),
					"count_unit":   nullStrPtr(cntU),
				},
				"product": p,
				"items":   items,
			})
			return
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"kind":    "unknown",
		"barcode": raw,
	})
}

func (s *Server) hydrateScanItemForecasts(ctx context.Context, items []Item) error {
	seen := make(map[int64]struct{})
	var productIDs []int64
	for _, it := range items {
		if !it.TrackPartialStock || it.ConsumedOnDate != nil {
			continue
		}
		if _, ok := seen[it.ProductID]; !ok {
			seen[it.ProductID] = struct{}{}
			productIDs = append(productIDs, it.ProductID)
		}
	}
	if len(productIDs) == 0 {
		return nil
	}
	pfMap, err := db.LoadPartialStockForecasts(ctx, s.DB, productIDs, todayUTC())
	if err != nil {
		return err
	}
	for i := range items {
		if !items[i].TrackPartialStock || items[i].ConsumedOnDate != nil {
			continue
		}
		if pf := pfMap[items[i].ProductID]; pf != nil {
			items[i].DepletionForecast = pf.ItemForecasts[items[i].ID]
		}
	}
	return nil
}

func isASCIIAllDigits(s string) bool {
	if s == "" {
		return false
	}
	for i := 0; i < len(s); i++ {
		if s[i] < '0' || s[i] > '9' {
			return false
		}
	}
	return true
}

// retailBarcodeCandidates returns ordered candidate barcode strings to look up
// in the barcodes table: exact trimmed input first, followed by leading-zero
// equivalent GTIN/UPC/EAN forms for 11-14 digit numeric retail barcodes.
func retailBarcodeCandidates(raw string) []string {
	candidates := []string{raw}
	if len(raw) < 11 || len(raw) > 14 || !isASCIIAllDigits(raw) {
		return candidates
	}
	trimmed := strings.TrimLeft(raw, "0")
	if trimmed == "" {
		return candidates
	}
	seen := map[string]bool{raw: true}
	add := func(s string) {
		if s != "" && !seen[s] {
			seen[s] = true
			candidates = append(candidates, s)
		}
	}
	for _, targetLen := range []int{12, 13, 14} {
		if len(trimmed) <= targetLen {
			add(strings.Repeat("0", targetLen-len(trimmed)) + trimmed)
		}
	}
	if len(trimmed) >= 6 {
		add(trimmed)
	}
	return candidates
}

func (s *Server) resolveItemByToken(ctx context.Context, token string) (*Item, error) {
	if id, err := strconv.ParseInt(token, 10, 64); err == nil {
		return s.getItemByID(ctx, id)
	}
	var id int64
	if err := s.DB.QueryRowContext(ctx, `SELECT id FROM items WHERE legacy_uuid = ?`, strings.ToLower(token)).Scan(&id); err != nil {
		return nil, err
	}
	return s.getItemByID(ctx, id)
}

func (s *Server) resolveProductByToken(ctx context.Context, token string) (*Product, error) {
	id, err := s.resolveProductIDByToken(ctx, token)
	if err != nil {
		return nil, err
	}
	return s.getProductByID(ctx, id)
}

func (s *Server) resolveLocationByToken(ctx context.Context, token string) (*Location, error) {
	_, byID, err := s.listAllLocations(ctx)
	if err != nil {
		return nil, err
	}
	if id, err := strconv.ParseInt(token, 10, 64); err == nil {
		if l, ok := byID[id]; ok {
			return &l, nil
		}
		return nil, sql.ErrNoRows
	}
	var id int64
	if err := s.DB.QueryRowContext(ctx, `SELECT id FROM locations WHERE legacy_uuid = ?`, strings.ToLower(token)).Scan(&id); err != nil {
		return nil, err
	}
	if l, ok := byID[id]; ok {
		return &l, nil
	}
	return nil, sql.ErrNoRows
}

// --- Purchase Workflow ---

type purchaseWorkflowRequest struct {
	ProductID            *int64         `json:"product_id"`
	NewProduct           *productInput  `json:"new_product"`
	Name                 *string        `json:"name"`
	VariantID            *int64         `json:"variant_id"`
	VariantName          string         `json:"variant_name"`
	VariantVolumeValue   *float64       `json:"variant_volume_value"`
	VariantVolumeUnit    *string        `json:"variant_volume_unit"`
	VariantWeightValue   *float64       `json:"variant_weight_value"`
	VariantWeightUnit    *string        `json:"variant_weight_unit"`
	VariantLengthValue   *float64       `json:"variant_length_value"`
	VariantLengthUnit    *string        `json:"variant_length_unit"`
	VariantCountValue    *float64       `json:"variant_count_value"`
	VariantCountUnit     *string        `json:"variant_count_unit"`
	Barcode              string         `json:"barcode"`
	BarcodeQuantity      int            `json:"barcode_quantity"`
	SecondBarcode        string         `json:"second_barcode"`
	SecondBarcodeQty     int            `json:"second_barcode_quantity"`
	LocationID           *int64         `json:"location_id"`
	SetAsDefaultLocation bool           `json:"set_as_default_location"`
	StoreID              *int64         `json:"store_id"`
	PriceCents           *int64         `json:"price_cents"`
	PurchasedOnDate      *string        `json:"purchased_on_date"`
	DueOnDate            *string        `json:"due_on_date"`
	Quantity             int            `json:"quantity"`
	Notes                *string        `json:"notes"`
	VolumeValue          *float64       `json:"volume_value"`
	VolumeUnit           *string        `json:"volume_unit"`
	WeightValue          *float64       `json:"weight_value"`
	WeightUnit           *string        `json:"weight_unit"`
	LengthValue          *float64       `json:"length_value"`
	LengthUnit           *string        `json:"length_unit"`
	CountValue           *float64       `json:"count_value"`
	CountUnit            *string        `json:"count_unit"`
	CustomFields         map[string]any `json:"custom_fields,omitempty"`
	VariantCustomFields  map[string]any `json:"variant_custom_fields,omitempty"`
	LabelPrintMode       string         `json:"label_print_mode"`
}

func (s *Server) validatePurchaseWorkflowRequest(ctx context.Context, req *purchaseWorkflowRequest) (domain.Measurement, error) {
	if req.ProductID == nil && req.NewProduct == nil {
		return domain.Measurement{}, errors.New("product_id or new_product is required")
	}
	if req.NewProduct != nil {
		if req.NewProduct.CategoryID > 0 || req.NewProduct.DefaultLocationID < 0 {
			resolvedLocID, err := resolveProductDefaultLocationTx(ctx, s.DB, req.NewProduct.CategoryID, req.NewProduct.DefaultLocationID)
			if err != nil {
				return domain.Measurement{}, err
			}
			req.NewProduct.DefaultLocationID = resolvedLocID
		}
		if err := req.NewProduct.validateWithDefault(s.defaultLabelPrintMode(ctx)); err != nil {
			return domain.Measurement{}, err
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
		return domain.Measurement{}, err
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
		return domain.Measurement{}, err
	}
	if req.Quantity <= 0 {
		req.Quantity = 1
	}
	if req.Quantity > maxBatchQuantity {
		return domain.Measurement{}, fmt.Errorf("quantity cannot exceed %d", maxBatchQuantity)
	}
	if err := validateOptionalStoreAndPrice(ctx, s.DB, req.StoreID, req.PriceCents); err != nil {
		return domain.Measurement{}, err
	}
	return itemMeasurement, nil
}

func (s *Server) resolveOrCreatePurchaseProductTx(ctx context.Context, tx *sql.Tx, req *purchaseWorkflowRequest, now string) (int64, int64, map[string]any, int, string) {
	if req.ProductID != nil && *req.ProductID > 0 {
		productID := *req.ProductID
		var prodCatID int64
		if err := tx.QueryRowContext(ctx, `SELECT category_id FROM products WHERE id = ?`, productID).Scan(&prodCatID); err != nil {
			return 0, 0, nil, http.StatusNotFound, "product not found"
		}
		return productID, prodCatID, nil, 0, ""
	}
	prodCatID := req.NewProduct.CategoryID
	prodCFOps, err := s.prepareCustomFieldOps(ctx, tx, prodCatID, "product_custom_field_values", "product_id", 0, customFieldScopeProduct, req.NewProduct.CustomFields)
	if err != nil {
		return 0, 0, nil, http.StatusUnprocessableEntity, err.Error()
	}
	if err := s.validateRequiredCustomFields(ctx, tx, prodCatID, "product_custom_field_values", "product_id", 0, 0, customFieldScopeProduct, prodCFOps); err != nil {
		return 0, 0, nil, http.StatusUnprocessableEntity, err.Error()
	}
	if existingID, existingName, found, err := s.findProductByNormalizedName(ctx, tx, req.NewProduct.Name, 0); err != nil {
		return 0, 0, nil, http.StatusInternalServerError, err.Error()
	} else if found {
		return 0, 0, map[string]any{
			"error": fmt.Sprintf("A product named %q already exists.", existingName),
			"existing_product": map[string]any{
				"id":   existingID,
				"name": existingName,
			},
		}, http.StatusConflict, ""
	}
	productID, err := s.insertProduct(ctx, tx, *req.NewProduct)
	if err != nil {
		return 0, 0, nil, http.StatusUnprocessableEntity, "unable to create product"
	}
	if len(prodCFOps) > 0 {
		if _, err := applyCustomFieldOpsTx(ctx, tx, "product_custom_field_values", "product_id", productID, prodCFOps, now); err != nil {
			return 0, 0, nil, http.StatusUnprocessableEntity, err.Error()
		}
	}
	return productID, prodCatID, nil, 0, ""
}

func (s *Server) insertPurchasedItemsTx(ctx context.Context, tx *sql.Tx, productID int64, variantID *int64, req *purchaseWorkflowRequest, itemMeasurement domain.Measurement, itemCFOps []customFieldOp, purchDate time.Time, now string) ([]int64, string, int, string) {
	var defaultLocID int64
	var defaultPrintMode string
	if err := tx.QueryRowContext(ctx, `SELECT default_location_id, label_print_mode FROM products WHERE id = ?`, productID).Scan(&defaultLocID, &defaultPrintMode); err != nil {
		return nil, "", http.StatusNotFound, "product not found"
	}
	locID := defaultLocID
	if req.LocationID != nil && *req.LocationID > 0 {
		locID = *req.LocationID
	}

	purchStr := purchDate.Format(domain.DateLayout)
	itemName := trimOptionalString(req.Name)
	effectiveDue := req.DueOnDate
	if effectiveDue == nil || *effectiveDue == "" {
		if prodForDue, err := s.getProductByIDWith(ctx, tx, productID); err == nil && prodForDue != nil && !prodForDue.DisableDueDate {
			effectiveDue = s.computeProductDueDateWith(ctx, tx, prodForDue, purchDate)
		}
	}

	var createdIDs []int64
	for i := 0; i < req.Quantity; i++ {
		insertArgs := append([]any{productID, itemName, variantID, locID, req.StoreID, req.PriceCents, purchStr, effectiveDue, trimOptionalString(req.Notes)}, measurementArgs(itemMeasurement)...)
		insertArgs = append(insertArgs, now, now)
		res, err := tx.ExecContext(ctx, `
			INSERT INTO items (product_id, name, variant_id, location_id, store_id, price_cents, purchased_on_date, due_on_date, notes,
				volume_value, volume_unit, weight_value, weight_unit, length_value, length_unit, count_value, count_unit,
				created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, insertArgs...)
		if err != nil {
			return nil, "", http.StatusUnprocessableEntity, "unable to create item"
		}
		id, _ := res.LastInsertId()
		if len(itemCFOps) > 0 {
			if _, err := applyCustomFieldOpsTx(ctx, tx, "item_custom_field_values", "item_id", id, itemCFOps, now); err != nil {
				return nil, "", http.StatusUnprocessableEntity, err.Error()
			}
		}
		createdIDs = append(createdIDs, id)
	}

	if req.SetAsDefaultLocation && req.ProductID != nil && *req.ProductID > 0 && req.LocationID != nil && locID != defaultLocID {
		if _, err := tx.ExecContext(ctx, `UPDATE products SET default_location_id = ?, updated_at = ? WHERE id = ? AND default_location_id != ?`, locID, now, productID, locID); err != nil {
			return nil, "", http.StatusInternalServerError, err.Error()
		}
	}
	if _, err := tx.ExecContext(ctx, `UPDATE products SET manually_added_to_shopping_list = 0, shopping_list_quantity = NULL, updated_at = ? WHERE id = ? AND (manually_added_to_shopping_list != 0 OR shopping_list_quantity IS NOT NULL)`, now, productID); err != nil {
		return nil, "", http.StatusInternalServerError, err.Error()
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM shopping_cart_items WHERE product_id = ?`, productID); err != nil {
		return nil, "", http.StatusInternalServerError, err.Error()
	}
	return createdIDs, defaultPrintMode, 0, ""
}

func (s *Server) handlePurchaseWorkflow(w http.ResponseWriter, r *http.Request) {
	var req purchaseWorkflowRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	itemMeasurement, err := s.validatePurchaseWorkflowRequest(r.Context(), &req)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}

	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		writeInternalError(w, "purchase begin tx", err)
		return
	}
	defer tx.Rollback()

	now := db.NowUTC()
	productID, prodCatID, conflictResp, status, msg := s.resolveOrCreatePurchaseProductTx(r.Context(), tx, &req, now)
	if status != 0 {
		switch {
		case conflictResp != nil:
			writeJSON(w, status, conflictResp)
		case status == http.StatusInternalServerError:
			writeInternalError(w, "purchase resolve product", errors.New(msg))
		default:
			writeError(w, status, msg)
		}
		return
	}

	var detachedImages []string
	itemCFOps, err := s.prepareCustomFieldOps(r.Context(), tx, prodCatID, "item_custom_field_values", "item_id", 0, customFieldScopeItem, req.CustomFields)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	if err := s.validateRequiredCustomFields(r.Context(), tx, prodCatID, "item_custom_field_values", "item_id", 0, 0, customFieldScopeItem, itemCFOps); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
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

	purchDate := todayUTC()
	if req.PurchasedOnDate != nil && *req.PurchasedOnDate != "" {
		if parsed, err := domain.ParseDate(*req.PurchasedOnDate); err == nil && parsed != nil {
			purchDate = *parsed
		}
	}
	createdIDs, defaultPrintMode, status, msg := s.insertPurchasedItemsTx(r.Context(), tx, productID, variantID, &req, itemMeasurement, itemCFOps, purchDate, now)
	if status != 0 {
		if status == http.StatusInternalServerError {
			writeInternalError(w, "purchase insert items", errors.New(msg))
		} else {
			writeError(w, status, msg)
		}
		return
	}

	if err := tx.Commit(); err != nil {
		writeInternalError(w, "purchase commit", err)
		return
	}
	s.cleanupUnreferencedImageIDs(r.Context(), detachedImages)
	s.publishShoppingChanged("shopping_updated")
	s.publishInventoryChanged()

	p, _ := s.getProductByID(r.Context(), productID)
	var created []Item
	for _, id := range createdIDs {
		if it, err := s.getItemByID(r.Context(), id); err == nil {
			created = append(created, *it)
		}
	}
	if p != nil {
		_, _ = s.attachProductDetailCustomFields(r.Context(), p, nil, created, nil, false)
	}

	mode := req.LabelPrintMode
	if mode == "" {
		mode = defaultPrintMode
	}
	warnings := s.printBatchForPurchase(r.Context(), r, p, created, mode)
	pdfURLs := s.purchasePDFURLs(r.Context(), p, created, mode)

	writeJSON(w, http.StatusCreated, map[string]any{
		"product":        p,
		"items":          created,
		"print_warnings": warnings,
		"pdf_urls":       pdfURLs,
	})
}

const (
	defaultPurchaseShortcutsLimit = 8
	maxPurchaseShortcutsLimit     = 20
)

func (s *Server) handlePurchaseShortcuts(w http.ResponseWriter, r *http.Request) {
	limit := defaultPurchaseShortcutsLimit
	if rawLimit := strings.TrimSpace(r.URL.Query().Get("limit")); rawLimit != "" {
		n, err := strconv.Atoi(rawLimit)
		if err != nil || n < 1 || n > maxPurchaseShortcutsLimit {
			writeError(w, http.StatusBadRequest, "invalid limit")
			return
		}
		limit = n
	}

	ctx := r.Context()
	ids, err := s.listPurchaseShortcutProductIDs(ctx, limit)
	if err != nil {
		writeInternalError(w, "purchase shortcuts query", err)
		return
	}
	if len(ids) == 0 {
		writeJSON(w, http.StatusOK, map[string]any{
			"products": []Product{},
		})
		return
	}

	allProducts, err := s.loadProducts(ctx, "")
	if err != nil {
		writeInternalError(w, "purchase shortcuts hydrate products", err)
		return
	}
	byID := make(map[int64]Product, len(allProducts))
	for _, p := range allProducts {
		byID[p.ID] = p
	}

	out := make([]Product, 0, len(ids))
	for _, id := range ids {
		if p, ok := byID[id]; ok {
			out = append(out, p)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"products": out,
	})
}

// listPurchaseShortcutProductIDs returns IDs of products with zero barcodes
// across all variants, ordered by recent/frequent purchase activity and then
// falling back to use_item_names and recently created products.
func (s *Server) listPurchaseShortcutProductIDs(ctx context.Context, limit int) ([]int64, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT p.id
		FROM products p
		LEFT JOIN items i ON i.product_id = p.id
		WHERE NOT EXISTS (
			SELECT 1
			FROM variants v
			JOIN barcodes b ON b.variant_id = v.id
			WHERE v.product_id = p.id
		)
		GROUP BY p.id
		ORDER BY
			CASE WHEN COUNT(i.id) > 0 THEN 1 ELSE 0 END DESC,
			COALESCE(MAX(COALESCE(NULLIF(i.purchased_on_date, ''), substr(i.created_at, 1, 10))), '') DESC,
			COUNT(i.id) DESC,
			COALESCE(MAX(i.created_at), '') DESC,
			COALESCE(MAX(i.id), 0) DESC,
			p.use_item_names DESC,
			p.created_at DESC,
			p.id DESC
		LIMIT ?
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var ids []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

// --- Inventory Audit Workflow ---

func (s *Server) handleInventorySummary(w http.ResponseWriter, r *http.Request) {
	var req struct {
		LocationID      int64   `json:"location_id"`
		ScannedItemIDs  []int64 `json:"scanned_item_ids"`
		ScannedProducts []struct {
			ProductID int64 `json:"product_id"`
			Quantity  int   `json:"quantity"`
		} `json:"scanned_products"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.LocationID <= 0 {
		writeError(w, http.StatusBadRequest, "location_id is required")
		return
	}

	ctx := r.Context()
	atLoc, err := s.listItemsByLocation(ctx, req.LocationID)
	if err != nil {
		writeInternalError(w, "inventory summary list items", err)
		return
	}
	atLocByID := make(map[int64]Item, len(atLoc))
	for _, it := range atLoc {
		atLocByID[it.ID] = it
	}

	claimedIDs := make(map[int64]bool)
	var toConfirm []Item
	var toTransfer []Item
	type createProposal struct {
		ProductID   int64   `json:"product_id"`
		ProductName string  `json:"product_name"`
		Quantity    int     `json:"quantity"`
		DueOnDate   *string `json:"due_on_date"`
	}
	var toCreate []createProposal

	// 1. Exact scanned items
	for _, id := range req.ScannedItemIDs {
		if claimedIDs[id] {
			continue
		}
		claimedIDs[id] = true
		if it, ok := atLocByID[id]; ok {
			toConfirm = append(toConfirm, it)
		} else if it, err := s.getItemByID(ctx, id); err == nil && it.ConsumedOnDate == nil {
			toTransfer = append(toTransfer, *it)
		}
	}

	// 2. Product-level quantity scans (prefer unclaimed items at this location, then other locations, else create)
	for _, sp := range req.ScannedProducts {
		if sp.ProductID <= 0 || sp.Quantity <= 0 {
			continue
		}
		allProdItems, _ := s.listItemsByProduct(ctx, sp.ProductID, false)
		remaining := sp.Quantity
		for _, it := range allProdItems {
			if remaining == 0 {
				break
			}
			if claimedIDs[it.ID] {
				continue
			}
			if it.LocationID != nil && *it.LocationID == req.LocationID {
				claimedIDs[it.ID] = true
				toConfirm = append(toConfirm, it)
				remaining--
			}
		}
		for _, it := range allProdItems {
			if remaining == 0 {
				break
			}
			if claimedIDs[it.ID] {
				continue
			}
			claimedIDs[it.ID] = true
			toTransfer = append(toTransfer, it)
			remaining--
		}
		if remaining > 0 {
			if p, err := s.getProductByID(ctx, sp.ProductID); err == nil {
				toCreate = append(toCreate, createProposal{
					ProductID:   p.ID,
					ProductName: p.Name,
					Quantity:    remaining,
					DueOnDate:   s.computeProductDueDate(ctx, p, todayUTC()),
				})
			}
		}
	}

	// 3. Unclaimed items still at location -> propose consume
	var toConsume []Item
	for _, it := range atLoc {
		if !claimedIDs[it.ID] {
			toConsume = append(toConsume, it)
		}
	}

	if toConsume == nil {
		toConsume = []Item{}
	}
	if toTransfer == nil {
		toTransfer = []Item{}
	}
	if toConfirm == nil {
		toConfirm = []Item{}
	}
	if toCreate == nil {
		toCreate = []createProposal{}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"to_consume":  toConsume,
		"to_transfer": toTransfer,
		"to_confirm":  toConfirm,
		"to_create":   toCreate,
	})
}

func (s *Server) handleInventoryApply(w http.ResponseWriter, r *http.Request) {
	var req struct {
		LocationID      int64   `json:"location_id"`
		ConsumeItemIDs  []int64 `json:"consume_item_ids"`
		TransferItemIDs []int64 `json:"transfer_item_ids"`
		CreateItems     []struct {
			ProductID int64   `json:"product_id"`
			Quantity  int     `json:"quantity"`
			DueOnDate *string `json:"due_on_date"`
		} `json:"create_items"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.LocationID <= 0 {
		writeError(w, http.StatusBadRequest, "location_id is required")
		return
	}
	totalCreate := 0
	for _, c := range req.CreateItems {
		if c.Quantity > maxBatchQuantity {
			writeError(w, http.StatusUnprocessableEntity, fmt.Sprintf("quantity cannot exceed %d", maxBatchQuantity))
			return
		}
		if c.Quantity > 0 {
			totalCreate += c.Quantity
			if totalCreate > maxBatchQuantity {
				writeError(w, http.StatusUnprocessableEntity, fmt.Sprintf("total create quantity cannot exceed %d", maxBatchQuantity))
				return
			}
		}
	}

	ctx := r.Context()
	today := todayUTC()
	todayStr := today.Format(domain.DateLayout)

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		writeInternalError(w, "inventory apply begin tx", err)
		return
	}
	defer tx.Rollback()

	_, locMap, err := s.listAllLocationsWith(ctx, tx)
	if err != nil {
		writeInternalError(w, "inventory apply list locations", err)
		return
	}
	toLoc, ok := locMap[req.LocationID]
	if !ok {
		writeError(w, http.StatusNotFound, "location not found")
		return
	}

	// Compute transfer due dates (freeze/thaw) and create auto due dates inside the transaction.
	type transferPlan struct {
		itemID  int64
		prevDue *string
		nextDue *string
		product *Product
	}
	var transferPlans []transferPlan
	for _, id := range req.TransferItemIDs {
		prev, err := s.getItemByIDWith(ctx, tx, id)
		if err != nil || prev.ConsumedOnDate != nil {
			continue
		}
		prod, err := s.getProductByIDWith(ctx, tx, prev.ProductID)
		if err != nil {
			continue
		}
		fromFreezer := false
		if prev.LocationID != nil {
			if fl, exists := locMap[*prev.LocationID]; exists {
				fromFreezer = fl.IsFreezer
			}
		}
		nextDue := prev.DueOnDate
		if !prod.DisableDueDate {
			var existingDue *time.Time
			if prev.DueOnDate != nil {
				existingDue, _ = domain.ParseDate(*prev.DueOnDate)
			}
			nextDue = domain.FormatDate(domain.CalculateTransferDueDate(today, existingDue, fromFreezer, toLoc.IsFreezer, prod.DefaultDueDaysOnFreeze, prod.DefaultDueDaysOnThaw))
		}
		transferPlans = append(transferPlans, transferPlan{
			itemID:  id,
			prevDue: prev.DueOnDate,
			nextDue: nextDue,
			product: prod,
		})
	}

	createDueDates := make([]*string, len(req.CreateItems))
	for i, c := range req.CreateItems {
		if c.DueOnDate != nil && *c.DueOnDate != "" {
			createDueDates[i] = c.DueOnDate
		} else if c.ProductID > 0 {
			if p, err := s.getProductByIDWith(ctx, tx, c.ProductID); err == nil {
				createDueDates[i] = s.computeProductDueDateWith(ctx, tx, p, today)
			}
		}
	}

	now := db.NowUTC()

	consumedCount := 0
	for _, id := range req.ConsumeItemIDs {
		consumed, err := consumeItemTx(ctx, tx, id, todayStr, "missing", now)
		if err != nil {
			writeInternalError(w, "inventory apply consume", err)
			return
		}
		if consumed {
			consumedCount++
		}
	}

	type applyReprint struct {
		prod    *Product
		prevDue *string
		updated *Item
	}
	var reprints []applyReprint
	transferredCount := 0
	for _, tp := range transferPlans {
		res, err := tx.ExecContext(ctx, `UPDATE items SET location_id = ?, due_on_date = ?, updated_at = ? WHERE id = ? AND consumed_on_date IS NULL`, req.LocationID, tp.nextDue, now, tp.itemID)
		if err != nil {
			writeInternalError(w, "inventory apply transfer", err)
			return
		}
		if n, _ := res.RowsAffected(); n > 0 {
			transferredCount++
			if dueDateChanged(tp.prevDue, tp.nextDue) {
				if updated, err := s.getItemByIDWith(ctx, tx, tp.itemID); err == nil {
					reprints = append(reprints, applyReprint{prod: tp.product, prevDue: tp.prevDue, updated: updated})
				}
			}
		}
	}

	createdCount := 0
	for idx, c := range req.CreateItems {
		if c.ProductID <= 0 || c.Quantity <= 0 {
			continue
		}
		for i := 0; i < c.Quantity; i++ {
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO items (product_id, location_id, purchased_on_date, due_on_date, created_at, updated_at)
				VALUES (?, ?, ?, ?, ?, ?)
			`, c.ProductID, req.LocationID, todayStr, createDueDates[idx], now, now); err != nil {
				writeError(w, http.StatusUnprocessableEntity, "unable to create item")
				return
			}
			createdCount++
		}
	}

	if _, err := tx.ExecContext(ctx, `UPDATE locations SET last_audited_at = ?, updated_at = ? WHERE id = ?`, now, now, req.LocationID); err != nil {
		writeInternalError(w, "inventory apply stamp audit", err)
		return
	}

	if err := tx.Commit(); err != nil {
		writeInternalError(w, "inventory apply commit", err)
		return
	}
	s.publishInventoryChanged()

	var warnings []string
	for _, rp := range reprints {
		warnings = append(warnings, s.reprintIfDueDateChanged(ctx, r, rp.prod, rp.prevDue, rp.updated)...)
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"consumed":       consumedCount,
		"transferred":    transferredCount,
		"created":        createdCount,
		"print_warnings": warnings,
	})
}

// --- UPC & LLM Handlers ---

func (s *Server) handleUPCLookup(w http.ResponseWriter, r *http.Request) {
	if s.DemoMode && s.DemoUPCLimiter != nil {
		if !s.DemoUPCLimiter.Allow("ip:" + s.clientIP(r)) {
			writeError(w, http.StatusTooManyRequests, "UPC lookup rate limit exceeded (5 per minute in demo mode)")
			return
		}
	}
	var req struct {
		Barcode string `json:"barcode"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.Barcode) == "" {
		writeError(w, http.StatusBadRequest, "barcode is required")
		return
	}
	lang := s.resolveDefaultLanguage(r.Context()).Language
	res, err := s.UPC.LookupWithLanguage(r.Context(), req.Barcode, lang)
	if err != nil {
		log.Printf("upc lookup warning: %v", err)
		// Graceful degradation so Purchase workflow can continue manually.
		writeJSON(w, http.StatusOK, map[string]any{"found": false, "warning": "upc lookup unavailable"})
		return
	}
	if res == nil {
		writeJSON(w, http.StatusOK, map[string]any{"found": false})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"found": true, "result": res})
}

func (s *Server) handleUPCClassify(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Title       string `json:"title"`
		Description string `json:"description"`
		Quantity    string `json:"quantity"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	cfg := s.llmConfig(r.Context())
	if !cfg.Enabled() {
		writeJSON(w, http.StatusOK, map[string]any{"enabled": false, "classification": nil})
		return
	}
	if s.DemoMode && s.DemoLLMLimiter != nil {
		if !s.DemoLLMLimiter.Allow("ip:" + s.clientIP(r)) {
			writeError(w, http.StatusTooManyRequests, "LLM rate limit exceeded (5 per minute in demo mode)")
			return
		}
	}
	cats, _, err := s.listAllCategories(r.Context())
	if err != nil {
		writeInternalError(w, "upc classify list categories", err)
		return
	}
	opts := make([]llm.CategoryOption, 0, len(cats))
	for _, c := range cats {
		opts = append(opts, llm.CategoryOption{ID: c.ID, Name: c.HierarchyName})
	}
	candidates, prefixes, err := s.loadCatalogNamingContext(r.Context(), []string{req.Title, req.Description}, nil)
	if err != nil {
		writeInternalError(w, "upc classify catalog context", err)
		return
	}
	lang := s.resolveDefaultLanguage(r.Context()).Language
	out, err := s.LLM.ClassifyWithContext(r.Context(), cfg, req.Title, req.Quantity, opts, llm.ClassifyContext{
		Description:      strings.TrimSpace(req.Description),
		ExistingProducts: candidates,
		CommonPrefixes:   prefixes,
		Language:         lang,
	})
	if err != nil {
		log.Printf("upc classify warning (provider=%s model=%s): %v", cfg.Provider, cfg.Model, err)
		writeJSON(w, http.StatusOK, map[string]any{"enabled": true, "classification": nil, "warning": "classification unavailable"})
		return
	}
	var matchedProduct *Product
	if out != nil && out.MatchedProductID != nil {
		if p, pErr := s.getProductByID(r.Context(), *out.MatchedProductID); pErr == nil {
			matchedProduct = p
		} else {
			out.MatchedProductID = nil
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"enabled":         true,
		"classification":  out,
		"matched_product": matchedProduct,
	})
}

// --- Printers & Label Templates ---

type PrinterRecord struct {
	ID              int64   `json:"id"`
	Name            string  `json:"name"`
	Description     *string `json:"description"`
	Driver          string  `json:"driver"`
	Endpoint        string  `json:"endpoint"`
	PrinterModel    *string `json:"printer_model"`
	Enabled         bool    `json:"enabled"`
	LabelWidthMM    float64 `json:"label_width_mm"`
	LabelHeightMM   float64 `json:"label_height_mm"`
	DPI             int     `json:"dpi"`
	MediaType       string  `json:"media_type"`
	Rotation        int     `json:"rotation"`
	AutoDetectMedia bool    `json:"auto_detect_media"`
	CreatedAt       string  `json:"created_at"`
	UpdatedAt       string  `json:"updated_at"`
}

func (p PrinterRecord) toConfig() printer.PrinterConfig {
	return printer.PrinterConfig{
		ID:              p.ID,
		Name:            p.Name,
		Driver:          p.Driver,
		Endpoint:        p.Endpoint,
		Enabled:         p.Enabled,
		LabelWidthMM:    p.LabelWidthMM,
		LabelHeightMM:   p.LabelHeightMM,
		DPI:             p.DPI,
		MediaType:       p.MediaType,
		Rotation:        p.Rotation,
		AutoDetectMedia: p.AutoDetectMedia,
	}
}

func (s *Server) listPrinters(ctx context.Context, enabledOnly bool) ([]PrinterRecord, error) {
	q := `SELECT id, name, description, driver, endpoint, printer_model, enabled,
	             label_width_mm, label_height_mm, dpi, media_type, rotation, auto_detect_media,
	             created_at, updated_at
	      FROM printers`
	if enabledOnly {
		q += ` WHERE enabled = 1`
	}
	q += ` ORDER BY id ASC`
	rows, err := s.DB.QueryContext(ctx, q)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []PrinterRecord
	for rows.Next() {
		var p PrinterRecord
		var desc, model sql.NullString
		var en, autoDet int
		if err := rows.Scan(
			&p.ID, &p.Name, &desc, &p.Driver, &p.Endpoint, &model, &en,
			&p.LabelWidthMM, &p.LabelHeightMM, &p.DPI, &p.MediaType, &p.Rotation, &autoDet,
			&p.CreatedAt, &p.UpdatedAt,
		); err != nil {
			return nil, err
		}
		p.Description = nullStrPtr(desc)
		p.PrinterModel = nullStrPtr(model)
		p.Enabled = en != 0
		p.AutoDetectMedia = autoDet != 0
		list = append(list, p)
	}
	if list == nil {
		list = []PrinterRecord{}
	}
	return list, rows.Err()
}

func (s *Server) getPrinterByID(ctx context.Context, id int64) (*PrinterRecord, error) {
	var p PrinterRecord
	var desc, model sql.NullString
	var en, autoDet int
	err := s.DB.QueryRowContext(ctx, `
		SELECT id, name, description, driver, endpoint, printer_model, enabled,
		       label_width_mm, label_height_mm, dpi, media_type, rotation, auto_detect_media,
		       created_at, updated_at
		FROM printers WHERE id = ?
	`, id).Scan(
		&p.ID, &p.Name, &desc, &p.Driver, &p.Endpoint, &model, &en,
		&p.LabelWidthMM, &p.LabelHeightMM, &p.DPI, &p.MediaType, &p.Rotation, &autoDet,
		&p.CreatedAt, &p.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	p.Description = nullStrPtr(desc)
	p.PrinterModel = nullStrPtr(model)
	p.Enabled = en != 0
	p.AutoDetectMedia = autoDet != 0
	return &p, nil
}

func (s *Server) getTemplateOverride(ctx context.Context, entityType string) string {
	var content string
	if err := s.DB.QueryRowContext(ctx, `SELECT content FROM label_templates WHERE entity_type = ?`, entityType).Scan(&content); err == nil {
		return content
	}
	return ""
}

func (s *Server) printToActivePrinters(ctx context.Context, entityType string, payload printer.LabelPayload) []string {
	return s.printBatchToActivePrinters(ctx, []printer.PrintJob{{
		EntityType: entityType,
		Payload:    payload,
	}})
}

func (s *Server) listAllowedEnabledPrinters(ctx context.Context) ([]PrinterRecord, error) {
	printers, err := s.listPrinters(ctx, true)
	if err != nil {
		return nil, err
	}
	if !s.DisableNetworkPrinters {
		return printers, nil
	}
	allowed := make([]PrinterRecord, 0, len(printers))
	for _, pr := range printers {
		if pr.Driver == printer.DriverBrowserPDF {
			allowed = append(allowed, pr)
		}
	}
	return allowed, nil
}

// resolveTargetPrinter selects the single enabled, policy-allowed printer for
// a non-test print job: authenticated user default -> household default ->
// first enabled, allowed printer (by ascending ID).
func (s *Server) resolveTargetPrinter(ctx context.Context) *PrinterRecord {
	allowed, err := s.listAllowedEnabledPrinters(ctx)
	if err != nil {
		log.Printf("label print: failed to list active printers: %v", err)
		return nil
	}
	if len(allowed) == 0 {
		return nil
	}
	if u := auth.UserFromContext(ctx); u != nil && u.DefaultPrinterID != nil {
		for i := range allowed {
			if allowed[i].ID == *u.DefaultPrinterID {
				return &allowed[i]
			}
		}
	}
	if hhID := s.configuredDefaultPrinterID(ctx); hhID != nil {
		for i := range allowed {
			if allowed[i].ID == *hhID {
				return &allowed[i]
			}
		}
	}
	return &allowed[0]
}

func (s *Server) printBatchToActivePrinters(ctx context.Context, jobs []printer.PrintJob) []string {
	if len(jobs) == 0 {
		return nil
	}
	if s.DemoMode {
		return []string{"label printing is disabled in demo mode"}
	}
	target := s.resolveTargetPrinter(ctx)
	if target == nil {
		return nil
	}
	// Skip client-side browser_pdf printers during server-side printing / auto-prints.
	if target.Driver == printer.DriverBrowserPDF {
		return nil
	}

	overrides := make(map[string]string, 3)
	resolved := make([]printer.PrintJob, len(jobs))
	for i, job := range jobs {
		override := job.OverrideTemplate
		if override == "" {
			cached, ok := overrides[job.EntityType]
			if !ok {
				cached = s.getTemplateOverride(ctx, job.EntityType)
				overrides[job.EntityType] = cached
			}
			override = cached
		}
		job.OverrideTemplate = override
		resolved[i] = job
	}

	var warnings []string
	errs := s.Printer.PrintBatch(ctx, target.toConfig(), resolved)
	for _, printErr := range errs {
		log.Printf("label print failed on printer %d (%s, driver=%s): %v", target.ID, target.Name, target.Driver, printErr)
		warnings = append(warnings, fmt.Sprintf("%s: %v", target.Name, printErr))
	}
	if len(errs) > 0 && len(resolved) > 1 {
		log.Printf("label print batch summary for printer %d (%s, driver=%s): %d/%d labels failed", target.ID, target.Name, target.Driver, len(errs), len(resolved))
	}
	return warnings
}

func (s *Server) browserPDFURLs(ctx context.Context, entityType string, entityID int64) []string {
	return s.browserBatchPDFURLs(ctx, entityType, []int64{entityID})
}

func (s *Server) browserBatchPDFURLs(ctx context.Context, entityType string, entityIDs []int64) []string {
	if s.DemoMode || len(entityIDs) == 0 {
		return nil
	}
	target := s.resolveTargetPrinter(ctx)
	if target == nil || target.Driver != printer.DriverBrowserPDF {
		return nil
	}
	var idParts []string
	for _, id := range entityIDs {
		idParts = append(idParts, strconv.FormatInt(id, 10))
	}
	csvIDs := strings.Join(idParts, ",")
	if len(entityIDs) == 1 {
		return []string{fmt.Sprintf("/api/labels/%s/%d/pdf?printer_id=%d", entityType, entityIDs[0], target.ID)}
	}
	return []string{fmt.Sprintf("/api/labels/batch/pdf?entity_type=%s&ids=%s&printer_id=%d", entityType, csvIDs, target.ID)}
}

type batchLabelEntry struct {
	EntityType string
	ID         int64
}

func (s *Server) browserMixedBatchPDFURLs(ctx context.Context, entries []batchLabelEntry) []string {
	if s.DemoMode || len(entries) == 0 {
		return nil
	}
	target := s.resolveTargetPrinter(ctx)
	if target == nil || target.Driver != printer.DriverBrowserPDF {
		return nil
	}
	parts := make([]string, 0, len(entries))
	for _, e := range entries {
		parts = append(parts, fmt.Sprintf("%s:%d", e.EntityType, e.ID))
	}
	csvEntries := strings.Join(parts, ",")
	if len(entries) == 1 {
		return []string{fmt.Sprintf("/api/labels/%s/%d/pdf?printer_id=%d", entries[0].EntityType, entries[0].ID, target.ID)}
	}
	return []string{fmt.Sprintf("/api/labels/batch/pdf?entries=%s&printer_id=%d", csvEntries, target.ID)}
}

func (s *Server) purchasePDFURLs(ctx context.Context, p *Product, items []Item, mode string) []string {
	if p == nil || len(items) == 0 || mode == "none" {
		return nil
	}
	if mode == "single" {
		return s.browserPDFURLs(ctx, printer.EntityProduct, p.ID)
	}
	ids := make([]int64, 0, len(items))
	for _, it := range items {
		ids = append(ids, it.ID)
	}
	return s.browserBatchPDFURLs(ctx, printer.EntityItem, ids)
}

func (s *Server) buildPurchasePrintJobs(ctx context.Context, r *http.Request, p *Product, items []Item, mode string) []printer.PrintJob {
	if p == nil || len(items) == 0 || mode == "none" {
		return nil
	}
	if mode == "single" {
		return []printer.PrintJob{{
			EntityType: printer.EntityProduct,
			Payload: printer.LabelPayload{
				EntityType:   printer.EntityProduct,
				ProductID:    p.ID,
				ProductName:  p.Name,
				CategoryName: p.CategoryName,
				LocationName: p.DefaultLocationName,
				Barcode:      fmt.Sprintf("%s/go/p/%d", s.baseURL(ctx, r), p.ID),
			},
		}}
	}
	jobs := make([]printer.PrintJob, 0, len(items))
	for _, it := range items {
		jobs = append(jobs, printer.PrintJob{
			EntityType: printer.EntityItem,
			Payload:    s.itemLabelPayload(ctx, r, it),
		})
	}
	return jobs
}

func (s *Server) printBatchForPurchase(ctx context.Context, r *http.Request, p *Product, items []Item, mode string) []string {
	return s.printBatchToActivePrinters(ctx, s.buildPurchasePrintJobs(ctx, r, p, items, mode))
}

func (s *Server) handleListPrinters(w http.ResponseWriter, r *http.Request) {
	list, err := s.listPrinters(r.Context(), false)
	if err != nil {
		writeInternalError(w, "list printers", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"printers":                 list,
		"network_printers_enabled": !s.DisableNetworkPrinters,
	})
}

func (s *Server) handleCreatePrinter(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name            string   `json:"name"`
		Description     *string  `json:"description"`
		Driver          string   `json:"driver"`
		Endpoint        string   `json:"endpoint"`
		PrinterModel    *string  `json:"printer_model"`
		Enabled         *bool    `json:"enabled"`
		LabelWidthMM    *float64 `json:"label_width_mm"`
		LabelHeightMM   *float64 `json:"label_height_mm"`
		DPI             *int     `json:"dpi"`
		MediaType       string   `json:"media_type"`
		Rotation        *int     `json:"rotation"`
		AutoDetectMedia *bool    `json:"auto_detect_media"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	req.Endpoint = strings.TrimSpace(req.Endpoint)
	if req.Driver == "" {
		req.Driver = printer.DriverIPPZPL
	}
	if !printer.IsValidDriver(req.Driver) {
		writeError(w, http.StatusUnprocessableEntity, "invalid driver")
		return
	}
	if s.DisableNetworkPrinters && req.Driver != printer.DriverBrowserPDF {
		writeError(w, http.StatusForbidden, "network printers are disabled")
		return
	}
	if req.Name == "" {
		writeError(w, http.StatusUnprocessableEntity, "name is required")
		return
	}
	if req.Driver == printer.DriverBrowserPDF {
		req.Endpoint = ""
	} else if req.Endpoint == "" {
		writeError(w, http.StatusUnprocessableEntity, "endpoint is required")
		return
	}
	if printer.IsRawTCPDriver(req.Driver) {
		normalized, err := printer.NormalizeRawTCPEndpoint(req.Endpoint)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, "invalid raw tcp endpoint")
			return
		}
		req.Endpoint = normalized
	} else if printer.IsIPPDriver(req.Driver) {
		normalized, err := printer.NormalizeIPPEndpoint(req.Endpoint)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, "invalid ipp endpoint")
			return
		}
		req.Endpoint = normalized
	}

	media := printer.MediaSpec{
		WidthMM:   printer.DefaultLabelWidthMM,
		HeightMM:  printer.DefaultLabelHeightMM,
		DPI:       printer.DefaultDPI(req.Driver),
		MediaType: printer.MediaTypeDieCut,
		Rotation:  0,
	}
	if req.LabelWidthMM != nil {
		media.WidthMM = *req.LabelWidthMM
	}
	if req.LabelHeightMM != nil {
		media.HeightMM = *req.LabelHeightMM
	}
	if req.DPI != nil {
		media.DPI = *req.DPI
	}
	if strings.TrimSpace(req.MediaType) != "" {
		media.MediaType = strings.TrimSpace(req.MediaType)
	}
	if req.Rotation != nil {
		media.Rotation = *req.Rotation
	}
	if err := printer.ValidateMediaSpec(media); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}

	enabled := true
	if req.Enabled != nil {
		enabled = *req.Enabled
	}
	autoDetect := false
	if req.AutoDetectMedia != nil {
		autoDetect = *req.AutoDetectMedia
	}
	if !printer.IsIPPDriver(req.Driver) {
		autoDetect = false
	}

	now := db.NowUTC()
	res, err := s.DB.ExecContext(r.Context(), `
		INSERT INTO printers (
			name, description, driver, endpoint, printer_model, enabled,
			label_width_mm, label_height_mm, dpi, media_type, rotation, auto_detect_media,
			created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, req.Name, req.Description, req.Driver, req.Endpoint, req.PrinterModel, boolToInt(enabled),
		media.WidthMM, media.HeightMM, media.DPI, media.MediaType, media.Rotation, boolToInt(autoDetect),
		now, now)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, "unable to create printer")
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, map[string]any{
		"printer": PrinterRecord{
			ID: id, Name: req.Name, Description: req.Description, Driver: req.Driver,
			Endpoint: req.Endpoint, PrinterModel: req.PrinterModel, Enabled: enabled,
			LabelWidthMM: media.WidthMM, LabelHeightMM: media.HeightMM, DPI: media.DPI,
			MediaType: media.MediaType, Rotation: media.Rotation, AutoDetectMedia: autoDetect,
			CreatedAt: now, UpdatedAt: now,
		},
	})
}

func (s *Server) handleUpdatePrinter(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid printer id")
		return
	}
	existing, err := s.getPrinterByID(r.Context(), id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "printer not found")
		return
	}
	if err != nil {
		writeInternalError(w, "load printer for update", err)
		return
	}

	var req struct {
		Name            string   `json:"name"`
		Description     *string  `json:"description"`
		Driver          string   `json:"driver"`
		Endpoint        string   `json:"endpoint"`
		PrinterModel    *string  `json:"printer_model"`
		Enabled         *bool    `json:"enabled"`
		LabelWidthMM    *float64 `json:"label_width_mm"`
		LabelHeightMM   *float64 `json:"label_height_mm"`
		DPI             *int     `json:"dpi"`
		MediaType       string   `json:"media_type"`
		Rotation        *int     `json:"rotation"`
		AutoDetectMedia *bool    `json:"auto_detect_media"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if !printer.IsValidDriver(req.Driver) {
		writeError(w, http.StatusUnprocessableEntity, "invalid driver")
		return
	}
	if s.DisableNetworkPrinters && req.Driver != printer.DriverBrowserPDF {
		writeError(w, http.StatusForbidden, "network printers are disabled")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	req.Endpoint = strings.TrimSpace(req.Endpoint)
	if req.Name == "" {
		writeError(w, http.StatusUnprocessableEntity, "name is required")
		return
	}
	if req.Driver == printer.DriverBrowserPDF {
		req.Endpoint = ""
	} else if req.Endpoint == "" {
		writeError(w, http.StatusUnprocessableEntity, "endpoint is required")
		return
	}
	if printer.IsRawTCPDriver(req.Driver) {
		normalized, err := printer.NormalizeRawTCPEndpoint(req.Endpoint)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, "invalid raw tcp endpoint")
			return
		}
		req.Endpoint = normalized
	} else if printer.IsIPPDriver(req.Driver) {
		normalized, err := printer.NormalizeIPPEndpoint(req.Endpoint)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, "invalid ipp endpoint")
			return
		}
		req.Endpoint = normalized
	}

	media := printer.MediaSpec{
		WidthMM:   existing.LabelWidthMM,
		HeightMM:  existing.LabelHeightMM,
		DPI:       existing.DPI,
		MediaType: existing.MediaType,
		Rotation:  existing.Rotation,
	}
	if req.LabelWidthMM != nil {
		media.WidthMM = *req.LabelWidthMM
	}
	if req.LabelHeightMM != nil {
		media.HeightMM = *req.LabelHeightMM
	}
	if req.DPI != nil {
		media.DPI = *req.DPI
	}
	if strings.TrimSpace(req.MediaType) != "" {
		media.MediaType = strings.TrimSpace(req.MediaType)
	}
	if req.Rotation != nil {
		media.Rotation = *req.Rotation
	}
	if err := printer.ValidateMediaSpec(media); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}

	enabled := existing.Enabled
	if req.Enabled != nil {
		enabled = *req.Enabled
	}
	autoDetect := existing.AutoDetectMedia
	if req.AutoDetectMedia != nil {
		autoDetect = *req.AutoDetectMedia
	}
	if !printer.IsIPPDriver(req.Driver) {
		autoDetect = false
	}

	now := db.NowUTC()
	res, err := s.DB.ExecContext(r.Context(), `
		UPDATE printers
		SET name = ?, description = ?, driver = ?, endpoint = ?, printer_model = ?, enabled = ?,
		    label_width_mm = ?, label_height_mm = ?, dpi = ?, media_type = ?, rotation = ?, auto_detect_media = ?,
		    updated_at = ?
		WHERE id = ?
	`, req.Name, req.Description, req.Driver, req.Endpoint, req.PrinterModel, boolToInt(enabled),
		media.WidthMM, media.HeightMM, media.DPI, media.MediaType, media.Rotation, boolToInt(autoDetect),
		now, id)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, "unable to update printer")
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "printer not found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleDeletePrinter(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid printer id")
		return
	}
	res, err := s.DB.ExecContext(r.Context(), `DELETE FROM printers WHERE id = ?`, id)
	if err != nil {
		writeInternalError(w, "delete printer", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "printer not found")
		return
	}
	if s.getSetting(r.Context(), "default_printer_id", "", "") == strconv.FormatInt(id, 10) {
		_ = s.deleteSetting(r.Context(), "default_printer_id")
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleDetectPrinterMedia(w http.ResponseWriter, r *http.Request) {
	if s.DemoMode {
		writeError(w, http.StatusForbidden, "printer media detection is disabled in demo mode")
		return
	}
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid printer id")
		return
	}
	p, err := s.getPrinterByID(r.Context(), id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "printer not found")
		return
	}
	if err != nil {
		writeInternalError(w, "load printer for media detection", err)
		return
	}
	if s.DisableNetworkPrinters && p.Driver != printer.DriverBrowserPDF {
		writeError(w, http.StatusForbidden, "network printers are disabled")
		return
	}
	if !printer.IsIPPDriver(p.Driver) {
		writeError(w, http.StatusUnprocessableEntity, "auto-detect is only supported for IPP printers")
		return
	}

	wMM, hMM, err := s.Printer.DetectMediaSize(r.Context(), p.Driver, p.Endpoint)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, "could not auto-detect label size from printer — select a preset or custom size instead")
		return
	}

	now := db.NowUTC()
	if _, err := s.DB.ExecContext(r.Context(), `
		UPDATE printers
		SET label_width_mm = ?, label_height_mm = ?, updated_at = ?
		WHERE id = ?
	`, wMM, hMM, now, id); err != nil {
		writeInternalError(w, "persist detected printer media size", err)
		return
	}
	p.LabelWidthMM = wMM
	p.LabelHeightMM = hMM
	p.UpdatedAt = now
	writeJSON(w, http.StatusOK, map[string]any{"printer": p})
}

func (s *Server) handleTestPrinter(w http.ResponseWriter, r *http.Request) {
	if s.DemoMode {
		writeError(w, http.StatusForbidden, "printer testing is disabled in demo mode")
		return
	}
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid printer id")
		return
	}
	p, err := s.getPrinterByID(r.Context(), id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "printer not found")
		return
	}
	if err != nil {
		writeInternalError(w, "test printer load", err)
		return
	}
	if s.DisableNetworkPrinters && p.Driver != printer.DriverBrowserPDF {
		writeError(w, http.StatusForbidden, "network printers are disabled")
		return
	}
	override := s.getTemplateOverride(r.Context(), printer.EntityItem)
	payload := printer.LabelPayload{
		EntityType:   printer.EntityItem,
		ItemID:       0,
		ProductName:  "Itemized Test Label",
		LocationName: "Pantry",
		Barcode:      s.baseURL(r.Context(), r),
		DueOnDate:    todayUTC().Format(domain.DateLayout),
	}

	if p.Driver == printer.DriverBrowserPDF || r.URL.Query().Get("format") == "pdf" {
		media, err := p.toConfig().MediaSpec()
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
		rendered, err := s.Printer.Render(printer.EntityItem, override, payload, media)
		if err != nil {
			writeInternalError(w, "render test pdf", err)
			return
		}
		pdfBytes, err := rendered.PDF()
		if err != nil {
			writeInternalError(w, "encode test pdf", err)
			return
		}
		w.Header().Set("Content-Type", "application/pdf")
		w.Header().Set("Content-Disposition", `inline; filename="test-label.pdf"`)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(pdfBytes)
		return
	}

	cfg := p.toConfig()
	cfg.Enabled = true
	if err := s.Printer.Print(r.Context(), cfg, printer.EntityItem, override, payload); err != nil {
		log.Printf("test printer %d (%s) failed: %v", p.ID, p.Name, err)
		writeError(w, http.StatusBadGateway, "printer test failed")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleListLabelTemplates(w http.ResponseWriter, r *http.Request) {
	types := []string{printer.EntityItem, printer.EntityProduct, printer.EntityLocation}
	type tmplView struct {
		EntityType string `json:"entity_type"`
		Content    string `json:"content"`
		IsCustom   bool   `json:"is_custom"`
		Default    string `json:"default_content"`
	}
	var out []tmplView
	for _, et := range types {
		def, _ := printer.DefaultTemplate(et)
		override := s.getTemplateOverride(r.Context(), et)
		view := tmplView{
			EntityType: et,
			Content:    def,
			IsCustom:   false,
			Default:    def,
		}
		if strings.TrimSpace(override) != "" {
			view.Content = override
			view.IsCustom = true
		}
		out = append(out, view)
	}
	writeJSON(w, http.StatusOK, map[string]any{"templates": out})
}

func (s *Server) handleUpsertLabelTemplate(w http.ResponseWriter, r *http.Request) {
	et := r.PathValue("entityType")
	if et != printer.EntityItem && et != printer.EntityProduct && et != printer.EntityLocation {
		writeError(w, http.StatusBadRequest, "invalid entity_type")
		return
	}
	var req struct {
		Content string `json:"content"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.Content) == "" {
		writeError(w, http.StatusUnprocessableEntity, "content is required")
		return
	}
	if _, err := printer.ParseAndValidateTemplate(req.Content); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	now := db.NowUTC()
	_, err := s.DB.ExecContext(r.Context(), `
		INSERT INTO label_templates (entity_type, content, updated_at) VALUES (?, ?, ?)
		ON CONFLICT(entity_type) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at
	`, et, req.Content, now)
	if err != nil {
		writeInternalError(w, "upsert label template", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleResetLabelTemplate(w http.ResponseWriter, r *http.Request) {
	et := r.PathValue("entityType")
	if et != printer.EntityItem && et != printer.EntityProduct && et != printer.EntityLocation {
		writeError(w, http.StatusBadRequest, "invalid entity_type")
		return
	}
	if _, err := s.DB.ExecContext(r.Context(), `DELETE FROM label_templates WHERE entity_type = ?`, et); err != nil {
		writeInternalError(w, "reset label template", err)
		return
	}
	def, _ := printer.DefaultTemplate(et)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "content": def})
}

func (s *Server) handlePreviewLabelTemplate(w http.ResponseWriter, r *http.Request) {
	var req struct {
		EntityType string            `json:"entity_type"`
		Template   *printer.Template `json:"template"`
		WidthMM    float64           `json:"width_mm"`
		HeightMM   float64           `json:"height_mm"`
		DPI        int               `json:"dpi"`
		MediaType  string            `json:"media_type"`
		Rotation   int               `json:"rotation"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.EntityType == "" {
		req.EntityType = printer.EntityItem
	}
	if req.EntityType != printer.EntityItem && req.EntityType != printer.EntityProduct && req.EntityType != printer.EntityLocation {
		writeError(w, http.StatusUnprocessableEntity, "invalid entity_type")
		return
	}

	var tmpl printer.Template
	if req.Template != nil {
		tmpl = *req.Template
		if err := tmpl.Validate(); err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
	} else {
		var err error
		tmpl, err = s.Printer.ResolveTemplate(req.EntityType, s.getTemplateOverride(r.Context(), req.EntityType))
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
	}

	media, err := printer.MediaSpec{
		WidthMM:   req.WidthMM,
		HeightMM:  req.HeightMM,
		DPI:       req.DPI,
		MediaType: req.MediaType,
		Rotation:  req.Rotation,
	}.Normalize(printer.DriverIPPPDF)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}

	base := s.baseURL(r.Context(), r)
	sample := printer.LabelPayload{
		EntityType:         req.EntityType,
		ProductName:        "Milk, Whole",
		LocationName:       "Garage Freezer",
		ParentLocationName: "Garage",
		CategoryName:       "Dairy & Eggs",
		IsFreezer:          true,
		PurchasedOnDate:    todayUTC().Format(domain.DateLayout),
		DueOnDate:          todayUTC().AddDate(0, 0, 14).Format(domain.DateLayout),
		Barcode:            base + "/go/i/42",
	}
	switch req.EntityType {
	case printer.EntityItem:
		sample.ProductName = "Leftovers"
		sample.ItemName = "Pizza"
	case printer.EntityProduct:
		sample.Barcode = base + "/go/p/12"
	case printer.EntityLocation:
		sample.Barcode = base + "/go/l/3"
	}

	rendered, err := printer.RenderLabel(tmpl, sample, media)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	pngBytes, err := rendered.PNG()
	if err != nil {
		writeInternalError(w, "encode preview png", err)
		return
	}
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(pngBytes)
}

func (s *Server) buildLabelPayload(ctx context.Context, r *http.Request, et string, id int64) (printer.LabelPayload, error) {
	switch et {
	case printer.EntityItem:
		it, err := s.getItemByID(ctx, id)
		if err != nil {
			return printer.LabelPayload{}, err
		}
		dueStr := ""
		if !it.DisableDueDate && it.DueOnDate != nil {
			dueStr = *it.DueOnDate
		}
		purchStr := ""
		if it.PurchasedOnDate != nil {
			purchStr = *it.PurchasedOnDate
		}
		itemName := ""
		if it.Name != nil {
			itemName = *it.Name
		}
		return printer.LabelPayload{
			EntityType:      printer.EntityItem,
			ItemID:          it.ID,
			ProductID:       it.ProductID,
			ProductName:     it.ProductName,
			ItemName:        itemName,
			LocationName:    it.LocationName,
			Barcode:         fmt.Sprintf("%s/go/i/%d", s.baseURL(ctx, r), it.ID),
			PurchasedOnDate: purchStr,
			DueOnDate:       dueStr,
		}, nil
	case printer.EntityProduct:
		p, err := s.getProductByID(ctx, id)
		if err != nil {
			return printer.LabelPayload{}, err
		}
		return printer.LabelPayload{
			EntityType:   printer.EntityProduct,
			ProductID:    p.ID,
			ProductName:  p.Name,
			CategoryName: p.CategoryName,
			LocationName: p.DefaultLocationName,
			Barcode:      fmt.Sprintf("%s/go/p/%d", s.baseURL(ctx, r), p.ID),
		}, nil
	case printer.EntityLocation:
		_, byID, err := s.listAllLocations(ctx)
		if err != nil {
			return printer.LabelPayload{}, err
		}
		loc, ok := byID[id]
		if !ok {
			return printer.LabelPayload{}, sql.ErrNoRows
		}
		parentName := ""
		if loc.ParentID != nil {
			if par, ok := byID[*loc.ParentID]; ok {
				parentName = par.HierarchyName
			}
		}
		return printer.LabelPayload{
			EntityType:         printer.EntityLocation,
			LocationID:         loc.ID,
			LocationName:       loc.Name,
			ParentLocationName: parentName,
			IsFreezer:          loc.IsFreezer,
			Barcode:            fmt.Sprintf("%s/go/l/%d", s.baseURL(ctx, r), loc.ID),
		}, nil
	default:
		return printer.LabelPayload{}, fmt.Errorf("invalid entity_type")
	}
}

func (s *Server) resolvePDFMedia(ctx context.Context, r *http.Request) printer.MediaSpec {
	media, _ := (printer.MediaSpec{}).Normalize(printer.DriverBrowserPDF)
	if pidStr := strings.TrimSpace(r.URL.Query().Get("printer_id")); pidStr != "" {
		if pid, err := strconv.ParseInt(pidStr, 10, 64); err == nil {
			if p, err := s.getPrinterByID(ctx, pid); err == nil {
				if m, err := p.toConfig().MediaSpec(); err == nil {
					return m
				}
			}
		}
	} else if target := s.resolveTargetPrinter(ctx); target != nil && target.Driver == printer.DriverBrowserPDF {
		if m, err := target.toConfig().MediaSpec(); err == nil {
			return m
		}
	} else if printers, err := s.listPrinters(ctx, true); err == nil {
		for _, p := range printers {
			if p.Driver == printer.DriverBrowserPDF {
				if m, err := p.toConfig().MediaSpec(); err == nil {
					return m
				}
				break
			}
		}
	}
	return media
}

func (s *Server) handleRenderLabelPDF(w http.ResponseWriter, r *http.Request) {
	et := r.PathValue("entityType")
	if et != printer.EntityItem && et != printer.EntityProduct && et != printer.EntityLocation {
		writeError(w, http.StatusBadRequest, "invalid entity_type")
		return
	}
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	payload, err := s.buildLabelPayload(r.Context(), r, et, id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, et+" not found")
		return
	}
	if err != nil {
		writeInternalError(w, "render label pdf load", err)
		return
	}

	media := s.resolvePDFMedia(r.Context(), r)
	override := s.getTemplateOverride(r.Context(), et)
	rendered, err := s.Printer.Render(et, override, payload, media)
	if err != nil {
		writeInternalError(w, "render label pdf", err)
		return
	}
	pdfBytes, err := rendered.PDF()
	if err != nil {
		writeInternalError(w, "encode label pdf", err)
		return
	}
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`inline; filename="label-%s-%d.pdf"`, et, id))
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(pdfBytes)
}

func (s *Server) handleRenderBatchLabelPDF(w http.ResponseWriter, r *http.Request) {
	rawEntries := strings.TrimSpace(r.URL.Query().Get("entries"))
	var entries []batchLabelEntry
	filenameTag := "mixed"

	if rawEntries != "" {
		parts := strings.Split(rawEntries, ",")
		if len(parts) > 200 {
			writeError(w, http.StatusUnprocessableEntity, "maximum 200 labels per batch")
			return
		}
		for _, part := range parts {
			part = strings.TrimSpace(part)
			if part == "" {
				continue
			}
			et, idStr, ok := strings.Cut(part, ":")
			if !ok || (et != printer.EntityItem && et != printer.EntityProduct && et != printer.EntityLocation) {
				writeError(w, http.StatusBadRequest, "invalid entry in entries")
				return
			}
			id, err := strconv.ParseInt(strings.TrimSpace(idStr), 10, 64)
			if err != nil || id <= 0 {
				writeError(w, http.StatusBadRequest, "invalid id in entries")
				return
			}
			entries = append(entries, batchLabelEntry{EntityType: et, ID: id})
		}
		if len(entries) == 0 {
			writeError(w, http.StatusBadRequest, "entries is required")
			return
		}
	} else {
		et := strings.TrimSpace(r.URL.Query().Get("entity_type"))
		if et == "" {
			et = printer.EntityItem
		}
		if et != printer.EntityItem && et != printer.EntityProduct && et != printer.EntityLocation {
			writeError(w, http.StatusBadRequest, "invalid entity_type")
			return
		}
		rawIDs := strings.TrimSpace(r.URL.Query().Get("ids"))
		if rawIDs == "" {
			writeError(w, http.StatusBadRequest, "ids is required")
			return
		}
		parts := strings.Split(rawIDs, ",")
		if len(parts) > 200 {
			writeError(w, http.StatusUnprocessableEntity, "maximum 200 labels per batch")
			return
		}
		for _, part := range parts {
			part = strings.TrimSpace(part)
			if part == "" {
				continue
			}
			id, err := strconv.ParseInt(part, 10, 64)
			if err != nil || id <= 0 {
				writeError(w, http.StatusBadRequest, "invalid id in ids")
				return
			}
			entries = append(entries, batchLabelEntry{EntityType: et, ID: id})
		}
		if len(entries) == 0 {
			writeError(w, http.StatusBadRequest, "ids is required")
			return
		}
		filenameTag = et
	}

	media := s.resolvePDFMedia(r.Context(), r)
	overrides := make(map[string]string)
	var renderedLabels []*printer.RenderedLabel
	for _, entry := range entries {
		override, ok := overrides[entry.EntityType]
		if !ok {
			override = s.getTemplateOverride(r.Context(), entry.EntityType)
			overrides[entry.EntityType] = override
		}
		payload, err := s.buildLabelPayload(r.Context(), r, entry.EntityType, entry.ID)
		if errors.Is(err, sql.ErrNoRows) {
			continue
		}
		if err != nil {
			writeInternalError(w, "render batch pdf load", err)
			return
		}
		rendered, err := s.Printer.Render(entry.EntityType, override, payload, media)
		if err != nil {
			writeInternalError(w, "render batch pdf", err)
			return
		}
		renderedLabels = append(renderedLabels, rendered)
	}
	if len(renderedLabels) == 0 {
		writeError(w, http.StatusNotFound, "no matching labels found")
		return
	}
	pdfBytes, err := printer.EncodeMultiPagePDF(renderedLabels)
	if err != nil {
		writeInternalError(w, "encode batch pdf", err)
		return
	}
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`inline; filename="labels-%s-batch.pdf"`, filenameTag))
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(pdfBytes)
}
