package api

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"

	"itemized/internal/db"
)

var allowedBulkProductUpdateKeys = map[string]bool{
	"category_id":                true,
	"default_location_id":        true,
	"disable_due_date":           true,
	"use_average_for_due_date":   true,
	"default_due_days":           true,
	"default_due_days_on_open":   true,
	"default_due_days_on_freeze": true,
	"default_due_days_on_thaw":   true,
	"minimum_value":              true,
	"track_partial_stock":        true,
	"replenish_lead_days":        true,
	"label_print_mode":           true,
}

func parseOptionalBulkInt(fields map[string]any, key string, minVal int, errMsg string) (present bool, val *int, err error) {
	raw, ok := fields[key]
	if !ok {
		return false, nil, nil
	}
	if raw == nil {
		return true, nil, nil
	}
	f, ok := raw.(float64)
	if !ok || math.IsNaN(f) || math.IsInf(f, 0) || f != math.Trunc(f) || f > math.MaxInt32 || f < float64(minVal) {
		if errMsg != "" {
			return true, nil, errors.New(errMsg)
		}
		return true, nil, fmt.Errorf("invalid %s", key)
	}
	v := int(f)
	return true, &v, nil
}

func parseBulkBool(fields map[string]any, key string) (present bool, val bool, err error) {
	raw, ok := fields[key]
	if !ok {
		return false, false, nil
	}
	b, ok := raw.(bool)
	if !ok {
		return true, false, fmt.Errorf("invalid %s", key)
	}
	return true, b, nil
}

func (s *Server) handleBulkProducts(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Action     string          `json:"action"`
		ProductIDs []int64         `json:"product_ids"`
		Fields     json.RawMessage `json:"fields"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if len(req.ProductIDs) == 0 {
		writeError(w, http.StatusUnprocessableEntity, "product_ids is required")
		return
	}
	if req.Action != "update" {
		writeError(w, http.StatusUnprocessableEntity, "unsupported bulk action")
		return
	}
	s.handleBulkUpdateProducts(w, r, req.ProductIDs, req.Fields)
}

type bulkProductFieldPatch struct {
	hasCategoryID      bool
	categoryID         int64
	hasLocationID      bool
	locationID         int64
	hasDisableDue      bool
	disableDue         bool
	hasUseAvgDue       bool
	useAvgDue          bool
	hasTrackPartial    bool
	trackPartial       bool
	hasDueDays         bool
	dueDays            *int
	hasOpenDays        bool
	openDays           *int
	hasFreezeDays      bool
	freezeDays         *int
	hasThawDays        bool
	thawDays           *int
	hasMinVal          bool
	minVal             *int
	hasLeadDays        bool
	leadDays           *int
	hasLabelPrintMode  bool
	labelPrintMode     string
}

type bulkProductTarget struct {
	id             int64
	categoryID     int64
	locationID     int64
	defaultDueDays *int
	openDays       *int
	freezeDays     *int
	thawDays       *int
	useAvgDue      bool
	disableDue     bool
	labelPrintMode string
	minVal         *int
	trackPartial   bool
	replenishLead  *int
}

func parseBulkProductUpdateFields(rawFields json.RawMessage) (*bulkProductFieldPatch, error) {
	trimmed := bytes.TrimSpace(rawFields)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return nil, errors.New("fields is required")
	}
	var fields map[string]any
	if err := json.Unmarshal(trimmed, &fields); err != nil || fields == nil || len(fields) == 0 {
		return nil, errors.New("fields must be a non-empty JSON object")
	}
	for k := range fields {
		if !allowedBulkProductUpdateKeys[k] {
			return nil, fmt.Errorf("unsupported field: %s", k)
		}
	}

	patch := &bulkProductFieldPatch{}
	if rawCat, ok := fields["category_id"]; ok {
		catID, err := parsePositiveJSONInt64(rawCat, "category_id")
		if err != nil {
			return nil, err
		}
		patch.hasCategoryID = true
		patch.categoryID = catID
	}
	if rawLoc, ok := fields["default_location_id"]; ok {
		locID, err := parsePositiveJSONInt64(rawLoc, "default_location_id")
		if err != nil {
			return nil, err
		}
		patch.hasLocationID = true
		patch.locationID = locID
	}

	var err error
	if patch.hasDisableDue, patch.disableDue, err = parseBulkBool(fields, "disable_due_date"); err != nil {
		return nil, err
	}
	if patch.hasUseAvgDue, patch.useAvgDue, err = parseBulkBool(fields, "use_average_for_due_date"); err != nil {
		return nil, err
	}
	if patch.hasTrackPartial, patch.trackPartial, err = parseBulkBool(fields, "track_partial_stock"); err != nil {
		return nil, err
	}
	if patch.hasDueDays, patch.dueDays, err = parseOptionalBulkInt(fields, "default_due_days", 1, "default_due_days must be positive"); err != nil {
		return nil, err
	}
	if patch.hasOpenDays, patch.openDays, err = parseOptionalBulkInt(fields, "default_due_days_on_open", 1, "default_due_days_on_open must be positive"); err != nil {
		return nil, err
	}
	if patch.hasFreezeDays, patch.freezeDays, err = parseOptionalBulkInt(fields, "default_due_days_on_freeze", 1, "default_due_days_on_freeze must be positive"); err != nil {
		return nil, err
	}
	if patch.hasThawDays, patch.thawDays, err = parseOptionalBulkInt(fields, "default_due_days_on_thaw", 1, "default_due_days_on_thaw must be positive"); err != nil {
		return nil, err
	}
	if patch.hasMinVal, patch.minVal, err = parseOptionalBulkInt(fields, "minimum_value", 0, "minimum_value must be non-negative"); err != nil {
		return nil, err
	}
	if patch.hasLeadDays, patch.leadDays, err = parseOptionalBulkInt(fields, "replenish_lead_days", 1, "replenish_lead_days must be positive"); err != nil {
		return nil, err
	}
	if rawMode, ok := fields["label_print_mode"]; ok {
		mode, ok := rawMode.(string)
		if !ok || !isValidLabelPrintMode(mode) {
			return nil, errors.New("invalid label_print_mode")
		}
		patch.hasLabelPrintMode = true
		patch.labelPrintMode = mode
	}
	return patch, nil
}

func (s *Server) loadAndValidateBulkProductsTx(ctx context.Context, tx *sql.Tx, rawIDs []int64, patch *bulkProductFieldPatch) ([]bulkProductTarget, int, string) {
	if patch.hasCategoryID {
		_, catMap, err := listAllCategoriesWith(ctx, tx)
		if err != nil {
			return nil, http.StatusInternalServerError, err.Error()
		}
		if _, exists := catMap[patch.categoryID]; !exists {
			return nil, http.StatusUnprocessableEntity, "category_id not found"
		}
	}
	if patch.hasLocationID {
		_, locMap, err := s.listAllLocationsWith(ctx, tx)
		if err != nil {
			return nil, http.StatusInternalServerError, err.Error()
		}
		if _, exists := locMap[patch.locationID]; !exists {
			return nil, http.StatusUnprocessableEntity, "default_location_id not found"
		}
	}

	seenIDs := make(map[int64]bool, len(rawIDs))
	targets := make([]bulkProductTarget, 0, len(rawIDs))
	for _, id := range rawIDs {
		if seenIDs[id] {
			continue
		}
		seenIDs[id] = true
		prev, err := s.getProductByIDWith(ctx, tx, id)
		if errors.Is(err, sql.ErrNoRows) {
			continue
		}
		if err != nil {
			return nil, http.StatusInternalServerError, err.Error()
		}
		t := bulkProductTarget{
			id:             prev.ID,
			categoryID:     prev.CategoryID,
			locationID:     prev.DefaultLocationID,
			defaultDueDays: prev.DefaultDueDays,
			openDays:       prev.DefaultDueDaysOnOpen,
			freezeDays:     prev.DefaultDueDaysOnFreeze,
			thawDays:       prev.DefaultDueDaysOnThaw,
			useAvgDue:      prev.UseAverageForDueDate,
			disableDue:     prev.DisableDueDate,
			labelPrintMode: prev.LabelPrintMode,
			minVal:         prev.MinimumValue,
			trackPartial:   prev.TrackPartialStock,
			replenishLead:  prev.ReplenishLeadDays,
		}
		if patch.hasCategoryID {
			t.categoryID = patch.categoryID
		}
		if patch.hasLocationID {
			t.locationID = patch.locationID
		}
		if patch.hasDisableDue {
			t.disableDue = patch.disableDue
		}
		if patch.hasUseAvgDue {
			t.useAvgDue = patch.useAvgDue
		}
		if patch.hasDueDays {
			t.defaultDueDays = patch.dueDays
		}
		if patch.hasOpenDays {
			t.openDays = patch.openDays
		}
		if patch.hasFreezeDays {
			t.freezeDays = patch.freezeDays
		}
		if patch.hasThawDays {
			t.thawDays = patch.thawDays
		}
		if patch.hasLabelPrintMode {
			t.labelPrintMode = patch.labelPrintMode
		}
		if patch.hasMinVal {
			t.minVal = patch.minVal
		}
		if patch.hasTrackPartial {
			t.trackPartial = patch.trackPartial
		}
		if patch.hasLeadDays {
			t.replenishLead = patch.leadDays
		}

		if patch.hasLeadDays && patch.leadDays != nil {
			if !t.trackPartial {
				return nil, http.StatusUnprocessableEntity, "replenish_lead_days requires track_partial_stock to be enabled"
			}
			if t.minVal == nil || *t.minVal < 1 {
				return nil, http.StatusUnprocessableEntity, "replenish_lead_days requires minimum_value of at least 1"
			}
		} else if !t.trackPartial || t.minVal == nil || *t.minVal < 1 {
			t.replenishLead = nil
		}
		targets = append(targets, t)
	}
	return targets, 0, ""
}

func applyBulkProductUpdateTx(ctx context.Context, tx *sql.Tx, targets []bulkProductTarget, now string) (int, error) {
	processed := 0
	for _, t := range targets {
		if _, err := tx.ExecContext(ctx, `
			UPDATE products SET
				category_id = ?, default_location_id = ?,
				default_due_days = ?, default_due_days_on_open = ?, default_due_days_on_freeze = ?, default_due_days_on_thaw = ?,
				use_average_for_due_date = ?, disable_due_date = ?, label_print_mode = ?,
				minimum_value = ?, track_partial_stock = ?, replenish_lead_days = ?,
				updated_at = ?
			WHERE id = ?
		`, t.categoryID, t.locationID,
			t.defaultDueDays, t.openDays, t.freezeDays, t.thawDays,
			boolToInt(t.useAvgDue), boolToInt(t.disableDue), t.labelPrintMode,
			t.minVal, boolToInt(t.trackPartial), t.replenishLead,
			now, t.id); err != nil {
			return 0, err
		}
		processed++
	}
	return processed, nil
}

func (s *Server) handleBulkUpdateProducts(w http.ResponseWriter, r *http.Request, rawIDs []int64, rawFields json.RawMessage) {
	patch, err := parseBulkProductUpdateFields(rawFields)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}

	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		writeInternalError(w, "bulk update products begin tx", err)
		return
	}
	defer tx.Rollback()

	targets, status, msg := s.loadAndValidateBulkProductsTx(r.Context(), tx, rawIDs, patch)
	if status != 0 {
		if status == http.StatusInternalServerError {
			writeInternalError(w, "bulk update products validate", errors.New(msg))
		} else {
			writeError(w, status, msg)
		}
		return
	}

	processed, err := applyBulkProductUpdateTx(r.Context(), tx, targets, db.NowUTC())
	if err != nil {
		writeInternalError(w, "bulk update products exec", err)
		return
	}
	if err := tx.Commit(); err != nil {
		writeInternalError(w, "bulk update products commit", err)
		return
	}

	if processed > 0 {
		s.publishInventoryChanged()
		s.publishShoppingChanged("shopping_updated")
	}
	writeJSON(w, http.StatusOK, map[string]any{"processed": processed})
}

