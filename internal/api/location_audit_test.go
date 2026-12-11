package api

import (
	"encoding/json"
	"net/http"
	"strconv"
	"testing"
	"testing/fstest"

	"itemized/internal/db"
)

func newLocationAuditTestEnv(t *testing.T) (*Server, http.Handler, string) {
	t.Helper()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { conn.Close() })

	srv := NewServer(conn, fstest.MapFS{"index.html": {Data: []byte("<!doctype html><html><body>spa</body></html>")}})
	h := srv.Handler()

	rec := doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email": "admin@home.local", "password": "password123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup status=%d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	var login struct {
		Token string `json:"token"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &login); err != nil {
		t.Fatalf("decode login: %v", err)
	}
	return srv, h, login.Token
}

func listLocations(t *testing.T, h http.Handler, tok string) map[string]Location {
	t.Helper()
	rec := doReq(t, h, http.MethodGet, "/api/locations", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/locations status=%d: %s", rec.Code, rec.Body.String())
	}
	var body struct {
		Locations []Location `json:"locations"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode locations: %v", err)
	}
	out := make(map[string]Location, len(body.Locations))
	for _, l := range body.Locations {
		out[l.Name] = l
	}
	return out
}

func TestLocationAuditFreshnessAndItemCount(t *testing.T) {
	_, h, tok := newLocationAuditTestEnv(t)

	rec := doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Pantry"}, tok)
	var locResp struct {
		Location Location `json:"location"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &locResp); err != nil {
		t.Fatalf("decode location: %v", err)
	}
	pantryID := locResp.Location.ID

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Kitchen"}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create Kitchen status=%d: %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Dry Goods"}, tok)
	var catResp struct {
		Category Category `json:"category"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create category status=%d: %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Rice", "category_id": catResp.Category.ID, "default_location_id": pantryID,
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product status=%d: %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodPost, "/api/items", map[string]any{
		"product_id": 1, "quantity": 2, "label_print_mode": "none",
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create items status=%d: %s", rec.Code, rec.Body.String())
	}

	locs := listLocations(t, h, tok)
	if got := locs["Pantry"]; got.ItemCount != 2 || got.LastAuditedAt != nil {
		t.Fatalf("Pantry before audit = %+v", got)
	}
	if got := locs["Kitchen"]; got.ItemCount != 0 || got.LastAuditedAt != nil {
		t.Fatalf("Kitchen before audit = %+v", got)
	}

	// A zero-change clean audit must still stamp last_audited_at.
	rec = doReq(t, h, http.MethodPost, "/api/workflows/inventory/apply", map[string]any{
		"location_id": pantryID,
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("clean audit status=%d: %s", rec.Code, rec.Body.String())
	}

	locs = listLocations(t, h, tok)
	if locs["Pantry"].LastAuditedAt == nil {
		t.Fatalf("Pantry last_audited_at not stamped after clean audit: %+v", locs["Pantry"])
	}
	if locs["Kitchen"].LastAuditedAt != nil {
		t.Fatalf("Kitchen last_audited_at should remain null: %+v", locs["Kitchen"])
	}

	rec = doReq(t, h, http.MethodGet, "/api/locations/"+strconv.FormatInt(pantryID, 10), nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET location status=%d: %s", rec.Code, rec.Body.String())
	}
	var detail struct {
		Location Location `json:"location"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &detail); err != nil {
		t.Fatalf("decode location detail: %v", err)
	}
	if detail.Location.ItemCount != 2 || detail.Location.LastAuditedAt == nil {
		t.Fatalf("location detail after audit = %+v", detail.Location)
	}
}

func TestAuditIntervalDaysSetting(t *testing.T) {
	_, h, tok := newLocationAuditTestEnv(t)

	getJSON := func(path string) map[string]any {
		t.Helper()
		rec := doReq(t, h, http.MethodGet, path, nil, tok)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s status=%d: %s", path, rec.Code, rec.Body.String())
		}
		var body map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatalf("decode %s: %v", path, err)
		}
		return body
	}

	if got := getJSON("/api/settings")["audit_interval_days"]; got != float64(defaultAuditIntervalDays) {
		t.Fatalf("default settings audit_interval_days = %v", got)
	}
	if got := getJSON("/api/auth/status")["audit_interval_days"]; got != float64(defaultAuditIntervalDays) {
		t.Fatalf("default auth status audit_interval_days = %v", got)
	}

	rec := doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"audit_interval_days": 30}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch audit_interval_days=30 status=%d: %s", rec.Code, rec.Body.String())
	}
	if got := getJSON("/api/settings")["audit_interval_days"]; got != float64(30) {
		t.Fatalf("settings audit_interval_days after patch = %v", got)
	}
	if got := getJSON("/api/auth/status")["audit_interval_days"]; got != float64(30) {
		t.Fatalf("auth status audit_interval_days after patch = %v", got)
	}

	rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"audit_interval_days": 0}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch audit_interval_days=0 status=%d: %s", rec.Code, rec.Body.String())
	}
	if got := getJSON("/api/auth/status")["audit_interval_days"]; got != float64(0) {
		t.Fatalf("auth status audit_interval_days after disable = %v", got)
	}

	for _, bad := range []any{-1, 3651, 1.5, "30"} {
		rec = doReq(t, h, http.MethodPatch, "/api/settings", map[string]any{"audit_interval_days": bad}, tok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("patch audit_interval_days=%v expected 422, got %d: %s", bad, rec.Code, rec.Body.String())
		}
	}
}
