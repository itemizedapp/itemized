package api

import (
	"bufio"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func readNextSSEEvent(t *testing.T, r *bufio.Reader, timeout time.Duration) (string, map[string]any) {
	t.Helper()
	type result struct {
		event string
		data  map[string]any
		err   error
	}
	ch := make(chan result, 1)
	go func() {
		var evName string
		for {
			line, err := r.ReadString('\n')
			if err != nil {
				ch <- result{err: err}
				return
			}
			line = strings.TrimRight(line, "\r\n")
			if line == "" {
				if evName != "" {
					ch <- result{event: evName}
					return
				}
				continue
			}
			if strings.HasPrefix(line, ":") {
				continue
			}
			if strings.HasPrefix(line, "event:") {
				evName = strings.TrimSpace(strings.TrimPrefix(line, "event:"))
			} else if strings.HasPrefix(line, "data:") {
				raw := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
				var parsed map[string]any
				if err := json.Unmarshal([]byte(raw), &parsed); err != nil {
					ch <- result{err: err}
					return
				}
				// Wait for trailing blank line.
				_, _ = r.ReadString('\n')
				ch <- result{event: evName, data: parsed}
				return
			}
		}
	}()

	select {
	case res := <-ch:
		if res.err != nil {
			t.Fatalf("read SSE event: %v", res.err)
		}
		return res.event, res.data
	case <-time.After(timeout):
		t.Fatalf("timed out waiting for SSE event")
		return "", nil
	}
}

func TestEventsStreamAuthAndMutations(t *testing.T) {
	_, h, adminTok := newPairingTestServer(t)

	// Unauthenticated request rejected with 401.
	if rec := doReq(t, h, http.MethodGet, "/api/events", nil, ""); rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated GET /api/events = %d, want 401", rec.Code)
	}

	// HA mode untrusted peer rejected with 403.
	_, haH := newHATestServer(t)
	if rec := haRequest(t, haH, http.MethodGet, "/api/events", nil, "10.0.0.9:1234", nil); rec.Code != http.StatusForbidden {
		t.Fatalf("HA untrusted GET /api/events = %d, want 403", rec.Code)
	}

	// Mint an itm_ Personal API Token.
	rec := doReq(t, h, http.MethodPost, "/api/auth/tokens", map[string]any{
		"name": "Home Assistant SSE",
	}, adminTok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create token = %d: %s", rec.Code, rec.Body.String())
	}
	var tokResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &tokResp)

	ts := httptest.NewServer(h)
	defer ts.Close()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, ts.URL+"/api/events", nil)
	req.Header.Set("Authorization", "Bearer "+tokResp.Token)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("GET /api/events: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("GET /api/events status = %d, want 200", resp.StatusCode)
	}
	if ct := resp.Header.Get("Content-Type"); !strings.HasPrefix(ct, "text/event-stream") {
		t.Fatalf("Content-Type = %q, want text/event-stream", ct)
	}

	reader := bufio.NewReader(resp.Body)
	firstLine, err := reader.ReadString('\n')
	if err != nil || !strings.HasPrefix(firstLine, ": connected") {
		t.Fatalf("expected initial ': connected' comment, got %q (err=%v)", firstLine, err)
	}

	// Create category -> inventory.changed
	rec = doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Dairy"}, tokResp.Token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create category = %d: %s", rec.Code, rec.Body.String())
	}
	var catResp struct {
		Category struct {
			ID int64 `json:"id"`
		} `json:"category"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)

	ev, data := readNextSSEEvent(t, reader, 2*time.Second)
	if ev != EventInventoryChanged || data["type"] != EventInventoryChanged || data["timestamp"] == "" {
		t.Fatalf("expected %s event, got %q %+v", EventInventoryChanged, ev, data)
	}

	// Create location + product + item -> inventory.changed
	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Fridge"}, tokResp.Token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create location = %d: %s", rec.Code, rec.Body.String())
	}
	var locResp struct {
		Location struct {
			ID int64 `json:"id"`
		} `json:"location"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	_, _ = readNextSSEEvent(t, reader, 2*time.Second)

	// Add shopping-list item -> shopping_list.changed
	rec = doReq(t, h, http.MethodPost, "/api/shopping-list", map[string]any{
		"name":                "Whole Milk",
		"category_id":         catResp.Category.ID,
		"default_location_id": locResp.Location.ID,
	}, tokResp.Token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("add shopping list = %d: %s", rec.Code, rec.Body.String())
	}
	ev, data = readNextSSEEvent(t, reader, 2*time.Second)
	if ev != EventShoppingListChanged || data["type"] != EventShoppingListChanged {
		t.Fatalf("expected %s event, got %q %+v", EventShoppingListChanged, ev, data)
	}
}
