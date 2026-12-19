package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"itemized/internal/db"
)

type listItemsResponse struct {
	Items []integrationItem `json:"items"`
}

func doReqWithCookie(t *testing.T, h http.Handler, method, path string, cookie *http.Cookie) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, nil)
	if cookie != nil {
		req.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func itemIDs(items []integrationItem) []int64 {
	ids := make([]int64, len(items))
	for i, it := range items {
		ids[i] = it.ID
	}
	return ids
}

func equalInt64s(a, b []int64) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func TestListItemsEndpoint(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, nil)
	h := srv.Handler()

	rec := doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email": "admin@home.local", "password": "password123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	cookies := rec.Result().Cookies()
	if len(cookies) == 0 {
		t.Fatalf("expected session cookie from setup")
	}
	sessionCookie := cookies[0]

	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	adminTok := loginResp.Token

	rec = doReq(t, h, http.MethodPost, "/api/users", map[string]any{
		"email": "member@home.local", "password": "password123", "role": "member",
	}, adminTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create member expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "member@home.local", "password": "password123", "mode": "bearer",
	}, "")
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	memberTok := loginResp.Token

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Food"}, adminTok)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)
	if catResp.Category.ID == 0 {
		t.Fatalf("create category failed: %d %s", rec.Code, rec.Body.String())
	}

	makeLoc := func(name string, parentID *int64) int64 {
		t.Helper()
		body := map[string]any{"name": name}
		if parentID != nil {
			body["parent_id"] = *parentID
		}
		r := doReq(t, h, http.MethodPost, "/api/locations", body, adminTok)
		var lr struct{ Location Location }
		_ = json.Unmarshal(r.Body.Bytes(), &lr)
		if lr.Location.ID == 0 {
			t.Fatalf("create location %q failed: %d %s", name, r.Code, r.Body.String())
		}
		return lr.Location.ID
	}
	kitchenID := makeLoc("Kitchen", nil)
	crisperID := makeLoc("Crisper", &kitchenID)
	pantryID := makeLoc("Pantry", nil)

	makeProduct := func(name string, defaultLoc int64) int64 {
		t.Helper()
		r := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
			"name": name, "category_id": catResp.Category.ID,
			"default_location_id": defaultLoc, "label_print_mode": "none",
		}, adminTok)
		var pr struct{ Product Product }
		_ = json.Unmarshal(r.Body.Bytes(), &pr)
		if pr.Product.ID == 0 {
			t.Fatalf("create product %q failed: %d %s", name, r.Code, r.Body.String())
		}
		return pr.Product.ID
	}
	milkID := makeProduct("Milk", kitchenID)
	yogurtID := makeProduct("Yogurt", pantryID)
	jerkyID := makeProduct("Jerky", pantryID)

	now := db.NowUTC()
	insertItem := func(productID int64, locID *int64, due, opened, consumed *string) int64 {
		t.Helper()
		res, err := conn.Exec(`
			INSERT INTO items (product_id, location_id, purchased_on_date, opened_on_date, due_on_date, consumed_on_date, created_at, updated_at)
			VALUES (?, ?, '2026-11-20', ?, ?, ?, ?, ?)
		`, productID, locID, opened, due, consumed, now, now)
		if err != nil {
			t.Fatalf("insert item: %v", err)
		}
		id, _ := res.LastInsertId()
		return id
	}
	sp := func(v string) *string { return &v }

	// Deterministic fixture (insert order defines item IDs 1..6):
	//  1 milk @ Crisper   due 2026-12-03  opened 2026-11-28
	//  2 milk @ Kitchen   due 2026-12-01
	//  3 yogurt @ Pantry  NULL due
	//  4 yogurt @ Pantry  '' due
	//  5 jerky @ Pantry   due 2026-12-07  consumed
	//  6 milk @ Kitchen   due 2026-12-03 (ties with 1, lower id first)
	item1 := insertItem(milkID, &crisperID, sp("2026-12-03"), sp("2026-11-28"), nil)
	item2 := insertItem(milkID, &kitchenID, sp("2026-12-01"), nil, nil)
	item3 := insertItem(yogurtID, &pantryID, nil, nil, nil)
	item4 := insertItem(yogurtID, &pantryID, sp(""), nil, nil)
	item5 := insertItem(jerkyID, &pantryID, sp("2026-12-07"), nil, sp("2026-12-02"))
	item6 := insertItem(milkID, &kitchenID, sp("2026-12-03"), nil, nil)

	// Unauthenticated requests are rejected.
	rec = doReq(t, h, http.MethodGet, "/api/items", nil, "")
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated GET /api/items expected 401, got %d", rec.Code)
	}

	// Cookie session access returns the default in-stock list.
	rec = doReqWithCookie(t, h, http.MethodGet, "/api/items", sessionCookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("cookie GET /api/items expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	// Default response: only in-stock items in FEFO order, with explicit field types.
	rec = doReq(t, h, http.MethodGet, "/api/items", nil, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("member GET /api/items expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var raw struct {
		Items []map[string]any `json:"items"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &raw); err != nil {
		t.Fatalf("decode items: %v", err)
	}
	if got := len(raw.Items); got != 5 {
		t.Fatalf("default items length = %d, want 5: %s", got, rec.Body.String())
	}
	if raw.Items[0]["id"].(float64) != float64(item2) {
		t.Fatalf("first default item = %v, want id %d", raw.Items[0]["id"], item2)
	}
	first := raw.Items[0]
	if _, ok := first["product_id"].(float64); !ok {
		t.Fatalf("product_id must be an integer, got %T", first["product_id"])
	}
	if first["product_name"] != "Milk" {
		t.Fatalf("product_name = %v, want Milk", first["product_name"])
	}
	if _, ok := first["location_id"].(float64); !ok {
		t.Fatalf("location_id must be an integer, got %T", first["location_id"])
	}
	if first["location_name"] != "Kitchen" {
		t.Fatalf("location_name = %v, want Kitchen", first["location_name"])
	}
	if first["status"] != "in_stock" {
		t.Fatalf("status = %v, want in_stock", first["status"])
	}
	if first["due_on_date"] != "2026-12-01" {
		t.Fatalf("due_on_date = %v, want 2026-12-01", first["due_on_date"])
	}
	if first["opened_on_date"] != nil {
		t.Fatalf("opened_on_date should be null, got %v", first["opened_on_date"])
	}
	if first["variant_id"] != nil || first["variant_name"] != nil {
		t.Fatalf("variant_id/variant_name should be null when unset, got %v / %v", first["variant_id"], first["variant_name"])
	}
	if first["notes"] != nil {
		t.Fatalf("notes should be null when unset, got %v", first["notes"])
	}
	cf, ok := first["custom_fields"].(map[string]any)
	if !ok || len(cf) != 0 {
		t.Fatalf("custom_fields should be empty object {}, got %T (%v)", first["custom_fields"], first["custom_fields"])
	}
	createdAt, ok := first["created_at"].(string)
	if !ok {
		t.Fatalf("created_at must be a string, got %T", first["created_at"])
	}
	if _, err := time.Parse(time.RFC3339, createdAt); err != nil {
		t.Fatalf("created_at %q is not RFC3339: %v", createdAt, err)
	}

	// Hierarchy-aware location name and opened date.
	if raw.Items[1]["id"].(float64) != float64(item1) {
		t.Fatalf("second default item = %v, want id %d", raw.Items[1]["id"], item1)
	}
	if raw.Items[1]["location_name"] != "Kitchen > Crisper" {
		t.Fatalf("hierarchy location_name = %v, want Kitchen > Crisper", raw.Items[1]["location_name"])
	}
	if raw.Items[1]["opened_on_date"] != "2026-11-28" {
		t.Fatalf("opened_on_date = %v, want 2026-11-28", raw.Items[1]["opened_on_date"])
	}

	// Undated items sort last and serialize due_on_date as null (NULL and empty stored values).
	lastTwo := raw.Items[3:]
	for _, it := range lastTwo {
		if it["due_on_date"] != nil {
			t.Fatalf("undated item due_on_date = %v, want null", it["due_on_date"])
		}
	}
	if !equalInt64s([]int64{
		int64(raw.Items[3]["id"].(float64)),
		int64(raw.Items[4]["id"].(float64)),
	}, []int64{item3, item4}) {
		t.Fatalf("undated ordering = %v, %v, want %d, %d", raw.Items[3]["id"], raw.Items[4]["id"], item3, item4)
	}

	// Consumed legacy rows expose a disposition (NULL maps to "used"), while
	// in-stock rows keep consumed_reason null.
	if raw.Items[0]["consumed_reason"] != nil {
		t.Fatalf("in-stock consumed_reason = %v, want null", raw.Items[0]["consumed_reason"])
	}
	rec = doReq(t, h, http.MethodGet, "/api/items?status=consumed", nil, memberTok)
	if rec.Code != http.StatusOK {
		t.Fatalf("consumed list expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var consumedResp listItemsResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &consumedResp); err != nil {
		t.Fatalf("decode consumed list: %v", err)
	}
	if len(consumedResp.Items) != 1 || consumedResp.Items[0].ConsumedOnDate == nil {
		t.Fatalf("consumed list = %+v, want 1 consumed row", consumedResp.Items)
	}
	if consumedResp.Items[0].ConsumedReason == nil || *consumedResp.Items[0].ConsumedReason != "used" {
		t.Fatalf("legacy consumed reason = %v, want used", consumedResp.Items[0].ConsumedReason)
	}

	type filterCase struct {
		name       string
		query      string
		wantStatus int
		wantIDs    []int64
		wantEmpty  bool
	}
	cases := []filterCase{
		{name: "default in stock", query: "", wantStatus: 200, wantIDs: []int64{item2, item1, item6, item3, item4}},
		{name: "explicit in stock", query: "status=in_stock", wantStatus: 200, wantIDs: []int64{item2, item1, item6, item3, item4}},
		{name: "consumed", query: "status=consumed", wantStatus: 200, wantIDs: []int64{item5}},
		{name: "all", query: "status=all", wantStatus: 200, wantIDs: []int64{item2, item1, item6, item5, item3, item4}},
		{name: "product filter", query: fmt.Sprintf("product_id=%d", yogurtID), wantStatus: 200, wantIDs: []int64{item3, item4}},
		{name: "location filter", query: fmt.Sprintf("location_id=%d", pantryID), wantStatus: 200, wantIDs: []int64{item3, item4}},
		{name: "product and location compose", query: fmt.Sprintf("product_id=%d&location_id=%d", milkID, kitchenID), wantStatus: 200, wantIDs: []int64{item2, item6}},
		{name: "unknown product", query: "product_id=9999", wantStatus: 200, wantEmpty: true},
		{name: "empty consumed result", query: fmt.Sprintf("status=consumed&product_id=%d", yogurtID), wantStatus: 200, wantEmpty: true},
		{name: "inclusive range", query: "due_after=2026-12-01&due_before=2026-12-07", wantStatus: 200, wantIDs: []int64{item2, item1, item6}},
		{name: "inclusive equal boundaries", query: "due_after=2026-12-03&due_before=2026-12-03", wantStatus: 200, wantIDs: []int64{item1, item6}},
		{name: "due_after excludes undated", query: "due_after=2026-12-01", wantStatus: 200, wantIDs: []int64{item2, item1, item6}},
		{name: "due_before excludes undated", query: "due_before=2026-12-01", wantStatus: 200, wantIDs: []int64{item2}},
		{name: "range with all includes consumed", query: "status=all&due_after=2026-12-07&due_before=2026-12-07", wantStatus: 200, wantIDs: []int64{item5}},
		{name: "range excludes undated empty", query: "due_after=2026-01-01&due_before=2026-12-31", wantStatus: 200, wantIDs: []int64{item2, item1, item6}},
		{name: "consumed inclusive range", query: "status=consumed&consumed_after=2026-12-01&consumed_before=2026-12-03", wantStatus: 200, wantIDs: []int64{item5}},
		{name: "consumed equal boundary with all", query: "status=all&consumed_after=2026-12-02&consumed_before=2026-12-02", wantStatus: 200, wantIDs: []int64{item5}},
		{name: "consumed_after single bound excludes unconsumed", query: "status=all&consumed_after=2026-12-01", wantStatus: 200, wantIDs: []int64{item5}},
		{name: "consumed_before single bound excludes unconsumed", query: "status=all&consumed_before=2026-12-31", wantStatus: 200, wantIDs: []int64{item5}},
		{name: "consumed range empty", query: "status=consumed&consumed_after=2026-12-10&consumed_before=2026-12-20", wantStatus: 200, wantEmpty: true},
		{name: "invalid status", query: "status=bogus", wantStatus: 400},
		{name: "invalid product id zero", query: "product_id=0", wantStatus: 400},
		{name: "invalid product id text", query: "product_id=abc", wantStatus: 400},
		{name: "invalid location id negative", query: "location_id=-1", wantStatus: 400},
		{name: "invalid due_after calendar", query: "due_after=2026-13-01", wantStatus: 400},
		{name: "invalid due_before format", query: "due_before=12/01/2026", wantStatus: 400},
		{name: "reversed date range", query: "due_after=2026-12-10&due_before=2026-12-01", wantStatus: 400},
		{name: "invalid consumed_after calendar", query: "consumed_after=2026-13-01", wantStatus: 400},
		{name: "invalid consumed_before format", query: "consumed_before=12/01/2026", wantStatus: 400},
		{name: "reversed consumed date range", query: "consumed_after=2026-12-10&consumed_before=2026-12-01", wantStatus: 400},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			path := "/api/items"
			if tc.query != "" {
				path += "?" + tc.query
			}
			rec := doReq(t, h, http.MethodGet, path, nil, memberTok)
			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d: %s", rec.Code, tc.wantStatus, rec.Body.String())
			}
			var body map[string]any
			if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
				t.Fatalf("decode response: %v", err)
			}
			if tc.wantStatus == http.StatusBadRequest {
				if _, ok := body["error"]; !ok {
					t.Fatalf("400 response missing error key: %s", rec.Body.String())
				}
				if _, ok := body["items"]; ok {
					t.Fatalf("400 response must not include partial items: %s", rec.Body.String())
				}
				return
			}
			arr, ok := body["items"].([]any)
			if !ok {
				t.Fatalf("items must be an array, got %T (%s)", body["items"], rec.Body.String())
			}
			if tc.wantEmpty {
				if len(arr) != 0 {
					t.Fatalf("expected empty items, got %s", rec.Body.String())
				}
				return
			}
			var decoded listItemsResponse
			if err := json.Unmarshal(rec.Body.Bytes(), &decoded); err != nil {
				t.Fatalf("decode items: %v", err)
			}
			if got := itemIDs(decoded.Items); !equalInt64s(got, tc.wantIDs) {
				t.Fatalf("item ids = %v, want %v", got, tc.wantIDs)
			}
		})
	}

	// Empty results serialize as `{"items":[]}` rather than null.
	rec = doReq(t, h, http.MethodGet, "/api/items?product_id=9999", nil, memberTok)
	if got := rec.Body.String(); got != "{\"items\":[]}\n" {
		t.Fatalf("empty response = %q, want {\"items\":[]}", got)
	}

	// Personal API Token access uses the same contract.
	rec = doReq(t, h, http.MethodPost, "/api/auth/tokens", map[string]any{
		"name": "Home Assistant", "expires_in_days": 90,
	}, adminTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create token expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var tokenResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &tokenResp)
	rec = doReq(t, h, http.MethodGet, "/api/items", nil, tokenResp.Token)
	if rec.Code != http.StatusOK {
		t.Fatalf("PAT GET /api/items expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
}
