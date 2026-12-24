package mcp

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
)

// existingProductRef mirrors the "existing_product" object REST handlers
// write on a duplicate product name conflict. It is declared here (not
// referenced from api) because the api shared layer that defined it is
// removed by this change.
type existingProductRef struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

// routeErrorBody is the error body REST handlers write: {"error": msg} plus
// "existing_product" on a duplicate product name conflict.
type routeErrorBody struct {
	Error           string              `json:"error"`
	ExistingProduct *existingProductRef `json:"existing_product"`
}

// invoke calls a protected REST route in-process through the api bridge,
// with the tool's context (which carries the authenticated user), and
// decodes the JSON response body into out. Error statuses are mapped to tool
// errors per design decision 6: 400/404/409/422 surface the body's error
// message (a duplicate name includes the existing product's ID and name),
// 401/403 an authorization error, 5xx a generic message with details logged.
func (d *toolDeps) invoke(ctx context.Context, tool, method, path string, query url.Values, body, out any) error {
	status, respBody, err := d.callRoute(ctx, method, path, query, body)
	if err != nil {
		return err
	}
	if status >= 400 {
		return mapRouteError(tool, status, respBody)
	}
	if out != nil && len(respBody) > 0 {
		if err := json.Unmarshal(respBody, out); err != nil {
			log.Printf("mcp %s: decode %s %s response: %v", tool, method, path, err)
			return fmt.Errorf("%s failed due to an internal error", tool)
		}
	}
	return nil
}

// callRoute builds the request with the tool context and records the
// response of the in-process route call.
func (d *toolDeps) callRoute(ctx context.Context, method, path string, query url.Values, body any) (int, []byte, error) {
	var rdr io.Reader
	if body != nil {
		buf, err := json.Marshal(body)
		if err != nil {
			return 0, nil, fmt.Errorf("encode request body: %w", err)
		}
		rdr = bytes.NewReader(buf)
	}
	target := path
	if len(query) > 0 {
		target += "?" + query.Encode()
	}
	req, err := http.NewRequestWithContext(ctx, method, target, rdr)
	if err != nil {
		return 0, nil, fmt.Errorf("build request: %w", err)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	rec := httptest.NewRecorder()
	d.server.ServeAuthed(rec, req)
	res := rec.Result()
	defer res.Body.Close()
	respBody, err := io.ReadAll(res.Body)
	if err != nil {
		return 0, nil, fmt.Errorf("read response: %w", err)
	}
	return res.StatusCode, respBody, nil
}

// mapRouteError converts an error status and body from a route call into a
// tool error (design decision 6).
func mapRouteError(tool string, status int, body []byte) error {
	var eb routeErrorBody
	_ = json.Unmarshal(body, &eb)
	msg := strings.TrimSpace(eb.Error)
	switch {
	case status == http.StatusUnauthorized || status == http.StatusForbidden:
		if msg == "" {
			msg = http.StatusText(status)
		}
		return fmt.Errorf("authorization error: %s", msg)
	case status >= 500:
		log.Printf("mcp %s: route returned %d: %s", tool, status, strings.TrimSpace(string(body)))
		return fmt.Errorf("%s failed due to an internal error", tool)
	default:
		if msg == "" {
			msg = http.StatusText(status)
		}
		if eb.ExistingProduct != nil {
			return fmt.Errorf("%s (existing product ID %d, name %q)", msg, eb.ExistingProduct.ID, eb.ExistingProduct.Name)
		}
		return fmt.Errorf("%s", msg)
	}
}
