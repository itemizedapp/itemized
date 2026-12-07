package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"

	"itemized/internal/db"
	"itemized/internal/llm"
)

const (
	maxReceiptFiles      = 4
	maxReceiptFileBytes  = 5 << 20  // 5 MiB per photo
	maxReceiptTotalBytes = 12 << 20 // 12 MiB across all photos
	receiptBodyOverhead  = 1 << 20  // multipart framing allowance
)

type receiptApplyUpdate struct {
	CartItemID     int64  `json:"cart_item_id"`
	UnitPriceCents *int64 `json:"unit_price_cents"`
}

type receiptApplyRequest struct {
	StoreID    *int64               `json:"store_id"`
	ClearStore bool                 `json:"clear_store"`
	Updates    []receiptApplyUpdate `json:"updates"`
}

func (s *Server) handleMatchReceipt(w http.ResponseWriter, r *http.Request) {
	cfg := s.llmConfig(r.Context())
	if !cfg.ReceiptEnabled() {
		if s.DemoMode {
			writeError(w, http.StatusForbidden, "disabled in demo mode")
			return
		}
		writeError(w, http.StatusBadRequest, "receipt matching is not configured")
		return
	}
	if s.DemoMode && s.DemoLLMLimiter != nil {
		if !s.DemoLLMLimiter.Allow("ip:" + clientIP(r, s.TrustProxy)) {
			writeError(w, http.StatusTooManyRequests, "LLM rate limit exceeded (5 per minute in demo mode)")
			return
		}
	}

	var cartCount int
	if err := s.DB.QueryRowContext(r.Context(), `SELECT COUNT(1) FROM shopping_cart_items`).Scan(&cartCount); err != nil {
		writeInternalError(w, "count cart items for receipt match", err)
		return
	}
	if cartCount == 0 {
		writeError(w, http.StatusBadRequest, "cart is empty")
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxReceiptTotalBytes+receiptBodyOverhead)
	if err := r.ParseMultipartForm(maxReceiptTotalBytes); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeError(w, http.StatusRequestEntityTooLarge, "receipt upload too large")
			return
		}
		writeError(w, http.StatusBadRequest, "invalid receipt upload")
		return
	}
	if r.MultipartForm != nil {
		defer r.MultipartForm.RemoveAll()
	}

	files := r.MultipartForm.File["files"]
	if len(files) < 1 || len(files) > maxReceiptFiles {
		writeError(w, http.StatusBadRequest, fmt.Sprintf("upload between 1 and %d receipt images", maxReceiptFiles))
		return
	}

	images := make([]llm.ReceiptImage, 0, len(files))
	var total int64
	for _, fh := range files {
		f, err := fh.Open()
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid receipt upload")
			return
		}
		data, err := io.ReadAll(io.LimitReader(f, maxReceiptFileBytes+1))
		_ = f.Close()
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid receipt upload")
			return
		}
		if len(data) == 0 {
			writeError(w, http.StatusBadRequest, "empty receipt image")
			return
		}
		if len(data) > maxReceiptFileBytes {
			writeError(w, http.StatusUnprocessableEntity, "receipt image exceeds 5 MiB")
			return
		}
		mime := receiptImageMIME(data)
		switch mime {
		case "image/jpeg", "image/png", "image/webp":
		default:
			writeError(w, http.StatusUnprocessableEntity, "unsupported receipt image type")
			return
		}
		total += int64(len(data))
		if total > maxReceiptTotalBytes {
			writeError(w, http.StatusUnprocessableEntity, "receipt upload exceeds 12 MiB")
			return
		}
		images = append(images, llm.ReceiptImage{MIMEType: mime, Data: data})
	}

	input, err := s.loadReceiptInput(r.Context())
	if err != nil {
		writeInternalError(w, "load receipt context", err)
		return
	}

	result, err := s.LLM.ParseReceipt(r.Context(), cfg, images, input)
	if err != nil {
		log.Printf("receipt match: %v", err)
		writeError(w, http.StatusBadGateway, "receipt matching failed")
		return
	}
	if result == nil {
		writeError(w, http.StatusBadGateway, "receipt matching failed")
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleApplyReceipt(w http.ResponseWriter, r *http.Request) {
	if !s.llmConfig(r.Context()).ReceiptEnabled() {
		if s.DemoMode {
			writeError(w, http.StatusForbidden, "disabled in demo mode")
			return
		}
		writeError(w, http.StatusBadRequest, "receipt matching is not configured")
		return
	}

	var req receiptApplyRequest
	if !decodeJSON(w, r, &req) {
		return
	}

	var cartCount int
	if err := s.DB.QueryRowContext(r.Context(), `SELECT COUNT(1) FROM shopping_cart_items`).Scan(&cartCount); err != nil {
		writeInternalError(w, "count cart items for receipt apply", err)
		return
	}
	if cartCount == 0 {
		writeError(w, http.StatusBadRequest, "cart is empty")
		return
	}

	hasStoreChange := req.StoreID != nil || req.ClearStore
	storeID := req.StoreID
	if req.ClearStore {
		storeID = nil
	}

	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		writeInternalError(w, "begin receipt apply", err)
		return
	}
	defer tx.Rollback()

	if storeID != nil {
		if *storeID <= 0 {
			writeError(w, http.StatusUnprocessableEntity, "invalid store_id")
			return
		}
		ok, err := storeExists(r.Context(), tx, *storeID)
		if err != nil {
			writeInternalError(w, "validate receipt store", err)
			return
		}
		if !ok {
			writeError(w, http.StatusUnprocessableEntity, "store_id not found")
			return
		}
	}

	for _, u := range req.Updates {
		if u.CartItemID <= 0 {
			writeError(w, http.StatusUnprocessableEntity, "invalid cart_item_id")
			return
		}
		if u.UnitPriceCents != nil && *u.UnitPriceCents < 0 {
			writeError(w, http.StatusUnprocessableEntity, "price cannot be negative")
			return
		}
	}

	now := db.NowUTC()
	for _, u := range req.Updates {
		var res sql.Result
		if hasStoreChange {
			res, err = tx.ExecContext(r.Context(), `
				UPDATE shopping_cart_items
				SET store_id = ?, unit_price_cents = ?, updated_at = ?
				WHERE id = ?
			`, storeID, u.UnitPriceCents, now, u.CartItemID)
		} else {
			res, err = tx.ExecContext(r.Context(), `
				UPDATE shopping_cart_items
				SET unit_price_cents = ?, updated_at = ?
				WHERE id = ?
			`, u.UnitPriceCents, now, u.CartItemID)
		}
		if err != nil {
			writeInternalError(w, "update cart item from receipt", err)
			return
		}
		affected, err := res.RowsAffected()
		if err != nil {
			writeInternalError(w, "receipt update rows affected", err)
			return
		}
		if affected == 0 {
			writeError(w, http.StatusUnprocessableEntity, "cart item not found")
			return
		}
	}

	if err := tx.Commit(); err != nil {
		writeInternalError(w, "commit receipt apply", err)
		return
	}

	s.publishShoppingChanged("cart_updated")
	state, err := s.loadShoppingState(r.Context(), parseOptionalStoreLayoutID(r))
	if err != nil {
		writeInternalError(w, "load shopping state after receipt apply", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"shopping": state})
}

func (s *Server) loadReceiptInput(ctx context.Context) (llm.ReceiptParseInput, error) {
	out := llm.ReceiptParseInput{CurrencyCode: s.currencyCode(ctx)}

	storeRows, err := s.DB.QueryContext(ctx, `SELECT id, name FROM store_layouts ORDER BY name COLLATE NOCASE ASC`)
	if err != nil {
		return out, err
	}
	for storeRows.Next() {
		var st llm.ReceiptStore
		if err := storeRows.Scan(&st.ID, &st.Name); err != nil {
			storeRows.Close()
			return out, err
		}
		out.Stores = append(out.Stores, st)
	}
	if err := storeRows.Err(); err != nil {
		storeRows.Close()
		return out, err
	}
	storeRows.Close()

	cartRows, err := s.DB.QueryContext(ctx, `
		SELECT c.id, p.name, COALESCE(v.name, ''), c.quantity
		FROM shopping_cart_items c
		JOIN products p ON p.id = c.product_id
		LEFT JOIN variants v ON v.id = c.variant_id
		ORDER BY c.id ASC
	`)
	if err != nil {
		return out, err
	}
	defer cartRows.Close()
	for cartRows.Next() {
		var ci llm.ReceiptCartItem
		if err := cartRows.Scan(&ci.CartItemID, &ci.ProductName, &ci.VariantName, &ci.Quantity); err != nil {
			return out, err
		}
		out.CartItems = append(out.CartItems, ci)
	}
	return out, cartRows.Err()
}

func receiptImageMIME(data []byte) string {
	if len(data) >= 12 && string(data[0:4]) == "RIFF" && string(data[8:12]) == "WEBP" {
		return "image/webp"
	}
	ct := http.DetectContentType(data)
	if idx := strings.IndexByte(ct, ';'); idx >= 0 {
		ct = strings.TrimSpace(ct[:idx])
	}
	return ct
}
