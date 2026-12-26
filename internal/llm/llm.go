package llm

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"

	"itemized/internal/domain"
)

type Config struct {
	Provider     string `json:"provider"` // "", "anthropic", "openai", "gemini", "openai-compatible"
	Model        string `json:"model"`
	ReceiptModel string `json:"receipt_model"`
	APIKey       string `json:"api_key"`
	BaseURL      string `json:"base_url"`
}

func (c Config) Enabled() bool {
	return strings.TrimSpace(c.Provider) != "" && strings.TrimSpace(c.Model) != ""
}

// ReceiptEnabled reports whether receipt scanning has a configured provider and
// receipt model, independently of product classification.
func (c Config) ReceiptEnabled() bool {
	return strings.TrimSpace(c.Provider) != "" && strings.TrimSpace(c.ReceiptModel) != ""
}

type CategoryOption struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

type ProductCandidate struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

type ClassifyContext struct {
	Description      string             `json:"description,omitempty"`
	ExistingProducts []ProductCandidate `json:"existing_products,omitempty"`
	CommonPrefixes   []string           `json:"common_prefixes,omitempty"`
	Language         string             `json:"language,omitempty"`
}

type Classification struct {
	ProductName      string   `json:"product_name"`
	MatchedProductID *int64   `json:"matched_product_id"`
	ProductValue     *float64 `json:"product_value"`
	ProductUnitType  *string  `json:"product_unit_type"`
	ProductUnit      *string  `json:"product_unit"`
	CategoryID       *int64   `json:"category_id"`
}

type ReclassifyInput struct {
	ProductID    int64    `json:"product_id"`
	CurrentName  string   `json:"current_name"`
	CategoryName string   `json:"category_name,omitempty"`
	VariantNames []string `json:"variant_names,omitempty"`
}

type ReclassifySuggestion struct {
	ProductID     int64  `json:"product_id"`
	CurrentName   string `json:"current_name"`
	SuggestedName string `json:"suggested_name"`
	Error         string `json:"error,omitempty"`
}

type Classifier struct {
	HTTPClient *http.Client
	sleepFn    func(ctx context.Context, d time.Duration) error
}

// ProviderError represents a non-2xx HTTP response from an upstream LLM provider.
type ProviderError struct {
	StatusCode int
	Provider   string
	Body       string
}

func (e *ProviderError) Error() string {
	return fmt.Sprintf("%s api error %d: %s", e.Provider, e.StatusCode, e.Body)
}

const (
	defaultHTTPTimeout = 120 * time.Second
	probeTimeout       = 25 * time.Second
	maxRetryAttempts   = 3
	minRetryAfterDelay = 250 * time.Millisecond
	maxRetryAfterDelay = 5 * time.Second
	// MaxReclassifyBatchSize is the number of products sent to the provider in
	// a single request. Callers use it to bound upstream work.
	MaxReclassifyBatchSize = 5
)

func NewClassifier() *Classifier {
	return &Classifier{
		HTTPClient: newHTTPClient(),
	}
}

// newHTTPClient returns the default outbound LLM HTTP client with redirect
// protection so provider credentials in headers are never forwarded across hosts.
func newHTTPClient() *http.Client {
	return &http.Client{
		Timeout:       defaultHTTPTimeout,
		CheckRedirect: rejectCrossHostRedirect,
	}
}

func rejectCrossHostRedirect(req *http.Request, via []*http.Request) error {
	if len(via) == 0 {
		return nil
	}
	if !strings.EqualFold(req.URL.Host, via[0].URL.Host) {
		return fmt.Errorf("refusing cross-host redirect from %s to %s", via[0].URL.Host, req.URL.Host)
	}
	return nil
}

// Classify normalizes a raw UPC title and quantity using the configured LLM provider.
// Returns (nil, nil) when LLM is not configured or upcTitle is empty.
func (c *Classifier) Classify(ctx context.Context, cfg Config, upcTitle, quantity string, categories []CategoryOption) (*Classification, error) {
	return c.ClassifyWithContext(ctx, cfg, upcTitle, quantity, categories, ClassifyContext{})
}

// ClassifyWithContext normalizes a raw UPC title, optional description, and quantity using
// the configured LLM provider alongside household catalog candidates and naming prefixes.
// Returns (nil, nil) when LLM is not configured or upcTitle is empty.
func (c *Classifier) ClassifyWithContext(ctx context.Context, cfg Config, upcTitle, quantity string, categories []CategoryOption, catalogCtx ClassifyContext) (*Classification, error) {
	if !cfg.Enabled() || strings.TrimSpace(upcTitle) == "" {
		return nil, nil
	}

	prompt := buildPromptWithContext(upcTitle, quantity, categories, catalogCtx)

	rawJSON, err := c.invokeProvider(ctx, cfg, prompt, 512)
	if err != nil {
		return nil, err
	}

	rawJSON = extractJSONObject(rawJSON)
	out, err := parseClassificationJSON(rawJSON)
	if err != nil {
		return nil, fmt.Errorf("parse llm json: %w", err)
	}

	// Strictly validate category_id against provided category list.
	if out.CategoryID != nil {
		valid := false
		for _, cat := range categories {
			if cat.ID == *out.CategoryID {
				valid = true
				break
			}
		}
		if !valid {
			out.CategoryID = nil
		}
	}

	// Strictly validate matched_product_id against provided existing product candidates.
	if out.MatchedProductID != nil {
		valid := false
		for _, prod := range catalogCtx.ExistingProducts {
			if prod.ID == *out.MatchedProductID {
				valid = true
				break
			}
		}
		if !valid {
			out.MatchedProductID = nil
		}
	}

	// Strictly validate measurement tuple against canonical domain unit enums.
	if !isValidMeasurementTuple(out.ProductValue, out.ProductUnitType, out.ProductUnit) {
		out.ProductValue = nil
		out.ProductUnitType = nil
		out.ProductUnit = nil
	}

	return &out, nil
}

// ReclassifyNames suggests standardized Item, Variety, Detail names for a batch of existing products.
func (c *Classifier) ReclassifyNames(ctx context.Context, cfg Config, items []ReclassifyInput, existingProducts []ProductCandidate, commonPrefixes []string) ([]ReclassifySuggestion, error) {
	return c.ReclassifyNamesWithLanguage(ctx, cfg, items, existingProducts, commonPrefixes, "")
}

// ReclassifyNamesWithLanguage suggests standardized comma-inverted generic product
// names in the household's configured language (or preserving existing catalog/input
// language when language is empty).
func (c *Classifier) ReclassifyNamesWithLanguage(ctx context.Context, cfg Config, items []ReclassifyInput, existingProducts []ProductCandidate, commonPrefixes []string, language string) ([]ReclassifySuggestion, error) {
	if !cfg.Enabled() {
		return nil, fmt.Errorf("llm classification is not configured")
	}
	if len(items) == 0 {
		return []ReclassifySuggestion{}, nil
	}

	out := make([]ReclassifySuggestion, 0, len(items))
	for start := 0; start < len(items); start += MaxReclassifyBatchSize {
		end := start + MaxReclassifyBatchSize
		if end > len(items) {
			end = len(items)
		}
		batchRes, err := c.reclassifyBatch(ctx, cfg, items[start:end], existingProducts, commonPrefixes, language)
		if err != nil {
			return nil, err
		}
		out = append(out, batchRes...)
	}
	return out, nil
}

func isTimeoutError(err error) bool {
	if err == nil {
		return false
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return true
	}
	var netErr net.Error
	return errors.As(err, &netErr) && netErr.Timeout()
}

func (c *Classifier) reclassifyBatch(ctx context.Context, cfg Config, items []ReclassifyInput, existingProducts []ProductCandidate, commonPrefixes []string, language string) ([]ReclassifySuggestion, error) {
	prompt := buildReclassifyPrompt(items, existingProducts, commonPrefixes, language)
	rawJSON, err := c.invokeProvider(ctx, cfg, prompt, 2048)
	if err != nil {
		if ctx.Err() == nil && isTimeoutError(err) {
			if len(items) == 1 {
				return []ReclassifySuggestion{{
					ProductID:     items[0].ProductID,
					CurrentName:   items[0].CurrentName,
					SuggestedName: items[0].CurrentName,
					Error:         "classification timed out",
				}}, nil
			}
			mid := len(items) / 2
			left, lErr := c.reclassifyBatch(ctx, cfg, items[:mid], existingProducts, commonPrefixes, language)
			if lErr != nil {
				return nil, lErr
			}
			right, rErr := c.reclassifyBatch(ctx, cfg, items[mid:], existingProducts, commonPrefixes, language)
			if rErr != nil {
				return nil, rErr
			}
			return append(left, right...), nil
		}
		return nil, err
	}

	parsedMap, parseErr := parseReclassifyJSON(rawJSON)
	if parseErr != nil {
		if len(items) == 1 {
			return []ReclassifySuggestion{{
				ProductID:     items[0].ProductID,
				CurrentName:   items[0].CurrentName,
				SuggestedName: items[0].CurrentName,
				Error:         "unable to parse suggestion",
			}}, nil
		}
		// Fallback to per-item classification so one malformed batch doesn't lose all suggestions.
		results := make([]ReclassifySuggestion, 0, len(items))
		for _, item := range items {
			single, sErr := c.reclassifyBatch(ctx, cfg, []ReclassifyInput{item}, existingProducts, commonPrefixes, language)
			if sErr != nil || len(single) == 0 {
				results = append(results, ReclassifySuggestion{
					ProductID:     item.ProductID,
					CurrentName:   item.CurrentName,
					SuggestedName: item.CurrentName,
					Error:         "classification unavailable",
				})
				continue
			}
			results = append(results, single[0])
		}
		return results, nil
	}

	out := make([]ReclassifySuggestion, 0, len(items))
	for _, item := range items {
		suggested := strings.TrimSpace(parsedMap[item.ProductID])
		if suggested == "" {
			out = append(out, ReclassifySuggestion{
				ProductID:     item.ProductID,
				CurrentName:   item.CurrentName,
				SuggestedName: item.CurrentName,
				Error:         "no suggestion returned",
			})
			continue
		}
		out = append(out, ReclassifySuggestion{
			ProductID:     item.ProductID,
			CurrentName:   item.CurrentName,
			SuggestedName: suggested,
		})
	}
	return out, nil
}

func (c *Classifier) invokeProvider(ctx context.Context, cfg Config, prompt string, maxTokens int) (string, error) {
	return c.invokeProviderWithRetry(ctx, cfg, prompt, maxTokens, true)
}

func (c *Classifier) invokeProviderWithRetry(ctx context.Context, cfg Config, prompt string, maxTokens int, retry bool) (string, error) {
	switch strings.ToLower(strings.TrimSpace(cfg.Provider)) {
	case "anthropic":
		return c.callAnthropic(ctx, cfg, prompt, maxTokens, retry)
	case "gemini":
		return c.callGemini(ctx, cfg, prompt, retry)
	case "openai", "openai-compatible":
		return c.callOpenAI(ctx, cfg, prompt, retry)
	default:
		return "", fmt.Errorf("unsupported llm provider: %s", cfg.Provider)
	}
}

// TestClassification sends a minimal fail-fast JSON prompt to verify the
// configured classification provider, model, base URL, and credentials.
func (c *Classifier) TestClassification(ctx context.Context, cfg Config) error {
	if !cfg.Enabled() {
		return fmt.Errorf("llm classification is not configured")
	}
	probeCtx, cancel := withProbeTimeout(ctx)
	defer cancel()

	out, err := c.invokeProviderWithRetry(probeCtx, cfg, `Return {"ok":true}`, 32, false)
	if err != nil {
		return err
	}
	if strings.TrimSpace(out) == "" {
		return fmt.Errorf("empty %s response", cfg.Provider)
	}
	return nil
}

// SanitizeProbeError maps an internal LLM error to a safe, user-facing string
// without exposing API keys, query parameters, transport URLs, or upstream bodies.
func SanitizeProbeError(err error) string {
	if err == nil {
		return ""
	}
	var provErr *ProviderError
	if errors.As(err, &provErr) {
		switch provErr.StatusCode {
		case http.StatusUnauthorized, http.StatusForbidden:
			return "Authentication failed (check API key)"
		case http.StatusNotFound:
			return "Model not found (check model name)"
		case http.StatusTooManyRequests:
			return "Rate limited by provider (try again shortly)"
		case http.StatusServiceUnavailable:
			return "Provider model is temporarily busy (try again shortly)"
		case http.StatusBadRequest, http.StatusUnprocessableEntity:
			return "Request rejected by provider (check model name or vision support)"
		default:
			if provErr.StatusCode >= 500 {
				return "Provider service error (try again shortly)"
			}
			return "Provider request failed"
		}
	}
	if errors.Is(err, context.Canceled) {
		return "Connection test canceled"
	}
	if isTimeoutError(err) {
		return "Request timed out"
	}
	if strings.Contains(err.Error(), "refusing cross-host redirect") {
		return "Cross-host redirect rejected"
	}
	if strings.Contains(err.Error(), "unsupported llm provider") {
		return "Unsupported LLM provider"
	}
	return "Connection failed (check provider, base URL, and model)"
}

func withProbeTimeout(ctx context.Context) (context.Context, context.CancelFunc) {
	if deadline, ok := ctx.Deadline(); ok && time.Until(deadline) <= probeTimeout {
		return ctx, func() {}
	}
	return context.WithTimeout(ctx, probeTimeout)
}

func (c *Classifier) sleep(ctx context.Context, d time.Duration) error {
	if c.sleepFn != nil {
		return c.sleepFn(ctx, d)
	}
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

func retryDelay(attempt int, retryAfter string) time.Duration {
	if raw := strings.TrimSpace(retryAfter); raw != "" {
		if secs, err := strconv.Atoi(raw); err == nil && secs > 0 {
			d := time.Duration(secs) * time.Second
			if d < minRetryAfterDelay {
				return minRetryAfterDelay
			}
			if d > maxRetryAfterDelay {
				return maxRetryAfterDelay
			}
			return d
		}
	}
	return time.Second << attempt
}

func (c *Classifier) doRequest(ctx context.Context, retry bool, buildReq func() (*http.Request, error)) (*http.Response, error) {
	attempts := 1
	if retry {
		attempts = maxRetryAttempts
	}
	for attempt := 0; attempt < attempts; attempt++ {
		req, err := buildReq()
		if err != nil {
			return nil, err
		}
		resp, err := c.client().Do(req)
		if err != nil {
			return nil, err
		}
		if attempt < attempts-1 && (resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusServiceUnavailable) {
			delay := retryDelay(attempt, resp.Header.Get("Retry-After"))
			_, _ = io.Copy(io.Discard, resp.Body)
			_ = resp.Body.Close()
			if err := c.sleep(ctx, delay); err != nil {
				return nil, err
			}
			continue
		}
		return resp, nil
	}
	return nil, fmt.Errorf("request retry attempts exhausted")
}

func isValidMeasurementTuple(val *float64, unitType, unit *string) bool {
	if val == nil || unitType == nil || unit == nil {
		return false
	}
	switch *unitType {
	case "volume":
		return domain.ValidVolumeUnits[*unit]
	case "weight":
		return domain.ValidWeightUnits[*unit]
	case "length":
		return domain.ValidLengthUnits[*unit]
	case "count":
		return domain.ValidCountUnits[*unit]
	default:
		return false
	}
}

func (c *Classifier) client() *http.Client {
	if c.HTTPClient != nil {
		return c.HTTPClient
	}
	return newHTTPClient()
}

func (c *Classifier) callOpenAI(ctx context.Context, cfg Config, prompt string, retry bool) (string, error) {
	base := strings.TrimRight(cfg.BaseURL, "/")
	if base == "" {
		base = "https://api.openai.com/v1"
	}
	payload := map[string]any{
		"model": cfg.Model,
		"messages": []map[string]string{
			{"role": "system", "content": "Return only valid JSON matching the requested schema."},
			{"role": "user", "content": prompt},
		},
		"response_format": map[string]string{"type": "json_object"},
	}
	body, _ := json.Marshal(payload)
	resp, err := c.doRequest(ctx, retry, func() (*http.Request, error) {
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/chat/completions", bytes.NewReader(body))
		if err != nil {
			return nil, err
		}
		req.Header.Set("Content-Type", "application/json")
		if cfg.APIKey != "" {
			req.Header.Set("Authorization", "Bearer "+cfg.APIKey)
		}
		return req, nil
	})
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		b, _ := io.ReadAll(resp.Body)
		return "", &ProviderError{StatusCode: resp.StatusCode, Provider: "openai", Body: strings.TrimSpace(string(b))}
	}
	var parsed struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return "", err
	}
	if len(parsed.Choices) == 0 {
		return "", fmt.Errorf("empty openai response")
	}
	return parsed.Choices[0].Message.Content, nil
}

func (c *Classifier) callAnthropic(ctx context.Context, cfg Config, prompt string, maxTokens int, retry bool) (string, error) {
	base := strings.TrimRight(cfg.BaseURL, "/")
	if base == "" {
		base = "https://api.anthropic.com"
	}
	if maxTokens <= 0 {
		maxTokens = 512
	}
	payload := map[string]any{
		"model":      cfg.Model,
		"max_tokens": maxTokens,
		"messages": []map[string]string{
			{"role": "user", "content": prompt},
		},
	}
	body, _ := json.Marshal(payload)
	resp, err := c.doRequest(ctx, retry, func() (*http.Request, error) {
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/v1/messages", bytes.NewReader(body))
		if err != nil {
			return nil, err
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("x-api-key", cfg.APIKey)
		req.Header.Set("anthropic-version", "2023-06-01")
		return req, nil
	})
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		b, _ := io.ReadAll(resp.Body)
		return "", &ProviderError{StatusCode: resp.StatusCode, Provider: "anthropic", Body: strings.TrimSpace(string(b))}
	}
	var parsed struct {
		Content []struct {
			Text string `json:"text"`
		} `json:"content"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return "", err
	}
	if len(parsed.Content) == 0 {
		return "", fmt.Errorf("empty anthropic response")
	}
	return parsed.Content[0].Text, nil
}

func (c *Classifier) callGemini(ctx context.Context, cfg Config, prompt string, retry bool) (string, error) {
	base := strings.TrimRight(cfg.BaseURL, "/")
	if base == "" {
		base = "https://generativelanguage.googleapis.com"
	}
	endpoint := fmt.Sprintf("%s/v1beta/models/%s:generateContent", base, cfg.Model)
	payload := map[string]any{
		"contents": []map[string]any{
			{"parts": []map[string]string{{"text": prompt}}},
		},
		"generationConfig": map[string]any{
			"responseMimeType": "application/json",
		},
	}
	body, _ := json.Marshal(payload)
	resp, err := c.doRequest(ctx, retry, func() (*http.Request, error) {
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
		if err != nil {
			return nil, err
		}
		req.Header.Set("Content-Type", "application/json")
		if cfg.APIKey != "" {
			req.Header.Set("x-goog-api-key", cfg.APIKey)
		}
		return req, nil
	})
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		b, _ := io.ReadAll(resp.Body)
		return "", &ProviderError{StatusCode: resp.StatusCode, Provider: "gemini", Body: strings.TrimSpace(string(b))}
	}
	var parsed struct {
		Candidates []struct {
			Content struct {
				Parts []struct {
					Text string `json:"text"`
				} `json:"parts"`
			} `json:"content"`
		} `json:"candidates"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return "", err
	}
	if len(parsed.Candidates) == 0 || len(parsed.Candidates[0].Content.Parts) == 0 {
		return "", fmt.Errorf("empty gemini response")
	}
	return parsed.Candidates[0].Content.Parts[0].Text, nil
}

func parseClassificationJSON(rawJSON string) (Classification, error) {
	var raw struct {
		ProductName      string          `json:"product_name"`
		MatchedProductID json.RawMessage `json:"matched_product_id"`
		ProductValue     json.RawMessage `json:"product_value"`
		ProductUnitType  *string         `json:"product_unit_type"`
		ProductUnit      *string         `json:"product_unit"`
		CategoryID       json.RawMessage `json:"category_id"`
	}
	if err := json.Unmarshal([]byte(rawJSON), &raw); err != nil {
		return Classification{}, err
	}
	out := Classification{
		ProductName:     strings.TrimSpace(raw.ProductName),
		ProductUnitType: raw.ProductUnitType,
		ProductUnit:     raw.ProductUnit,
	}
	if id, ok := parseFlexibleInt64(raw.MatchedProductID); ok {
		out.MatchedProductID = &id
	}
	if v, ok := parseFlexibleFloat(raw.ProductValue); ok {
		out.ProductValue = &v
	}
	if id, ok := parseFlexibleInt64(raw.CategoryID); ok {
		out.CategoryID = &id
	}
	return out, nil
}

type rawReclassifyEntry struct {
	ProductID     json.RawMessage `json:"product_id"`
	SuggestedName string          `json:"suggested_name"`
	ProductName   string          `json:"product_name"`
}

func parseReclassifyJSON(raw string) (map[int64]string, error) {
	cleaned := strings.TrimSpace(raw)
	if idx := strings.Index(cleaned, "```"); idx >= 0 {
		rest := cleaned[idx+3:]
		if nl := strings.Index(rest, "\n"); nl >= 0 {
			rest = rest[nl+1:]
		}
		if endFence := strings.Index(rest, "```"); endFence >= 0 {
			cleaned = strings.TrimSpace(rest[:endFence])
		}
	}

	var entries []rawReclassifyEntry
	// Try wrapper object {"items": [...]} or {"suggestions": [...]}
	objStr := extractJSONObject(cleaned)
	var wrapper struct {
		Items       []rawReclassifyEntry `json:"items"`
		Suggestions []rawReclassifyEntry `json:"suggestions"`
	}
	if err := json.Unmarshal([]byte(objStr), &wrapper); err == nil && (len(wrapper.Items) > 0 || len(wrapper.Suggestions) > 0) {
		if len(wrapper.Items) > 0 {
			entries = wrapper.Items
		} else {
			entries = wrapper.Suggestions
		}
	} else {
		// Fallback to bare JSON array [...]
		start := strings.Index(cleaned, "[")
		end := strings.LastIndex(cleaned, "]")
		if start < 0 || end <= start {
			return nil, fmt.Errorf("no json array found in reclassify response")
		}
		if err := json.Unmarshal([]byte(cleaned[start:end+1]), &entries); err != nil {
			return nil, err
		}
	}

	result := make(map[int64]string, len(entries))
	for _, e := range entries {
		id, ok := parseFlexibleInt64(e.ProductID)
		if !ok {
			continue
		}
		name := strings.TrimSpace(e.SuggestedName)
		if name == "" {
			name = strings.TrimSpace(e.ProductName)
		}
		if name != "" {
			result[id] = name
		}
	}
	if len(result) == 0 {
		return nil, fmt.Errorf("empty reclassify suggestions")
	}
	return result, nil
}

func parseFlexibleFloat(raw json.RawMessage) (float64, bool) {
	s := strings.TrimSpace(string(raw))
	if s == "" || s == "null" {
		return 0, false
	}
	var f float64
	if err := json.Unmarshal(raw, &f); err == nil {
		return f, true
	}
	var str string
	if err := json.Unmarshal(raw, &str); err == nil {
		trimmed := strings.TrimSpace(str)
		if f, err := strconv.ParseFloat(trimmed, 64); err == nil {
			return f, true
		}
		// Accept unambiguous European comma decimals (single comma, no dot), e.g. "1,44".
		if !strings.Contains(trimmed, ".") && strings.Count(trimmed, ",") == 1 {
			if f, err := strconv.ParseFloat(strings.Replace(trimmed, ",", ".", 1), 64); err == nil {
				return f, true
			}
		}
	}
	return 0, false
}

func parseFlexibleInt64(raw json.RawMessage) (int64, bool) {
	s := strings.TrimSpace(string(raw))
	if s == "" || s == "null" {
		return 0, false
	}
	var n int64
	if err := json.Unmarshal(raw, &n); err == nil {
		return n, true
	}
	var str string
	if err := json.Unmarshal(raw, &str); err == nil {
		if n, err := strconv.ParseInt(strings.TrimSpace(str), 10, 64); err == nil {
			return n, true
		}
	}
	return 0, false
}

func extractJSONObject(s string) string {
	s = strings.TrimSpace(s)
	if idx := strings.Index(s, "```"); idx >= 0 {
		rest := s[idx+3:]
		if nl := strings.Index(rest, "\n"); nl >= 0 {
			rest = rest[nl+1:]
		}
		if endFence := strings.Index(rest, "```"); endFence >= 0 {
			s = strings.TrimSpace(rest[:endFence])
		}
	}
	start := strings.Index(s, "{")
	end := strings.LastIndex(s, "}")
	if start >= 0 && end > start {
		return s[start : end+1]
	}
	return s
}

func languageDisplayName(raw string) (code, name string, ok bool) {
	if strings.TrimSpace(raw) == "" {
		return "", "", false
	}
	norm, err := domain.NormalizeLanguageCode(raw)
	if err != nil {
		return "", "", false
	}
	switch norm {
	case "en":
		return "en", "English", true
	case "de":
		return "de", "German", true
	case "fr":
		return "fr", "French", true
	case "es":
		return "es", "Spanish", true
	case "nl":
		return "nl", "Dutch", true
	case "it":
		return "it", "Italian", true
	case "pt-BR":
		return "pt-BR", "Brazilian Portuguese", true
	case "pl":
		return "pl", "Polish", true
	case "sv":
		return "sv", "Swedish", true
	case "nb":
		return "nb", "Norwegian Bokmål", true
	case "da":
		return "da", "Danish", true
	case "fi":
		return "fi", "Finnish", true
	case "cs":
		return "cs", "Czech", true
	case "ja":
		return "ja", "Japanese", true
	case "zh-CN":
		return "zh-CN", "Simplified Chinese", true
	case "zh-TW":
		return "zh-TW", "Traditional Chinese", true
	case "ko":
		return "ko", "Korean", true
	case "tr":
		return "tr", "Turkish", true
	default:
		return "", "", false
	}
}

func buildNamingConventionRules(lang string) string {
	code, name, hasLang := languageDisplayName(lang)

	base := `Naming rules for standardized generic product names:
- Format: comma-inverted "Item", "Item, Variety", or "Item, Variety, Detail" (no brand, store, size, weight, or packaging).
- Start with the concrete base item or dish noun, NEVER a broad store-department prefix (category is tracked separately).
- ALWAYS preserve the product's actual dish or product-type noun as the leading Item (e.g., Soup, Salad, Sauce, Stew, Broth, Juice, Soda). NEVER change the fundamental product type (for example, do NOT turn a Soup into Beans, a Sauce into Tomatoes, or a Salad into Pasta).
- Prefer plural for countable items and singular for uncountable/mass nouns.
- Mirror established prefixes from the household's common catalog prefixes only when they represent the same product type.`

	if !hasLang {
		return base + `
- Language (auto): match the language of the household's existing_products and categories (or the input product title / current_name when the catalog is empty). Do NOT translate product names into English.
- Use natural capitalization for that language (Title Case for English, standard noun/sentence casing for other languages).
- Example keeping product type: "Soup, Italian Bean" -> "Soup, Italian Bean"`
	}

	switch code {
	case "de":
		return base + fmt.Sprintf(`
- Language: write product names in %s (%s). Use natural German capitalization (nouns capitalized, adjectives lowercase unless leading a segment).
- Examples:
  * "Alnatura Bio Gala Äpfel" -> "Äpfel, Gala"
  * "Ja! Bio Vollmilch" -> "Milch, Voll"
  * "Maille Dijon Senf" -> "Senf, Dijon"`, name, code)
	case "fr":
		return base + fmt.Sprintf(`
- Language: write product names in %s (%s). Use natural French capitalization (do NOT force English Title Case on adjectives or prepositions).
- Examples:
  * "Pommes Gala Bio" -> "Pommes, Gala"
  * "Lait entier bio" -> "Lait, entier"
  * "Moutarde de Dijon Maille" -> "Moutarde, Dijon"`, name, code)
	case "es":
		return base + fmt.Sprintf(`
- Language: write product names in %s (%s). Use natural Spanish capitalization (do NOT force English Title Case on adjectives).
- Examples:
  * "Manzanas Gala Ecológicas" -> "Manzanas, Gala"
  * "Leche entera" -> "Leche, entera"
  * "Mostaza de Dijon" -> "Mostaza, Dijon"`, name, code)
	case "nl":
		return base + fmt.Sprintf(`
- Language: write product names in %s (%s). Use natural Dutch capitalization (do NOT force English Title Case on adjectives).
- Examples:
  * "AH Biologische Gala Appels" -> "Appels, Gala"
  * "Campina Volle Melk" -> "Melk, vol"
  * "Maille Dijon Mosterd" -> "Mosterd, Dijon"`, name, code)
	case "it":
		return base + fmt.Sprintf(`
- Language: write product names in %s (%s). Use natural Italian capitalization (do NOT force English Title Case on adjectives).
- Examples:
  * "Mele Gala Bio" -> "Mele, Gala"
  * "Latte Intero Fresco Granarolo" -> "Latte, intero"
  * "Senape di Digione Maille" -> "Senape, Digione"`, name, code)
	case "pt-BR":
		return base + fmt.Sprintf(`
- Language: write product names in %s (%s). Use natural Brazilian Portuguese capitalization (do NOT force English Title Case on adjectives).
- Examples:
  * "Maçãs Gala Orgânicas" -> "Maçãs, Gala"
  * "Leite Integral Piracanjuba" -> "Leite, integral"
  * "Mostarda Dijon Maille" -> "Mostarda, Dijon"`, name, code)
	case "pl":
		return base + fmt.Sprintf(`
- Language: write product names in %s (%s). Use natural Polish capitalization (do NOT force English Title Case on adjectives).
- Examples:
  * "Jabłka Gala Bio" -> "Jabłka, Gala"
  * "Mleko pełne Łaciate" -> "Mleko, pełne"
  * "Musztarda dijon Roleski" -> "Musztarda, dijon"`, name, code)
	case "sv":
		return base + fmt.Sprintf(`
- Language: write product names in %s (%s). Use natural Swedish capitalization (do NOT force English Title Case on adjectives).
- Examples:
  * "Ekologiska Gala Äpplen" -> "Äpplen, Gala"
  * "Arla Standardmjölk" -> "Mjölk, standard"
  * "Dijonsenap Maille" -> "Senap, dijon"`, name, code)
	case "nb":
		return base + fmt.Sprintf(`
- Language: write product names in %s (%s). Use natural Norwegian Bokmål capitalization (do NOT force English Title Case on adjectives).
- Examples:
  * "Økologiske Gala Epler" -> "Epler, Gala"
  * "Tine Helmelk" -> "Melk, hel"
  * "Dijonsennep Maille" -> "Sennep, dijon"`, name, code)
	case "da":
		return base + fmt.Sprintf(`
- Language: write product names in %s (%s). Use natural Danish capitalization (do NOT force English Title Case on adjectives).
- Examples:
  * "Økologiske Gala Æbler" -> "Æbler, Gala"
  * "Arla Sødmælk" -> "Mælk, sød"
  * "Dijonsennep Maille" -> "Sennep, dijon"`, name, code)
	case "fi":
		return base + fmt.Sprintf(`
- Language: write product names in %s (%s). Use natural Finnish capitalization (do NOT force English Title Case on adjectives).
- Examples:
  * "Luomu Gala Omenat" -> "Omenat, Gala"
  * "Valio Täysmaito" -> "Maito, täys"
  * "Maille Dijon Sinappi" -> "Sinappi, dijon"`, name, code)
	case "cs":
		return base + fmt.Sprintf(`
- Language: write product names in %s (%s). Use natural Czech capitalization (do NOT force English Title Case on adjectives).
- Examples:
  * "Bio jablka Gala" -> "Jablka, Gala"
  * "Plnotučné mléko Madeta" -> "Mléko, plnotučné"
  * "Dijonská hořčice Maille" -> "Hořčice, dijonská"`, name, code)
	case "tr":
		return base + fmt.Sprintf(`
- Language: write product names in %s (%s). Use natural Turkish capitalization (do NOT force English Title Case on adjectives).
- Examples:
  * "Organik Gala Elma" -> "Elma, Gala"
  * "Sütaş Tam Yağlı Süt" -> "Süt, tam yağlı"
  * "Maille Dijon Hardal" -> "Hardal, Dijon"`, name, code)
	case "ja":
		return base + fmt.Sprintf(`
- Language: write product names in %s (%s) using natural Japanese script. Use the comma-inverted "Item, Variety" format with the generic base item noun first.
- Examples:
  * "明治おいしい牛乳" -> "牛乳, 成分無調整"
  * "国産ふじりんご" -> "りんご, ふじ"
  * "マイユ ディジョンマスタード" -> "マスタード, ディジョン"`, name, code)
	case "zh-CN":
		return base + fmt.Sprintf(`
- Language: write product names in %s (%s) using Simplified Chinese script. Use the comma-inverted "Item, Variety" format with the generic base item noun first.
- Examples:
  * "伊利全脂纯牛奶" -> "牛奶, 全脂"
  * "有机嘎啦苹果" -> "苹果, 嘎啦"
  * "魅雅第戎芥末酱" -> "芥末酱, 第戎"`, name, code)
	case "zh-TW":
		return base + fmt.Sprintf(`
- Language: write product names in %s (%s) using Traditional Chinese script. Use the comma-inverted "Item, Variety" format with the generic base item noun first.
- Examples:
  * "光泉全脂鮮乳" -> "鮮乳, 全脂"
  * "有機富士蘋果" -> "蘋果, 富士"
  * "魅雅第戎芥末醬" -> "芥末醬, 第戎"`, name, code)
	case "ko":
		return base + fmt.Sprintf(`
- Language: write product names in %s (%s) using Korean Hangul. Use the comma-inverted "Item, Variety" format with the generic base item noun first.
- Examples:
  * "서울우유 1A등급 우유" -> "우유, 일반"
  * "유기농 부사 사과" -> "사과, 부사"
  * "마이유 디종 머스터드" -> "머스터드, 디종"`, name, code)
	default:
		return base + `
- Language: write product names in English (en) using Title Case.
- Never start with broad department prefixes like "Meat,", "Produce,", "Bakery,", "Beverage,", "Snack,", "Prepared Foods,", "Canned,", or "Frozen,".
- Examples:
  * "Kirkland Signature Organic Gala Apples" -> "Apples, Gala"
  * "Burman's Dijon Mustard" -> "Mustard, Dijon"
  * "Publix Organic Baby Spinach" -> "Spinach, Baby"
  * "Perdue Boneless Skinless Chicken Breasts" -> "Chicken, Breast"
  * "Bush's Seasoned Black Beans" -> "Beans, Black, Seasoned"
  * "Soup, Italian Bean" -> "Soup, Italian Bean"`
	}
}

func buildPrompt(title, quantity string, categories []CategoryOption) string {
	return buildPromptWithContext(title, quantity, categories, ClassifyContext{})
}

func buildPromptWithContext(title, quantity string, categories []CategoryOption, catalogCtx ClassifyContext) string {
	catsJSON, _ := json.Marshal(categories)
	existingJSON, _ := json.Marshal(catalogCtx.ExistingProducts)
	prefixesJSON, _ := json.Marshal(catalogCtx.CommonPrefixes)
	return fmt.Sprintf(`You are a household inventory product classifier and quantity normalizer. Return a single JSON object with keys:
- "matched_product_id": integer ID from the provided existing_products list if one already represents the exact same generic product (e.g., a different brand or package size of the same item), otherwise null
- "product_name": standardized generic product name following the naming rules below (always populate this, even when matched_product_id is set)
- "product_value": numeric total quantity or null
- "product_unit_type": MUST be one of the exact strings "volume", "weight", "length", "count", or null
- "product_unit": MUST be one of the exact enum strings matching "product_unit_type" (never display text like "fl oz", "liters", or "pounds"):
  - for "volume": "ml", "l", "tsp", "tbsp", "fl_oz", "cup", "pt", "qt", "gal"
  - for "weight": "mg", "g", "kg", "oz", "lb", "t", "short_ton"
  - for "length": "mm", "cm", "m", "km", "in", "ft", "yd", "mi"
  - for "count": "ct" (use "count" with "ct" for piece-count retail packages such as eggs, dishwasher pods, paper towel rolls, trash bags, or tablets; report the number of pieces, e.g. 12 for a dozen)
  - or null if no measurement applies
- "category_id": integer ID from the provided categories list if obvious match, otherwise null

%s

Product title: %s
Product description: %s
Product quantity: %s
Existing catalog products (match if same generic item): %s
Common catalog prefixes: %s
Categories: %s`, buildNamingConventionRules(catalogCtx.Language), title, catalogCtx.Description, quantity, string(existingJSON), string(prefixesJSON), string(catsJSON))
}

func buildReclassifyPrompt(items []ReclassifyInput, existingProducts []ProductCandidate, commonPrefixes []string, language string) string {
	itemsJSON, _ := json.Marshal(items)
	existingJSON, _ := json.Marshal(existingProducts)
	prefixesJSON, _ := json.Marshal(commonPrefixes)
	return fmt.Sprintf(`You are standardizing product names in a household inventory catalog. Return a single JSON object with key "items": an array of objects, one for each input product, each with keys:
- "product_id": exact integer ID from the input
- "suggested_name": standardized generic product name following the naming rules below

%s
- If an input product represents the same generic item as an existing catalog product (or another product in the input batch), give them the exact same "suggested_name" so they can be merged.
- Keep names concise and clean; if a product's current_name already follows the rules well, return it unchanged.

Existing catalog products for reference: %s
Common catalog prefixes: %s
Products to standardize: %s`, buildNamingConventionRules(language), string(existingJSON), string(prefixesJSON), string(itemsJSON))
}
