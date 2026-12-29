package api

import (
	"encoding/json"
	"net/http"
	"testing"
	"testing/fstest"

	"itemized/internal/db"
	"itemized/internal/printer"
)

func TestSettingsPatch(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, fstest.MapFS{"index.html": {Data: []byte("<html></html>")}})
	h := srv.Handler()

	doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{"email": "admin@home.local", "password": "password123"}, "")
	rec := doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{"email": "admin@home.local", "password": "password123", "mode": "bearer"}, "")
	var login struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &login)
	tok := login.Token

	// Create a valid browser_pdf printer for default_printer_id tests.
	rec = doReq(t, h, http.MethodPost, "/api/printers", map[string]any{
		"name":            "PDF",
		"driver":          printer.DriverBrowserPDF,
		"endpoint":        "",
		"label_width_mm":  57.15,
		"label_height_mm": 31.75,
		"dpi":             300,
		"enabled":         true,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create printer: %d %s", rec.Code, rec.Body.String())
	}
	var printerResp struct {
		Printer struct {
			ID int64 `json:"id"`
		} `json:"printer"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &printerResp)
	printerID := printerResp.Printer.ID

	// Valid positive default_printer_id, then explicit null clears it.
	if rec := doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_printer_id": printerID}, tok); rec.Code != http.StatusOK {
		t.Fatalf("set default_printer_id: %d %s", rec.Code, rec.Body.String())
	}
	if rec := doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"default_printer_id": nil}, tok); rec.Code != http.StatusOK {
		t.Fatalf("clear default_printer_id: %d %s", rec.Code, rec.Body.String())
	}
	var gotSettings map[string]any
	rec = doReq(t, h, http.MethodGet, "/api/settings", nil, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &gotSettings)
	if gotSettings["default_printer_id"] != nil {
		t.Fatalf("expected default_printer_id nil after clearing, got %v", gotSettings["default_printer_id"])
	}

	// Wrong types return HTTP 422.
	for _, tc := range []struct {
		name string
		body map[string]any
	}{
		{"default_printer_id string", map[string]any{"default_printer_id": "1"}},
		{"default_printer_id zero", map[string]any{"default_printer_id": 0}},
		{"default_printer_id float", map[string]any{"default_printer_id": 1.5}},
		{"update_check_enabled string", map[string]any{"update_check_enabled": "true"}},
		{"update_check_enabled number", map[string]any{"update_check_enabled": 1}},
		{"audit_interval_days negative", map[string]any{"audit_interval_days": -1}},
		{"audit_interval_days too high", map[string]any{"audit_interval_days": 3651}},
		{"audit_interval_days string", map[string]any{"audit_interval_days": "30"}},
		{"base_url non-string", map[string]any{"base_url": 123}},
		{"timezone non-string", map[string]any{"timezone": true}},
		{"currency_code non-string", map[string]any{"currency_code": 840}},
		{"default_language non-string", map[string]any{"default_language": []string{"en"}}},
		{"default_label_print_mode non-string", map[string]any{"default_label_print_mode": false}},
	} {
		if rec := doReq(t, h, http.MethodPatch, "/api/settings", tc.body, tok); rec.Code != http.StatusUnprocessableEntity {
			t.Errorf("%s: got %d, want 422 (%s)", tc.name, rec.Code, rec.Body.String())
		}
	}

	// Flexible bool/string for oidc_force & oidc_auto_provision, int/string for due_date_average_count, and ignored unknown keys.
	if rec := doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{
		"audit_interval_days":    30,
		"due_date_average_count": 5,
		"oidc_issuer":            "http://127.0.0.1:1/issuer",
		"oidc_client_id":         "cid",
		"oidc_auto_provision":    "true",
		"oidc_force":             true,
		"unknown_future_key":     "ignored",
	}, tok); rec.Code != http.StatusOK {
		t.Fatalf("mixed valid patch: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, "/api/settings", nil, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &gotSettings)
	if gotSettings["due_date_average_count"] != float64(5) || gotSettings["audit_interval_days"] != float64(30) || gotSettings["oidc_auto_provision"] != true || gotSettings["oidc_force"] != true {
		t.Fatalf("unexpected settings after mixed patch: %+v", gotSettings)
	}

	// String forms for due_date_average_count and oidc_force, plus clearing oidc_issuer auto-resets oidc_force.
	if rec := doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{
		"due_date_average_count": "7",
		"oidc_auto_provision":    false,
		"oidc_issuer":            "",
	}, tok); rec.Code != http.StatusOK {
		t.Fatalf("string/clear patch: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, "/api/settings", nil, tok)
	_ = json.Unmarshal(rec.Body.Bytes(), &gotSettings)
	if gotSettings["due_date_average_count"] != float64(7) || gotSettings["oidc_auto_provision"] != false || gotSettings["oidc_force"] != false {
		t.Fatalf("unexpected settings after string/clear patch: %+v", gotSettings)
	}
}
