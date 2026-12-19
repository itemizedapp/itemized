package api

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"itemized/internal/auth"
	"itemized/internal/db"
	"itemized/internal/media"
)

const (
	customFieldImageBodyOverhead = 1 << 20 // multipart framing allowance
	orphanMediaGrace             = 24 * time.Hour
)

func (s *Server) mediaMaxFileSize() int64 {
	if s.MediaMaxFileSize <= 0 {
		return media.DefaultMaxFileSize
	}
	return s.MediaMaxFileSize
}

func (s *Server) handleUploadCustomFieldImage(w http.ResponseWriter, r *http.Request) {
	if s.DemoMode {
		writeError(w, http.StatusForbidden, "disabled in demo mode")
		return
	}
	if s.MediaStore == nil {
		writeError(w, http.StatusServiceUnavailable, "media storage is not configured")
		return
	}
	maxSize := s.mediaMaxFileSize()
	r.Body = http.MaxBytesReader(w, r.Body, maxSize+customFieldImageBodyOverhead)
	if err := r.ParseMultipartForm(maxSize); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeError(w, http.StatusRequestEntityTooLarge, fmt.Sprintf("image exceeds maximum size of %d bytes", maxSize))
			return
		}
		writeError(w, http.StatusBadRequest, "invalid image upload")
		return
	}
	if r.MultipartForm != nil {
		defer r.MultipartForm.RemoveAll()
	}

	file, _, err := r.FormFile("file")
	if err != nil {
		writeError(w, http.StatusBadRequest, "file is required")
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxSize+1))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid image upload")
		return
	}
	if len(data) == 0 {
		writeError(w, http.StatusUnprocessableEntity, "empty image")
		return
	}
	if int64(len(data)) > maxSize {
		writeError(w, http.StatusUnprocessableEntity, fmt.Sprintf("image exceeds maximum size of %d bytes", maxSize))
		return
	}

	mimeType := receiptImageMIME(data)
	switch mimeType {
	case "image/jpeg", "image/png", "image/webp":
	default:
		writeError(w, http.StatusUnprocessableEntity, "unsupported image type")
		return
	}

	id, err := media.NewID()
	if err != nil {
		writeInternalError(w, "generate custom field image id", err)
		return
	}
	ctx := r.Context()
	size, err := s.MediaStore.Put(ctx, id, bytes.NewReader(data))
	if err != nil {
		writeInternalError(w, "store custom field image", err)
		return
	}
	now := db.NowUTC()
	if _, err := s.DB.ExecContext(ctx, `
		INSERT INTO custom_field_images (id, mime_type, size_bytes, created_at)
		VALUES (?, ?, ?, ?)
	`, id, mimeType, size, now); err != nil {
		_ = s.MediaStore.Delete(ctx, id)
		writeInternalError(w, "record custom field image metadata", err)
		return
	}

	writeJSON(w, http.StatusCreated, map[string]any{
		"image": map[string]any{
			"id":         id,
			"mime_type":  mimeType,
			"size_bytes": size,
		},
	})
}

func (s *Server) handleGetCustomFieldImage(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(r.PathValue("id"))
	if !media.IsValidID(id) {
		writeError(w, http.StatusNotFound, "image not found")
		return
	}
	if s.MediaStore == nil {
		writeError(w, http.StatusServiceUnavailable, "media storage is not configured")
		return
	}
	ctx := r.Context()
	var mimeType string
	var sizeBytes int64
	err := s.DB.QueryRowContext(ctx, `
		SELECT mime_type, size_bytes FROM custom_field_images WHERE id = ?
	`, id).Scan(&mimeType, &sizeBytes)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "image not found")
		return
	}
	if err != nil {
		writeInternalError(w, "load custom field image metadata", err)
		return
	}

	var sensitive int
	err = s.DB.QueryRowContext(ctx, `
		SELECT EXISTS(
			SELECT 1 FROM product_custom_field_values v
			JOIN category_custom_fields f ON f.id = v.field_id
			WHERE v.value_image_id = ? AND f.sensitive = 1
			UNION ALL
			SELECT 1 FROM variant_custom_field_values v
			JOIN category_custom_fields f ON f.id = v.field_id
			WHERE v.value_image_id = ? AND f.sensitive = 1
			UNION ALL
			SELECT 1 FROM item_custom_field_values v
			JOIN category_custom_fields f ON f.id = v.field_id
			WHERE v.value_image_id = ? AND f.sensitive = 1
		)
	`, id, id, id).Scan(&sensitive)
	if err != nil {
		writeInternalError(w, "check custom field image sensitivity", err)
		return
	}
	if sensitive != 0 && auth.IsAPITokenAuth(ctx) {
		writeError(w, http.StatusForbidden, "personal api tokens cannot access sensitive images")
		return
	}

	rc, err := s.MediaStore.Open(ctx, id)
	if errors.Is(err, media.ErrNotFound) {
		log.Printf("custom field image %s metadata exists but blob is missing", id)
		writeError(w, http.StatusNotFound, "image not found")
		return
	}
	if err != nil {
		writeInternalError(w, "open custom field image", err)
		return
	}
	defer rc.Close()

	w.Header().Set("Content-Type", mimeType)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "default-src 'none'")
	if sensitive != 0 {
		w.Header().Set("Cache-Control", "private, no-store")
	} else {
		w.Header().Set("Cache-Control", "private, max-age=86400, immutable")
	}
	if sizeBytes >= 0 {
		w.Header().Set("Content-Length", fmt.Sprintf("%d", sizeBytes))
	}
	w.WriteHeader(http.StatusOK)
	if _, err := io.Copy(w, rc); err != nil {
		log.Printf("stream custom field image %s: %v", id, err)
	}
}

const imageUnreferencedSQL = `
	NOT EXISTS (SELECT 1 FROM product_custom_field_values WHERE value_image_id = custom_field_images.id)
	AND NOT EXISTS (SELECT 1 FROM variant_custom_field_values WHERE value_image_id = custom_field_images.id)
	AND NOT EXISTS (SELECT 1 FROM item_custom_field_values WHERE value_image_id = custom_field_images.id)
`

func uniqueStrings(in []string) []string {
	seen := make(map[string]bool, len(in))
	out := make([]string, 0, len(in))
	for _, v := range in {
		if v == "" || seen[v] {
			continue
		}
		seen[v] = true
		out = append(out, v)
	}
	return out
}

// cleanupUnreferencedImageIDs removes metadata rows and blobs for the given
// candidate IDs when no value row references them any longer.
func (s *Server) cleanupUnreferencedImageIDs(ctx context.Context, candidates []string) {
	for _, id := range uniqueStrings(candidates) {
		if !media.IsValidID(id) {
			continue
		}
		res, err := s.DB.ExecContext(ctx, `DELETE FROM custom_field_images WHERE id = ? AND `+imageUnreferencedSQL, id)
		if err != nil {
			log.Printf("cleanup custom field image %s metadata: %v", id, err)
			continue
		}
		if n, _ := res.RowsAffected(); n == 0 {
			continue
		}
		if s.MediaStore != nil {
			if err := s.MediaStore.Delete(ctx, id); err != nil {
				log.Printf("cleanup custom field image %s blob: %v", id, err)
			}
		}
	}
}

// CleanupOrphanMedia deletes unreferenced image metadata rows and blobs older
// than grace, protecting recently staged uploads that have not been attached
// to an inventory value yet.
func (s *Server) CleanupOrphanMedia(ctx context.Context, grace time.Duration) error {
	cutoff := time.Now().UTC().Add(-grace).Format(time.RFC3339)
	rows, err := s.DB.QueryContext(ctx, `
		SELECT id FROM custom_field_images
		WHERE created_at <= ? AND `+imageUnreferencedSQL, cutoff)
	if err != nil {
		return err
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		ids = append(ids, id)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()

	for _, id := range ids {
		res, err := s.DB.ExecContext(ctx, `DELETE FROM custom_field_images WHERE id = ? AND `+imageUnreferencedSQL, id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			continue
		}
		if s.MediaStore != nil {
			if err := s.MediaStore.Delete(ctx, id); err != nil {
				log.Printf("orphan cleanup custom field image %s blob: %v", id, err)
			}
		}
	}

	if disk, ok := s.MediaStore.(*media.DiskStore); ok {
		known := make(map[string]bool, len(ids))
		knownRows, err := s.DB.QueryContext(ctx, `SELECT id FROM custom_field_images`)
		if err == nil {
			for knownRows.Next() {
				var id string
				if knownRows.Scan(&id) == nil {
					known[id] = true
				}
			}
			rowErr := knownRows.Err()
			knownRows.Close()
			if rowErr != nil {
				log.Printf("orphan cleanup list known media: %v", rowErr)
			}
		}
		if _, err := disk.SweepUnknown(known, grace); err != nil {
			log.Printf("orphan cleanup unknown media files: %v", err)
		}
	}
	return nil
}

// imageIDsForDeleteCandidates collects currently referenced image IDs that may
// become unreferenced after deleting rows from table.
func (s *Server) imageIDsForDeleteCandidates(ctx context.Context, q sqlQuerier, table, idCol string, ids []int64) ([]string, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	args := int64sToAny(ids)
	rows, err := q.QueryContext(ctx, `
		SELECT DISTINCT value_image_id FROM `+table+`
		WHERE `+idCol+` IN (`+sqlPlaceholders(len(ids))+`)
		  AND value_image_id IS NOT NULL
	`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

func (s *Server) imageIDCandidatesForProductDelete(ctx context.Context, productID int64) ([]string, error) {
	var out []string
	ids, err := s.imageIDsForDeleteCandidates(ctx, s.DB, "product_custom_field_values", "product_id", []int64{productID})
	if err != nil {
		return nil, err
	}
	out = append(out, ids...)

	rows, err := s.DB.QueryContext(ctx, `
		SELECT DISTINCT value_image_id FROM variant_custom_field_values
		WHERE variant_id IN (SELECT id FROM variants WHERE product_id = ?) AND value_image_id IS NOT NULL
	`, productID)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return nil, err
		}
		out = append(out, id)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	rows, err = s.DB.QueryContext(ctx, `
		SELECT DISTINCT value_image_id FROM item_custom_field_values
		WHERE item_id IN (SELECT id FROM items WHERE product_id = ?) AND value_image_id IS NOT NULL
	`, productID)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return nil, err
		}
		out = append(out, id)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()
	return out, nil
}

func (s *Server) imageIDCandidatesForCategoryFieldDelete(ctx context.Context, catID, fieldID int64) ([]string, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT DISTINCT value_image_id FROM (
			SELECT value_image_id FROM product_custom_field_values WHERE field_id = ? AND value_image_id IS NOT NULL
			UNION ALL
			SELECT value_image_id FROM variant_custom_field_values WHERE field_id = ? AND value_image_id IS NOT NULL
			UNION ALL
			SELECT value_image_id FROM item_custom_field_values WHERE field_id = ? AND value_image_id IS NOT NULL
		)
	`, fieldID, fieldID, fieldID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

func (s *Server) imageIDCandidatesForCategoryDelete(ctx context.Context, catID int64) ([]string, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT DISTINCT value_image_id FROM (
			SELECT v.value_image_id FROM product_custom_field_values v
			JOIN category_custom_fields f ON f.id = v.field_id
			WHERE f.category_id = ? AND v.value_image_id IS NOT NULL
			UNION ALL
			SELECT v.value_image_id FROM variant_custom_field_values v
			JOIN category_custom_fields f ON f.id = v.field_id
			WHERE f.category_id = ? AND v.value_image_id IS NOT NULL
			UNION ALL
			SELECT v.value_image_id FROM item_custom_field_values v
			JOIN category_custom_fields f ON f.id = v.field_id
			WHERE f.category_id = ? AND v.value_image_id IS NOT NULL
		)
	`, catID, catID, catID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}
