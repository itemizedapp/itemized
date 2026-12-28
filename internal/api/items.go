package api

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"itemized/internal/db"
	"itemized/internal/domain"
	"itemized/internal/printer"
)

type Item struct {
	ID                 int64          `json:"id"`
	LegacyUUID         *string        `json:"legacy_uuid,omitempty"`
	ProductID          int64          `json:"product_id"`
	ProductName        string         `json:"product_name,omitempty"`
	Name               *string        `json:"name"`
	VariantID          *int64         `json:"variant_id"`
	VariantName        string         `json:"variant_name,omitempty"`
	LocationID         *int64         `json:"location_id"`
	LocationName       string         `json:"location_name,omitempty"`
	StoreID            *int64         `json:"store_id"`
	StoreName          string         `json:"store_name,omitempty"`
	PriceCents         *int64         `json:"price_cents"`
	VolumeValue        *float64       `json:"volume_value"`
	VolumeUnit         *string        `json:"volume_unit"`
	WeightValue        *float64       `json:"weight_value"`
	WeightUnit         *string        `json:"weight_unit"`
	LengthValue        *float64       `json:"length_value"`
	LengthUnit         *string        `json:"length_unit"`
	CountValue         *float64       `json:"count_value"`
	CountUnit          *string        `json:"count_unit"`
	PurchasedOnDate    *string        `json:"purchased_on_date"`
	OpenedOnDate       *string        `json:"opened_on_date"`
	DueOnDate          *string        `json:"due_on_date"`
	ConsumedOnDate     *string        `json:"consumed_on_date"`
	ConsumedReason     *string                   `json:"consumed_reason"`
	RemainingPercent   *int                      `json:"remaining_percent"`
	RemainingUpdatedAt *string                   `json:"remaining_updated_at"`
	DepletionForecast  *domain.DepletionForecast `json:"depletion_forecast"`
	Notes              *string                   `json:"notes"`
	DisableDueDate     bool           `json:"-"`
	CustomFields       map[string]any `json:"custom_fields"`
	SensitiveFieldsSet []string       `json:"sensitive_fields_set,omitempty"`
	CreatedAt          string         `json:"created_at"`
	UpdatedAt          string         `json:"updated_at"`
}

func (s *Server) listItemsByProduct(ctx context.Context, productID int64, includeConsumed bool) ([]Item, error) {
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
		WHERE i.product_id = ?
	`
	if !includeConsumed {
		query += ` AND i.consumed_on_date IS NULL`
	}
	query += ` ORDER BY CASE WHEN p.disable_due_date != 0 OR i.due_on_date IS NULL OR i.due_on_date = '' THEN 1 ELSE 0 END, CASE WHEN p.disable_due_date != 0 THEN '' ELSE COALESCE(i.due_on_date, '') END ASC, i.id ASC`
	return s.queryItems(ctx, query, productID)
}

// listRecentConsumedByProduct returns the most recently consumed units for a
// product, most recent first, bounded to 20 rows for product-detail history.
func (s *Server) listRecentConsumedByProduct(ctx context.Context, productID int64) ([]Item, error) {
	return s.queryItems(ctx, `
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
		WHERE i.product_id = ? AND i.consumed_on_date IS NOT NULL
		ORDER BY i.consumed_on_date DESC, i.id DESC
		LIMIT 20
	`, productID)
}

func (s *Server) listItemsByLocation(ctx context.Context, locationID int64) ([]Item, error) {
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
		WHERE i.location_id = ? AND i.consumed_on_date IS NULL
		ORDER BY CASE WHEN p.disable_due_date != 0 OR i.due_on_date IS NULL OR i.due_on_date = '' THEN 1 ELSE 0 END, CASE WHEN p.disable_due_date != 0 THEN '' ELSE COALESCE(i.due_on_date, '') END ASC, i.id ASC
	`
	return s.queryItems(ctx, query, locationID)
}

func (s *Server) getItemByID(ctx context.Context, id int64) (*Item, error) {
	items, err := s.queryItems(ctx, `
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
		WHERE i.id = ?
	`, id)
	if err != nil {
		return nil, err
	}
	if len(items) == 0 {
		return nil, sql.ErrNoRows
	}
	return &items[0], nil
}

type sqlQuerier interface {
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
}

func locationHierarchyMap(ctx context.Context, q sqlQuerier) (map[int64]string, error) {
	rows, err := q.QueryContext(ctx, `SELECT id, name, parent_id FROM locations`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	byID := make(map[int64]Location)
	for rows.Next() {
		var l Location
		var pid sql.NullInt64
		if err := rows.Scan(&l.ID, &l.Name, &pid); err != nil {
			return nil, err
		}
		if pid.Valid {
			v := pid.Int64
			l.ParentID = &v
		}
		byID[l.ID] = l
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	hier := make(map[int64]string, len(byID))
	for id := range byID {
		hier[id] = buildLocationPath(id, byID)
	}
	return hier, nil
}

func (s *Server) queryItems(ctx context.Context, query string, args ...any) ([]Item, error) {
	return s.queryItemsWith(ctx, s.DB, query, args...)
}

func (s *Server) queryItemsWith(ctx context.Context, q sqlQuerier, query string, args ...any) ([]Item, error) {
	locNames, err := locationHierarchyMap(ctx, q)
	if err != nil {
		return nil, err
	}
	rows, err := q.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []Item
	for rows.Next() {
		var it Item
		var lu, itemName, purch, opened, due, consumed, reason, remUpd, notes sql.NullString
		var vid, lid, sid, priceCents, remPct sql.NullInt64
		var disableDue int
		var volV, wtV, lenV, cntV sql.NullFloat64
		var volU, wtU, lenU, cntU sql.NullString
		if err := rows.Scan(
			&it.ID, &lu, &it.ProductID, &it.ProductName, &disableDue, &itemName, &vid, &it.VariantName,
			&lid, &sid, &it.StoreName, &priceCents,
			&purch, &opened, &due, &consumed, &reason, &remPct, &remUpd, &notes,
			&volV, &volU, &wtV, &wtU, &lenV, &lenU, &cntV, &cntU,
			&it.CreatedAt, &it.UpdatedAt,
		); err != nil {
			return nil, err
		}
		it.DisableDueDate = disableDue != 0
		it.LegacyUUID = nullStrPtr(lu)
		it.Name = trimOptionalString(nullStrPtr(itemName))
		it.VariantID = nullInt64Ptr(vid)
		it.LocationID = nullInt64Ptr(lid)
		it.StoreID = nullInt64Ptr(sid)
		it.PriceCents = nullInt64Ptr(priceCents)
		meas := measurementFromSQL(volV, volU, wtV, wtU, lenV, lenU, cntV, cntU)
		it.VolumeValue, it.VolumeUnit = meas.VolumeValue, meas.VolumeUnit
		it.WeightValue, it.WeightUnit = meas.WeightValue, meas.WeightUnit
		it.LengthValue, it.LengthUnit = meas.LengthValue, meas.LengthUnit
		it.CountValue, it.CountUnit = meas.CountValue, meas.CountUnit
		if it.LocationID != nil {
			if name, ok := locNames[*it.LocationID]; ok {
				it.LocationName = name
			}
		}
		it.PurchasedOnDate = nullStrPtr(purch)
		it.OpenedOnDate = nullStrPtr(opened)
		it.DueOnDate = nullStrPtr(due)
		it.ConsumedOnDate = nullStrPtr(consumed)
		it.ConsumedReason = nullStrPtr(reason)
		it.RemainingPercent = nullIntPtr(remPct)
		it.RemainingUpdatedAt = nullStrPtr(remUpd)
		// Legacy consumed rows predate consumed_reason and are treated as "used".
		if it.ConsumedOnDate != nil && it.ConsumedReason == nil {
			used := "used"
			it.ConsumedReason = &used
		}
		it.Notes = nullStrPtr(notes)
		it.CustomFields = map[string]any{}
		list = append(list, it)
	}
	if list == nil {
		list = []Item{}
	}
	return list, rows.Err()
}

func (s *Server) productRecentDueOffsets(ctx context.Context, productID int64) []int {
	var offsets []int
	limit := s.dueDateAverageCount(ctx)
	rows, err := s.DB.QueryContext(ctx, `
		SELECT purchased_on_date, due_on_date FROM items
		WHERE product_id = ? AND purchased_on_date IS NOT NULL AND due_on_date IS NOT NULL
		ORDER BY purchased_on_date DESC, id DESC
		LIMIT ?
	`, productID, limit)
	if err != nil {
		return nil
	}
	defer rows.Close()
	for rows.Next() {
		var pStr, dStr string
		if rows.Scan(&pStr, &dStr) == nil {
			pt, err1 := domain.ParseDate(pStr)
			dt, err2 := domain.ParseDate(dStr)
			if err1 == nil && err2 == nil && pt != nil && dt != nil {
				offsets = append(offsets, int(dt.Sub(*pt).Hours()/24))
			}
		}
	}
	if err := rows.Err(); err != nil {
		return nil
	}
	return offsets
}

func (s *Server) productRollingAverageDueDays(ctx context.Context, productID int64) *int {
	return domain.CalculateRollingAverageDueDays(s.productRecentDueOffsets(ctx, productID))
}

func (s *Server) computeProductDueDate(ctx context.Context, product *Product, purchasedOn time.Time) *string {
	if product == nil || product.DisableDueDate {
		return nil
	}
	var offsets []int
	if product.UseAverageForDueDate {
		offsets = s.productRecentDueOffsets(ctx, product.ID)
	}
	due := domain.CalculatePurchaseDueDate(purchasedOn, product.DefaultDueDays, product.UseAverageForDueDate, offsets)
	return domain.FormatDate(due)
}

// integrationItem is the read-only item projection exposed to integrations by
// GET /api/items. It intentionally contains only the documented fields rather
// than serializing the persistence-facing Item type.
type integrationItem struct {
	ID             int64          `json:"id"`
	ProductID      int64          `json:"product_id"`
	ProductName    string         `json:"product_name"`
	Name           *string        `json:"name"`
	VariantID      *int64         `json:"variant_id"`
	VariantName    *string        `json:"variant_name"`
	LocationID     *int64         `json:"location_id"`
	LocationName   *string        `json:"location_name"`
	Status         string         `json:"status"`
	DueOnDate      *string        `json:"due_on_date"`
	OpenedOnDate   *string        `json:"opened_on_date"`
	ConsumedOnDate *string        `json:"consumed_on_date"`
	ConsumedReason *string        `json:"consumed_reason"`
	Notes          *string        `json:"notes"`
	VolumeValue    *float64       `json:"volume_value"`
	VolumeUnit     *string        `json:"volume_unit"`
	WeightValue    *float64       `json:"weight_value"`
	WeightUnit     *string        `json:"weight_unit"`
	LengthValue    *float64       `json:"length_value"`
	LengthUnit     *string        `json:"length_unit"`
	CountValue     *float64       `json:"count_value"`
	CountUnit      *string        `json:"count_unit"`
	CustomFields   map[string]any `json:"custom_fields"`
	CreatedAt      string         `json:"created_at"`
}

// trimOptionalString trims surrounding whitespace and returns nil when empty.
func trimOptionalString(v *string) *string {
	if v == nil {
		return nil
	}
	trimmed := strings.TrimSpace(*v)
	if trimmed == "" {
		return nil
	}
	return &trimmed
}

// normalizeDatePtr maps NULL and blank date-only values to JSON null.
func normalizeDatePtr(v *string) *string {
	if v == nil || *v == "" {
		return nil
	}
	return v
}

// parsePositiveQueryInt parses an optional positive integer query filter,
// returning (0, false, nil) when the parameter is absent.
func parsePositiveQueryInt(raw string) (int64, bool, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return 0, false, nil
	}
	v, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || v <= 0 {
		return 0, false, errors.New("invalid positive integer")
	}
	return v, true, nil
}

func (s *Server) handleListItems(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()

	status := strings.TrimSpace(q.Get("status"))
	if status == "" {
		status = "in_stock"
	}
	switch status {
	case "in_stock", "consumed", "all":
	default:
		writeError(w, http.StatusBadRequest, "invalid status")
		return
	}

	productID, hasProduct, err := parsePositiveQueryInt(q.Get("product_id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid product_id")
		return
	}
	locationID, hasLocation, err := parsePositiveQueryInt(q.Get("location_id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid location_id")
		return
	}

	dueAfter := strings.TrimSpace(q.Get("due_after"))
	if dueAfter != "" {
		if _, err := domain.ParseDate(dueAfter); err != nil {
			writeError(w, http.StatusBadRequest, "invalid due_after")
			return
		}
	}
	dueBefore := strings.TrimSpace(q.Get("due_before"))
	if dueBefore != "" {
		if _, err := domain.ParseDate(dueBefore); err != nil {
			writeError(w, http.StatusBadRequest, "invalid due_before")
			return
		}
	}
	if dueAfter != "" && dueBefore != "" && dueAfter > dueBefore {
		writeError(w, http.StatusBadRequest, "due_after must not be after due_before")
		return
	}

	consumedAfter := strings.TrimSpace(q.Get("consumed_after"))
	if consumedAfter != "" {
		if _, err := domain.ParseDate(consumedAfter); err != nil {
			writeError(w, http.StatusBadRequest, "invalid consumed_after")
			return
		}
	}
	consumedBefore := strings.TrimSpace(q.Get("consumed_before"))
	if consumedBefore != "" {
		if _, err := domain.ParseDate(consumedBefore); err != nil {
			writeError(w, http.StatusBadRequest, "invalid consumed_before")
			return
		}
	}
	if consumedAfter != "" && consumedBefore != "" && consumedAfter > consumedBefore {
		writeError(w, http.StatusBadRequest, "consumed_after must not be after consumed_before")
		return
	}

	var wheres []string
	var args []any
	switch status {
	case "in_stock":
		wheres = append(wheres, `i.consumed_on_date IS NULL`)
	case "consumed":
		wheres = append(wheres, `i.consumed_on_date IS NOT NULL`)
	}
	if hasProduct {
		wheres = append(wheres, `i.product_id = ?`)
		args = append(args, productID)
	}
	if hasLocation {
		wheres = append(wheres, `i.location_id = ?`)
		args = append(args, locationID)
	}
	if dueAfter != "" {
		wheres = append(wheres, `p.disable_due_date = 0 AND i.due_on_date IS NOT NULL AND i.due_on_date != '' AND i.due_on_date >= ?`)
		args = append(args, dueAfter)
	}
	if dueBefore != "" {
		wheres = append(wheres, `p.disable_due_date = 0 AND i.due_on_date IS NOT NULL AND i.due_on_date != '' AND i.due_on_date <= ?`)
		args = append(args, dueBefore)
	}
	if consumedAfter != "" {
		wheres = append(wheres, `i.consumed_on_date IS NOT NULL AND i.consumed_on_date != '' AND i.consumed_on_date >= ?`)
		args = append(args, consumedAfter)
	}
	if consumedBefore != "" {
		wheres = append(wheres, `i.consumed_on_date IS NOT NULL AND i.consumed_on_date != '' AND i.consumed_on_date <= ?`)
		args = append(args, consumedBefore)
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
	query += ` ORDER BY CASE WHEN p.disable_due_date != 0 OR i.due_on_date IS NULL OR i.due_on_date = '' THEN 1 ELSE 0 END, CASE WHEN p.disable_due_date != 0 THEN '' ELSE COALESCE(i.due_on_date, '') END ASC, i.id ASC`

	items, err := s.queryItems(r.Context(), query, args...)
	if err != nil {
		writeInternalError(w, "list items", err)
		return
	}

	resolvedCF, err := s.resolveIntegrationItemCustomFields(r.Context(), items)
	if err != nil {
		writeInternalError(w, "list items custom fields", err)
		return
	}

	out := make([]integrationItem, 0, len(items))
	for _, it := range items {
		itemStatus := "in_stock"
		if it.ConsumedOnDate != nil {
			itemStatus = "consumed"
		}
		var locationName *string
		if it.LocationID != nil {
			name := it.LocationName
			locationName = &name
		}
		var variantName *string
		if it.VariantID != nil {
			vname := it.VariantName
			variantName = &vname
		}
		cf := resolvedCF[it.ID]
		if cf == nil {
			cf = map[string]any{}
		}
		var dueOnDate *string
		if !it.DisableDueDate {
			dueOnDate = normalizeDatePtr(it.DueOnDate)
		}
		out = append(out, integrationItem{
			ID:             it.ID,
			ProductID:      it.ProductID,
			ProductName:    it.ProductName,
			Name:           it.Name,
			VariantID:      it.VariantID,
			VariantName:    variantName,
			LocationID:     it.LocationID,
			LocationName:   locationName,
			Status:         itemStatus,
			DueOnDate:      dueOnDate,
			OpenedOnDate:   normalizeDatePtr(it.OpenedOnDate),
			ConsumedOnDate: normalizeDatePtr(it.ConsumedOnDate),
			ConsumedReason: it.ConsumedReason,
			Notes:          it.Notes,
			VolumeValue:    it.VolumeValue,
			VolumeUnit:     it.VolumeUnit,
			WeightValue:    it.WeightValue,
			WeightUnit:     it.WeightUnit,
			LengthValue:    it.LengthValue,
			LengthUnit:     it.LengthUnit,
			CountValue:     it.CountValue,
			CountUnit:      it.CountUnit,
			CustomFields:   cf,
			CreatedAt:      it.CreatedAt,
		})
	}

	writeJSON(w, http.StatusOK, map[string]any{"items": out})
}

func (s *Server) handleCreateItems(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ProductID            int64          `json:"product_id"`
		Name                 *string        `json:"name"`
		VariantID            *int64         `json:"variant_id"`
		LocationID           *int64         `json:"location_id"`
		SetAsDefaultLocation bool           `json:"set_as_default_location"`
		StoreID              *int64         `json:"store_id"`
		PriceCents           *int64         `json:"price_cents"`
		PurchasedOnDate      *string        `json:"purchased_on_date"`
		DueOnDate            *string        `json:"due_on_date"`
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
		Quantity             int            `json:"quantity"`
		LabelPrintMode       string         `json:"label_print_mode"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.ProductID <= 0 {
		writeError(w, http.StatusUnprocessableEntity, "product_id is required")
		return
	}
	itemMeas := domain.Measurement{
		VolumeValue: req.VolumeValue, VolumeUnit: req.VolumeUnit,
		WeightValue: req.WeightValue, WeightUnit: req.WeightUnit,
		LengthValue: req.LengthValue, LengthUnit: req.LengthUnit,
		CountValue: req.CountValue, CountUnit: req.CountUnit,
	}
	if err := domain.ValidateMeasurement(itemMeas); err != nil {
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
	if err := validateOptionalStoreAndPrice(r.Context(), s.DB, req.StoreID, req.PriceCents); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}

	p, err := s.getProductByID(r.Context(), req.ProductID)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "product not found")
		return
	}
	if err != nil {
		writeInternalError(w, "create items load product", err)
		return
	}

	locID := req.LocationID
	if locID == nil {
		v := p.DefaultLocationID
		locID = &v
	}

	// Fork fixes (design decision 4): reject a variant from another product
	// and an unparseable due date, like the shared layer did.
	if req.VariantID != nil {
		if err := s.validateVariantOfProduct(r.Context(), *req.VariantID, p.ID); err != nil {
			if errors.Is(err, errVariantNotOwned) {
				writeError(w, http.StatusUnprocessableEntity, err.Error())
			} else {
				writeInternalError(w, "create item validate variant", err)
			}
			return
		}
	}
	if req.DueOnDate != nil {
		if _, err := domain.ParseDate(*req.DueOnDate); err != nil {
			writeError(w, http.StatusUnprocessableEntity, "invalid due_on_date")
			return
		}
	}

	purchDate := todayUTC()
	if req.PurchasedOnDate != nil && *req.PurchasedOnDate != "" {
		parsed, err := domain.ParseDate(*req.PurchasedOnDate)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, "invalid purchased_on_date")
			return
		}
		if parsed != nil {
			purchDate = *parsed
		}
	}
	purchStr := purchDate.Format(domain.DateLayout)

	dueStr := req.DueOnDate
	if dueStr == nil || *dueStr == "" {
		dueStr = s.computeProductDueDate(r.Context(), p, purchDate)
	}

	cfOps, err := s.prepareCustomFieldOps(r.Context(), s.DB, p.CategoryID, "item_custom_field_values", "item_id", 0, customFieldScopeItem, req.CustomFields)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	if err := s.validateRequiredCustomFields(r.Context(), s.DB, p.CategoryID, "item_custom_field_values", "item_id", 0, 0, customFieldScopeItem, cfOps); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}

	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		writeInternalError(w, "create items begin tx", err)
		return
	}
	defer tx.Rollback()

	now := db.NowUTC()
	itemName := trimOptionalString(req.Name)
	createdIDs, err := s.insertItemsTx(r.Context(), tx, p.ID, itemName, req.VariantID, locID, req.StoreID, req.PriceCents, purchStr, dueStr, trimOptionalString(req.Notes), itemMeas, req.Quantity, now)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, "unable to create item")
		return
	}
	if len(cfOps) > 0 {
		for _, itemID := range createdIDs {
			if _, err := applyCustomFieldOpsTx(r.Context(), tx, "item_custom_field_values", "item_id", itemID, cfOps, now); err != nil {
				writeError(w, http.StatusUnprocessableEntity, err.Error())
				return
			}
		}
	}
	if req.SetAsDefaultLocation && req.LocationID != nil && *req.LocationID > 0 && *req.LocationID != p.DefaultLocationID {
		if _, err := tx.ExecContext(r.Context(), `UPDATE products SET default_location_id = ?, updated_at = ? WHERE id = ? AND default_location_id != ?`, *req.LocationID, now, p.ID, *req.LocationID); err != nil {
			writeInternalError(w, "create items update default location", err)
			return
		}
	}
	if _, err := tx.ExecContext(r.Context(), `UPDATE products SET manually_added_to_shopping_list = 0, shopping_list_quantity = NULL, updated_at = ? WHERE id = ? AND (manually_added_to_shopping_list != 0 OR shopping_list_quantity IS NOT NULL)`, now, p.ID); err != nil {
		writeInternalError(w, "create items clear shopping list", err)
		return
	}
	if _, err := tx.ExecContext(r.Context(), `DELETE FROM shopping_cart_items WHERE product_id = ?`, p.ID); err != nil {
		writeInternalError(w, "create items clear cart shopping list", err)
		return
	}
	if err := tx.Commit(); err != nil {
		writeInternalError(w, "create items commit", err)
		return
	}
	s.publishShoppingChanged("shopping_updated")
	s.publishInventoryChanged()

	var created []Item
	for _, id := range createdIDs {
		if it, err := s.getItemByID(r.Context(), id); err == nil {
			created = append(created, *it)
		}
	}
	if len(created) > 0 {
		_, _ = s.attachProductDetailCustomFields(r.Context(), p, nil, created, nil, false)
	}

	mode := req.LabelPrintMode
	if mode == "" {
		mode = p.LabelPrintMode
	}
	warnings := s.printBatchForPurchase(r.Context(), r, p, created, mode)
	pdfURLs := s.purchasePDFURLs(r.Context(), p, created, mode)

	writeJSON(w, http.StatusCreated, map[string]any{
		"items":          created,
		"print_warnings": warnings,
		"pdf_urls":       pdfURLs,
	})
}

func (s *Server) insertItemsTx(ctx context.Context, tx *sql.Tx, productID int64, name *string, variantID *int64, locationID *int64, storeID *int64, priceCents *int64, purchasedOn string, dueOn *string, notes *string, meas domain.Measurement, quantity int, now string) ([]int64, error) {
	ids := make([]int64, 0, quantity)
	for i := 0; i < quantity; i++ {
		args := append([]any{productID, name, variantID, locationID, storeID, priceCents, purchasedOn, dueOn, notes}, measurementArgs(meas)...)
		args = append(args, now, now)
		res, err := tx.ExecContext(ctx, `
			INSERT INTO items (product_id, name, variant_id, location_id, store_id, price_cents, purchased_on_date, due_on_date, notes,
				volume_value, volume_unit, weight_value, weight_unit, length_value, length_unit, count_value, count_unit,
				created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, args...)
		if err != nil {
			return nil, err
		}
		id, _ := res.LastInsertId()
		ids = append(ids, id)
	}
	return ids, nil
}

func (s *Server) handleUpdateItem(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid item id")
		return
	}
	existing, err := s.getItemByID(r.Context(), id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "item not found")
		return
	}
	if err != nil {
		writeInternalError(w, "update item load", err)
		return
	}

	var req map[string]any
	if !decodeJSON(w, r, &req) {
		return
	}
	// Fork fix (design decision 4): drop the client-sent "id" key so
	// lifecycle-only patches are recognized, like the old shared layer did.
	delete(req, "id")

	// Apply partial updates (allowing explicit null to clear dates for Undo!).
	locID := existing.LocationID
	if v, ok := req["location_id"]; ok {
		if v == nil {
			locID = nil
		} else if f, ok := v.(float64); ok {
			x := int64(f)
			locID = &x
		}
	}
	varID := existing.VariantID
	if v, ok := req["variant_id"]; ok {
		if v == nil {
			varID = nil
		} else if f, ok := v.(float64); ok {
			x := int64(f)
			varID = &x
		}
	}
	storeID, err := patchOptionalStoreID(r.Context(), s.DB, req, "store_id", existing.StoreID)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	priceCents, err := patchOptionalPriceCents(req, "price_cents", existing.PriceCents)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	purch := patchNullableString(req, "purchased_on_date", existing.PurchasedOnDate)
	opened := patchNullableString(req, "opened_on_date", existing.OpenedOnDate)
	due := patchNullableString(req, "due_on_date", existing.DueOnDate)
	consumed := patchNullableString(req, "consumed_on_date", existing.ConsumedOnDate)
	reason := existing.ConsumedReason
	if v, ok := req["consumed_reason"]; ok {
		if v == nil {
			reason = nil
		} else if s, ok := v.(string); ok && s == "" {
			reason = nil
		} else if s, ok := v.(string); ok {
			reason = &s
		} else {
			writeError(w, http.StatusUnprocessableEntity, "invalid consumed_reason")
			return
		}
	}
	if err := validateConsumedReason(reason); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	// Fork fixes (design decision 4): only values this patch changes are
	// checked, so an item with older bad data stays editable.
	if varID != nil && (existing.VariantID == nil || *varID != *existing.VariantID) {
		if err := s.validateVariantOfProduct(r.Context(), *varID, existing.ProductID); err != nil {
			if errors.Is(err, errVariantNotOwned) {
				writeError(w, http.StatusUnprocessableEntity, err.Error())
			} else {
				writeInternalError(w, "update item validate variant", err)
			}
			return
		}
	}
	for field, v := range map[string]*string{"purchased_on_date": purch, "opened_on_date": opened, "due_on_date": due, "consumed_on_date": consumed} {
		if _, ok := req[field]; !ok || v == nil {
			continue
		}
		if _, err := domain.ParseDate(*v); err != nil {
			writeError(w, http.StatusUnprocessableEntity, "invalid "+field)
			return
		}
	}
	// Restoring an item to stock also clears its disposition.
	if consumed == nil {
		reason = nil
	}
	remainingPct := existing.RemainingPercent
	remainingUpdatedAt := existing.RemainingUpdatedAt
	hasRemPct := false
	hasRemPctNonNull := false
	if v, ok := req["remaining_percent"]; ok {
		hasRemPct = true
		if v == nil {
			remainingPct = nil
			remainingUpdatedAt = nil
		} else if f, ok := v.(float64); ok && !math.IsNaN(f) && !math.IsInf(f, 0) && f == math.Trunc(f) && f >= 1 && f <= 100 {
			pct := int(f)
			remainingPct = &pct
			hasRemPctNonNull = true
		} else {
			writeError(w, http.StatusUnprocessableEntity, "remaining_percent must be an integer between 1 and 100")
			return
		}
	}
	_, hasRemUpdatedAt := req["remaining_updated_at"]
	if hasRemUpdatedAt {
		v := req["remaining_updated_at"]
		if v == nil {
			remainingUpdatedAt = nil
		} else if s, ok := v.(string); ok {
			if s == "" {
				remainingUpdatedAt = nil
			} else if _, err := domain.ParseDate(s); err != nil {
				writeError(w, http.StatusUnprocessableEntity, "remaining_updated_at must be YYYY-MM-DD")
				return
			} else {
				cp := s
				remainingUpdatedAt = &cp
			}
		} else {
			writeError(w, http.StatusUnprocessableEntity, "remaining_updated_at must be YYYY-MM-DD")
			return
		}
	}
	autoOpened := false
	var productForReprint *Product
	if hasRemPctNonNull {
		today := todayUTC()
		todayStr := today.Format(domain.DateLayout)
		if !hasRemUpdatedAt {
			remainingUpdatedAt = &todayStr
		}
		_, hasOpenedKey := req["opened_on_date"]
		if opened == nil && !hasOpenedKey {
			opened = &todayStr
			autoOpened = true
			if p, pErr := s.getProductByID(r.Context(), existing.ProductID); pErr == nil && p != nil {
				productForReprint = p
				if _, hasDueKey := req["due_on_date"]; !hasDueKey && !p.DisableDueDate {
					var existingDue *time.Time
					if due != nil {
						existingDue, _ = domain.ParseDate(*due)
					}
					due = domain.FormatDate(domain.CalculateOpenDueDate(today, existingDue, p.DefaultDueDaysOnOpen))
				}
			}
		}
	}
	name := patchTrimmedNullableString(req, "name", existing.Name)
	notes := patchTrimmedNullableString(req, "notes", existing.Notes)
	currentMeas := domain.Measurement{
		VolumeValue: existing.VolumeValue, VolumeUnit: existing.VolumeUnit,
		WeightValue: existing.WeightValue, WeightUnit: existing.WeightUnit,
		LengthValue: existing.LengthValue, LengthUnit: existing.LengthUnit,
		CountValue: existing.CountValue, CountUnit: existing.CountUnit,
	}
	nextMeas, _, err := applyMeasurementPatch(req, currentMeas)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}

	var cfOps []customFieldOp
	var prodCatID int64
	if rawCF, ok := req["custom_fields"]; ok && rawCF != nil {
		cfMap, isMap := rawCF.(map[string]any)
		if !isMap {
			writeError(w, http.StatusUnprocessableEntity, "custom_fields must be an object")
			return
		}
		if err := s.DB.QueryRowContext(r.Context(), `SELECT category_id FROM products WHERE id = ?`, existing.ProductID).Scan(&prodCatID); err != nil {
			writeInternalError(w, "update item load product category", err)
			return
		}
		cfOps, err = s.prepareCustomFieldOps(r.Context(), s.DB, prodCatID, "item_custom_field_values", "item_id", id, customFieldScopeItem, cfMap)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
	}
	if !isLifecycleOnlyItemPatch(req) {
		if prodCatID == 0 {
			if err := s.DB.QueryRowContext(r.Context(), `SELECT category_id FROM products WHERE id = ?`, existing.ProductID).Scan(&prodCatID); err != nil {
				writeInternalError(w, "update item load product category", err)
				return
			}
		}
		if err := s.validateRequiredCustomFields(r.Context(), s.DB, prodCatID, "item_custom_field_values", "item_id", id, 0, customFieldScopeItem, cfOps); err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
	}

	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		writeInternalError(w, "update item begin tx", err)
		return
	}
	defer tx.Rollback()

	now := db.NowUTC()
	updateArgs := []any{name, varID, locID, storeID, priceCents, purch, opened, due, consumed, reason, remainingPct, remainingUpdatedAt, notes}
	updateArgs = append(updateArgs, measurementArgs(nextMeas)...)
	updateArgs = append(updateArgs, now, id)
	_, err = tx.ExecContext(r.Context(), `
		UPDATE items SET name = ?, variant_id = ?, location_id = ?, store_id = ?, price_cents = ?, purchased_on_date = ?, opened_on_date = ?, due_on_date = ?, consumed_on_date = ?, consumed_reason = ?, remaining_percent = ?, remaining_updated_at = ?, notes = ?,
			volume_value = ?, volume_unit = ?, weight_value = ?, weight_unit = ?, length_value = ?, length_unit = ?, count_value = ?, count_unit = ?,
			updated_at = ?
		WHERE id = ?
	`, updateArgs...)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, "unable to update item")
		return
	}
	var detachedImages []string
	if len(cfOps) > 0 {
		detachedImages, err = applyCustomFieldOpsTx(r.Context(), tx, "item_custom_field_values", "item_id", id, cfOps, now)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
	}
	if err := tx.Commit(); err != nil {
		writeInternalError(w, "update item commit", err)
		return
	}
	s.cleanupUnreferencedImageIDs(r.Context(), detachedImages)
	updated, _ := s.getItemByID(r.Context(), id)
	var pForUpdate *Product
	if updated != nil {
		if productForReprint != nil {
			pForUpdate = productForReprint
		} else if p, pErr := s.getProductByID(r.Context(), existing.ProductID); pErr == nil && p != nil {
			pForUpdate = p
		}
		if pForUpdate != nil {
			tmp := []Item{*updated}
			_, _ = s.attachProductDetailCustomFields(r.Context(), pForUpdate, nil, tmp, nil, false)
			updated = &tmp[0]
			if pForUpdate.TrackPartialStock && updated.ConsumedOnDate == nil {
				if pfMap, pfErr := db.LoadPartialStockForecasts(r.Context(), s.DB, []int64{existing.ProductID}, todayUTC()); pfErr == nil {
					if pf := pfMap[existing.ProductID]; pf != nil {
						updated.DepletionForecast = pf.ItemForecasts[updated.ID]
					}
				}
			}
		}
	}
	var printWarnings []string
	var pdfURLs []string
	if autoOpened && pForUpdate != nil && updated != nil {
		printWarnings = s.reprintIfDueDateChanged(r.Context(), r, pForUpdate, existing.DueOnDate, updated)
		pdfURLs = s.reprintPDFURLsIfDueDateChanged(r.Context(), pForUpdate, existing.DueOnDate, updated)
	}
	s.publishInventoryChanged()
	_, hasOpenedPatch := req["opened_on_date"]
	_, hasConsumedPatch := req["consumed_on_date"]
	if hasRemPct || hasRemUpdatedAt || hasOpenedPatch || hasConsumedPatch || autoOpened || (pForUpdate != nil && pForUpdate.TrackPartialStock) {
		s.publishShoppingChanged("shopping_updated")
	}
	resp := map[string]any{"item": updated}
	if len(printWarnings) > 0 {
		resp["print_warnings"] = printWarnings
	}
	if len(pdfURLs) > 0 {
		resp["pdf_urls"] = pdfURLs
	}
	writeJSON(w, http.StatusOK, resp)
}

// errItemConsumed is returned when an operation targets a consumed item.
// Fork fix (design decision 4): upstream silently moved or opened consumed
// items; the fork refuses with 409.
var errItemConsumed = errors.New("item is already consumed")

// errVariantNotOwned is returned when a variant does not exist or belongs to
// another product. Fork fix (design decision 4); distinct from DB errors so
// callers can map it to 422 while unexpected failures stay 500.
var errVariantNotOwned = errors.New("variant_id does not belong to this product")

// validateVariantOfProduct reports whether variantID belongs to productID.
// Fork fix (design decision 4): upstream's item create/update and bulk
// update_variant accept a variant from another product.
func (s *Server) validateVariantOfProduct(ctx context.Context, variantID, productID int64) error {
	var owner int64
	err := s.DB.QueryRowContext(ctx, `SELECT product_id FROM variants WHERE id = ?`, variantID).Scan(&owner)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && owner != productID) {
		return errVariantNotOwned
	}
	return err
}

// validateConsumedReason accepts the optional stored disposition values.
func validateConsumedReason(reason *string) error {
	if reason == nil {
		return nil
	}
	switch *reason {
	case "used", "spoiled", "missing":
		return nil
	default:
		return fmt.Errorf("invalid consumed_reason")
	}
}

// parseConsumeReason decodes an optional {"reason": "used"|"spoiled"} body from
// a standard consume endpoint. An empty body defaults to "used"; "missing" is
// reserved for audit reconciliation and item updates.
func parseConsumeReason(w http.ResponseWriter, r *http.Request) (string, bool) {
	reason, _, ok := parseProductConsumeOptions(w, r)
	return reason, ok
}

// parseProductConsumeOptions decodes an optional {"reason": "used"|"spoiled", "location_id": <id|null>}
// JSON body from product consume endpoints.
func parseProductConsumeOptions(w http.ResponseWriter, r *http.Request) (string, *int64, bool) {
	var req struct {
		Reason     string `json:"reason"`
		LocationID *int64 `json:"location_id"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxJSONBodyBytes)
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(&req); err != nil && !errors.Is(err, io.EOF) {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeError(w, http.StatusRequestEntityTooLarge, "request body too large")
		} else {
			writeError(w, http.StatusBadRequest, "invalid json")
		}
		return "", nil, false
	}
	switch strings.TrimSpace(req.Reason) {
	case "":
		return "used", req.LocationID, true
	case "used", "spoiled":
		return strings.TrimSpace(req.Reason), req.LocationID, true
	default:
		writeError(w, http.StatusUnprocessableEntity, "invalid reason")
		return "", nil, false
	}
}

// parseOptionalLocationIDBody decodes an optional {"location_id": <id|null>} body.
func parseOptionalLocationIDBody(w http.ResponseWriter, r *http.Request) (*int64, bool) {
	var req struct {
		LocationID *int64 `json:"location_id"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxJSONBodyBytes)
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(&req); err != nil && !errors.Is(err, io.EOF) {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeError(w, http.StatusRequestEntityTooLarge, "request body too large")
		} else {
			writeError(w, http.StatusBadRequest, "invalid json")
		}
		return nil, false
	}
	return req.LocationID, true
}

func (s *Server) resolveOptionalLocationScope(ctx context.Context, w http.ResponseWriter, locationID *int64) ([]int64, bool) {
	if locationID == nil {
		return nil, true
	}
	if *locationID <= 0 {
		writeError(w, http.StatusUnprocessableEntity, "invalid location_id")
		return nil, false
	}
	locs, byID, err := s.listAllLocations(ctx)
	if err != nil {
		writeInternalError(w, "load locations for scope", err)
		return nil, false
	}
	if _, ok := byID[*locationID]; !ok {
		writeError(w, http.StatusUnprocessableEntity, "location_id not found")
		return nil, false
	}
	allowed := collectDescendantLocationIDs(*locationID, locs)
	ids := make([]int64, 0, len(allowed))
	for id := range allowed {
		ids = append(ids, id)
	}
	sort.Slice(ids, func(i, j int) bool { return ids[i] < ids[j] })
	return ids, true
}

func locationIDInClause(ids []int64, column string) (string, []any) {
	if len(ids) == 0 {
		return "", nil
	}
	ph := strings.TrimRight(strings.Repeat("?,", len(ids)), ",")
	args := make([]any, len(ids))
	for i, id := range ids {
		args[i] = id
	}
	return " AND " + column + " IN (" + ph + ")", args
}

func patchNullableString(m map[string]any, key string, current *string) *string {
	v, ok := m[key]
	if !ok {
		return current
	}
	if v == nil {
		return nil
	}
	s, ok := v.(string)
	if !ok || s == "" {
		return nil
	}
	return &s
}

func patchTrimmedNullableString(m map[string]any, key string, current *string) *string {
	v, ok := m[key]
	if !ok {
		return current
	}
	if v == nil {
		return nil
	}
	s, ok := v.(string)
	if !ok {
		return nil
	}
	trimmed := strings.TrimSpace(s)
	if trimmed == "" {
		return nil
	}
	return &trimmed
}

func (s *Server) handleDeleteItem(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid item id")
		return
	}
	detached, err := s.imageIDsForDeleteCandidates(r.Context(), s.DB, "item_custom_field_values", "item_id", []int64{id})
	if err != nil {
		writeInternalError(w, "delete item load image candidates", err)
		return
	}
	res, err := s.DB.ExecContext(r.Context(), `DELETE FROM items WHERE id = ?`, id)
	if err != nil {
		writeInternalError(w, "delete item", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "item not found")
		return
	}
	s.cleanupUnreferencedImageIDs(r.Context(), detached)
	s.publishInventoryChanged()
	s.publishShoppingChanged("shopping_updated")
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleConsumeItem(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid item id")
		return
	}
	reason, ok := parseConsumeReason(w, r)
	if !ok {
		return
	}
	prev, err := s.getItemByID(r.Context(), id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "item not found")
		return
	}
	if err != nil {
		writeInternalError(w, "consume item load", err)
		return
	}
	if prev.ConsumedOnDate != nil {
		writeJSON(w, http.StatusOK, map[string]any{
			"item":             prev,
			"previous":         prev,
			"already_consumed": true,
		})
		return
	}
	today := todayUTC().Format(domain.DateLayout)
	now := db.NowUTC()
	if _, err := s.DB.ExecContext(r.Context(), `UPDATE items SET consumed_on_date = ?, consumed_reason = ?, updated_at = ? WHERE id = ?`, today, reason, now, id); err != nil {
		writeInternalError(w, "consume item update", err)
		return
	}
	updated, _ := s.getItemByID(r.Context(), id)
	s.publishInventoryChanged()
	s.publishShoppingChanged("shopping_updated")
	writeJSON(w, http.StatusOK, map[string]any{"item": updated, "previous": prev, "already_consumed": false})
}

func (s *Server) handleConsumeNextProductItem(w http.ResponseWriter, r *http.Request) {
	productID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid product id")
		return
	}
	reason, locationID, ok := parseProductConsumeOptions(w, r)
	if !ok {
		return
	}
	scopeIDs, ok := s.resolveOptionalLocationScope(r.Context(), w, locationID)
	if !ok {
		return
	}
	if _, err := s.getProductByID(r.Context(), productID); errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "product not found")
		return
	} else if err != nil {
		writeInternalError(w, "consume next load product", err)
		return
	}

	locClause, locArgs := locationIDInClause(scopeIDs, "i.location_id")
	queryArgs := append([]any{productID}, locArgs...)
	updLocClause, updLocArgs := locationIDInClause(scopeIDs, "location_id")
	today := todayUTC().Format(domain.DateLayout)
	now := db.NowUTC()
	var nextID int64
	var prev *Item
	for {
		err = s.DB.QueryRowContext(r.Context(), `
			SELECT i.id FROM items i
			JOIN products p ON p.id = i.product_id
			WHERE i.product_id = ? AND i.consumed_on_date IS NULL`+locClause+`
			ORDER BY CASE WHEN p.disable_due_date != 0 OR i.due_on_date IS NULL OR i.due_on_date = '' THEN 1 ELSE 0 END, CASE WHEN p.disable_due_date != 0 THEN '' ELSE COALESCE(i.due_on_date, '') END ASC, i.id ASC
			LIMIT 1
		`, queryArgs...).Scan(&nextID)
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusConflict, "no in-stock items to consume")
			return
		}
		if err != nil {
			writeInternalError(w, "consume next select item", err)
			return
		}

		prev, err = s.getItemByID(r.Context(), nextID)
		if err != nil {
			writeInternalError(w, "consume next load item", err)
			return
		}

		// Fork fix (design decision 4): the UPDATE only claims rows that are
		// still unconsumed and inside the requested location scope; when a
		// concurrent consumer took the selected item first (or moved it out of
		// scope), select the next unconsumed item and retry.
		updateArgs := append([]any{today, reason, now, nextID}, updLocArgs...)
		res, err := s.DB.ExecContext(r.Context(), `UPDATE items SET consumed_on_date = ?, consumed_reason = ?, updated_at = ? WHERE id = ? AND consumed_on_date IS NULL`+updLocClause, updateArgs...)
		if err != nil {
			writeInternalError(w, "consume next update item", err)
			return
		}
		if n, _ := res.RowsAffected(); n == 0 {
			continue
		}
		break
	}
	updated, err := s.getItemByID(r.Context(), nextID)
	if err != nil {
		writeInternalError(w, "consume next reload item", err)
		return
	}
	s.publishInventoryChanged()
	s.publishShoppingChanged("shopping_updated")
	writeJSON(w, http.StatusOK, map[string]any{"item": updated, "previous": prev})
}

func (s *Server) handleConsumeAllProductItems(w http.ResponseWriter, r *http.Request) {
	productID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid product id")
		return
	}
	reason, locationID, ok := parseProductConsumeOptions(w, r)
	if !ok {
		return
	}
	scopeIDs, ok := s.resolveOptionalLocationScope(r.Context(), w, locationID)
	if !ok {
		return
	}

	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		writeInternalError(w, "consume all begin tx", err)
		return
	}
	defer tx.Rollback()

	var exists int
	if err := tx.QueryRowContext(r.Context(), `SELECT 1 FROM products WHERE id = ?`, productID).Scan(&exists); errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "product not found")
		return
	} else if err != nil {
		writeInternalError(w, "consume all load product", err)
		return
	}

	selLocClause, selLocArgs := locationIDInClause(scopeIDs, "i.location_id")
	selectArgs := append([]any{productID}, selLocArgs...)
	updated, err := s.queryItemsWith(r.Context(), tx, `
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
		WHERE i.product_id = ? AND i.consumed_on_date IS NULL`+selLocClause+`
		ORDER BY CASE WHEN p.disable_due_date != 0 OR i.due_on_date IS NULL OR i.due_on_date = '' THEN 1 ELSE 0 END, CASE WHEN p.disable_due_date != 0 THEN '' ELSE COALESCE(i.due_on_date, '') END ASC, i.id ASC
	`, selectArgs...)
	if err != nil {
		writeInternalError(w, "consume all select items", err)
		return
	}

	if len(updated) == 0 {
		writeError(w, http.StatusConflict, "no in-stock items to consume")
		return
	}

	today := todayUTC().Format(domain.DateLayout)
	now := db.NowUTC()
	updLocClause, updLocArgs := locationIDInClause(scopeIDs, "location_id")
	updateArgs := append([]any{today, reason, now, productID}, updLocArgs...)
	res, err := tx.ExecContext(r.Context(), `
		UPDATE items SET consumed_on_date = ?, consumed_reason = ?, updated_at = ?
		WHERE product_id = ? AND consumed_on_date IS NULL`+updLocClause, updateArgs...)
	if err != nil {
		writeInternalError(w, "consume all update items", err)
		return
	}
	consumedCount, err := res.RowsAffected()
	if err != nil {
		writeInternalError(w, "consume all rows affected", err)
		return
	}
	if consumedCount == 0 {
		writeError(w, http.StatusConflict, "no in-stock items to consume")
		return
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
		writeInternalError(w, "consume all commit", err)
		return
	}

	if s.afterConsumeAllCommitHook != nil {
		s.afterConsumeAllCommitHook()
	}

	s.publishInventoryChanged()
	s.publishShoppingChanged("shopping_updated")
	writeJSON(w, http.StatusOK, map[string]any{
		"items":          updated,
		"consumed_count": consumedCount,
	})
}

func (s *Server) openUnopenedItem(ctx context.Context, r *http.Request, prev *Item, p *Product) (*Item, []string, []string, error) {
	today := todayUTC()
	nextDue := prev.DueOnDate
	if !p.DisableDueDate {
		var existingDue *time.Time
		if prev.DueOnDate != nil {
			existingDue, _ = domain.ParseDate(*prev.DueOnDate)
		}
		nextDue = domain.FormatDate(domain.CalculateOpenDueDate(today, existingDue, p.DefaultDueDaysOnOpen))
	}
	openStr := today.Format(domain.DateLayout)
	now := db.NowUTC()
	// Fork fix (design decision 4): only open rows that are still unconsumed;
	// a concurrent consume between the pre-check and this UPDATE maps to 409.
	res, err := s.DB.ExecContext(ctx, `UPDATE items SET opened_on_date = ?, due_on_date = ?, updated_at = ? WHERE id = ? AND consumed_on_date IS NULL`, openStr, nextDue, now, prev.ID)
	if err != nil {
		return nil, nil, nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, nil, nil, errItemConsumed
	}
	updated, err := s.getItemByID(ctx, prev.ID)
	if err != nil {
		return nil, nil, nil, err
	}
	s.publishInventoryChanged()
	s.publishShoppingChanged("shopping_updated")
	warnings := s.reprintIfDueDateChanged(ctx, r, p, prev.DueOnDate, updated)
	pdfURLs := s.reprintPDFURLsIfDueDateChanged(ctx, p, prev.DueOnDate, updated)
	return updated, warnings, pdfURLs, nil
}

func (s *Server) handleOpenItem(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid item id")
		return
	}
	prev, err := s.getItemByID(r.Context(), id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "item not found")
		return
	}
	if err != nil {
		writeInternalError(w, "open item load", err)
		return
	}
	if prev.OpenedOnDate != nil {
		writeJSON(w, http.StatusOK, map[string]any{
			"item":           prev,
			"previous":       prev,
			"already_opened": true,
			"print_warnings": nil,
		})
		return
	}
	// Fork fix (design decision 4): refuse to open a consumed item.
	if prev.ConsumedOnDate != nil {
		writeError(w, http.StatusConflict, "item is already consumed")
		return
	}
	p, err := s.getProductByID(r.Context(), prev.ProductID)
	if err != nil {
		writeInternalError(w, "open item load product", err)
		return
	}

	updated, warnings, pdfURLs, err := s.openUnopenedItem(r.Context(), r, prev, p)
	if errors.Is(err, errItemConsumed) {
		writeError(w, http.StatusConflict, "item is already consumed")
		return
	}
	if err != nil {
		writeInternalError(w, "open item update", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"item":           updated,
		"previous":       prev,
		"already_opened": false,
		"print_warnings": warnings,
		"pdf_urls":       pdfURLs,
	})
}

func (s *Server) handleOpenNextProductItem(w http.ResponseWriter, r *http.Request) {
	productID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid product id")
		return
	}
	locationID, ok := parseOptionalLocationIDBody(w, r)
	if !ok {
		return
	}
	scopeIDs, ok := s.resolveOptionalLocationScope(r.Context(), w, locationID)
	if !ok {
		return
	}
	p, err := s.getProductByID(r.Context(), productID)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "product not found")
		return
	} else if err != nil {
		writeInternalError(w, "open next load product", err)
		return
	}

	locClause, locArgs := locationIDInClause(scopeIDs, "i.location_id")
	queryArgs := append([]any{productID}, locArgs...)
	var nextID int64
	err = s.DB.QueryRowContext(r.Context(), `
		SELECT i.id FROM items i
		JOIN products p ON p.id = i.product_id
		WHERE i.product_id = ? AND i.consumed_on_date IS NULL AND (i.opened_on_date IS NULL OR i.opened_on_date = '')`+locClause+`
		ORDER BY CASE WHEN p.disable_due_date != 0 OR i.due_on_date IS NULL OR i.due_on_date = '' THEN 1 ELSE 0 END, CASE WHEN p.disable_due_date != 0 THEN '' ELSE COALESCE(i.due_on_date, '') END ASC, i.id ASC
		LIMIT 1
	`, queryArgs...).Scan(&nextID)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusConflict, "no unopened in-stock items to open")
		return
	}
	if err != nil {
		writeInternalError(w, "open next select item", err)
		return
	}

	prev, err := s.getItemByID(r.Context(), nextID)
	if err != nil {
		writeInternalError(w, "open next load item", err)
		return
	}

	updated, warnings, pdfURLs, err := s.openUnopenedItem(r.Context(), r, prev, p)
	if errors.Is(err, errItemConsumed) {
		writeError(w, http.StatusConflict, "item is already consumed")
		return
	}
	if err != nil {
		writeInternalError(w, "open next update item", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"item":           updated,
		"previous":       prev,
		"print_warnings": warnings,
		"pdf_urls":       pdfURLs,
	})
}

func (s *Server) handleTransferItem(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid item id")
		return
	}
	var req struct {
		LocationID int64 `json:"location_id"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.LocationID <= 0 {
		writeError(w, http.StatusBadRequest, "location_id is required")
		return
	}
	prev, updated, p, err := s.transferSingleItem(r.Context(), id, req.LocationID)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "item or location not found")
		return
	}
	if errors.Is(err, errItemConsumed) {
		writeError(w, http.StatusConflict, "item is already consumed")
		return
	}
	if err != nil {
		writeInternalError(w, "transfer item", err)
		return
	}
	s.publishInventoryChanged()
	warnings := s.reprintIfDueDateChanged(r.Context(), r, p, prev.DueOnDate, updated)
	pdfURLs := s.reprintPDFURLsIfDueDateChanged(r.Context(), p, prev.DueOnDate, updated)
	writeJSON(w, http.StatusOK, map[string]any{
		"item":           updated,
		"previous":       prev,
		"print_warnings": warnings,
		"pdf_urls":       pdfURLs,
	})
}

func (s *Server) transferSingleItem(ctx context.Context, itemID, targetLocID int64) (*Item, *Item, *Product, error) {
	prev, err := s.getItemByID(ctx, itemID)
	if err != nil {
		return nil, nil, nil, err
	}
	// Fork fix (design decision 4): refuse to move a consumed item.
	if prev.ConsumedOnDate != nil {
		return nil, nil, nil, errItemConsumed
	}
	_, locMap, err := s.listAllLocations(ctx)
	if err != nil {
		return nil, nil, nil, err
	}
	toLoc, ok := locMap[targetLocID]
	if !ok {
		return nil, nil, nil, sql.ErrNoRows
	}
	fromFreezer := false
	if prev.LocationID != nil {
		if fl, ok := locMap[*prev.LocationID]; ok {
			fromFreezer = fl.IsFreezer
		}
	}
	p, err := s.getProductByID(ctx, prev.ProductID)
	if err != nil {
		return nil, nil, nil, err
	}

	nextDue := prev.DueOnDate
	if !p.DisableDueDate {
		var existingDue *time.Time
		if prev.DueOnDate != nil {
			existingDue, _ = domain.ParseDate(*prev.DueOnDate)
		}
		nextDue = domain.FormatDate(domain.CalculateTransferDueDate(todayUTC(), existingDue, fromFreezer, toLoc.IsFreezer, p.DefaultDueDaysOnFreeze, p.DefaultDueDaysOnThaw))
	}
	now := db.NowUTC()
	// Fork fix (design decision 4): only move rows that are still unconsumed.
	res, err := s.DB.ExecContext(ctx, `UPDATE items SET location_id = ?, due_on_date = ?, updated_at = ? WHERE id = ? AND consumed_on_date IS NULL`, targetLocID, nextDue, now, itemID)
	if err != nil {
		return nil, nil, nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, nil, nil, errItemConsumed
	}
	updated, err := s.getItemByID(ctx, itemID)
	return prev, updated, p, err
}

func dueDateChanged(prev, next *string) bool {
	p, n := "", ""
	if prev != nil {
		p = *prev
	}
	if next != nil {
		n = *next
	}
	return p != n
}

func (s *Server) reprintIfDueDateChanged(ctx context.Context, r *http.Request, p *Product, prevDue *string, updated *Item) []string {
	if p == nil || updated == nil || p.LabelPrintMode != "per_item" {
		return nil
	}
	if !dueDateChanged(prevDue, updated.DueOnDate) {
		return nil
	}
	return s.printItemLabel(ctx, r, *updated)
}

func (s *Server) reprintPDFURLsIfDueDateChanged(ctx context.Context, p *Product, prevDue *string, updated *Item) []string {
	if p == nil || updated == nil || p.LabelPrintMode != "per_item" {
		return nil
	}
	if !dueDateChanged(prevDue, updated.DueOnDate) {
		return nil
	}
	return s.browserPDFURLs(ctx, printer.EntityItem, updated.ID)
}

func (s *Server) handlePrintItemLabel(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid item id")
		return
	}
	it, err := s.getItemByID(r.Context(), id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "item not found")
		return
	}
	if err != nil {
		writeInternalError(w, "print item label load", err)
		return
	}
	warnings := s.printItemLabel(r.Context(), r, *it)
	pdfURLs := s.browserPDFURLs(r.Context(), printer.EntityItem, it.ID)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "print_warnings": warnings, "pdf_urls": pdfURLs})
}

func (s *Server) itemLabelPayload(ctx context.Context, r *http.Request, it Item) printer.LabelPayload {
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
		Quantity:        1,
		PurchasedOnDate: purchStr,
		DueOnDate:       dueStr,
	}
}

func (s *Server) printItemLabel(ctx context.Context, r *http.Request, it Item) []string {
	return s.printToActivePrinters(ctx, printer.EntityItem, s.itemLabelPayload(ctx, r, it))
}

func (s *Server) handleBulkItems(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Action     string          `json:"action"` // consume | open | transfer | update_due_date | update_variant | print_label | update
		ItemIDs    []int64         `json:"item_ids"`
		LocationID *int64          `json:"location_id"`
		DueOnDate  *string         `json:"due_on_date"`
		VariantID  *int64          `json:"variant_id"`
		Reason     string          `json:"reason"`
		Fields     json.RawMessage `json:"fields"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if len(req.ItemIDs) == 0 {
		writeError(w, http.StatusUnprocessableEntity, "item_ids is required")
		return
	}
	if req.Action == "update" {
		s.handleBulkUpdateItems(w, r, req.ItemIDs, req.Fields)
		return
	}
	// Fork fix (design decision 4): validate the due date before applying it
	// to every selected item.
	if req.Action == "update_due_date" && req.DueOnDate != nil {
		if _, err := domain.ParseDate(*req.DueOnDate); err != nil {
			writeError(w, http.StatusUnprocessableEntity, "invalid due_on_date")
			return
		}
	}
	bulkConsumeReason := "used"
	if req.Action == "consume" {
		switch strings.TrimSpace(req.Reason) {
		case "":
			bulkConsumeReason = "used"
		case "used", "spoiled":
			bulkConsumeReason = strings.TrimSpace(req.Reason)
		default:
			writeError(w, http.StatusUnprocessableEntity, "invalid reason")
			return
		}
	}

	var warnings []string
	var printedIDs []int64
	var bulkPrintJobs []printer.PrintJob
	var processed int
	today := todayUTC()
	todayStr := today.Format(domain.DateLayout)
	now := db.NowUTC()

	for _, id := range req.ItemIDs {
		switch req.Action {
		case "consume":
			if _, err := s.DB.ExecContext(r.Context(), `UPDATE items SET consumed_on_date = ?, consumed_reason = ?, updated_at = ? WHERE id = ? AND consumed_on_date IS NULL`, todayStr, bulkConsumeReason, now, id); err == nil {
				processed++
			}
		case "open":
			if prev, err := s.getItemByID(r.Context(), id); err == nil {
				if prev.OpenedOnDate != nil || prev.ConsumedOnDate != nil {
					continue
				}
				if p, err := s.getProductByID(r.Context(), prev.ProductID); err == nil {
					nextDue := prev.DueOnDate
					if !p.DisableDueDate {
						var existingDue *time.Time
						if prev.DueOnDate != nil {
							existingDue, _ = domain.ParseDate(*prev.DueOnDate)
						}
						nextDue = domain.FormatDate(domain.CalculateOpenDueDate(today, existingDue, p.DefaultDueDaysOnOpen))
					}
					if _, err := s.DB.ExecContext(r.Context(), `UPDATE items SET opened_on_date = ?, due_on_date = ?, updated_at = ? WHERE id = ? AND opened_on_date IS NULL`, todayStr, nextDue, now, id); err == nil {
						processed++
						if updated, err := s.getItemByID(r.Context(), id); err == nil {
							warnings = append(warnings, s.reprintIfDueDateChanged(r.Context(), r, p, prev.DueOnDate, updated)...)
							if p.LabelPrintMode == "per_item" && !strPtrEqual(prev.DueOnDate, updated.DueOnDate) {
								printedIDs = append(printedIDs, updated.ID)
							}
						}
					}
				}
			}
		case "transfer":
			if req.LocationID == nil || *req.LocationID <= 0 {
				writeError(w, http.StatusUnprocessableEntity, "location_id is required for transfer")
				return
			}
			if prev, updated, prod, err := s.transferSingleItem(r.Context(), id, *req.LocationID); err == nil {
				processed++
				warnings = append(warnings, s.reprintIfDueDateChanged(r.Context(), r, prod, prev.DueOnDate, updated)...)
				if prod != nil && prod.LabelPrintMode == "per_item" && !strPtrEqual(prev.DueOnDate, updated.DueOnDate) {
					printedIDs = append(printedIDs, updated.ID)
				}
			}
		case "update_due_date":
			if _, err := s.DB.ExecContext(r.Context(), `UPDATE items SET due_on_date = ?, updated_at = ? WHERE id = ?`, req.DueOnDate, now, id); err == nil {
				processed++
			}
		case "update_variant":
			// Fork fix (design decision 4): like the other bulk actions, skip
			// items the change does not apply to — here, items whose new
			// variant belongs to another product.
			if req.VariantID != nil {
				prev, err := s.getItemByID(r.Context(), id)
				if err != nil || s.validateVariantOfProduct(r.Context(), *req.VariantID, prev.ProductID) != nil {
					continue
				}
			}
			if _, err := s.DB.ExecContext(r.Context(), `UPDATE items SET variant_id = ?, updated_at = ? WHERE id = ?`, req.VariantID, now, id); err == nil {
				processed++
			}
		case "print_label":
			if it, err := s.getItemByID(r.Context(), id); err == nil {
				bulkPrintJobs = append(bulkPrintJobs, printer.PrintJob{
					EntityType: printer.EntityItem,
					Payload:    s.itemLabelPayload(r.Context(), r, *it),
				})
				printedIDs = append(printedIDs, it.ID)
				processed++
			}
		default:
			writeError(w, http.StatusUnprocessableEntity, "unsupported bulk action")
			return
		}
	}

	if len(bulkPrintJobs) > 0 {
		warnings = append(warnings, s.printBatchToActivePrinters(r.Context(), bulkPrintJobs)...)
	}

	if processed > 0 && req.Action != "print_label" {
		s.publishInventoryChanged()
		s.publishShoppingChanged("shopping_updated")
	}

	pdfURLs := s.browserBatchPDFURLs(r.Context(), printer.EntityItem, printedIDs)
	writeJSON(w, http.StatusOK, map[string]any{
		"processed":      processed,
		"print_warnings": warnings,
		"pdf_urls":       pdfURLs,
	})
}

var allowedBulkUpdateKeys = map[string]bool{
	"name":              true,
	"variant_id":        true,
	"location_id":       true,
	"store_id":          true,
	"price_cents":       true,
	"purchased_on_date": true,
	"opened_on_date":    true,
	"due_on_date":       true,
	"notes":             true,
	"volume_value":      true,
	"volume_unit":       true,
	"weight_value":      true,
	"weight_unit":       true,
	"length_value":      true,
	"length_unit":       true,
	"count_value":       true,
	"count_unit":        true,
}

func parsePositiveJSONInt64(val any, fieldName string) (int64, error) {
	f, ok := val.(float64)
	if !ok || math.IsNaN(f) || math.IsInf(f, 0) || f != math.Trunc(f) || f <= 0 {
		return 0, fmt.Errorf("invalid %s", fieldName)
	}
	return int64(f), nil
}

func validateBulkDateField(fields map[string]any, key string) error {
	v, ok := fields[key]
	if !ok || v == nil {
		return nil
	}
	str, ok := v.(string)
	if !ok {
		return fmt.Errorf("invalid %s", key)
	}
	if str == "" {
		return nil
	}
	if _, err := domain.ParseDate(str); err != nil {
		return fmt.Errorf("invalid %s", key)
	}
	return nil
}

func (s *Server) handleBulkUpdateItems(w http.ResponseWriter, r *http.Request, rawIDs []int64, rawFields json.RawMessage) {
	trimmed := bytes.TrimSpace(rawFields)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		writeError(w, http.StatusUnprocessableEntity, "fields is required")
		return
	}
	var fields map[string]any
	if err := json.Unmarshal(trimmed, &fields); err != nil || fields == nil || len(fields) == 0 {
		writeError(w, http.StatusUnprocessableEntity, "fields must be a non-empty JSON object")
		return
	}
	for k := range fields {
		if !allowedBulkUpdateKeys[k] {
			writeError(w, http.StatusUnprocessableEntity, fmt.Sprintf("unsupported field: %s", k))
			return
		}
	}

	// Validate all referenced IDs, numeric bounds, and date strings before mutating.
	_, hasPriceCentsField := fields["price_cents"]
	nextPriceCents, err := patchOptionalPriceCents(fields, "price_cents", nil)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	_, hasStoreIDField := fields["store_id"]
	nextStoreID, err := patchOptionalStoreID(r.Context(), s.DB, fields, "store_id", nil)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	for _, dateKey := range []string{"purchased_on_date", "opened_on_date", "due_on_date"} {
		if err := validateBulkDateField(fields, dateKey); err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
	}
	if v, ok := fields["name"]; ok && v != nil {
		if _, ok := v.(string); !ok {
			writeError(w, http.StatusUnprocessableEntity, "invalid name")
			return
		}
	}
	if v, ok := fields["notes"]; ok && v != nil {
		if _, ok := v.(string); !ok {
			writeError(w, http.StatusUnprocessableEntity, "invalid notes")
			return
		}
	}

	_, locMap, err := s.listAllLocations(r.Context())
	if err != nil {
		writeInternalError(w, "bulk update load locations", err)
		return
	}
	var targetLocation *Location
	var hasLocationIDField bool
	var nextLocationID *int64
	if rawLoc, ok := fields["location_id"]; ok {
		hasLocationIDField = true
		if rawLoc != nil {
			locID, err := parsePositiveJSONInt64(rawLoc, "location_id")
			if err != nil {
				writeError(w, http.StatusUnprocessableEntity, err.Error())
				return
			}
			loc, exists := locMap[locID]
			if !exists {
				writeError(w, http.StatusUnprocessableEntity, "location_id not found")
				return
			}
			targetLocation = &loc
			nextLocationID = &locID
		}
	}

	var hasVariantIDField bool
	var nextVariantID *int64
	var variantProductID int64
	if rawVar, ok := fields["variant_id"]; ok {
		hasVariantIDField = true
		if rawVar != nil {
			varID, err := parsePositiveJSONInt64(rawVar, "variant_id")
			if err != nil {
				writeError(w, http.StatusUnprocessableEntity, err.Error())
				return
			}
			if err := s.DB.QueryRowContext(r.Context(), `SELECT product_id FROM variants WHERE id = ?`, varID).Scan(&variantProductID); errors.Is(err, sql.ErrNoRows) {
				writeError(w, http.StatusUnprocessableEntity, "variant_id not found")
				return
			} else if err != nil {
				writeInternalError(w, "bulk update load variant", err)
				return
			}
			nextVariantID = &varID
		}
	}

	// Deduplicate item IDs while preserving order and pre-load existing items + products.
	type loadedItem struct {
		prev Item
		prod *Product
	}
	seenIDs := make(map[int64]bool, len(rawIDs))
	loaded := make([]loadedItem, 0, len(rawIDs))
	productCache := make(map[int64]*Product)
	for _, id := range rawIDs {
		if seenIDs[id] {
			continue
		}
		seenIDs[id] = true
		prev, err := s.getItemByID(r.Context(), id)
		if errors.Is(err, sql.ErrNoRows) {
			continue
		}
		if err != nil {
			writeInternalError(w, "bulk update load item", err)
			return
		}
		if nextVariantID != nil && variantProductID != prev.ProductID {
			writeError(w, http.StatusUnprocessableEntity, "variant_id does not belong to selected product")
			return
		}
		prod, ok := productCache[prev.ProductID]
		if !ok {
			prod, err = s.getProductByID(r.Context(), prev.ProductID)
			if err != nil && !errors.Is(err, sql.ErrNoRows) {
				writeInternalError(w, "bulk update load product", err)
				return
			}
			productCache[prev.ProductID] = prod
		}
		loaded = append(loaded, loadedItem{prev: *prev, prod: prod})
	}

	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		writeInternalError(w, "bulk update begin tx", err)
		return
	}
	defer tx.Rollback()

	_, hasDueOnField := fields["due_on_date"]
	today := todayUTC()
	now := db.NowUTC()
	var processed int
	var reprintItems []loadedItem

	for _, entry := range loaded {
		prev := entry.prev
		prod := entry.prod

		varID := prev.VariantID
		if hasVariantIDField {
			varID = nextVariantID
		}
		locID := prev.LocationID
		if hasLocationIDField {
			locID = nextLocationID
		}
		storeID := prev.StoreID
		if hasStoreIDField {
			storeID = nextStoreID
		}
		priceCents := prev.PriceCents
		if hasPriceCentsField {
			priceCents = nextPriceCents
		}
		purch := patchNullableString(fields, "purchased_on_date", prev.PurchasedOnDate)
		opened := patchNullableString(fields, "opened_on_date", prev.OpenedOnDate)
		due := patchNullableString(fields, "due_on_date", prev.DueOnDate)
		name := patchTrimmedNullableString(fields, "name", prev.Name)
		notes := patchTrimmedNullableString(fields, "notes", prev.Notes)

		if targetLocation != nil && !hasDueOnField && prod != nil && !prod.DisableDueDate {
			fromFreezer := false
			if prev.LocationID != nil {
				if fl, ok := locMap[*prev.LocationID]; ok {
					fromFreezer = fl.IsFreezer
				}
			}
			var existingDue *time.Time
			if prev.DueOnDate != nil {
				existingDue, _ = domain.ParseDate(*prev.DueOnDate)
			}
			due = domain.FormatDate(domain.CalculateTransferDueDate(
				today,
				existingDue,
				fromFreezer,
				targetLocation.IsFreezer,
				prod.DefaultDueDaysOnFreeze,
				prod.DefaultDueDaysOnThaw,
			))
		}

		currentMeas := domain.Measurement{
			VolumeValue: prev.VolumeValue, VolumeUnit: prev.VolumeUnit,
			WeightValue: prev.WeightValue, WeightUnit: prev.WeightUnit,
			LengthValue: prev.LengthValue, LengthUnit: prev.LengthUnit,
			CountValue: prev.CountValue, CountUnit: prev.CountUnit,
		}
		nextMeas, _, err := applyMeasurementPatch(fields, currentMeas)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
		updateArgs := []any{name, varID, locID, storeID, priceCents, purch, opened, due, notes}
		updateArgs = append(updateArgs, measurementArgs(nextMeas)...)
		updateArgs = append(updateArgs, now, prev.ID)
		if _, err := tx.ExecContext(r.Context(), `
			UPDATE items
			SET name = ?, variant_id = ?, location_id = ?, store_id = ?, price_cents = ?,
			    purchased_on_date = ?, opened_on_date = ?, due_on_date = ?, notes = ?,
			    volume_value = ?, volume_unit = ?, weight_value = ?, weight_unit = ?,
			    length_value = ?, length_unit = ?, count_value = ?, count_unit = ?, updated_at = ?
			WHERE id = ?
		`, updateArgs...); err != nil {
			writeError(w, http.StatusUnprocessableEntity, "unable to update item")
			return
		}
		processed++
		if targetLocation != nil && !hasDueOnField && prod != nil && prod.LabelPrintMode == "per_item" && !strPtrEqual(prev.DueOnDate, due) {
			reprintItems = append(reprintItems, entry)
		}
	}

	if err := tx.Commit(); err != nil {
		writeInternalError(w, "bulk update commit", err)
		return
	}

	var warnings []string
	var printedIDs []int64
	var bulkPrintJobs []printer.PrintJob
	for _, entry := range reprintItems {
		if updated, err := s.getItemByID(r.Context(), entry.prev.ID); err == nil {
			bulkPrintJobs = append(bulkPrintJobs, printer.PrintJob{
				EntityType: printer.EntityItem,
				Payload:    s.itemLabelPayload(r.Context(), r, *updated),
			})
			printedIDs = append(printedIDs, updated.ID)
		}
	}
	if len(bulkPrintJobs) > 0 {
		warnings = append(warnings, s.printBatchToActivePrinters(r.Context(), bulkPrintJobs)...)
	}
	if processed > 0 {
		s.publishInventoryChanged()
		s.publishShoppingChanged("shopping_updated")
	}

	pdfURLs := s.browserBatchPDFURLs(r.Context(), printer.EntityItem, printedIDs)
	writeJSON(w, http.StatusOK, map[string]any{
		"processed":      processed,
		"print_warnings": warnings,
		"pdf_urls":       pdfURLs,
	})
}

func strPtrEqual(a, b *string) bool {
	if a == nil && b == nil {
		return true
	}
	if a == nil || b == nil {
		return false
	}
	return *a == *b
}
