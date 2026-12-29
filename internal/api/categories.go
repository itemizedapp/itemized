package api

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"itemized/internal/db"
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
	cats, _, err := s.listAllCategories(r.Context())
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	if cats == nil {
		cats = []Category{}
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
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		writeError(w, http.StatusUnprocessableEntity, "name is required")
		return
	}
	if err := validateOptionalLocationID(r.Context(), s.DB, req.DefaultLocationID); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	now := db.NowUTC()
	res, err := s.DB.ExecContext(r.Context(), `
		INSERT INTO categories (name, parent_id, default_location_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
	`, req.Name, req.ParentID, req.DefaultLocationID, now, now)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	_, byID, _ := s.listAllCategories(r.Context())
	s.publishInventoryChanged()
	writeJSON(w, http.StatusCreated, map[string]any{"category": byID[id]})
}

func (s *Server) handleGetCategory(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	_, byID, err := s.listAllCategories(r.Context())
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	c, ok := byID[id]
	if !ok {
		writeError(w, http.StatusNotFound, "category not found")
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
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		writeError(w, http.StatusUnprocessableEntity, "name is required")
		return
	}
	updateDefaultLoc := false
	var defaultLocVal *int64
	if len(req.DefaultLocationID) > 0 {
		trimmed := bytes.TrimSpace(req.DefaultLocationID)
		if bytes.Equal(trimmed, []byte("null")) {
			updateDefaultLoc = true
			defaultLocVal = nil
		} else {
			var locID int64
			if err := json.Unmarshal(trimmed, &locID); err != nil {
				writeError(w, http.StatusUnprocessableEntity, "default_location_id must be an integer or null")
				return
			}
			if err := validateOptionalLocationID(r.Context(), s.DB, &locID); err != nil {
				writeError(w, http.StatusUnprocessableEntity, err.Error())
				return
			}
			updateDefaultLoc = true
			defaultLocVal = &locID
		}
	}
	if req.ParentID != nil {
		if *req.ParentID == id {
			writeError(w, http.StatusUnprocessableEntity, "category cannot be its own parent")
			return
		}
		cats, catByID, err := s.listAllCategories(r.Context())
		if err != nil {
			writeInternalError(w, "catalog internal error", err)
			return
		}
		if collectDescendantCategoryIDs(id, cats)[*req.ParentID] {
			writeError(w, http.StatusUnprocessableEntity, "category cannot be moved under its own descendant")
			return
		}
		if collisionKey, err := findReparentFieldKeyCollision(r.Context(), s.DB, id, *req.ParentID, cats, catByID); err != nil {
			writeInternalError(w, "category reparent field collision check", err)
			return
		} else if collisionKey != "" {
			writeError(w, http.StatusConflict, fmt.Sprintf("moving this category would create a duplicate custom field key %q", collisionKey))
			return
		}
	}
	now := db.NowUTC()
	var res sql.Result
	if updateDefaultLoc {
		res, err = s.DB.ExecContext(r.Context(), `
			UPDATE categories SET name = ?, parent_id = ?, default_location_id = ?, updated_at = ? WHERE id = ?
		`, req.Name, req.ParentID, defaultLocVal, now, id)
	} else {
		res, err = s.DB.ExecContext(r.Context(), `
			UPDATE categories SET name = ?, parent_id = ?, updated_at = ? WHERE id = ?
		`, req.Name, req.ParentID, now, id)
	}
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "category not found")
		return
	}
	_, byID, _ := s.listAllCategories(r.Context())
	s.publishInventoryChanged()
	writeJSON(w, http.StatusOK, map[string]any{"category": byID[id]})
}

func (s *Server) handleDeleteCategory(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	detached, err := s.imageIDCandidatesForCategoryDelete(r.Context(), id)
	if err != nil {
		writeInternalError(w, "delete category load image candidates", err)
		return
	}
	res, err := s.DB.ExecContext(r.Context(), `DELETE FROM categories WHERE id = ?`, id)
	if err != nil {
		writeError(w, http.StatusConflict, "category is in use by products")
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "category not found")
		return
	}
	s.cleanupUnreferencedImageIDs(r.Context(), detached)
	s.publishInventoryChanged()
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

