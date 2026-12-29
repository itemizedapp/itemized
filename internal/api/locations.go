package api

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"strings"

	"itemized/internal/db"
	"itemized/internal/printer"
)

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


// --- Locations ---

func (s *Server) listAllLocations(ctx context.Context) ([]Location, map[int64]Location, error) {
	return s.listAllLocationsWith(ctx, s.DB)
}

func (s *Server) listAllLocationsWith(ctx context.Context, q sqlQuerier) ([]Location, map[int64]Location, error) {
	rows, err := q.QueryContext(ctx, `SELECT id, legacy_uuid, name, parent_id, is_freezer, last_audited_at, created_at, updated_at FROM locations ORDER BY name COLLATE NOCASE ASC`)
	if err != nil {
		return nil, nil, err
	}

	var list []Location
	byID := make(map[int64]Location)
	for rows.Next() {
		var l Location
		var pid sql.NullInt64
		var lu sql.NullString
		var lastAudited sql.NullString
		var freezer int
		if err := rows.Scan(&l.ID, &lu, &l.Name, &pid, &freezer, &lastAudited, &l.CreatedAt, &l.UpdatedAt); err != nil {
			rows.Close()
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
		rows.Close()
		return nil, nil, err
	}
	// Close before issuing the next query on q (required for single-connection *sql.Tx).
	rows.Close()

	// Attach direct in-stock item counts per location.
	if len(list) > 0 {
		counts := make(map[int64]int)
		countRows, err := q.QueryContext(ctx, `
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
	return list, byID, nil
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
	locs, _, err := s.listAllLocations(r.Context())
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	if q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q"))); q != "" {
		var filtered []Location
		for _, l := range locs {
			if strings.Contains(strings.ToLower(l.HierarchyName), q) {
				filtered = append(filtered, l)
			}
		}
		locs = filtered
	}
	if locs == nil {
		locs = []Location{}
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
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		writeError(w, http.StatusUnprocessableEntity, "name is required")
		return
	}
	now := db.NowUTC()
	res, err := s.DB.ExecContext(r.Context(), `
		INSERT INTO locations (name, parent_id, is_freezer, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
	`, req.Name, req.ParentID, boolToInt(req.IsFreezer), now, now)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	_, byID, _ := s.listAllLocations(r.Context())
	s.publishInventoryChanged()
	writeJSON(w, http.StatusCreated, map[string]any{"location": byID[id]})
}

func (s *Server) handleGetLocation(w http.ResponseWriter, r *http.Request) {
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
	items, err := s.listItemsByLocation(r.Context(), id)
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"location": loc, "items": items})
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
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		writeError(w, http.StatusUnprocessableEntity, "name is required")
		return
	}
	if req.ParentID != nil {
		if *req.ParentID == id {
			writeError(w, http.StatusUnprocessableEntity, "location cannot be its own parent")
			return
		}
		locs, _, err := s.listAllLocations(r.Context())
		if err != nil {
			writeInternalError(w, "catalog internal error", err)
			return
		}
		if collectDescendantLocationIDs(id, locs)[*req.ParentID] {
			writeError(w, http.StatusUnprocessableEntity, "location cannot be moved under its own descendant")
			return
		}
	}
	now := db.NowUTC()
	res, err := s.DB.ExecContext(r.Context(), `
		UPDATE locations SET name = ?, parent_id = ?, is_freezer = ?, updated_at = ? WHERE id = ?
	`, req.Name, req.ParentID, boolToInt(req.IsFreezer), now, id)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "location not found")
		return
	}
	_, byID, _ := s.listAllLocations(r.Context())
	s.publishInventoryChanged()
	writeJSON(w, http.StatusOK, map[string]any{"location": byID[id]})
}

func (s *Server) handleDeleteLocation(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	res, err := s.DB.ExecContext(r.Context(), `DELETE FROM locations WHERE id = ?`, id)
	if err != nil {
		writeError(w, http.StatusConflict, "location is in use by products")
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "location not found")
		return
	}
	s.publishInventoryChanged()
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

