package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"
	"net/http"
	"regexp"
	"sort"
	"strings"

	"itemized/internal/db"
	"itemized/internal/media"
)

const (
	customFieldScopeProduct = "product"
	customFieldScopeItem    = "item"

	customFieldTypeText    = "text"
	customFieldTypeNumber  = "number"
	customFieldTypeBoolean = "boolean"
	customFieldTypeImage   = "image"
)

var (
	customFieldKeyPattern  = regexp.MustCompile(`^[a-z][a-z0-9_]{0,63}$`)
	customFieldSlugReplace = regexp.MustCompile(`[^a-z0-9]+`)
)

// CategoryCustomField is a category-scoped custom metadata definition inherited
// by all descendant categories.
type CategoryCustomField struct {
	ID           int64  `json:"id"`
	CategoryID   int64  `json:"category_id"`
	CategoryName string `json:"category_name,omitempty"`
	Key          string `json:"key"`
	Name         string `json:"name"`
	Scope        string `json:"scope"`
	FieldType    string `json:"field_type"`
	Required     bool   `json:"required"`
	Sensitive    bool   `json:"sensitive"`
	SortOrder    int    `json:"sort_order"`
	Inherited    bool   `json:"inherited"`
	CreatedAt    string `json:"created_at"`
	UpdatedAt    string `json:"updated_at"`
}

func deriveCustomFieldKey(name string) string {
	s := strings.ToLower(strings.TrimSpace(name))
	s = customFieldSlugReplace.ReplaceAllString(s, "_")
	s = strings.Trim(s, "_")
	if s == "" {
		return ""
	}
	if s[0] >= '0' && s[0] <= '9' {
		s = "f_" + s
	}
	if len(s) > 64 {
		s = strings.TrimRight(s[:64], "_")
	}
	return s
}

func isValidCustomFieldScope(scope string) bool {
	return scope == customFieldScopeProduct || scope == customFieldScopeItem
}

func isValidCustomFieldType(ft string) bool {
	return ft == customFieldTypeText || ft == customFieldTypeNumber || ft == customFieldTypeBoolean || ft == customFieldTypeImage
}

// categoryAncestorChain returns [rootID, ..., categoryID] with a cycle guard.
func categoryAncestorChain(categoryID int64, catByID map[int64]Category) []int64 {
	var rev []int64
	seen := map[int64]bool{}
	curr := categoryID
	for !seen[curr] {
		c, ok := catByID[curr]
		if !ok {
			break
		}
		seen[curr] = true
		rev = append(rev, curr)
		if c.ParentID == nil {
			break
		}
		curr = *c.ParentID
	}
	chain := make([]int64, len(rev))
	for i := range rev {
		chain[i] = rev[len(rev)-1-i]
	}
	return chain
}

func sqlPlaceholders(n int) string {
	if n <= 0 {
		return ""
	}
	return strings.TrimRight(strings.Repeat("?,", n), ",")
}

func int64sToAny(ids []int64) []any {
	args := make([]any, len(ids))
	for i, id := range ids {
		args[i] = id
	}
	return args
}

func uniqueInt64s(in []int64) []int64 {
	seen := make(map[int64]bool, len(in))
	out := make([]int64, 0, len(in))
	for _, id := range in {
		if !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	return out
}

func effectiveCategoryFields(ctx context.Context, q sqlQuerier, categoryID int64, catByID map[int64]Category) ([]CategoryCustomField, error) {
	chain := categoryAncestorChain(categoryID, catByID)
	if len(chain) == 0 {
		return []CategoryCustomField{}, nil
	}
	depthByCat := make(map[int64]int, len(chain))
	for i, cid := range chain {
		depthByCat[cid] = i
	}

	rows, err := q.QueryContext(ctx, `
		SELECT id, category_id, key, name, scope, field_type, required, sensitive, sort_order, created_at, updated_at
		FROM category_custom_fields
		WHERE category_id IN (`+sqlPlaceholders(len(chain))+`)
		ORDER BY sort_order ASC, id ASC
	`, int64sToAny(chain)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	fields := make([]CategoryCustomField, 0)
	for rows.Next() {
		var f CategoryCustomField
		var reqInt, sens int
		if err := rows.Scan(&f.ID, &f.CategoryID, &f.Key, &f.Name, &f.Scope, &f.FieldType, &reqInt, &sens, &f.SortOrder, &f.CreatedAt, &f.UpdatedAt); err != nil {
			return nil, err
		}
		f.Required = reqInt != 0
		f.Sensitive = sens != 0
		f.Inherited = f.CategoryID != categoryID
		if c, ok := catByID[f.CategoryID]; ok {
			f.CategoryName = c.HierarchyName
		}
		fields = append(fields, f)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	sort.SliceStable(fields, func(i, j int) bool {
		di, dj := depthByCat[fields[i].CategoryID], depthByCat[fields[j].CategoryID]
		if di != dj {
			return di < dj
		}
		if fields[i].SortOrder != fields[j].SortOrder {
			return fields[i].SortOrder < fields[j].SortOrder
		}
		return fields[i].ID < fields[j].ID
	})
	return fields, nil
}

func hasBranchFieldKeyCollision(ctx context.Context, q sqlQuerier, catID int64, key string, cats []Category, catByID map[int64]Category) (bool, error) {
	idSet := collectDescendantCategoryIDs(catID, cats)
	for _, aid := range categoryAncestorChain(catID, catByID) {
		idSet[aid] = true
	}
	ids := make([]int64, 0, len(idSet))
	for id := range idSet {
		ids = append(ids, id)
	}
	rows, err := q.QueryContext(ctx, `
		SELECT 1 FROM category_custom_fields
		WHERE key = ? AND category_id IN (`+sqlPlaceholders(len(ids))+`)
		LIMIT 1
	`, append([]any{key}, int64sToAny(ids)...)...)
	if err != nil {
		return false, err
	}
	defer rows.Close()
	return rows.Next(), rows.Err()
}

func findReparentFieldKeyCollision(ctx context.Context, q sqlQuerier, catID, newParentID int64, cats []Category, catByID map[int64]Category) (string, error) {
	ancestors := categoryAncestorChain(newParentID, catByID)
	if len(ancestors) == 0 {
		return "", nil
	}
	descMap := collectDescendantCategoryIDs(catID, cats)
	descendants := make([]int64, 0, len(descMap))
	for id := range descMap {
		descendants = append(descendants, id)
	}

	rows, err := q.QueryContext(ctx, `
		SELECT a.key
		FROM category_custom_fields a
		JOIN category_custom_fields d ON d.key = a.key
		WHERE a.category_id IN (`+sqlPlaceholders(len(ancestors))+`)
		  AND d.category_id IN (`+sqlPlaceholders(len(descendants))+`)
		ORDER BY a.key ASC
		LIMIT 1
	`, append(int64sToAny(ancestors), int64sToAny(descendants)...)...)
	if err != nil {
		return "", err
	}
	defer rows.Close()
	if rows.Next() {
		var key string
		if err := rows.Scan(&key); err != nil {
			return "", err
		}
		return key, nil
	}
	return "", rows.Err()
}

func (s *Server) handleListCategoryFields(w http.ResponseWriter, r *http.Request) {
	catID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid category id")
		return
	}
	_, catByID, err := s.listAllCategories(r.Context())
	if err != nil {
		writeInternalError(w, "list category fields load categories", err)
		return
	}
	if _, ok := catByID[catID]; !ok {
		writeError(w, http.StatusNotFound, "category not found")
		return
	}
	fields, err := effectiveCategoryFields(r.Context(), s.DB, catID, catByID)
	if err != nil {
		writeInternalError(w, "list category fields query", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"fields": fields})
}

func (s *Server) handleCreateCategoryField(w http.ResponseWriter, r *http.Request) {
	catID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid category id")
		return
	}
	var req struct {
		Name      string `json:"name"`
		Key       string `json:"key"`
		Scope     string `json:"scope"`
		FieldType string `json:"field_type"`
		Required  bool   `json:"required"`
		Sensitive bool   `json:"sensitive"`
		SortOrder *int   `json:"sort_order"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		writeError(w, http.StatusUnprocessableEntity, "name is required")
		return
	}
	req.Scope = strings.TrimSpace(req.Scope)
	if !isValidCustomFieldScope(req.Scope) {
		writeError(w, http.StatusUnprocessableEntity, "scope must be 'product' or 'item'")
		return
	}
	req.FieldType = strings.TrimSpace(req.FieldType)
	if !isValidCustomFieldType(req.FieldType) {
		writeError(w, http.StatusUnprocessableEntity, "field_type must be 'text', 'number', 'boolean', or 'image'")
		return
	}
	key := strings.TrimSpace(req.Key)
	if key == "" {
		key = deriveCustomFieldKey(req.Name)
	}
	if !customFieldKeyPattern.MatchString(key) {
		writeError(w, http.StatusUnprocessableEntity, "key must match ^[a-z][a-z0-9_]{0,63}$")
		return
	}

	ctx := r.Context()
	cats, catByID, err := s.listAllCategories(ctx)
	if err != nil {
		writeInternalError(w, "create category field load categories", err)
		return
	}
	cat, ok := catByID[catID]
	if !ok {
		writeError(w, http.StatusNotFound, "category not found")
		return
	}

	collides, err := hasBranchFieldKeyCollision(ctx, s.DB, catID, key, cats, catByID)
	if err != nil {
		writeInternalError(w, "create category field collision check", err)
		return
	}
	if collides {
		writeError(w, http.StatusConflict, fmt.Sprintf("custom field key %q already exists on this category branch", key))
		return
	}

	sortOrder := 0
	if req.SortOrder != nil {
		sortOrder = *req.SortOrder
	} else {
		var next int
		if err := s.DB.QueryRowContext(ctx, `SELECT COALESCE(MAX(sort_order), -1) + 1 FROM category_custom_fields WHERE category_id = ?`, catID).Scan(&next); err == nil {
			sortOrder = next
		}
	}

	now := db.NowUTC()
	res, err := s.DB.ExecContext(ctx, `
		INSERT INTO category_custom_fields (category_id, key, name, scope, field_type, required, sensitive, sort_order, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, catID, key, req.Name, req.Scope, req.FieldType, boolToInt(req.Required), boolToInt(req.Sensitive), sortOrder, now, now)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			writeError(w, http.StatusConflict, fmt.Sprintf("custom field key %q already exists on this category", key))
			return
		}
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	fid, _ := res.LastInsertId()
	s.publishInventoryChanged()
	writeJSON(w, http.StatusCreated, map[string]any{
		"field": CategoryCustomField{
			ID:           fid,
			CategoryID:   catID,
			CategoryName: cat.HierarchyName,
			Key:          key,
			Name:         req.Name,
			Scope:        req.Scope,
			FieldType:    req.FieldType,
			Required:     req.Required,
			Sensitive:    req.Sensitive,
			SortOrder:    sortOrder,
			Inherited:    false,
			CreatedAt:    now,
			UpdatedAt:    now,
		},
	})
}

func (s *Server) handleUpdateCategoryField(w http.ResponseWriter, r *http.Request) {
	catID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid category id")
		return
	}
	fieldID, err := parseIDParam(r, "fieldId")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid field id")
		return
	}

	var req map[string]any
	if !decodeJSON(w, r, &req) {
		return
	}

	ctx := r.Context()
	var existing CategoryCustomField
	var reqInt, sens int
	err = s.DB.QueryRowContext(ctx, `
		SELECT id, category_id, key, name, scope, field_type, required, sensitive, sort_order, created_at, updated_at
		FROM category_custom_fields
		WHERE id = ? AND category_id = ?
	`, fieldID, catID).Scan(
		&existing.ID, &existing.CategoryID, &existing.Key, &existing.Name,
		&existing.Scope, &existing.FieldType, &reqInt, &sens, &existing.SortOrder,
		&existing.CreatedAt, &existing.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "custom field not found")
		return
	}
	if err != nil {
		writeInternalError(w, "update category field load", err)
		return
	}
	existing.Required = reqInt != 0
	existing.Sensitive = sens != 0

	if rawScope, ok := req["scope"]; ok {
		sVal, isStr := rawScope.(string)
		if !isStr || sVal != existing.Scope {
			writeError(w, http.StatusUnprocessableEntity, "scope is immutable after creation")
			return
		}
	}
	if rawType, ok := req["field_type"]; ok {
		tVal, isStr := rawType.(string)
		if !isStr || tVal != existing.FieldType {
			writeError(w, http.StatusUnprocessableEntity, "field_type is immutable after creation")
			return
		}
	}
	if rawKey, ok := req["key"]; ok {
		kVal, isStr := rawKey.(string)
		if !isStr || kVal != existing.Key {
			writeError(w, http.StatusUnprocessableEntity, "key is immutable after creation")
			return
		}
	}

	name := existing.Name
	if rawName, ok := req["name"]; ok {
		nVal, isStr := rawName.(string)
		if !isStr || strings.TrimSpace(nVal) == "" {
			writeError(w, http.StatusUnprocessableEntity, "name is required")
			return
		}
		name = strings.TrimSpace(nVal)
	}
	required := existing.Required
	if rawReq, ok := req["required"]; ok {
		bVal, isBool := rawReq.(bool)
		if !isBool {
			writeError(w, http.StatusUnprocessableEntity, "required must be a boolean")
			return
		}
		required = bVal
	}
	sensitive := existing.Sensitive
	if rawSens, ok := req["sensitive"]; ok {
		bVal, isBool := rawSens.(bool)
		if !isBool {
			writeError(w, http.StatusUnprocessableEntity, "sensitive must be a boolean")
			return
		}
		sensitive = bVal
	}
	sortOrder := existing.SortOrder
	if rawSort, ok := req["sort_order"]; ok {
		fVal, isNum := rawSort.(float64)
		if !isNum || math.IsNaN(fVal) || math.IsInf(fVal, 0) || math.Trunc(fVal) != fVal {
			writeError(w, http.StatusUnprocessableEntity, "sort_order must be an integer")
			return
		}
		sortOrder = int(fVal)
	}

	now := db.NowUTC()
	if _, err := s.DB.ExecContext(ctx, `
		UPDATE category_custom_fields
		SET name = ?, required = ?, sensitive = ?, sort_order = ?, updated_at = ?
		WHERE id = ? AND category_id = ?
	`, name, boolToInt(required), boolToInt(sensitive), sortOrder, now, fieldID, catID); err != nil {
		writeInternalError(w, "update category field save", err)
		return
	}

	_, catByID, _ := s.listAllCategories(ctx)
	catName := ""
	if c, ok := catByID[catID]; ok {
		catName = c.HierarchyName
	}
	existing.Name = name
	existing.Required = required
	existing.Sensitive = sensitive
	existing.SortOrder = sortOrder
	existing.UpdatedAt = now
	existing.CategoryName = catName
	existing.Inherited = false

	s.publishInventoryChanged()
	writeJSON(w, http.StatusOK, map[string]any{"field": existing})
}

func (s *Server) handleReorderCategoryFields(w http.ResponseWriter, r *http.Request) {
	catID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid category id")
		return
	}

	var req struct {
		FieldIDs []int64 `json:"field_ids"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.FieldIDs == nil {
		writeError(w, http.StatusUnprocessableEntity, "field_ids is required")
		return
	}

	ctx := r.Context()
	_, catByID, err := s.listAllCategories(ctx)
	if err != nil {
		writeInternalError(w, "reorder category fields load categories", err)
		return
	}
	if _, ok := catByID[catID]; !ok {
		writeError(w, http.StatusNotFound, "category not found")
		return
	}

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		writeInternalError(w, "reorder category fields begin tx", err)
		return
	}
	defer tx.Rollback()

	rows, err := tx.QueryContext(ctx, `SELECT id FROM category_custom_fields WHERE category_id = ?`, catID)
	if err != nil {
		writeInternalError(w, "reorder category fields query direct", err)
		return
	}
	directSet := make(map[int64]bool)
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			writeInternalError(w, "reorder category fields scan direct", err)
			return
		}
		directSet[id] = true
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		writeInternalError(w, "reorder category fields rows err", err)
		return
	}
	rows.Close()

	seen := make(map[int64]bool, len(req.FieldIDs))
	for _, id := range req.FieldIDs {
		if seen[id] {
			writeError(w, http.StatusUnprocessableEntity, "field_ids must not contain duplicate ids")
			return
		}
		if !directSet[id] {
			writeError(w, http.StatusUnprocessableEntity, "field_ids contains a field that does not belong directly to this category")
			return
		}
		seen[id] = true
	}
	if len(seen) != len(directSet) {
		writeError(w, http.StatusUnprocessableEntity, "field_ids must include all direct custom fields for this category")
		return
	}

	now := db.NowUTC()
	for idx, fid := range req.FieldIDs {
		if _, err := tx.ExecContext(ctx, `
			UPDATE category_custom_fields
			SET sort_order = ?, updated_at = ?
			WHERE id = ? AND category_id = ?
		`, idx, now, fid, catID); err != nil {
			writeInternalError(w, "reorder category fields update", err)
			return
		}
	}

	if err := tx.Commit(); err != nil {
		writeInternalError(w, "reorder category fields commit", err)
		return
	}

	fields, err := effectiveCategoryFields(ctx, s.DB, catID, catByID)
	if err != nil {
		writeInternalError(w, "reorder category fields load result", err)
		return
	}
	s.publishInventoryChanged()
	writeJSON(w, http.StatusOK, map[string]any{"fields": fields})
}

func (s *Server) handleDeleteCategoryField(w http.ResponseWriter, r *http.Request) {
	catID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid category id")
		return
	}
	fieldID, err := parseIDParam(r, "fieldId")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid field id")
		return
	}
	detached, err := s.imageIDCandidatesForCategoryFieldDelete(r.Context(), catID, fieldID)
	if err != nil {
		writeInternalError(w, "delete category field load image candidates", err)
		return
	}
	res, err := s.DB.ExecContext(r.Context(), `DELETE FROM category_custom_fields WHERE id = ? AND category_id = ?`, fieldID, catID)
	if err != nil {
		writeInternalError(w, "delete category field", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "custom field not found")
		return
	}
	s.cleanupUnreferencedImageIDs(r.Context(), detached)
	s.publishInventoryChanged()
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// --- Custom field value validation, persistence, and loading ---

type customFieldOp struct {
	fieldID  int64
	clear    bool
	textVal  *string
	numVal   *float64
	boolVal  *int
	imageVal *string
}

func (s *Server) prepareCustomFieldOps(
	ctx context.Context,
	q sqlQuerier,
	categoryID int64,
	entityTable, entityCol string,
	entityID int64,
	expectedScope string,
	incoming map[string]any,
) ([]customFieldOp, error) {
	if len(incoming) == 0 {
		return nil, nil
	}
	_, catByID, err := listAllCategoriesWith(ctx, q)
	if err != nil {
		return nil, err
	}
	fields, err := effectiveCategoryFields(ctx, q, categoryID, catByID)
	if err != nil {
		return nil, err
	}
	byKey := make(map[string]CategoryCustomField, len(fields))
	for _, f := range fields {
		byKey[f.Key] = f
	}

	keys := make([]string, 0, len(incoming))
	for k := range incoming {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	ops := make([]customFieldOp, 0, len(keys))
	for _, k := range keys {
		rawVal := incoming[k]
		f, ok := byKey[k]
		if rawVal == nil {
			if ok {
				if f.Scope != expectedScope {
					return nil, fmt.Errorf("custom field %q is scoped to %s, not %s", k, f.Scope, expectedScope)
				}
				ops = append(ops, customFieldOp{fieldID: f.ID, clear: true})
				continue
			}
			// Allow clearing legacy/unmapped value rows after recategorization.
			if entityID > 0 {
				var legacyFieldID int64
				var legacyScope string
				rows, qErr := q.QueryContext(ctx, `
					SELECT f.id, f.scope
					FROM `+entityTable+` v
					JOIN category_custom_fields f ON f.id = v.field_id
					WHERE v.`+entityCol+` = ? AND f.key = ?
					LIMIT 1
				`, entityID, k)
				if qErr != nil {
					return nil, qErr
				}
				found := rows.Next()
				if found {
					_ = rows.Scan(&legacyFieldID, &legacyScope)
				}
				rows.Close()
				if found {
					if legacyScope != expectedScope {
						return nil, fmt.Errorf("custom field %q is scoped to %s, not %s", k, legacyScope, expectedScope)
					}
					ops = append(ops, customFieldOp{fieldID: legacyFieldID, clear: true})
					continue
				}
			}
			return nil, fmt.Errorf("unknown custom field %q for category", k)
		}

		if !ok {
			return nil, fmt.Errorf("unknown custom field %q for category", k)
		}
		if f.Scope != expectedScope {
			return nil, fmt.Errorf("custom field %q is scoped to %s, not %s", k, f.Scope, expectedScope)
		}

		switch f.FieldType {
		case customFieldTypeText:
			strVal, isStr := rawVal.(string)
			if !isStr {
				return nil, fmt.Errorf("custom field %q must be a string", k)
			}
			if strVal == "" {
				ops = append(ops, customFieldOp{fieldID: f.ID, clear: true})
			} else {
				v := strVal
				ops = append(ops, customFieldOp{fieldID: f.ID, textVal: &v})
			}
		case customFieldTypeNumber:
			numVal, isNum := rawVal.(float64)
			if !isNum || math.IsNaN(numVal) || math.IsInf(numVal, 0) {
				return nil, fmt.Errorf("custom field %q must be a number", k)
			}
			v := numVal
			ops = append(ops, customFieldOp{fieldID: f.ID, numVal: &v})
		case customFieldTypeBoolean:
			boolVal, isBool := rawVal.(bool)
			if !isBool {
				return nil, fmt.Errorf("custom field %q must be a boolean", k)
			}
			v := boolToInt(boolVal)
			ops = append(ops, customFieldOp{fieldID: f.ID, boolVal: &v})
		case customFieldTypeImage:
			strVal, isStr := rawVal.(string)
			if !isStr {
				return nil, fmt.Errorf("custom field %q must be an image id string", k)
			}
			if strVal == "" {
				ops = append(ops, customFieldOp{fieldID: f.ID, clear: true})
				break
			}
			if !media.IsValidID(strVal) {
				return nil, fmt.Errorf("custom field %q image %q not found", k, strVal)
			}
			rows, err := q.QueryContext(ctx, `SELECT 1 FROM custom_field_images WHERE id = ?`, strVal)
			if err != nil {
				return nil, err
			}
			exists := rows.Next()
			rowErr := rows.Err()
			rows.Close()
			if rowErr != nil {
				return nil, rowErr
			}
			if !exists {
				return nil, fmt.Errorf("custom field %q image %q not found", k, strVal)
			}
			v := strVal
			ops = append(ops, customFieldOp{fieldID: f.ID, imageVal: &v})
		default:
			return nil, fmt.Errorf("unsupported field type for %q", k)
		}
	}
	return ops, nil
}

func applyCustomFieldOpsTx(ctx context.Context, tx *sql.Tx, table, idCol string, entityID int64, ops []customFieldOp, now string) ([]string, error) {
	var detached []string
	for _, op := range ops {
		var oldImage sql.NullString
		err := tx.QueryRowContext(ctx, `SELECT value_image_id FROM `+table+` WHERE `+idCol+` = ? AND field_id = ?`, entityID, op.fieldID).Scan(&oldImage)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
		if oldImage.Valid && oldImage.String != "" {
			detached = append(detached, oldImage.String)
		}
		if op.clear {
			if _, err := tx.ExecContext(ctx, `DELETE FROM `+table+` WHERE `+idCol+` = ? AND field_id = ?`, entityID, op.fieldID); err != nil {
				return nil, err
			}
			continue
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO `+table+` (`+idCol+`, field_id, value_text, value_number, value_bool, value_image_id, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT(`+idCol+`, field_id) DO UPDATE SET
				value_text = excluded.value_text,
				value_number = excluded.value_number,
				value_bool = excluded.value_bool,
				value_image_id = excluded.value_image_id,
				updated_at = excluded.updated_at
		`, entityID, op.fieldID, op.textVal, op.numVal, op.boolVal, op.imageVal, now); err != nil {
			return nil, err
		}
	}
	return detached, nil
}

func (s *Server) validateRequiredCustomFields(
	ctx context.Context,
	q sqlQuerier,
	categoryID int64,
	entityTable, entityCol string,
	entityID int64,
	parentProductID int64,
	expectedScope string,
	ops []customFieldOp,
) error {
	_, catByID, err := listAllCategoriesWith(ctx, q)
	if err != nil {
		return err
	}
	fields, err := effectiveCategoryFields(ctx, q, categoryID, catByID)
	if err != nil {
		return err
	}
	reqFields := make([]CategoryCustomField, 0)
	reqFieldIDs := make([]int64, 0)
	for _, f := range fields {
		if f.Scope == expectedScope && f.Required {
			reqFields = append(reqFields, f)
			reqFieldIDs = append(reqFieldIDs, f.ID)
		}
	}
	if len(reqFields) == 0 {
		return nil
	}

	opByFieldID := make(map[int64]customFieldOp, len(ops))
	for _, op := range ops {
		opByFieldID[op.fieldID] = op
	}

	entityHas := make(map[int64]bool)
	if entityID > 0 {
		rows, err := q.QueryContext(ctx, `
			SELECT field_id FROM `+entityTable+`
			WHERE `+entityCol+` = ? AND field_id IN (`+sqlPlaceholders(len(reqFieldIDs))+`)
		`, append([]any{entityID}, int64sToAny(reqFieldIDs)...)...)
		if err != nil {
			return err
		}
		for rows.Next() {
			var fid int64
			if err := rows.Scan(&fid); err != nil {
				rows.Close()
				return err
			}
			entityHas[fid] = true
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return err
		}
		rows.Close()
	}

	parentHas := make(map[int64]bool)
	if parentProductID > 0 {
		rows, err := q.QueryContext(ctx, `
			SELECT field_id FROM product_custom_field_values
			WHERE product_id = ? AND field_id IN (`+sqlPlaceholders(len(reqFieldIDs))+`)
		`, append([]any{parentProductID}, int64sToAny(reqFieldIDs)...)...)
		if err != nil {
			return err
		}
		for rows.Next() {
			var fid int64
			if err := rows.Scan(&fid); err != nil {
				rows.Close()
				return err
			}
			parentHas[fid] = true
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return err
		}
		rows.Close()
	}

	for _, f := range reqFields {
		if parentProductID > 0 && parentHas[f.ID] {
			continue
		}
		if op, ok := opByFieldID[f.ID]; ok {
			if op.clear {
				return fmt.Errorf("custom field %q is required", f.Name)
			}
			continue
		}
		if entityHas[f.ID] {
			continue
		}
		return fmt.Errorf("custom field %q is required", f.Name)
	}
	return nil
}

func isLifecycleOnlyItemPatch(req map[string]any) bool {
	if len(req) == 0 {
		return false
	}
	for k := range req {
		switch k {
		case "consumed_on_date", "consumed_reason", "opened_on_date", "remaining_percent", "remaining_updated_at":
		default:
			return false
		}
	}
	return true
}

func decodeCustomFieldValue(fieldType string, text sql.NullString, num sql.NullFloat64, b sql.NullInt64, image sql.NullString) (any, bool) {
	switch fieldType {
	case customFieldTypeText:
		if text.Valid {
			return text.String, true
		}
	case customFieldTypeNumber:
		if num.Valid {
			return num.Float64, true
		}
	case customFieldTypeBoolean:
		if b.Valid {
			return b.Int64 != 0, true
		}
	case customFieldTypeImage:
		if image.Valid {
			return image.String, true
		}
	}
	return nil, false
}

type loadedEntityCustomValues struct {
	values       map[string]any
	sensitiveSet []string
}

// loadEntityCustomFieldsForFields loads stored values for a set of entity IDs
// constrained to the provided effective field definitions. Plaintext values for
// sensitive fields are only loaded into `values` when includeSensitive is true.
func loadEntityCustomFieldsForFields(
	ctx context.Context,
	q sqlQuerier,
	table, idCol string,
	entityIDs []int64,
	fields []CategoryCustomField,
	scope string,
	includeSensitive bool,
) (map[int64]loadedEntityCustomValues, error) {
	out := make(map[int64]loadedEntityCustomValues, len(entityIDs))
	if len(entityIDs) == 0 || len(fields) == 0 {
		return out, nil
	}

	scopedFields := make([]CategoryCustomField, 0, len(fields))
	fieldIDs := make([]int64, 0, len(fields))
	fieldByID := make(map[int64]CategoryCustomField, len(fields))
	fieldOrder := make(map[string]int, len(fields))
	for _, f := range fields {
		if f.Scope != scope {
			continue
		}
		fieldOrder[f.Key] = len(scopedFields)
		scopedFields = append(scopedFields, f)
		fieldIDs = append(fieldIDs, f.ID)
		fieldByID[f.ID] = f
	}
	if len(fieldIDs) == 0 {
		return out, nil
	}

	uniqueIDs := uniqueInt64s(entityIDs)
	rows, err := q.QueryContext(ctx, `
		SELECT `+idCol+`, field_id, value_text, value_number, value_bool, value_image_id
		FROM `+table+`
		WHERE `+idCol+` IN (`+sqlPlaceholders(len(uniqueIDs))+`)
		  AND field_id IN (`+sqlPlaceholders(len(fieldIDs))+`)
	`, append(int64sToAny(uniqueIDs), int64sToAny(fieldIDs)...)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var eid, fid int64
		var tv, iv sql.NullString
		var nv sql.NullFloat64
		var bv sql.NullInt64
		if err := rows.Scan(&eid, &fid, &tv, &nv, &bv, &iv); err != nil {
			return nil, err
		}
		f, ok := fieldByID[fid]
		if !ok {
			continue
		}
		val, hasVal := decodeCustomFieldValue(f.FieldType, tv, nv, bv, iv)
		if !hasVal {
			continue
		}
		entry := out[eid]
		if entry.values == nil {
			entry.values = map[string]any{}
		}
		if f.Sensitive {
			entry.sensitiveSet = append(entry.sensitiveSet, f.Key)
			if includeSensitive {
				entry.values[f.Key] = val
			}
		} else {
			entry.values[f.Key] = val
		}
		out[eid] = entry
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	for eid, entry := range out {
		if len(entry.sensitiveSet) > 1 {
			sort.Slice(entry.sensitiveSet, func(i, j int) bool {
				return fieldOrder[entry.sensitiveSet[i]] < fieldOrder[entry.sensitiveSet[j]]
			})
			out[eid] = entry
		}
	}
	return out, nil
}

// attachProductListCustomFields batch-attaches ONLY non-sensitive product-scoped
// custom fields to products returned by list endpoints.
func (s *Server) attachProductListCustomFields(ctx context.Context, products []Product, catByID map[int64]Category) error {
	if len(products) == 0 {
		return nil
	}
	prodIDs := make([]int64, len(products))
	fieldsByCat := make(map[int64]map[int64]CategoryCustomField)
	allFieldIDsSet := make(map[int64]bool)

	for i := range products {
		products[i].CustomFields = map[string]any{}
		prodIDs[i] = products[i].ID
		cid := products[i].CategoryID
		if _, loaded := fieldsByCat[cid]; loaded {
			continue
		}
		chain := categoryAncestorChain(cid, catByID)
		m := make(map[int64]CategoryCustomField)
		if len(chain) > 0 {
			rows, err := s.DB.QueryContext(ctx, `
				SELECT id, category_id, key, scope, field_type, sensitive
				FROM category_custom_fields
				WHERE category_id IN (`+sqlPlaceholders(len(chain))+`)
				  AND scope = 'product'
				  AND sensitive = 0
			`, int64sToAny(chain)...)
			if err != nil {
				return err
			}
			for rows.Next() {
				var f CategoryCustomField
				var sens int
				if err := rows.Scan(&f.ID, &f.CategoryID, &f.Key, &f.Scope, &f.FieldType, &sens); err != nil {
					rows.Close()
					return err
				}
				m[f.ID] = f
				allFieldIDsSet[f.ID] = true
			}
			if err := rows.Err(); err != nil {
				rows.Close()
				return err
			}
			rows.Close()
		}
		fieldsByCat[cid] = m
	}

	if len(allFieldIDsSet) == 0 {
		return nil
	}
	allFieldIDs := make([]int64, 0, len(allFieldIDsSet))
	for fid := range allFieldIDsSet {
		allFieldIDs = append(allFieldIDs, fid)
	}

	prodIdx := make(map[int64]int, len(products))
	for i := range products {
		prodIdx[products[i].ID] = i
	}

	rows, err := s.DB.QueryContext(ctx, `
		SELECT product_id, field_id, value_text, value_number, value_bool, value_image_id
		FROM product_custom_field_values
		WHERE product_id IN (`+sqlPlaceholders(len(prodIDs))+`)
		  AND field_id IN (`+sqlPlaceholders(len(allFieldIDs))+`)
	`, append(int64sToAny(prodIDs), int64sToAny(allFieldIDs)...)...)
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var pid, fid int64
		var tv, iv sql.NullString
		var nv sql.NullFloat64
		var bv sql.NullInt64
		if err := rows.Scan(&pid, &fid, &tv, &nv, &bv, &iv); err != nil {
			return err
		}
		idx, ok := prodIdx[pid]
		if !ok {
			continue
		}
		f, ok := fieldsByCat[products[idx].CategoryID][fid]
		if !ok {
			continue
		}
		if val, hasVal := decodeCustomFieldValue(f.FieldType, tv, nv, bv, iv); hasVal {
			products[idx].CustomFields[f.Key] = val
		}
	}
	return rows.Err()
}

func (s *Server) attachProductDetailCustomFields(
	ctx context.Context,
	p *Product,
	variants []Variant,
	items []Item,
	recentConsumed []Item,
	includeSensitive bool,
) ([]CategoryCustomField, error) {
	_, catByID, err := s.listAllCategories(ctx)
	if err != nil {
		return nil, err
	}
	fields, err := effectiveCategoryFields(ctx, s.DB, p.CategoryID, catByID)
	if err != nil {
		return nil, err
	}

	// Product
	prodVals, err := loadEntityCustomFieldsForFields(
		ctx, s.DB, "product_custom_field_values", "product_id",
		[]int64{p.ID}, fields, customFieldScopeProduct, includeSensitive,
	)
	if err != nil {
		return nil, err
	}
	p.CustomFields = map[string]any{}
	if entry, ok := prodVals[p.ID]; ok {
		if entry.values != nil {
			p.CustomFields = entry.values
		}
		p.SensitiveFieldsSet = entry.sensitiveSet
	}

	// Variants
	varIDs := make([]int64, len(variants))
	for i := range variants {
		varIDs[i] = variants[i].ID
		variants[i].CustomFields = map[string]any{}
	}
	if len(varIDs) > 0 {
		varVals, err := loadEntityCustomFieldsForFields(
			ctx, s.DB, "variant_custom_field_values", "variant_id",
			varIDs, fields, customFieldScopeProduct, includeSensitive,
		)
		if err != nil {
			return nil, err
		}
		for i := range variants {
			if entry, ok := varVals[variants[i].ID]; ok {
				if entry.values != nil {
					variants[i].CustomFields = entry.values
				}
				variants[i].SensitiveFieldsSet = entry.sensitiveSet
			}
		}
	}

	// Items + recent consumed
	allItemIDs := make([]int64, 0, len(items)+len(recentConsumed))
	for i := range items {
		allItemIDs = append(allItemIDs, items[i].ID)
		items[i].CustomFields = map[string]any{}
	}
	for i := range recentConsumed {
		allItemIDs = append(allItemIDs, recentConsumed[i].ID)
		recentConsumed[i].CustomFields = map[string]any{}
	}
	if len(allItemIDs) > 0 {
		itemVals, err := loadEntityCustomFieldsForFields(
			ctx, s.DB, "item_custom_field_values", "item_id",
			allItemIDs, fields, customFieldScopeItem, includeSensitive,
		)
		if err != nil {
			return nil, err
		}
		for i := range items {
			if entry, ok := itemVals[items[i].ID]; ok {
				if entry.values != nil {
					items[i].CustomFields = entry.values
				}
				items[i].SensitiveFieldsSet = entry.sensitiveSet
			}
		}
		for i := range recentConsumed {
			if entry, ok := itemVals[recentConsumed[i].ID]; ok {
				if entry.values != nil {
					recentConsumed[i].CustomFields = entry.values
				}
				recentConsumed[i].SensitiveFieldsSet = entry.sensitiveSet
			}
		}
	}

	return fields, nil
}

// resolveIntegrationItemCustomFields batch-loads resolved non-sensitive custom
// field values for GET /api/items (product defaults overlaid by variant
// overrides plus item-scoped values). Sensitive fields are strictly excluded.
func (s *Server) resolveIntegrationItemCustomFields(ctx context.Context, items []Item) (map[int64]map[string]any, error) {
	resolved := make(map[int64]map[string]any, len(items))
	for _, it := range items {
		resolved[it.ID] = map[string]any{}
	}
	if len(items) == 0 {
		return resolved, nil
	}

	_, catByID, err := s.listAllCategories(ctx)
	if err != nil {
		return nil, err
	}

	prodIDs := make([]int64, 0, len(items))
	varIDs := make([]int64, 0, len(items))
	itemIDs := make([]int64, 0, len(items))
	for _, it := range items {
		prodIDs = append(prodIDs, it.ProductID)
		if it.VariantID != nil {
			varIDs = append(varIDs, *it.VariantID)
		}
		itemIDs = append(itemIDs, it.ID)
	}
	prodIDs = uniqueInt64s(prodIDs)
	varIDs = uniqueInt64s(varIDs)

	// Query 1: product_id -> category_id
	catByProd := make(map[int64]int64, len(prodIDs))
	pRows, err := s.DB.QueryContext(ctx, `
		SELECT id, category_id FROM products WHERE id IN (`+sqlPlaceholders(len(prodIDs))+`)
	`, int64sToAny(prodIDs)...)
	if err != nil {
		return nil, err
	}
	for pRows.Next() {
		var pid, cid int64
		if err := pRows.Scan(&pid, &cid); err != nil {
			pRows.Close()
			return nil, err
		}
		catByProd[pid] = cid
	}
	if err := pRows.Err(); err != nil {
		pRows.Close()
		return nil, err
	}
	pRows.Close()

	// Collect all ancestor categories across the returned items' products.
	allCatIDSet := make(map[int64]bool)
	ancestorsByCat := make(map[int64][]int64)
	for _, cid := range catByProd {
		if _, seen := ancestorsByCat[cid]; seen {
			continue
		}
		chain := categoryAncestorChain(cid, catByID)
		ancestorsByCat[cid] = chain
		for _, aid := range chain {
			allCatIDSet[aid] = true
		}
	}
	if len(allCatIDSet) == 0 {
		return resolved, nil
	}
	allCatIDs := make([]int64, 0, len(allCatIDSet))
	for cid := range allCatIDSet {
		allCatIDs = append(allCatIDs, cid)
	}

	// Query 2: all non-sensitive custom field definitions on those categories.
	type miniField struct {
		id         int64
		categoryID int64
		key        string
		scope      string
		fieldType  string
	}
	fieldsByCatDef := make(map[int64][]miniField)
	fRows, err := s.DB.QueryContext(ctx, `
		SELECT id, category_id, key, scope, field_type
		FROM category_custom_fields
		WHERE category_id IN (`+sqlPlaceholders(len(allCatIDs))+`)
		  AND sensitive = 0
	`, int64sToAny(allCatIDs)...)
	if err != nil {
		return nil, err
	}
	fieldByID := make(map[int64]miniField)
	for fRows.Next() {
		var f miniField
		if err := fRows.Scan(&f.id, &f.categoryID, &f.key, &f.scope, &f.fieldType); err != nil {
			fRows.Close()
			return nil, err
		}
		fieldsByCatDef[f.categoryID] = append(fieldsByCatDef[f.categoryID], f)
		fieldByID[f.id] = f
	}
	if err := fRows.Err(); err != nil {
		fRows.Close()
		return nil, err
	}
	fRows.Close()

	if len(fieldByID) == 0 {
		return resolved, nil
	}

	effectiveByProd := make(map[int64]map[int64]miniField, len(catByProd))
	prodFieldIDsSet := make(map[int64]bool)
	itemFieldIDsSet := make(map[int64]bool)
	for pid, cid := range catByProd {
		m := make(map[int64]miniField)
		for _, aid := range ancestorsByCat[cid] {
			for _, f := range fieldsByCatDef[aid] {
				m[f.id] = f
				if f.scope == customFieldScopeProduct {
					prodFieldIDsSet[f.id] = true
				} else if f.scope == customFieldScopeItem {
					itemFieldIDsSet[f.id] = true
				}
			}
		}
		effectiveByProd[pid] = m
	}

	loadMap := func(table, idCol string, ids []int64, fieldIDs []int64) (map[int64]map[int64]any, error) {
		m := make(map[int64]map[int64]any)
		if len(ids) == 0 || len(fieldIDs) == 0 {
			return m, nil
		}
		rows, err := s.DB.QueryContext(ctx, `
			SELECT `+idCol+`, field_id, value_text, value_number, value_bool, value_image_id
			FROM `+table+`
			WHERE `+idCol+` IN (`+sqlPlaceholders(len(ids))+`)
			  AND field_id IN (`+sqlPlaceholders(len(fieldIDs))+`)
		`, append(int64sToAny(ids), int64sToAny(fieldIDs)...)...)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		for rows.Next() {
			var eid, fid int64
			var tv, iv sql.NullString
			var nv sql.NullFloat64
			var bv sql.NullInt64
			if err := rows.Scan(&eid, &fid, &tv, &nv, &bv, &iv); err != nil {
				return nil, err
			}
			f, ok := fieldByID[fid]
			if !ok {
				continue
			}
			val, hasVal := decodeCustomFieldValue(f.fieldType, tv, nv, bv, iv)
			if !hasVal {
				continue
			}
			if m[eid] == nil {
				m[eid] = map[int64]any{}
			}
			m[eid][fid] = val
		}
		return m, rows.Err()
	}

	prodFieldIDs := make([]int64, 0, len(prodFieldIDsSet))
	for fid := range prodFieldIDsSet {
		prodFieldIDs = append(prodFieldIDs, fid)
	}
	itemFieldIDs := make([]int64, 0, len(itemFieldIDsSet))
	for fid := range itemFieldIDsSet {
		itemFieldIDs = append(itemFieldIDs, fid)
	}

	// Queries 3-5: batch-load product, variant, and item non-sensitive values.
	prodValues, err := loadMap("product_custom_field_values", "product_id", prodIDs, prodFieldIDs)
	if err != nil {
		return nil, err
	}
	varValues, err := loadMap("variant_custom_field_values", "variant_id", varIDs, prodFieldIDs)
	if err != nil {
		return nil, err
	}
	itemValues, err := loadMap("item_custom_field_values", "item_id", itemIDs, itemFieldIDs)
	if err != nil {
		return nil, err
	}

	for _, it := range items {
		eff := effectiveByProd[it.ProductID]
		if len(eff) == 0 {
			continue
		}
		out := resolved[it.ID]
		// Product defaults (product-scoped)
		for fid, val := range prodValues[it.ProductID] {
			if f, ok := eff[fid]; ok && f.scope == customFieldScopeProduct {
				out[f.key] = val
			}
		}
		// Variant overrides (product-scoped)
		if it.VariantID != nil {
			for fid, val := range varValues[*it.VariantID] {
				if f, ok := eff[fid]; ok && f.scope == customFieldScopeProduct {
					out[f.key] = val
				}
			}
		}
		// Item values (item-scoped)
		for fid, val := range itemValues[it.ID] {
			if f, ok := eff[fid]; ok && f.scope == customFieldScopeItem {
				out[f.key] = val
			}
		}
	}
	return resolved, nil
}
