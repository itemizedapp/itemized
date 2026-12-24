package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"image/png"
	"log"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"testing/fstest"

	"itemized/internal/db"
	"itemized/internal/printer"
)

type fakeAutoDetectDriver struct {
	mediaReady string
	err        error
}

func (f *fakeAutoDetectDriver) Print(_ context.Context, _ printer.PrinterConfig, _ *printer.RenderedLabel) error {
	return nil
}

func (f *fakeAutoDetectDriver) MediaReady(_ context.Context, _ string) (string, error) {
	return f.mediaReady, f.err
}

func TestUniversalLabelPrintingAPI(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>spa</body></html>")},
	})
	h := srv.Handler()

	// Setup admin + member users.
	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{"email": "admin@home.local", "password": "password123"}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "admin@home.local", "password": "password123", "mode": "bearer"}, "")
	var adminLogin struct{ Token string `json:"token"` }
	_ = json.Unmarshal(rec.Body.Bytes(), &adminLogin)
	adminTok := adminLogin.Token

	doReq(t, h, http.MethodPost, "/api/users", map[string]any{"email": "member@home.local", "password": "password123", "role": "member"}, adminTok)
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "member@home.local", "password": "password123", "mode": "bearer"}, "")
	var memberLogin struct{ Token string `json:"token"` }
	_ = json.Unmarshal(rec.Body.Bytes(), &memberLogin)
	memberTok := memberLogin.Token

	// Register a fake IPP PDF driver returning 62x29mm so auto_detect_media succeeds on save.
	fakeIPP := &fakeAutoDetectDriver{mediaReady: "om_label_62x29mm"}
	srv.Printer.RegisterDriver(printer.DriverIPPPDF, fakeIPP)

	// 1. Create printers across new drivers (ipp_pdf, brother_ql_tcp, tspl_tcp, browser_pdf).
	cases := []struct {
		name     string
		body     map[string]any
		wantCode int
		wantEP   string
	}{
		{
			name: "ipp_pdf saved with auto_detect_media",
			body: map[string]any{
				"name": "CUPS DYMO", "driver": "ipp_pdf", "endpoint": "ipp://cups.local/printers/dymo",
				"dpi": 300, "media_type": "die_cut", "auto_detect_media": true,
			},
			wantCode: http.StatusCreated,
			wantEP:   "http://cups.local:631/printers/dymo",
		},
		{
			name: "brother_ql_tcp normalized",
			body: map[string]any{
				"name": "Brother QL-810W", "driver": "brother_ql_tcp", "endpoint": "http://192.168.1.80",
				"label_width_mm": 62, "label_height_mm": 29, "dpi": 300, "media_type": "die_cut",
			},
			wantCode: http.StatusCreated,
			wantEP:   "192.168.1.80:9100",
		},
		{
			name: "tspl_tcp normalized",
			body: map[string]any{
				"name": "Rollo LAN", "driver": "tspl_tcp", "endpoint": "tcp://192.168.1.81:9100",
				"label_width_mm": 50, "label_height_mm": 25, "dpi": 203, "media_type": "continuous",
			},
			wantCode: http.StatusCreated,
			wantEP:   "192.168.1.81:9100",
		},
		{
			name: "browser_pdf empty endpoint",
			body: map[string]any{
				"name": "Browser Print", "driver": "browser_pdf", "endpoint": "",
				"label_width_mm": 57.15, "label_height_mm": 31.75, "dpi": 300, "media_type": "die_cut",
			},
			wantCode: http.StatusCreated,
			wantEP:   "",
		},
		{
			name: "invalid media dimensions",
			body: map[string]any{
				"name": "Bad Size", "driver": "browser_pdf", "label_width_mm": -5, "label_height_mm": 30,
			},
			wantCode: http.StatusUnprocessableEntity,
		},
		{
			name: "invalid brother_ql endpoint",
			body: map[string]any{
				"name": "Bad QL", "driver": "brother_ql_tcp", "endpoint": "http://",
			},
			wantCode: http.StatusUnprocessableEntity,
		},
		{
			name: "disallowed metadata ipp endpoint",
			body: map[string]any{
				"name": "Metadata", "driver": "ipp_pdf", "endpoint": "http://169.254.169.254/latest/meta-data/",
			},
			wantCode: http.StatusUnprocessableEntity,
		},
		{
			name: "disallowed scheme ipp endpoint",
			body: map[string]any{
				"name": "File Scheme", "driver": "ipp_zpl", "endpoint": "file:///etc/passwd",
			},
			wantCode: http.StatusUnprocessableEntity,
		},
	}

	var ippPrinterID, browserPrinterID int64
	for _, tc := range cases {
		rec = doReq(t, h, http.MethodPost, "/api/printers", tc.body, adminTok)
		if rec.Code != tc.wantCode {
			t.Fatalf("%s: got status %d, want %d: %s", tc.name, rec.Code, tc.wantCode, rec.Body.String())
		}
		if tc.wantCode == http.StatusCreated {
			var resp struct{ Printer PrinterRecord }
			_ = json.Unmarshal(rec.Body.Bytes(), &resp)
			if resp.Printer.Endpoint != tc.wantEP {
				t.Fatalf("%s: endpoint=%q, want %q", tc.name, resp.Printer.Endpoint, tc.wantEP)
			}
			if resp.Printer.Driver == "ipp_pdf" {
				ippPrinterID = resp.Printer.ID
			}
			if resp.Printer.Driver == "browser_pdf" {
				browserPrinterID = resp.Printer.ID
			}
		}
	}

	// Detect media size on saved IPP printer persists 62x29mm.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/printers/%d/detect-media", ippPrinterID), nil, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("detect-media expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var detectResp struct{ Printer PrinterRecord }
	_ = json.Unmarshal(rec.Body.Bytes(), &detectResp)
	if detectResp.Printer.LabelWidthMM != 62 || detectResp.Printer.LabelHeightMM != 29 {
		t.Fatalf("expected auto-detected 62x29mm persisted, got %vx%v", detectResp.Printer.LabelWidthMM, detectResp.Printer.LabelHeightMM)
	}

	// Non-admin is forbidden from detect-media; non-IPP printer returns 422.
	if rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/printers/%d/detect-media", ippPrinterID), nil, memberTok); rec.Code != http.StatusForbidden {
		t.Fatalf("member detect-media expected 403, got %d", rec.Code)
	}
	if rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/printers/%d/detect-media", browserPrinterID), nil, adminTok); rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("browser_pdf detect-media expected 422, got %d", rec.Code)
	}

	// Auto-detect failure returns 422 with clear error message.
	fakeIPP.err = errors.New("connection refused")
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/printers/%d/detect-media", ippPrinterID), nil, adminTok)
	if rec.Code != http.StatusUnprocessableEntity || !strings.Contains(rec.Body.String(), "auto-detect") {
		t.Fatalf("expected 422 auto-detect error, got %d: %s", rec.Code, rec.Body.String())
	}

	// Disable LAN printers so only browser_pdf is enabled.
	for _, id := range []string{"1", "2", "3"} {
		rec = doReq(t, h, http.MethodDelete, "/api/printers/"+id, nil, adminTok)
		if rec.Code != http.StatusOK {
			t.Fatalf("delete printer %s: %d", id, rec.Code)
		}
	}

	// 2. Preview endpoint returns PNG for admin and 403 for member.
	rec = doReq(t, h, http.MethodPost, "/api/label-templates/preview", map[string]any{
		"entity_type": "item", "width_mm": 62, "height_mm": 29, "dpi": 300,
	}, memberTok)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("member preview expected 403, got %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodPost, "/api/label-templates/preview", map[string]any{
		"entity_type": "item", "width_mm": 62, "height_mm": 29, "dpi": 300,
	}, adminTok)
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("admin preview expected 200 image/png, got %d %q: %s", rec.Code, rec.Header().Get("Content-Type"), rec.Body.String())
	}
	if _, err := png.Decode(bytes.NewReader(rec.Body.Bytes())); err != nil {
		t.Fatalf("preview body is not valid PNG: %v", err)
	}

	// 3. Template validation rejects invalid JSON with 422 and accepts valid JSON.
	rec = doReq(t, h, http.MethodPut, "/api/label-templates/item", map[string]any{"content": "not json"}, adminTok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("invalid template expected 422, got %d", rec.Code)
	}

	// 4. Test Print on browser_pdf returns PDF directly.
	rec = doReq(t, h, http.MethodPost, "/api/printers/"+json.Number(string(rune('0'+browserPrinterID))).String()+"/test", nil, adminTok)
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "application/pdf" || !strings.HasPrefix(rec.Body.String(), "%PDF-1.4") {
		t.Fatalf("browser_pdf test print expected 200 PDF, got %d %q", rec.Code, rec.Header().Get("Content-Type"))
	}

	// 5. Seed a category, location, product, and item via Purchase (should skip browser_pdf silently without warnings).
	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry"}, adminTok)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Shelf A"}, adminTok)
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)

	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"new_product": map[string]any{
			"name":                "Pasta",
			"category_id":         catResp.Category.ID,
			"default_location_id": locResp.Location.ID,
			"label_print_mode":    "per_item",
		},
		"variant_name": "1 lb",
		"quantity":     1,
	}, adminTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("purchase failed: %d %s", rec.Code, rec.Body.String())
	}
	var purchResp struct {
		Items         []Item   `json:"items"`
		PrintWarnings []string `json:"print_warnings"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &purchResp)
	if len(purchResp.PrintWarnings) != 0 {
		t.Fatalf("expected background auto-print to silently skip browser_pdf, got warnings: %v", purchResp.PrintWarnings)
	}

	// 6. Manual print-label returns pdf_urls, and GET /api/labels/item/{id}/pdf works for member.
	rec = doReq(t, h, http.MethodPost, "/api/items/1/print-label", nil, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("manual print-label failed: %d %s", rec.Code, rec.Body.String())
	}
	var printResp struct {
		OK      bool     `json:"ok"`
		PDFURLs []string `json:"pdf_urls"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &printResp)
	if len(printResp.PDFURLs) != 1 || !strings.HasPrefix(printResp.PDFURLs[0], "/api/labels/item/1/pdf") {
		t.Fatalf("expected pdf_urls for browser_pdf printer, got %+v", printResp)
	}

	rec = doReq(t, h, http.MethodGet, printResp.PDFURLs[0], nil, memberTok)
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "application/pdf" || !strings.HasPrefix(rec.Body.String(), "%PDF-1.4") {
		t.Fatalf("GET label pdf expected 200 PDF for member, got %d %q", rec.Code, rec.Header().Get("Content-Type"))
	}

	// 7. Purchase 2 items with per_item mode returns consolidated batch PDF URL (2-page PDF).
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"new_product": map[string]any{
			"name":                "Rice",
			"category_id":         catResp.Category.ID,
			"default_location_id": locResp.Location.ID,
			"label_print_mode":    "per_item",
		},
		"variant_name": "2 lb",
		"quantity":     2,
	}, adminTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("purchase 2 items failed: %d %s", rec.Code, rec.Body.String())
	}
	var purch2 struct {
		Product Product  `json:"product"`
		Items   []Item   `json:"items"`
		PDFURLs []string `json:"pdf_urls"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &purch2)
	if len(purch2.PDFURLs) != 1 || !strings.HasPrefix(purch2.PDFURLs[0], "/api/labels/batch/pdf?entity_type=item&ids=") {
		t.Fatalf("expected batch pdf_urls for 2 purchased items, got %+v", purch2.PDFURLs)
	}
	rec = doReq(t, h, http.MethodGet, purch2.PDFURLs[0], nil, memberTok)
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "application/pdf" || !strings.Contains(rec.Body.String(), "/Count 2") {
		t.Fatalf("GET batch pdf expected 2-page PDF, got %d %q", rec.Code, rec.Header().Get("Content-Type"))
	}

	// 8. Purchase with label_print_mode=single returns product PDF URL; mode=none returns no pdf_urls.
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"product_id":       purch2.Product.ID,
		"quantity":         2,
		"label_print_mode": "single",
	}, adminTok)
	var purchSingle struct {
		PDFURLs []string `json:"pdf_urls"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &purchSingle)
	if len(purchSingle.PDFURLs) != 1 || !strings.HasPrefix(purchSingle.PDFURLs[0], "/api/labels/product/") {
		t.Fatalf("expected single product pdf_url, got %+v", purchSingle.PDFURLs)
	}
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"product_id":       purch2.Product.ID,
		"quantity":         1,
		"label_print_mode": "none",
	}, adminTok)
	var purchNone struct {
		PDFURLs []string `json:"pdf_urls"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &purchNone)
	if len(purchNone.PDFURLs) != 0 {
		t.Fatalf("expected no pdf_urls for mode=none, got %+v", purchNone.PDFURLs)
	}

	// 9. Bulk print_label returns consolidated multi-page batch PDF URL.
	rec = doReq(t, h, http.MethodPost, "/api/items/bulk", map[string]any{
		"action":   "print_label",
		"item_ids": []int64{purch2.Items[0].ID, purch2.Items[1].ID},
	}, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("bulk print_label failed: %d %s", rec.Code, rec.Body.String())
	}
	var bulkResp struct {
		Processed int      `json:"processed"`
		PDFURLs   []string `json:"pdf_urls"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &bulkResp)
	if bulkResp.Processed != 2 || len(bulkResp.PDFURLs) != 1 || !strings.HasPrefix(bulkResp.PDFURLs[0], "/api/labels/batch/pdf?entity_type=item&ids=") {
		t.Fatalf("unexpected bulk print_label response: %+v", bulkResp)
	}

	// Batch PDF validation errors.
	if rec := doReq(t, h, http.MethodGet, "/api/labels/batch/pdf?entity_type=item&ids=", nil, memberTok); rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for empty ids, got %d", rec.Code)
	}
	if rec := doReq(t, h, http.MethodGet, "/api/labels/batch/pdf?entity_type=item&ids=abc", nil, memberTok); rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid ids, got %d", rec.Code)
	}
}

func TestBrowserPDFOpenAndFreezeThawReprints(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>spa</body></html>")},
	})
	h := srv.Handler()

	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{"email": "admin@home.local", "password": "password123"}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "admin@home.local", "password": "password123", "mode": "bearer"}, "")
	var adminLogin struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &adminLogin)
	adminTok := adminLogin.Token

	// Configure a browser_pdf printer.
	rec = doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name":            "Local PDF",
		"driver":          "browser_pdf",
		"label_width_mm":  57.15,
		"label_height_mm": 31.75,
		"dpi":             300,
		"media_type":      "die_cut",
		"enabled":         true,
	}, adminTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create browser_pdf printer failed: %d %s", rec.Code, rec.Body.String())
	}

	// Create category + fridge, pantry, and freezer locations.
	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Food"}, adminTok)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)

	createLoc := func(name string, isFreezer bool) int64 {
		rec := doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": name, "is_freezer": isFreezer}, adminTok)
		var resp struct{ Location Location }
		_ = json.Unmarshal(rec.Body.Bytes(), &resp)
		return resp.Location.ID
	}
	fridgeID := createLoc("Fridge", false)
	pantryID := createLoc("Pantry", false)
	freezerID := createLoc("Freezer", true)

	// Create a per_item product with due days for purchase, open, freeze, and thaw.
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"new_product": map[string]any{
			"name":                       "Chicken Broth",
			"category_id":                catResp.Category.ID,
			"default_location_id":        fridgeID,
			"default_due_days":           30,
			"default_due_days_on_open":   5,
			"default_due_days_on_freeze": 180,
			"default_due_days_on_thaw":   3,
			"label_print_mode":           "per_item",
		},
		"quantity": 3,
	}, adminTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("purchase failed: %d %s", rec.Code, rec.Body.String())
	}
	var purch struct {
		Product Product `json:"product"`
		Items   []Item  `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &purch)
	if len(purch.Items) != 3 {
		t.Fatalf("expected 3 items, got %d", len(purch.Items))
	}

	// 1. Single-item Open shortens due date -> returns pdf_urls.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/open", purch.Items[0].ID), nil, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("open item failed: %d %s", rec.Code, rec.Body.String())
	}
	var singleResp struct {
		PDFURLs []string `json:"pdf_urls"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &singleResp)
	if len(singleResp.PDFURLs) != 1 || !strings.HasPrefix(singleResp.PDFURLs[0], fmt.Sprintf("/api/labels/item/%d/pdf", purch.Items[0].ID)) {
		t.Fatalf("expected single item pdf_url on open due-date change, got %+v", singleResp.PDFURLs)
	}

	// 2. Single-item Transfer between non-freezer locations (Fridge -> Pantry) leaves due date unchanged -> no pdf_urls.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/transfer", purch.Items[0].ID), map[string]any{
		"location_id": pantryID,
	}, adminTok)
	singleResp.PDFURLs = nil
	_ = json.Unmarshal(rec.Body.Bytes(), &singleResp)
	if len(singleResp.PDFURLs) != 0 {
		t.Fatalf("expected no pdf_urls when non-freezer transfer does not change due date, got %+v", singleResp.PDFURLs)
	}

	// 3. Single-item Freeze transfer (Pantry -> Freezer) changes due date -> returns pdf_urls.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/transfer", purch.Items[0].ID), map[string]any{
		"location_id": freezerID,
	}, adminTok)
	singleResp.PDFURLs = nil
	_ = json.Unmarshal(rec.Body.Bytes(), &singleResp)
	if len(singleResp.PDFURLs) != 1 || !strings.HasPrefix(singleResp.PDFURLs[0], fmt.Sprintf("/api/labels/item/%d/pdf", purch.Items[0].ID)) {
		t.Fatalf("expected pdf_url on freeze transfer, got %+v", singleResp.PDFURLs)
	}

	// 4. Single-item Thaw transfer (Freezer -> Fridge) changes due date -> returns pdf_urls.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/transfer", purch.Items[0].ID), map[string]any{
		"location_id": fridgeID,
	}, adminTok)
	singleResp.PDFURLs = nil
	_ = json.Unmarshal(rec.Body.Bytes(), &singleResp)
	if len(singleResp.PDFURLs) != 1 || !strings.HasPrefix(singleResp.PDFURLs[0], fmt.Sprintf("/api/labels/item/%d/pdf", purch.Items[0].ID)) {
		t.Fatalf("expected pdf_url on thaw transfer, got %+v", singleResp.PDFURLs)
	}

	// 5. Bulk Open on remaining 2 items -> returns consolidated 2-page batch pdf_url.
	rec = doReq(t, h, http.MethodPost, "/api/items/bulk", map[string]any{
		"action":   "open",
		"item_ids": []int64{purch.Items[1].ID, purch.Items[2].ID},
	}, adminTok)
	var bulkResp struct {
		PDFURLs []string `json:"pdf_urls"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &bulkResp)
	if len(bulkResp.PDFURLs) != 1 || !strings.HasPrefix(bulkResp.PDFURLs[0], "/api/labels/batch/pdf?entity_type=item&ids=") {
		t.Fatalf("expected batch pdf_url on bulk open, got %+v", bulkResp.PDFURLs)
	}

	// 6. Bulk Freeze and Bulk Thaw transfers on 2 items -> each returns consolidated 2-page batch pdf_url.
	for _, targetLoc := range []int64{freezerID, fridgeID} {
		rec = doReq(t, h, http.MethodPost, "/api/items/bulk", map[string]any{
			"action":      "transfer",
			"item_ids":    []int64{purch.Items[1].ID, purch.Items[2].ID},
			"location_id": targetLoc,
		}, adminTok)
		bulkResp.PDFURLs = nil
		_ = json.Unmarshal(rec.Body.Bytes(), &bulkResp)
		if len(bulkResp.PDFURLs) != 1 || !strings.HasPrefix(bulkResp.PDFURLs[0], "/api/labels/batch/pdf?entity_type=item&ids=") {
			t.Fatalf("expected batch pdf_url on bulk transfer to %d, got %+v", targetLoc, bulkResp.PDFURLs)
		}
		pdfRec := doReq(t, h, http.MethodGet, bulkResp.PDFURLs[0], nil, adminTok)
		if pdfRec.Code != http.StatusOK || !strings.Contains(pdfRec.Body.String(), "/Count 2") {
			t.Fatalf("expected 2-page batch PDF on bulk transfer, got %d", pdfRec.Code)
		}
	}

	// 6b. Bulk update with location_id change (Fridge -> Freezer) without due_on_date also triggers batch pdf_url.
	rec = doReq(t, h, http.MethodPost, "/api/items/bulk", map[string]any{
		"action":   "update",
		"item_ids": []int64{purch.Items[1].ID, purch.Items[2].ID},
		"fields": map[string]any{
			"location_id": freezerID,
			"notes":       "Moved via bulk edit",
		},
	}, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("bulk update freeze failed: %d %s", rec.Code, rec.Body.String())
	}
	bulkResp.PDFURLs = nil
	_ = json.Unmarshal(rec.Body.Bytes(), &bulkResp)
	if len(bulkResp.PDFURLs) != 1 || !strings.HasPrefix(bulkResp.PDFURLs[0], "/api/labels/batch/pdf?entity_type=item&ids=") {
		t.Fatalf("expected batch pdf_url on bulk update freeze, got %+v", bulkResp.PDFURLs)
	}

	// 7. Single-mode product does NOT return pdf_urls on open even when due date changes.
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"new_product": map[string]any{
			"name":                     "Olive Oil",
			"category_id":              catResp.Category.ID,
			"default_location_id":      pantryID,
			"default_due_days":         90,
			"default_due_days_on_open": 10,
			"label_print_mode":         "single",
		},
		"quantity": 1,
	}, adminTok)
	var oilPurch struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &oilPurch)
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/open", oilPurch.Items[0].ID), nil, adminTok)
	singleResp.PDFURLs = nil
	_ = json.Unmarshal(rec.Body.Bytes(), &singleResp)
	if len(singleResp.PDFURLs) != 0 {
		t.Fatalf("expected no pdf_urls on open for single-mode product, got %+v", singleResp.PDFURLs)
	}
}

type failingNthDriver struct {
	failOnCall int
	printCalls int
	mediaCalls int
}

func (d *failingNthDriver) Print(_ context.Context, _ printer.PrinterConfig, _ *printer.RenderedLabel) error {
	d.printCalls++
	if d.printCalls == d.failOnCall {
		return errors.New("simulated ipp busy error")
	}
	return nil
}

func (d *failingNthDriver) MediaReady(_ context.Context, _ string) (string, error) {
	d.mediaCalls++
	return "na_label_2.25x1.25in", nil
}

func TestBatchPrintLogsErrorsAndContinuesRemainingLabels(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, fstest.MapFS{"index.html": &fstest.MapFile{Data: []byte("<html></html>")}})
	drv := &failingNthDriver{failOnCall: 2}
	srv.Printer.RegisterDriver(printer.DriverIPPZPL, drv)
	h := srv.Handler()

	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email": "admin@example.com", "password": "password123",
	}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@example.com", "password": "password123", "mode": "bearer",
	}, "")
	var authResp struct{ Token string `json:"token"` }
	_ = json.Unmarshal(rec.Body.Bytes(), &authResp)
	tok := authResp.Token

	doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Zebra ZSB", "driver": "ipp_zpl", "endpoint": "http://192.168.1.50:631/ipp/print",
		"enabled": true, "auto_detect_media": true,
	}, tok)

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Snacks"}, tok)
	var catResp struct{ Category struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Pantry"}, tok)
	var locResp struct{ Location struct{ ID int64 } }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)

	// Create 3 items via purchase with mode=none, then bulk reprint all 3.
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"new_product": map[string]any{
			"name": "Jelly Beans", "category_id": catResp.Category.ID,
			"default_location_id": locResp.Location.ID, "label_print_mode": "per_item",
		},
		"quantity":         3,
		"label_print_mode": "none",
	}, tok)
	var purch struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &purch)
	if len(purch.Items) != 3 {
		t.Fatalf("expected 3 items, got %d", len(purch.Items))
	}

	var logBuf bytes.Buffer
	origOut := log.Writer()
	log.SetOutput(&logBuf)
	defer log.SetOutput(origOut)

	rec = doReq(t, h, http.MethodPost, "/api/items/bulk", map[string]any{
		"action":   "print_label",
		"item_ids": []int64{purch.Items[0].ID, purch.Items[1].ID, purch.Items[2].ID},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("bulk print failed: %d %s", rec.Code, rec.Body.String())
	}
	var bulkResp struct {
		Processed     int      `json:"processed"`
		PrintWarnings []string `json:"print_warnings"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &bulkResp)

	if drv.mediaCalls != 1 {
		t.Fatalf("expected 1 MediaReady call across 3-item bulk reprint, got %d", drv.mediaCalls)
	}
	if drv.printCalls != 3 {
		t.Fatalf("expected all 3 labels attempted despite #2 failing, got %d", drv.printCalls)
	}
	if len(bulkResp.PrintWarnings) != 1 || !strings.Contains(bulkResp.PrintWarnings[0], "simulated ipp busy error") {
		t.Fatalf("expected 1 print warning for label #2, got %+v", bulkResp.PrintWarnings)
	}
	logged := logBuf.String()
	if !strings.Contains(logged, "label print failed on printer") || !strings.Contains(logged, "simulated ipp busy error") || !strings.Contains(logged, "1/3 labels failed") {
		t.Fatalf("expected server-side log of print failure and batch summary, got: %q", logged)
	}
}

func TestPrinterRotationAPI(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>spa</body></html>")},
	})
	h := srv.Handler()

	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{"email": "admin@home.local", "password": "password123"}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "admin@home.local", "password": "password123", "mode": "bearer"}, "")
	var login struct{ Token string `json:"token"` }
	_ = json.Unmarshal(rec.Body.Bytes(), &login)
	tok := login.Token

	// 1. Default rotation is 0 when omitted.
	rec = doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Default PDF", "driver": "browser_pdf",
		"label_width_mm": 62, "label_height_mm": 100, "dpi": 300,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create default printer: %d %s", rec.Code, rec.Body.String())
	}
	var createdDef struct{ Printer PrinterRecord }
	_ = json.Unmarshal(rec.Body.Bytes(), &createdDef)
	if createdDef.Printer.Rotation != 0 {
		t.Fatalf("expected default rotation 0, got %d", createdDef.Printer.Rotation)
	}

	// 2. Create printer with rotation 90.
	rec = doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Rotated QL", "driver": "browser_pdf",
		"label_width_mm": 62, "label_height_mm": 100, "dpi": 300, "rotation": 90,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create rotated printer: %d %s", rec.Code, rec.Body.String())
	}
	var createdRot struct{ Printer PrinterRecord }
	_ = json.Unmarshal(rec.Body.Bytes(), &createdRot)
	if createdRot.Printer.Rotation != 90 {
		t.Fatalf("expected rotation 90, got %d", createdRot.Printer.Rotation)
	}
	rotID := createdRot.Printer.ID

	// 3. List printers returns rotation.
	rec = doReq(t, h, http.MethodGet, "/api/printers", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("list printers: %d", rec.Code)
	}
	var listResp struct{ Printers []PrinterRecord }
	_ = json.Unmarshal(rec.Body.Bytes(), &listResp)
	found := false
	for _, p := range listResp.Printers {
		if p.ID == rotID {
			found = true
			if p.Rotation != 90 {
				t.Fatalf("list returned rotation %d, want 90", p.Rotation)
			}
		}
	}
	if !found {
		t.Fatalf("rotated printer not in list")
	}

	// 4. PATCH updates rotation to 270, and omitting rotation preserves 270.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/printers/%d", rotID), map[string]any{
		"name": "Rotated QL", "driver": "browser_pdf", "rotation": 270,
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch rotation to 270: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/printers/%d", rotID), map[string]any{
		"name": "Rotated QL Renamed", "driver": "browser_pdf",
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch omitting rotation: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, "/api/printers", nil, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &listResp)
	for _, p := range listResp.Printers {
		if p.ID == rotID && p.Rotation != 270 {
			t.Fatalf("expected rotation 270 preserved when omitted, got %d", p.Rotation)
		}
	}

	// 5. Invalid rotation rejected with 422 on POST, PATCH, and preview.
	for _, bad := range []int{45, -90} {
		rec = doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
			"name": "Bad", "driver": "browser_pdf", "rotation": bad,
		}, tok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("POST invalid rotation %d: got %d, want 422", bad, rec.Code)
		}
		rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/printers/%d", rotID), map[string]any{
			"name": "Bad", "driver": "browser_pdf", "rotation": bad,
		}, tok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("PATCH invalid rotation %d: got %d, want 422", bad, rec.Code)
		}
		rec = doReq(t, h, http.MethodPost, "/api/label-templates/preview", map[string]any{
			"entity_type": "item", "width_mm": 62, "height_mm": 100, "dpi": 300, "rotation": bad,
		}, tok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("preview invalid rotation %d: got %d, want 422", bad, rec.Code)
		}
	}

	// 6. Preview with rotation 90 returns PNG with physical 732x1181 dimensions.
	rec = doReq(t, h, http.MethodPost, "/api/label-templates/preview", map[string]any{
		"entity_type": "item", "width_mm": 62, "height_mm": 100, "dpi": 300, "rotation": 90,
	}, tok)
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("rotated preview: %d %q %s", rec.Code, rec.Header().Get("Content-Type"), rec.Body.String())
	}
	img, err := png.Decode(bytes.NewReader(rec.Body.Bytes()))
	if err != nil {
		t.Fatalf("decode preview PNG: %v", err)
	}
	if img.Bounds().Dx() != 732 || img.Bounds().Dy() != 1181 {
		t.Fatalf("preview PNG dimensions = %dx%d, want 732x1181", img.Bounds().Dx(), img.Bounds().Dy())
	}

	// 7. Test print PDF and item label PDF preserve physical MediaBox (62x100mm).
	wantMediaBox := fmt.Sprintf("/MediaBox [0 0 %.4f %.4f]", 62.0*72.0/25.4, 100.0*72.0/25.4)
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/printers/%d/test?format=pdf", rotID), nil, tok)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), wantMediaBox) {
		t.Fatalf("test print PDF missing expected MediaBox %q: code=%d", wantMediaBox, rec.Code)
	}

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry"}, tok)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Shelf"}, tok)
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"new_product": map[string]any{
			"name": "Rice", "category_id": catResp.Category.ID,
			"default_location_id": locResp.Location.ID, "label_print_mode": "per_item",
		},
		"variant_name": "2 lb", "quantity": 1,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("purchase failed: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/labels/item/1/pdf?printer_id=%d", rotID), nil, tok)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), wantMediaBox) {
		t.Fatalf("item PDF missing expected MediaBox %q: code=%d", wantMediaBox, rec.Code)
	}
}

func TestLabelPrintingDefaultsAndSinglePrinterRouting(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>spa</body></html>")},
	})
	h := srv.Handler()

	// Setup admin + member users.
	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{"email": "admin@home.local", "password": "password123"}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "admin@home.local", "password": "password123", "mode": "bearer"}, "")
	var adminLogin struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &adminLogin)
	adminTok := adminLogin.Token

	rec = doReq(t, h, http.MethodPost, "/api/users", map[string]any{"email": "member@home.local", "password": "password123", "role": "member"}, adminTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create member: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "member@home.local", "password": "password123", "mode": "bearer"}, "")
	var memberLogin struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &memberLogin)
	memberTok := memberLogin.Token

	// 1. Default household label print mode is per_item; unauthenticated auth-status omits printer list & household default.
	rec = doReq(t, h, http.MethodGet, "/api/auth/status", nil, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("unauth status: %d", rec.Code)
	}
	var rawUnauth map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &rawUnauth)
	if rawUnauth["default_label_print_mode"] != "per_item" {
		t.Fatalf("expected default_label_print_mode=per_item, got %v", rawUnauth["default_label_print_mode"])
	}
	if _, has := rawUnauth["available_printers"]; has {
		t.Fatalf("unauthenticated /api/auth/status leaked available_printers")
	}
	if _, has := rawUnauth["default_printer_id"]; has {
		t.Fatalf("unauthenticated /api/auth/status leaked default_printer_id")
	}

	// 2. Reject invalid default_label_print_mode and forbid member PATCH /api/settings.
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_label_print_mode": "batch"}, adminTok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("invalid default_label_print_mode = %d, want 422", rec.Code)
	}
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_label_print_mode": "none"}, memberTok)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("member PATCH /api/settings = %d, want 403", rec.Code)
	}

	// 3. Create 1 IPP printer, 2 browser_pdf printers, and 1 disabled browser_pdf printer.
	var lanHits atomic.Int32
	lanServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		lanHits.Add(1)
		// Respond with a minimal valid IPP successful-ok response.
		resp := []byte{
			0x02, 0x00, // IPP version 2.0
			0x00, 0x00, // status successful-ok
			0x00, 0x00, 0x00, 0x01, // request-id
			0x03, // end-of-attributes-tag
		}
		w.Header().Set("Content-Type", "application/ipp")
		_, _ = w.Write(resp)
	}))
	defer lanServer.Close()

	createPrinter := func(body map[string]any) int64 {
		t.Helper()
		r := doReq(t, h, http.MethodPost, "/api/printers", body, adminTok)
		if r.Code != http.StatusCreated {
			t.Fatalf("create printer %v: %d %s", body["name"], r.Code, r.Body.String())
		}
		var resp struct{ Printer PrinterRecord }
		_ = json.Unmarshal(r.Body.Bytes(), &resp)
		return resp.Printer.ID
	}
	ippID := createPrinter(map[string]any{"name": "LAN IPP", "driver": "ipp_pdf", "endpoint": lanServer.URL, "enabled": true})
	pdf1ID := createPrinter(map[string]any{"name": "PDF One", "driver": "browser_pdf", "enabled": true})
	pdf2ID := createPrinter(map[string]any{"name": "PDF Two", "driver": "browser_pdf", "enabled": true})
	disabledID := createPrinter(map[string]any{"name": "Disabled PDF", "driver": "browser_pdf", "enabled": false})

	// 4. Authenticated member sees sanitized available_printers (no endpoint, no disabled printer).
	rec = doReq(t, h, http.MethodGet, "/api/auth/status", nil, memberTok)
	var rawMember map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &rawMember)
	avail, ok := rawMember["available_printers"].([]any)
	if !ok || len(avail) != 3 {
		t.Fatalf("expected 3 available_printers, got %#v", rawMember["available_printers"])
	}
	for _, entry := range avail {
		m := entry.(map[string]any)
		if _, leaked := m["endpoint"]; leaked {
			t.Fatalf("available_printers leaked endpoint: %#v", m)
		}
		if int64(m["id"].(float64)) == disabledID {
			t.Fatalf("available_printers included disabled printer")
		}
	}

	// 5. Validation on PATCH /api/settings and PATCH /api/auth/account default_printer_id.
	for _, bad := range []any{0, -1, 99999, disabledID, "abc", 1.5} {
		rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_printer_id": bad}, adminTok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("PATCH /api/settings default_printer_id=%v got %d, want 422", bad, rec.Code)
		}
		rec = doReq(t, h, http.MethodPatch, "/api/auth/account", map[string]any{"default_printer_id": bad}, memberTok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("PATCH /api/auth/account default_printer_id=%v got %d, want 422", bad, rec.Code)
		}
	}

	// 6. Household default = PDF One, member default = PDF Two.
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_printer_id": pdf1ID}, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("set household default: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPatch, "/api/auth/account", map[string]any{"default_printer_id": pdf2ID}, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("set member default: %d %s", rec.Code, rec.Body.String())
	}
	// Omitting default_printer_id preserves member default.
	rec = doReq(t, h, http.MethodPatch, "/api/auth/account", map[string]any{"theme": "dark"}, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("update theme: %d %s", rec.Code, rec.Body.String())
	}
	var acctResp struct {
		User struct {
			DefaultPrinterID *int64 `json:"default_printer_id"`
		} `json:"user"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &acctResp)
	if acctResp.User.DefaultPrinterID == nil || *acctResp.User.DefaultPrinterID != pdf2ID {
		t.Fatalf("expected member default_printer_id=%d preserved, got %v", pdf2ID, acctResp.User.DefaultPrinterID)
	}

	// Seed category, location, product, and item.
	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Pantry"}, adminTok)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Shelf"}, adminTok)
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)

	// Member print routes ONLY to PDF Two (no LAN hits).
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"new_product": map[string]any{"name": "Pasta", "category_id": catResp.Category.ID, "default_location_id": locResp.Location.ID},
		"quantity":    1,
	}, memberTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("member purchase: %d %s", rec.Code, rec.Body.String())
	}
	var pResp struct {
		Product Product  `json:"product"`
		Items   []Item   `json:"items"`
		PDFURLs []string `json:"pdf_urls"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &pResp)
	if lanHits.Load() != 0 {
		t.Fatalf("expected 0 LAN hits when member defaults to PDF Two, got %d", lanHits.Load())
	}
	if len(pResp.PDFURLs) != 1 || !strings.Contains(pResp.PDFURLs[0], fmt.Sprintf("printer_id=%d", pdf2ID)) {
		t.Fatalf("expected single pdf_url for PDF Two (%d), got %v", pdf2ID, pResp.PDFURLs)
	}

	// Admin (no personal default) routes ONLY to household default PDF One.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/print-label", pResp.Items[0].ID), nil, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("admin print item: %d %s", rec.Code, rec.Body.String())
	}
	var printResp struct {
		PDFURLs []string `json:"pdf_urls"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &printResp)
	if lanHits.Load() != 0 || len(printResp.PDFURLs) != 1 || !strings.Contains(printResp.PDFURLs[0], fmt.Sprintf("printer_id=%d", pdf1ID)) {
		t.Fatalf("expected single pdf_url for PDF One (%d), got %v (lanHits=%d)", pdf1ID, printResp.PDFURLs, lanHits.Load())
	}

	// Personal API Token for member also respects member's default_printer_id (PDF Two).
	rec = doReq(t, h, http.MethodPost, "/api/auth/tokens", map[string]any{"name": "cli"}, memberTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create PAT: %d %s", rec.Code, rec.Body.String())
	}
	var patResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &patResp)
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/print-label", pResp.Items[0].ID), nil, patResp.Token)
	if rec.Code != http.StatusOK {
		t.Fatalf("PAT print item: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &printResp)
	if len(printResp.PDFURLs) != 1 || !strings.Contains(printResp.PDFURLs[0], fmt.Sprintf("printer_id=%d", pdf2ID)) {
		t.Fatalf("expected PAT print to target member default PDF Two (%d), got %v", pdf2ID, printResp.PDFURLs)
	}

	// Switching household default to LAN IPP sends ONLY to LAN and returns empty pdf_urls.
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_printer_id": ippID}, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("set household default to IPP: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/print-label", pResp.Items[0].ID), nil, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("admin print item to IPP: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &printResp)
	if len(printResp.PDFURLs) != 0 {
		t.Fatalf("expected no pdf_urls when resolved printer is LAN, got %v", printResp.PDFURLs)
	}
	if lanHits.Load() == 0 {
		t.Fatalf("expected LAN printer to be called")
	}

	// Settings Test Print targets the explicit printer even when another printer is default.
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/printers/%d/test?format=pdf", pdf2ID), nil, adminTok)
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "application/pdf" {
		t.Fatalf("explicit test print PDF on non-default printer: %d %q", rec.Code, rec.Header().Get("Content-Type"))
	}

	// Deleting household default clears settings["default_printer_id"].
	rec = doReq(t, h, http.MethodDelete, fmt.Sprintf("/api/printers/%d", ippID), nil, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("delete IPP printer: %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodGet, "/api/settings", nil, adminTok)
	var settingsResp map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &settingsResp)
	if settingsResp["default_printer_id"] != nil {
		t.Fatalf("expected household default_printer_id cleared on delete, got %v", settingsResp["default_printer_id"])
	}

	// Clearing household default via PATCH null succeeds; clearing member default falls back to first enabled (pdf1ID).
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_printer_id": nil}, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("clear household default: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPatch, "/api/auth/account", map[string]any{"default_printer_id": nil}, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("clear member default: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, fmt.Sprintf("/api/items/%d/print-label", pResp.Items[0].ID), nil, memberTok)
	_ = json.Unmarshal(rec.Body.Bytes(), &printResp)
	if len(printResp.PDFURLs) != 1 || !strings.Contains(printResp.PDFURLs[0], fmt.Sprintf("printer_id=%d", pdf1ID)) {
		t.Fatalf("expected fallback to first enabled printer (%d), got %v", pdf1ID, printResp.PDFURLs)
	}

	// 7. Household default_label_print_mode applies to all 4 new-product endpoints when omitted,
	// while explicit overrides win and existing products keep their stored mode.
	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_label_print_mode": "single"}, adminTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("set default_label_print_mode=single: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Defaulted Product", "category_id": catResp.Category.ID, "default_location_id": locResp.Location.ID,
	}, adminTok)
	var prod1 struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &prod1)
	if prod1.Product.LabelPrintMode != "single" {
		t.Fatalf("POST /api/products expected single, got %q", prod1.Product.LabelPrintMode)
	}

	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"new_product": map[string]any{"name": "Defaulted Purchase", "category_id": catResp.Category.ID, "default_location_id": locResp.Location.ID},
		"quantity":    1,
	}, adminTok)
	var prod2 struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &prod2)
	if prod2.Product.LabelPrintMode != "single" {
		t.Fatalf("POST /api/workflows/purchase expected single, got %q", prod2.Product.LabelPrintMode)
	}

	rec = doReq(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{
		"new_product": map[string]any{"name": "Defaulted Cart", "category_id": catResp.Category.ID, "default_location_id": locResp.Location.ID},
		"quantity":    1,
	}, adminTok)
	if rec.Code != http.StatusCreated && rec.Code != http.StatusOK {
		t.Fatalf("POST /api/shopping/cart: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, "/api/products?status=all&q=Defaulted%20Cart", nil, adminTok)
	var searchCart struct{ Products []Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &searchCart)
	foundCart := false
	for _, p := range searchCart.Products {
		if p.Name == "Defaulted Cart" {
			foundCart = true
			if p.LabelPrintMode != "single" {
				t.Fatalf("POST /api/shopping/cart expected single, got %q", p.LabelPrintMode)
			}
		}
	}
	if !foundCart {
		t.Fatalf("Defaulted Cart not found in %+v", searchCart.Products)
	}

	rec = doReq(t, h, http.MethodPost, "/api/shopping-list", map[string]any{
		"name": "Defaulted List", "category_id": catResp.Category.ID, "default_location_id": locResp.Location.ID,
	}, adminTok)
	if rec.Code != http.StatusCreated && rec.Code != http.StatusOK {
		t.Fatalf("POST /api/shopping-list: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, "/api/products?status=all&q=Defaulted%20List", nil, adminTok)
	var searchList struct{ Products []Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &searchList)
	foundList := false
	for _, p := range searchList.Products {
		if p.Name == "Defaulted List" {
			foundList = true
			if p.LabelPrintMode != "single" {
				t.Fatalf("POST /api/shopping-list expected single, got %q", p.LabelPrintMode)
			}
		}
	}
	if !foundList {
		t.Fatalf("Defaulted List not found in %+v", searchList.Products)
	}

	// Explicit override beats household default.
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Explicit None", "category_id": catResp.Category.ID, "default_location_id": locResp.Location.ID, "label_print_mode": "none",
	}, adminTok)
	var prod4 struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &prod4)
	if prod4.Product.LabelPrintMode != "none" {
		t.Fatalf("explicit label_print_mode override expected none, got %q", prod4.Product.LabelPrintMode)
	}

	// Existing product created earlier with per_item keeps per_item.
	if pResp.Product.LabelPrintMode != "per_item" {
		t.Fatalf("existing product expected per_item, got %q", pResp.Product.LabelPrintMode)
	}
}

func TestHomeAssistantModeAccountDefaultPrinter(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>spa</body></html>")},
	})
	srv.AuthMode = AuthModeHomeAssistant
	srv.TrustIngressHeader = true
	h := srv.Handler()

	now := db.NowUTC()
	res, err := conn.Exec(`
		INSERT INTO printers (name, driver, endpoint, enabled, created_at, updated_at)
		VALUES ('HA PDF', 'browser_pdf', '', 1, ?, ?)
	`, now, now)
	if err != nil {
		t.Fatalf("insert printer: %v", err)
	}
	printerID, _ := res.LastInsertId()

	req := httptest.NewRequest(http.MethodPatch, "/api/auth/account", strings.NewReader(fmt.Sprintf(`{"default_printer_id":%d}`, printerID)))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Remote-User-Id", "ha-user-42")
	req.Header.Set("X-Remote-User-Name", "ha42")
	req.Header.Set("X-Remote-User-Display-Name", "HA User")
	req.Header.Set("X-Remote-User-Groups", "system-admin")
	req.RemoteAddr = "172.30.32.2:1234"
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("HA PATCH /api/auth/account default_printer_id = %d: %s", rec.Code, rec.Body.String())
	}
	var resp struct {
		User struct {
			DefaultPrinterID *int64 `json:"default_printer_id"`
		} `json:"user"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	if resp.User.DefaultPrinterID == nil || *resp.User.DefaultPrinterID != printerID {
		t.Fatalf("expected HA user default_printer_id=%d, got %v", printerID, resp.User.DefaultPrinterID)
	}
}
