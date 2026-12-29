package api

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strings"

	"itemized/internal/db"
	"itemized/internal/domain"
)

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
		var v Variant
		var volV, wtV, lenV, cntV sql.NullFloat64
		var volU, wtU, lenU, cntU sql.NullString
		if err := rows.Scan(&v.ID, &v.ProductID, &v.Name, &volV, &volU, &wtV, &wtU, &lenV, &lenU, &cntV, &cntU, &v.CreatedAt, &v.UpdatedAt); err != nil {
			return nil, err
		}
		v.VolumeValue, v.VolumeUnit = nullFloatPtr(volV), nullStrPtr(volU)
		v.WeightValue, v.WeightUnit = nullFloatPtr(wtV), nullStrPtr(wtU)
		v.LengthValue, v.LengthUnit = nullFloatPtr(lenV), nullStrPtr(lenU)
		v.CountValue, v.CountUnit = nullFloatPtr(cntV), nullStrPtr(cntU)
		v.Barcodes = []Barcode{}
		v.CustomFields = map[string]any{}
		list = append(list, v)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	for i := range list {
		bRows, err := s.DB.QueryContext(ctx, `
			SELECT id, variant_id, barcode, default_quantity, created_at, updated_at
			FROM barcodes WHERE variant_id = ? ORDER BY id ASC
		`, list[i].ID)
		if err != nil {
			return nil, err
		}
		for bRows.Next() {
			var b Barcode
			if err := bRows.Scan(&b.ID, &b.VariantID, &b.Barcode, &b.DefaultQuantity, &b.CreatedAt, &b.UpdatedAt); err != nil {
				bRows.Close()
				return nil, err
			}
			list[i].Barcodes = append(list[i].Barcodes, b)
		}
		if err := bRows.Err(); err != nil {
			bRows.Close()
			return nil, err
		}
		bRows.Close()
	}
	if list == nil {
		list = []Variant{}
	}
	return list, nil
}


func (s *Server) handleCreateVariant(w http.ResponseWriter, r *http.Request) {
	productID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid product id")
		return
	}
	var req struct {
		Name        string   `json:"name"`
		VolumeValue *float64 `json:"volume_value"`
		VolumeUnit  *string  `json:"volume_unit"`
		WeightValue *float64 `json:"weight_value"`
		WeightUnit  *string  `json:"weight_unit"`
		LengthValue *float64 `json:"length_value"`
		LengthUnit  *string  `json:"length_unit"`
		CountValue  *float64 `json:"count_value"`
		CountUnit   *string  `json:"count_unit"`
		Barcodes    []struct {
			Barcode         string `json:"barcode"`
			DefaultQuantity int    `json:"default_quantity"`
		} `json:"barcodes"`
		CustomFields map[string]any `json:"custom_fields,omitempty"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		writeError(w, http.StatusUnprocessableEntity, "name is required")
		return
	}
	if err := domain.ValidateMeasurement(domain.Measurement{
		VolumeValue: req.VolumeValue, VolumeUnit: req.VolumeUnit,
		WeightValue: req.WeightValue, WeightUnit: req.WeightUnit,
		LengthValue: req.LengthValue, LengthUnit: req.LengthUnit,
		CountValue: req.CountValue, CountUnit: req.CountUnit,
	}); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	var prodCatID int64
	if err := s.DB.QueryRowContext(r.Context(), `SELECT category_id FROM products WHERE id = ?`, productID).Scan(&prodCatID); errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "product not found")
		return
	} else if err != nil {
		writeInternalError(w, "create variant load product", err)
		return
	}
	cfOps, err := s.prepareCustomFieldOps(r.Context(), s.DB, prodCatID, "variant_custom_field_values", "variant_id", 0, customFieldScopeProduct, req.CustomFields)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	if err := s.validateRequiredCustomFields(r.Context(), s.DB, prodCatID, "variant_custom_field_values", "variant_id", 0, productID, customFieldScopeProduct, cfOps); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	for i := range req.Barcodes {
		req.Barcodes[i].Barcode = strings.TrimSpace(req.Barcodes[i].Barcode)
		if req.Barcodes[i].Barcode == "" {
			writeError(w, http.StatusUnprocessableEntity, "barcode is required")
			return
		}
		if req.Barcodes[i].DefaultQuantity <= 0 {
			req.Barcodes[i].DefaultQuantity = 1
		}
	}

	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		writeInternalError(w, "create variant begin tx", err)
		return
	}
	defer tx.Rollback()

	now := db.NowUTC()
	res, err := tx.ExecContext(r.Context(), `
		INSERT INTO variants (product_id, name, volume_value, volume_unit, weight_value, weight_unit, length_value, length_unit, count_value, count_unit, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, productID, req.Name, req.VolumeValue, req.VolumeUnit, req.WeightValue, req.WeightUnit, req.LengthValue, req.LengthUnit, req.CountValue, req.CountUnit, now, now)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	vid, _ := res.LastInsertId()
	if len(cfOps) > 0 {
		if _, err := applyCustomFieldOpsTx(r.Context(), tx, "variant_custom_field_values", "variant_id", vid, cfOps, now); err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
	}

	createdBarcodes := make([]Barcode, 0, len(req.Barcodes))
	for _, b := range req.Barcodes {
		bRes, err := tx.ExecContext(r.Context(), `
			INSERT INTO barcodes (variant_id, barcode, default_quantity, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?)
		`, vid, b.Barcode, b.DefaultQuantity, now, now)
		if err != nil {
			if strings.Contains(strings.ToLower(err.Error()), "unique") {
				writeError(w, http.StatusConflict, "barcode already exists")
				return
			}
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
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
		writeInternalError(w, "create variant commit", err)
		return
	}
	createdVariant := Variant{
		ID: vid, ProductID: productID, Name: req.Name,
		VolumeValue: req.VolumeValue, VolumeUnit: req.VolumeUnit,
		WeightValue: req.WeightValue, WeightUnit: req.WeightUnit,
		LengthValue: req.LengthValue, LengthUnit: req.LengthUnit,
		CountValue: req.CountValue, CountUnit: req.CountUnit,
		Barcodes: createdBarcodes, CustomFields: map[string]any{},
		CreatedAt: now, UpdatedAt: now,
	}
	if _, catByID, err := s.listAllCategories(r.Context()); err == nil {
		if eff, err := effectiveCategoryFields(r.Context(), s.DB, prodCatID, catByID); err == nil {
			if loaded, err := loadEntityCustomFieldsForFields(r.Context(), s.DB, "variant_custom_field_values", "variant_id", []int64{vid}, eff, customFieldScopeProduct, false); err == nil {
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
	writeJSON(w, http.StatusCreated, map[string]any{
		"variant": createdVariant,
	})
}

func (s *Server) handleUpdateVariant(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid variant id")
		return
	}
	var req struct {
		Name         string         `json:"name"`
		VolumeValue  *float64       `json:"volume_value"`
		VolumeUnit   *string        `json:"volume_unit"`
		WeightValue  *float64       `json:"weight_value"`
		WeightUnit   *string        `json:"weight_unit"`
		LengthValue  *float64       `json:"length_value"`
		LengthUnit   *string        `json:"length_unit"`
		CountValue   *float64       `json:"count_value"`
		CountUnit    *string        `json:"count_unit"`
		CustomFields map[string]any `json:"custom_fields,omitempty"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if err := domain.ValidateMeasurement(domain.Measurement{
		VolumeValue: req.VolumeValue, VolumeUnit: req.VolumeUnit,
		WeightValue: req.WeightValue, WeightUnit: req.WeightUnit,
		LengthValue: req.LengthValue, LengthUnit: req.LengthUnit,
		CountValue: req.CountValue, CountUnit: req.CountUnit,
	}); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	var prodID, prodCatID int64
	if err := s.DB.QueryRowContext(r.Context(), `
		SELECT v.product_id, p.category_id
		FROM variants v
		JOIN products p ON p.id = v.product_id
		WHERE v.id = ?
	`, id).Scan(&prodID, &prodCatID); errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "variant not found")
		return
	} else if err != nil {
		writeInternalError(w, "update variant load product", err)
		return
	}
	cfOps, err := s.prepareCustomFieldOps(r.Context(), s.DB, prodCatID, "variant_custom_field_values", "variant_id", id, customFieldScopeProduct, req.CustomFields)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	if err := s.validateRequiredCustomFields(r.Context(), s.DB, prodCatID, "variant_custom_field_values", "variant_id", id, prodID, customFieldScopeProduct, cfOps); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		writeInternalError(w, "update variant begin tx", err)
		return
	}
	defer tx.Rollback()
	now := db.NowUTC()
	res, err := tx.ExecContext(r.Context(), `
		UPDATE variants SET name = ?, volume_value = ?, volume_unit = ?, weight_value = ?, weight_unit = ?, length_value = ?, length_unit = ?, count_value = ?, count_unit = ?, updated_at = ?
		WHERE id = ?
	`, strings.TrimSpace(req.Name), req.VolumeValue, req.VolumeUnit, req.WeightValue, req.WeightUnit, req.LengthValue, req.LengthUnit, req.CountValue, req.CountUnit, now, id)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "variant not found")
		return
	}
	var detachedImages []string
	if len(cfOps) > 0 {
		detachedImages, err = applyCustomFieldOpsTx(r.Context(), tx, "variant_custom_field_values", "variant_id", id, cfOps, now)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
	}
	if err := tx.Commit(); err != nil {
		writeInternalError(w, "update variant commit", err)
		return
	}
	s.cleanupUnreferencedImageIDs(r.Context(), detachedImages)
	s.publishInventoryChanged()
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleDeleteVariant(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid variant id")
		return
	}
	detached, err := s.imageIDsForDeleteCandidates(r.Context(), s.DB, "variant_custom_field_values", "variant_id", []int64{id})
	if err != nil {
		writeInternalError(w, "delete variant load image candidates", err)
		return
	}
	res, err := s.DB.ExecContext(r.Context(), `DELETE FROM variants WHERE id = ?`, id)
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "variant not found")
		return
	}
	s.cleanupUnreferencedImageIDs(r.Context(), detached)
	s.publishInventoryChanged()
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleCreateBarcode(w http.ResponseWriter, r *http.Request) {
	variantID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid variant id")
		return
	}
	var req struct {
		Barcode         string `json:"barcode"`
		DefaultQuantity int    `json:"default_quantity"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	req.Barcode = strings.TrimSpace(req.Barcode)
	if req.Barcode == "" {
		writeError(w, http.StatusUnprocessableEntity, "barcode is required")
		return
	}
	if req.DefaultQuantity <= 0 {
		req.DefaultQuantity = 1
	}
	now := db.NowUTC()
	res, err := s.DB.ExecContext(r.Context(), `
		INSERT INTO barcodes (variant_id, barcode, default_quantity, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?)
	`, variantID, req.Barcode, req.DefaultQuantity, now, now)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			writeError(w, http.StatusConflict, "barcode already exists")
			return
		}
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	s.publishInventoryChanged()
	writeJSON(w, http.StatusCreated, map[string]any{
		"barcode": Barcode{
			ID: id, VariantID: variantID, Barcode: req.Barcode, DefaultQuantity: req.DefaultQuantity,
			CreatedAt: now, UpdatedAt: now,
		},
	})
}

func (s *Server) handleDeleteBarcode(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid barcode id")
		return
	}
	res, err := s.DB.ExecContext(r.Context(), `DELETE FROM barcodes WHERE id = ?`, id)
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "barcode not found")
		return
	}
	s.publishInventoryChanged()
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

