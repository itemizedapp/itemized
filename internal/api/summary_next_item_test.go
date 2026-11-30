package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"itemized/internal/db"
	"itemized/internal/domain"
)

func TestSummaryNextItemID(t *testing.T) {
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
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &loginResp)
	tok := loginResp.Token

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Food"}, tok)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Fridge"}, tok)
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)

	makeProduct := func(name string, minVal *int, manualShop bool) int64 {
		t.Helper()
		body := map[string]any{
			"name": name, "category_id": catResp.Category.ID,
			"default_location_id": locResp.Location.ID, "label_print_mode": "none",
		}
		if minVal != nil {
			body["minimum_value"] = *minVal
		}
		r := doReq(t, h, http.MethodPost, "/api/products", body, tok)
		var pr struct{ Product Product }
		_ = json.Unmarshal(r.Body.Bytes(), &pr)
		if pr.Product.ID == 0 {
			t.Fatalf("create product %q failed: %d %s", name, r.Code, r.Body.String())
		}
		if manualShop {
			doReq(t, h, http.MethodPost, fmt.Sprintf("/api/products/%d/toggle-shopping-list", pr.Product.ID), nil, tok)
		}
		return pr.Product.ID
	}

	pOverdue := makeProduct("Overdue Milk", nil, false)
	pSoon := makeProduct("Soon Yogurt", nil, false)
	pTie := makeProduct("Tie Bread", nil, false)
	pUndated := makeProduct("Undated Eggs", nil, true)
	_ = makeProduct("Empty Jerky", nil, true)
	minThree := 3
	pLow := makeProduct("LowStock Beans", &minThree, false)

	now := db.NowUTC()
	insertItem := func(productID int64, due *string) int64 {
		t.Helper()
		res, err := conn.Exec(`
			INSERT INTO items (product_id, location_id, purchased_on_date, due_on_date, created_at, updated_at)
			VALUES (?, ?, '2026-11-20', ?, ?, ?)
		`, productID, locResp.Location.ID, due, now, now)
		if err != nil {
			t.Fatalf("insert item: %v", err)
		}
		id, _ := res.LastInsertId()
		return id
	}
	date := func(offset int) *string {
		v := time.Now().UTC().AddDate(0, 0, offset).Format(domain.DateLayout)
		return &v
	}

	iOverdue := insertItem(pOverdue, date(-1))
	iSoonFar := insertItem(pSoon, date(10))
	iSoonNear := insertItem(pSoon, date(2))
	iTieFirst := insertItem(pTie, date(5))
	iTieSecond := insertItem(pTie, date(5))
	iUndatedFirst := insertItem(pUndated, nil)
	iUndatedSecond := insertItem(pUndated, nil)
	iLow := insertItem(pLow, date(30))

	rec = doReq(t, h, http.MethodGet, "/api/summary", nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/summary expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	var sumResp struct {
		Counts               SummaryCounts    `json:"counts"`
		DueSoonProducts      []SummaryProduct `json:"due_soon_products"`
		OverdueProducts      []SummaryProduct `json:"overdue_products"`
		ShoppingListProducts []SummaryProduct `json:"shopping_list_products"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &sumResp); err != nil {
		t.Fatalf("decode summary: %v", err)
	}

	// Counts, membership, and ordering stay as before this change.
	if sumResp.Counts.AllProducts != 6 || sumResp.Counts.InStockProducts != 5 || sumResp.Counts.InStockItems != 8 {
		t.Fatalf("unexpected counts: %+v", sumResp.Counts)
	}
	if sumResp.Counts.Overdue != 1 || sumResp.Counts.DueSoon != 2 || sumResp.Counts.ShoppingList != 3 {
		t.Fatalf("unexpected flags: %+v", sumResp.Counts)
	}
	if len(sumResp.OverdueProducts) != 1 || sumResp.OverdueProducts[0].Name != "Overdue Milk" {
		t.Fatalf("unexpected overdue membership: %+v", sumResp.OverdueProducts)
	}
	if len(sumResp.DueSoonProducts) != 2 ||
		sumResp.DueSoonProducts[0].Name != "Soon Yogurt" ||
		sumResp.DueSoonProducts[1].Name != "Tie Bread" {
		t.Fatalf("unexpected due_soon membership/order: %+v", sumResp.DueSoonProducts)
	}
	if len(sumResp.ShoppingListProducts) != 3 ||
		sumResp.ShoppingListProducts[0].Name != "Empty Jerky" ||
		sumResp.ShoppingListProducts[1].Name != "LowStock Beans" ||
		sumResp.ShoppingListProducts[2].Name != "Undated Eggs" {
		t.Fatalf("unexpected shopping_list membership/order: %+v", sumResp.ShoppingListProducts)
	}

	nextID := func(p SummaryProduct) any {
		if p.NextItemID == nil {
			return nil
		}
		return *p.NextItemID
	}

	// Overdue product carries the sooner-due item; due-soon picks the soonest
	// date over insertion order; equal and unset dates tie-break by lowest ID.
	if got := nextID(sumResp.OverdueProducts[0]); got != iOverdue {
		t.Fatalf("overdue next_item_id = %v, want %d", got, iOverdue)
	}
	if got := nextID(sumResp.DueSoonProducts[0]); got != iSoonNear {
		t.Fatalf("only-soon next_item_id = %v, want %d (not %d)", got, iSoonNear, iSoonFar)
	}
	if got := nextID(sumResp.DueSoonProducts[1]); got != iTieFirst {
		t.Fatalf("equal-date next_item_id = %v, want %d (not %d)", got, iTieFirst, iTieSecond)
	}
	if got := nextID(sumResp.ShoppingListProducts[2]); got != iUndatedFirst {
		t.Fatalf("unset-date next_item_id = %v, want %d (not %d)", got, iUndatedFirst, iUndatedSecond)
	}

	// Out-of-stock shopping-list entry has null; in-stock shopping-list entry
	// still exposes its next item.
	if got := nextID(sumResp.ShoppingListProducts[0]); got != nil {
		t.Fatalf("out-of-stock next_item_id = %v, want null", got)
	}
	if got := nextID(sumResp.ShoppingListProducts[1]); got != iLow {
		t.Fatalf("low-stock next_item_id = %v, want %d", got, iLow)
	}

	// Raw JSON shape: exactly the additive key, no changed legacy keys or types.
	var raw struct {
		Counts               map[string]any   `json:"counts"`
		DueSoonProducts      []map[string]any `json:"due_soon_products"`
		OverdueProducts      []map[string]any `json:"overdue_products"`
		ShoppingListProducts []map[string]any `json:"shopping_list_products"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &raw); err != nil {
		t.Fatalf("decode raw summary: %v", err)
	}
	wantCountKeys := []string{"in_stock_products", "in_stock_items", "all_products", "due_soon", "overdue", "shopping_list", "low_stock"}
	for _, k := range wantCountKeys {
		if _, ok := raw.Counts[k]; !ok {
			t.Fatalf("counts missing legacy key %q", k)
		}
	}
	wantProductKeys := []string{
		"id", "name", "in_stock_count", "next_due_on_date",
		"low_stock_amount", "manually_added_to_shopping_list", "next_item_id",
	}
	for _, entry := range [][]map[string]any{raw.DueSoonProducts, raw.OverdueProducts, raw.ShoppingListProducts} {
		for _, p := range entry {
			for _, k := range wantProductKeys {
				if _, ok := p[k]; !ok {
					t.Fatalf("summary product missing key %q: %v", k, p)
				}
			}
			if v, ok := p["next_location_name"]; ok {
				if _, isString := v.(string); !isString {
					t.Fatalf("next_location_name must be a string, got %T", v)
				}
			}
			if _, ok := p["id"].(float64); !ok {
				t.Fatalf("summary id must be a number, got %T", p["id"])
			}
			if _, ok := p["in_stock_count"].(float64); !ok {
				t.Fatalf("in_stock_count must be a number, got %T", p["in_stock_count"])
			}
			if _, ok := p["manually_added_to_shopping_list"].(bool); !ok {
				t.Fatalf("manually_added_to_shopping_list must be a bool, got %T", p["manually_added_to_shopping_list"])
			}
			if _, ok := p["next_item_id"]; !ok {
				t.Fatalf("next_item_id key must be present even when null: %v", p)
			}
		}
	}
	for i, p := range raw.ShoppingListProducts {
		switch i {
		case 0:
			if p["next_item_id"] != nil {
				t.Fatalf("expected JSON null next_item_id for empty product, got %v", p["next_item_id"])
			}
		default:
			if _, ok := p["next_item_id"].(float64); !ok {
				t.Fatalf("expected numeric next_item_id, got %T", p["next_item_id"])
			}
		}
	}

	// Old product endpoints must not gain next_item_id.
	for _, path := range []string{"/api/products", "/api/products/" + fmt.Sprint(pSoon)} {
		rec = doReq(t, h, http.MethodGet, path, nil, tok)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s expected 200, got %d", path, rec.Code)
		}
		if strings.Contains(rec.Body.String(), "next_item_id") {
			t.Fatalf("GET %s must not expose next_item_id: %s", path, rec.Body.String())
		}
	}
}
