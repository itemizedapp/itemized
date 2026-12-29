package api

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"testing/fstest"

	"itemized/internal/db"
	"itemized/internal/printer"
)

type countingPrintDriver struct {
	jobs atomic.Int64
}

func (d *countingPrintDriver) Print(_ context.Context, _ printer.PrinterConfig, _ *printer.RenderedLabel) error {
	d.jobs.Add(1)
	return nil
}

func (d *countingPrintDriver) MediaReady(_ context.Context, _ string) (string, error) {
	return "", nil
}

type concurrentTestEnv struct {
	srv      *Server
	handler  http.Handler
	token    string
	catID    int64
	pantryID int64
	freezeID int64
}

func openConcurrentTestServer(t *testing.T) *concurrentTestEnv {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "concurrent.db")
	conn, err := db.Open(dbPath)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	srv := NewServer(conn, fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><html><body>spa</body></html>")},
	})
	h := srv.Handler()

	rec := doReq(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email": "admin@home.local", "password": "password123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	var login struct {
		Token string `json:"token"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &login); err != nil || login.Token == "" {
		t.Fatalf("login: %d %s", rec.Code, rec.Body.String())
	}
	tok := login.Token

	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Dairy"}, tok)
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Pantry", "is_freezer": false}, tok)
	var pantryResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &pantryResp)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Freezer", "is_freezer": true}, tok)
	var freezeResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &freezeResp)

	return &concurrentTestEnv{
		srv:      srv,
		handler:  h,
		token:    tok,
		catID:    catResp.Category.ID,
		pantryID: pantryResp.Location.ID,
		freezeID: freezeResp.Location.ID,
	}
}

func (e *concurrentTestEnv) createProduct(t *testing.T, body map[string]any) int64 {
	t.Helper()
	if _, ok := body["category_id"]; !ok {
		body["category_id"] = e.catID
	}
	if _, ok := body["default_location_id"]; !ok {
		body["default_location_id"] = e.pantryID
	}
	rec := doReq(t, e.handler, http.MethodPost, "/api/products", body, e.token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product: %d %s", rec.Code, rec.Body.String())
	}
	var resp struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	return resp.Product.ID
}

func (e *concurrentTestEnv) createItems(t *testing.T, productID int64, qty int, due string) []int64 {
	t.Helper()
	payload := map[string]any{
		"product_id":  productID,
		"location_id": e.pantryID,
		"quantity":    qty,
	}
	if due != "" {
		payload["due_on_date"] = due
	}
	rec := doReq(t, e.handler, http.MethodPost, "/api/items", payload, e.token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create items: %d %s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	ids := make([]int64, len(resp.Items))
	for i, it := range resp.Items {
		ids[i] = it.ID
	}
	return ids
}

type concResult struct {
	code int
	body []byte
}

func runConcurrently(h http.Handler, tok string, reqs []struct {
	method string
	path   string
	body   map[string]any
}) []concResult {
	results := make([]concResult, len(reqs))
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i, rq := range reqs {
		wg.Add(1)
		go func(idx int, method, path string, body map[string]any) {
			defer wg.Done()
			var buf *bytes.Reader
			if body != nil {
				b, _ := json.Marshal(body)
				buf = bytes.NewReader(b)
			} else {
				buf = bytes.NewReader(nil)
			}
			req := httptest.NewRequest(method, path, buf)
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Authorization", "Bearer "+tok)
			rec := httptest.NewRecorder()
			<-start
			h.ServeHTTP(rec, req)
			results[idx] = concResult{code: rec.Code, body: rec.Body.Bytes()}
		}(i, rq.method, rq.path, rq.body)
	}
	close(start)
	wg.Wait()
	return results
}

func TestConcurrentConsumeNextTwoItems(t *testing.T) {
	env := openConcurrentTestServer(t)

	for round := 0; round < 5; round++ {
		pid := env.createProduct(t, map[string]any{"name": fmt.Sprintf("Milk-Two-%d", round)})
		env.createItems(t, pid, 2, "2027-01-10")

		path := fmt.Sprintf("/api/products/%d/consume-next", pid)
		res := runConcurrently(env.handler, env.token, []struct {
			method string
			path   string
			body   map[string]any
		}{
			{http.MethodPost, path, map[string]any{"reason": "used"}},
			{http.MethodPost, path, map[string]any{"reason": "used"}},
		})

		seen := map[int64]bool{}
		for i, r := range res {
			if r.code != http.StatusOK {
				t.Fatalf("round %d req %d: status=%d body=%s", round, i, r.code, r.body)
			}
			var out struct {
				Item Item `json:"item"`
			}
			_ = json.Unmarshal(r.body, &out)
			if seen[out.Item.ID] {
				t.Fatalf("round %d: both requests consumed the same item %d", round, out.Item.ID)
			}
			seen[out.Item.ID] = true
		}

		var remaining int
		if err := env.srv.DB.QueryRow(`SELECT COUNT(1) FROM items WHERE product_id = ? AND consumed_on_date IS NULL`, pid).Scan(&remaining); err != nil {
			t.Fatalf("count remaining: %v", err)
		}
		if remaining != 0 {
			t.Fatalf("round %d: expected 0 unconsumed items, got %d", round, remaining)
		}
	}
}

func TestConcurrentConsumeNextSingleItem(t *testing.T) {
	env := openConcurrentTestServer(t)

	for round := 0; round < 5; round++ {
		pid := env.createProduct(t, map[string]any{"name": fmt.Sprintf("Milk-One-%d", round)})
		env.createItems(t, pid, 1, "2027-01-10")

		path := fmt.Sprintf("/api/products/%d/consume-next", pid)
		res := runConcurrently(env.handler, env.token, []struct {
			method string
			path   string
			body   map[string]any
		}{
			{http.MethodPost, path, map[string]any{"reason": "used"}},
			{http.MethodPost, path, map[string]any{"reason": "used"}},
		})

		okCount, conflictCount := 0, 0
		for _, r := range res {
			switch r.code {
			case http.StatusOK:
				okCount++
			case http.StatusConflict:
				conflictCount++
			default:
				t.Fatalf("round %d: unexpected status=%d body=%s", round, r.code, r.body)
			}
		}
		if okCount != 1 || conflictCount != 1 {
			t.Fatalf("round %d: got ok=%d conflict=%d, want 1 and 1", round, okCount, conflictCount)
		}
	}
}

func TestConcurrentOpenNext(t *testing.T) {
	env := openConcurrentTestServer(t)
	driver := &countingPrintDriver{}
	env.srv.Printer.RegisterDriver(printer.DriverRawTCPZPL, driver)

	rec := doReq(t, env.handler, http.MethodPost, "/api/printers", map[string]any{
		"name":             "Labeler",
		"driver":           printer.DriverRawTCPZPL,
		"endpoint":         "192.168.1.50:9100",
		"label_width_mm":   57.15,
		"label_height_mm":  31.75,
		"dpi":              203,
		"enabled":          true,
		"media_type":       "die_cut",
		"rotation_degrees": 0,
	}, env.token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create printer: %d %s", rec.Code, rec.Body.String())
	}

	t.Run("single unopened item returns one 200, one 409, and prints once", func(t *testing.T) {
		pid := env.createProduct(t, map[string]any{
			"name":                     "Juice-One",
			"default_due_days_on_open": 5,
			"label_print_mode":         "per_item",
		})
		env.createItems(t, pid, 1, "2027-06-01")
		driver.jobs.Store(0)

		path := fmt.Sprintf("/api/products/%d/open-next", pid)
		res := runConcurrently(env.handler, env.token, []struct {
			method string
			path   string
			body   map[string]any
		}{
			{http.MethodPost, path, nil},
			{http.MethodPost, path, nil},
		})

		okCount, conflictCount := 0, 0
		for _, r := range res {
			switch r.code {
			case http.StatusOK:
				okCount++
			case http.StatusConflict:
				conflictCount++
			default:
				t.Fatalf("unexpected status=%d body=%s", r.code, r.body)
			}
		}
		if okCount != 1 || conflictCount != 1 {
			t.Fatalf("got ok=%d conflict=%d, want 1 and 1", okCount, conflictCount)
		}
		if got := driver.jobs.Load(); got != 1 {
			t.Fatalf("expected 1 reprint job, got %d", got)
		}
	})

	t.Run("two unopened items open distinct IDs", func(t *testing.T) {
		pid := env.createProduct(t, map[string]any{
			"name":                     "Juice-Two",
			"default_due_days_on_open": 5,
		})
		env.createItems(t, pid, 2, "2027-06-01")

		path := fmt.Sprintf("/api/products/%d/open-next", pid)
		res := runConcurrently(env.handler, env.token, []struct {
			method string
			path   string
			body   map[string]any
		}{
			{http.MethodPost, path, nil},
			{http.MethodPost, path, nil},
		})

		seen := map[int64]bool{}
		for i, r := range res {
			if r.code != http.StatusOK {
				t.Fatalf("req %d: status=%d body=%s", i, r.code, r.body)
			}
			var out struct {
				Item Item `json:"item"`
			}
			_ = json.Unmarshal(r.body, &out)
			if seen[out.Item.ID] {
				t.Fatalf("both requests opened the same item %d", out.Item.ID)
			}
			seen[out.Item.ID] = true
		}
	})
}

func TestConcurrentConsumeAndOpenSameItem(t *testing.T) {
	env := openConcurrentTestServer(t)

	for round := 0; round < 5; round++ {
		pid := env.createProduct(t, map[string]any{"name": fmt.Sprintf("Soup-%d", round)})
		ids := env.createItems(t, pid, 1, "2027-02-01")
		itemID := ids[0]

		openPath := fmt.Sprintf("/api/items/%d/open", itemID)
		openRes := runConcurrently(env.handler, env.token, []struct {
			method string
			path   string
			body   map[string]any
		}{
			{http.MethodPost, openPath, nil},
			{http.MethodPost, openPath, nil},
		})
		freshOpen, alreadyOpen := 0, 0
		for _, r := range openRes {
			if r.code != http.StatusOK {
				t.Fatalf("open round %d: status=%d body=%s", round, r.code, r.body)
			}
			var out struct {
				AlreadyOpened bool `json:"already_opened"`
			}
			_ = json.Unmarshal(r.body, &out)
			if out.AlreadyOpened {
				alreadyOpen++
			} else {
				freshOpen++
			}
		}
		if freshOpen != 1 || alreadyOpen != 1 {
			t.Fatalf("open round %d: fresh=%d already=%d, want 1 and 1", round, freshOpen, alreadyOpen)
		}

		consumePath := fmt.Sprintf("/api/items/%d/consume", itemID)
		consumeRes := runConcurrently(env.handler, env.token, []struct {
			method string
			path   string
			body   map[string]any
		}{
			{http.MethodPost, consumePath, map[string]any{"reason": "used"}},
			{http.MethodPost, consumePath, map[string]any{"reason": "spoiled"}},
		})
		freshConsume, alreadyConsume := 0, 0
		for _, r := range consumeRes {
			if r.code != http.StatusOK {
				t.Fatalf("consume round %d: status=%d body=%s", round, r.code, r.body)
			}
			var out struct {
				AlreadyConsumed bool `json:"already_consumed"`
			}
			_ = json.Unmarshal(r.body, &out)
			if out.AlreadyConsumed {
				alreadyConsume++
			} else {
				freshConsume++
			}
		}
		if freshConsume != 1 || alreadyConsume != 1 {
			t.Fatalf("consume round %d: fresh=%d already=%d, want 1 and 1", round, freshConsume, alreadyConsume)
		}
	}
}

func TestBulkConsumeCountsOnlyAffectedRows(t *testing.T) {
	env := openConcurrentTestServer(t)
	pid := env.createProduct(t, map[string]any{"name": "Beans"})
	ids := env.createItems(t, pid, 2, "2027-03-01")

	// Pre-consume item 0 so bulk sees 1 unconsumed, 1 already-consumed, and 1 missing ID.
	rec := doReq(t, env.handler, http.MethodPost, fmt.Sprintf("/api/items/%d/consume", ids[0]), map[string]any{"reason": "used"}, env.token)
	if rec.Code != http.StatusOK {
		t.Fatalf("pre-consume: %d %s", rec.Code, rec.Body.String())
	}

	bulkRec := doReq(t, env.handler, http.MethodPost, "/api/items/bulk", map[string]any{
		"action":   "consume",
		"item_ids": []int64{ids[0], ids[1], 999999},
	}, env.token)
	if bulkRec.Code != http.StatusOK {
		t.Fatalf("bulk consume: %d %s", bulkRec.Code, bulkRec.Body.String())
	}
	var out struct {
		Processed int `json:"processed"`
	}
	_ = json.Unmarshal(bulkRec.Body.Bytes(), &out)
	if out.Processed != 1 {
		t.Fatalf("bulk consume processed = %d, want 1", out.Processed)
	}

	// Two concurrent bulk consumes on 2 fresh items must total exactly 2 processed.
	ids2 := env.createItems(t, pid, 2, "2027-04-01")
	res := runConcurrently(env.handler, env.token, []struct {
		method string
		path   string
		body   map[string]any
	}{
		{http.MethodPost, "/api/items/bulk", map[string]any{"action": "consume", "item_ids": ids2}},
		{http.MethodPost, "/api/items/bulk", map[string]any{"action": "consume", "item_ids": ids2}},
	})
	total := 0
	for _, r := range res {
		if r.code != http.StatusOK {
			t.Fatalf("concurrent bulk consume: %d %s", r.code, r.body)
		}
		var bo struct {
			Processed int `json:"processed"`
		}
		_ = json.Unmarshal(r.body, &bo)
		total += bo.Processed
	}
	if total != 2 {
		t.Fatalf("concurrent bulk consume total processed = %d, want 2", total)
	}
}

func TestConcurrentTransferAndPatchItem(t *testing.T) {
	env := openConcurrentTestServer(t)

	for round := 0; round < 5; round++ {
		pid := env.createProduct(t, map[string]any{
			"name":                      fmt.Sprintf("Broth-%d", round),
			"default_due_days_on_freeze": 90,
		})
		ids := env.createItems(t, pid, 1, "2027-01-15")
		itemID := ids[0]

		res := runConcurrently(env.handler, env.token, []struct {
			method string
			path   string
			body   map[string]any
		}{
			{http.MethodPost, fmt.Sprintf("/api/items/%d/transfer", itemID), map[string]any{"location_id": env.freezeID}},
			{http.MethodPatch, fmt.Sprintf("/api/items/%d", itemID), map[string]any{"notes": "concurrent note"}},
		})
		for i, r := range res {
			if r.code != http.StatusOK {
				t.Fatalf("round %d req %d: status=%d body=%s", round, i, r.code, r.body)
			}
		}

		it, err := env.srv.getItemByID(context.Background(), itemID)
		if err != nil {
			t.Fatalf("round %d reload item: %v", round, err)
		}
		if it.LocationID == nil || *it.LocationID != env.freezeID {
			t.Fatalf("round %d lost transfer update: location_id=%v, want %d", round, it.LocationID, env.freezeID)
		}
		if it.Notes == nil || *it.Notes != "concurrent note" {
			t.Fatalf("round %d lost patch update: notes=%v, want %q", round, it.Notes, "concurrent note")
		}
	}
}

func TestPurchaseWorkflowCommitsAutoDueDateAtomically(t *testing.T) {
	env := openConcurrentTestServer(t)
	pid := env.createProduct(t, map[string]any{
		"name":             "Yogurt",
		"default_due_days": 10,
	})

	rec := doReq(t, env.handler, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"product_id":        pid,
		"purchased_on_date": "2026-12-01",
		"quantity":          2,
	}, env.token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("purchase: %d %s", rec.Code, rec.Body.String())
	}
	var out struct {
		Items []Item `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	if len(out.Items) != 2 {
		t.Fatalf("expected 2 created items, got %d", len(out.Items))
	}
	for _, it := range out.Items {
		if it.DueOnDate == nil || *it.DueOnDate != "2026-12-11" {
			t.Fatalf("item %d due_on_date = %v, want 2026-12-11", it.ID, it.DueOnDate)
		}
	}
}
