package api

import (
	"encoding/json"
	"net/http"
	"strconv"
	"testing"
	"testing/fstest"

	"itemized/internal/db"
)

func printerPolicyServer(t *testing.T) (*Server, http.Handler, string) {
	t.Helper()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	srv := NewServer(conn, fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>spa</body></html>")},
	})
	srv.DisableNetworkPrinters = true
	h := srv.Handler()

	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{"email": "admin@home.local", "password": "password123"}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "admin@home.local", "password": "password123", "mode": "bearer"}, "")
	var login struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &login)
	return srv, h, login.Token
}

func TestDisableNetworkPrintersRejectsNetworkDrivers(t *testing.T) {
	_, h, tok := printerPolicyServer(t)

	rec := doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Legacy IPP", "driver": "ipp_zpl", "endpoint": "http://192.168.1.50:631/ipp/print",
	}, tok)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("create ipp_zpl = %d, want 403: %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Browser", "driver": "browser_pdf", "enabled": true,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create browser_pdf = %d, want 201: %s", rec.Code, rec.Body.String())
	}
	var created struct {
		Printer PrinterRecord `json:"printer"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &created)

	rec = doReq(t, h, http.MethodPatch, "/api/printers/"+strconv.FormatInt(created.Printer.ID, 10), map[string]any{
		"name": "Browser", "driver": "raw_tcp_zpl", "endpoint": "tcp://192.168.1.60:9100",
	}, tok)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("update to raw_tcp_zpl = %d, want 403: %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodGet, "/api/printers", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("list printers = %d", rec.Code)
	}
	var list struct {
		NetworkPrintersEnabled bool `json:"network_printers_enabled"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &list)
	if list.NetworkPrintersEnabled {
		t.Fatalf("network_printers_enabled = true, want false")
	}
}

func TestLegacyNetworkPrinterRowsAreBlocked(t *testing.T) {
	srv, h, tok := printerPolicyServer(t)

	now := db.NowUTC()
	res, err := srv.DB.Exec(`
		INSERT INTO printers (name, driver, endpoint, enabled, label_width_mm, label_height_mm, dpi, media_type, auto_detect_media, created_at, updated_at)
		VALUES ('Legacy Zebra', 'raw_tcp_zpl', 'tcp://192.168.1.70:9100', 1, 50, 25, 203, 'die_cut', 0, ?, ?)
	`, now, now)
	if err != nil {
		t.Fatalf("insert legacy printer: %v", err)
	}
	id, _ := res.LastInsertId()

	rec := doReq(t, h, http.MethodGet, "/api/auth/status", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("auth status = %d", rec.Code)
	}
	var status map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &status)
	if status["printers_enabled"] != false {
		t.Fatalf("printers_enabled = %v, want false when only network printers exist", status["printers_enabled"])
	}
	if status["network_printers_enabled"] != false {
		t.Fatalf("network_printers_enabled = %v, want false", status["network_printers_enabled"])
	}

	for _, path := range []string{"/api/printers/" + strconv.FormatInt(id, 10) + "/test", "/api/printers/" + strconv.FormatInt(id, 10) + "/detect-media"} {
		rec = doReq(t, h, http.MethodPost, path, nil, tok)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("%s = %d, want 403", path, rec.Code)
		}
	}

	// Legacy rows may still be deleted for cleanup.
	rec = doReq(t, h, http.MethodDelete, "/api/printers/"+strconv.FormatInt(id, 10), nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("delete legacy printer = %d, want 200: %s", rec.Code, rec.Body.String())
	}
}

func TestDisableNetworkPrintersBlocksDefaultsAndAvailablePrinters(t *testing.T) {
	srv, h, tok := printerPolicyServer(t)

	now := db.NowUTC()
	res, err := srv.DB.Exec(`
		INSERT INTO printers (name, driver, endpoint, enabled, label_width_mm, label_height_mm, dpi, media_type, auto_detect_media, created_at, updated_at)
		VALUES ('Legacy Zebra', 'raw_tcp_zpl', 'tcp://192.168.1.70:9100', 1, 50, 25, 203, 'die_cut', 0, ?, ?)
	`, now, now)
	if err != nil {
		t.Fatalf("insert legacy printer: %v", err)
	}
	legacyID, _ := res.LastInsertId()

	rec := doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name": "Browser PDF", "driver": "browser_pdf", "enabled": true,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create browser_pdf = %d: %s", rec.Code, rec.Body.String())
	}
	var created struct{ Printer PrinterRecord }
	_ = json.Unmarshal(rec.Body.Bytes(), &created)
	browserID := created.Printer.ID

	// Legacy network default is hidden from status and rejected on PATCH settings & account.
	_ = srv.setSetting(t.Context(), "default_printer_id", strconv.FormatInt(legacyID, 10))
	rec = doReq(t, h, http.MethodGet, "/api/auth/status", nil, tok)
	var status struct {
		DefaultPrinterID  *int64             `json:"default_printer_id"`
		AvailablePrinters []availablePrinter `json:"available_printers"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &status)
	if status.DefaultPrinterID != nil {
		t.Fatalf("expected nil default_printer_id when legacy printer is disallowed, got %v", *status.DefaultPrinterID)
	}
	if len(status.AvailablePrinters) != 1 || status.AvailablePrinters[0].ID != browserID {
		t.Fatalf("expected only browser_pdf in available_printers, got %+v", status.AvailablePrinters)
	}

	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_printer_id": legacyID}, tok)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("PATCH /api/settings legacy network printer = %d, want 403", rec.Code)
	}
	rec = doReq(t, h, http.MethodPatch, "/api/auth/account", map[string]any{"default_printer_id": legacyID}, tok)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("PATCH /api/auth/account legacy network printer = %d, want 403", rec.Code)
	}

	// Resolution skips disallowed legacy printer and falls back to browser_pdf.
	if resolved := srv.resolveTargetPrinter(t.Context()); resolved == nil || resolved.ID != browserID {
		t.Fatalf("expected fallback to browser_pdf (%d), got %+v", browserID, resolved)
	}
}
