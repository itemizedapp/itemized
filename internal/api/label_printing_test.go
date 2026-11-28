package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"image/png"
	"net/http"
	"strings"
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
			name: "ipp_pdf with immediate auto-detect",
			body: map[string]any{
				"name": "CUPS DYMO", "driver": "ipp_pdf", "endpoint": "http://cups.local:631/printers/dymo",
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
	}

	var browserPrinterID int64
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
			if resp.Printer.Driver == "ipp_pdf" && (resp.Printer.LabelWidthMM != 62 || resp.Printer.LabelHeightMM != 29) {
				t.Fatalf("expected auto-detected 62x29mm persisted immediately, got %vx%v", resp.Printer.LabelWidthMM, resp.Printer.LabelHeightMM)
			}
			if resp.Printer.Driver == "browser_pdf" {
				browserPrinterID = resp.Printer.ID
			}
		}
	}

	// Auto-detect failure returns 422 with clear error message.
	fakeIPP.err = errors.New("connection refused")
	rec = doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Offline CUPS", "driver": "ipp_pdf", "endpoint": "http://offline.local:631/ipp/print",
		"auto_detect_media": true,
	}, adminTok)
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
}
