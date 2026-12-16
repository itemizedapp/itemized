package llm

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"strings"
	"time"
)

// ReceiptImage is an in-memory receipt photo. Data is never persisted.
type ReceiptImage struct {
	MIMEType string
	Data     []byte
}

// ReceiptStore is a household store option the LLM can match against.
type ReceiptStore struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

// ReceiptCartItem is an active In Cart entry supplied as matching context.
type ReceiptCartItem struct {
	CartItemID  int64  `json:"cart_item_id"`
	ProductName string `json:"product_name"`
	VariantName string `json:"variant_name,omitempty"`
	Quantity    int    `json:"quantity"`
}

// ReceiptParseInput is the household context for a receipt parse.
type ReceiptParseInput struct {
	CurrencyCode string            `json:"currency_code"`
	Stores       []ReceiptStore    `json:"stores,omitempty"`
	CartItems    []ReceiptCartItem `json:"cart_items,omitempty"`
}

// ReceiptLineMatch is one extracted receipt line.
type ReceiptLineMatch struct {
	CartItemID      *int64   `json:"cart_item_id"`
	Confidence      float64  `json:"confidence"`
	Description     string   `json:"description"`
	Quantity        *float64 `json:"quantity"`
	TotalPriceCents *int64   `json:"total_price_cents"`
	ItemPriceCents  *int64   `json:"item_price_cents"`
}

// ReceiptParseResult is the sanitized preview returned to the client.
type ReceiptParseResult struct {
	MatchedStoreID       *int64             `json:"matched_store_id"`
	StoreName            string             `json:"store_name"`
	ReceiptDate          *string            `json:"receipt_date"`
	Lines                []ReceiptLineMatch `json:"lines"`
	UnmatchedLineIndices []int              `json:"unmatched_line_indices"`
}

// ParseReceipt sends one multimodal request with all receipt images plus the
// current cart/store context, then strictly validates the returned references
// and prices against the supplied household data.
func (c *Classifier) ParseReceipt(ctx context.Context, cfg Config, images []ReceiptImage, input ReceiptParseInput) (*ReceiptParseResult, error) {
	if !cfg.ReceiptEnabled() {
		return nil, nil
	}
	if len(images) == 0 {
		return nil, fmt.Errorf("no receipt images provided")
	}

	prompt := buildReceiptPrompt(input)
	rawJSON, err := c.invokeProviderWithImages(ctx, cfg, prompt, images, 2048)
	if err != nil {
		return nil, err
	}

	out, err := parseReceiptJSON(extractJSONObject(rawJSON))
	if err != nil {
		return nil, fmt.Errorf("parse receipt json: %w", err)
	}

	storeIDs := make(map[int64]bool, len(input.Stores))
	for _, s := range input.Stores {
		storeIDs[s.ID] = true
	}
	cartIDs := make(map[int64]bool, len(input.CartItems))
	for _, ci := range input.CartItems {
		cartIDs[ci.CartItemID] = true
	}

	if out.MatchedStoreID != nil && !storeIDs[*out.MatchedStoreID] {
		out.MatchedStoreID = nil
	}
	if out.ReceiptDate != nil {
		d := strings.TrimSpace(*out.ReceiptDate)
		if d == "" {
			out.ReceiptDate = nil
		} else if _, err := time.Parse("2006-01-02", d); err != nil {
			out.ReceiptDate = nil
		} else {
			out.ReceiptDate = &d
		}
	}

	out.UnmatchedLineIndices = []int{}
	for i := range out.Lines {
		line := &out.Lines[i]
		if line.CartItemID != nil && !cartIDs[*line.CartItemID] {
			line.CartItemID = nil
		}
		if line.ItemPriceCents != nil && *line.ItemPriceCents < 0 {
			line.ItemPriceCents = nil
		}
		if line.TotalPriceCents != nil && *line.TotalPriceCents < 0 {
			line.TotalPriceCents = nil
		}
		if line.Quantity != nil && *line.Quantity <= 0 {
			line.Quantity = nil
		}
		if line.ItemPriceCents == nil && line.TotalPriceCents != nil && line.Quantity != nil && *line.Quantity > 0 {
			itemPrice := int64(math.Round(float64(*line.TotalPriceCents) / *line.Quantity))
			if itemPrice >= 0 {
				line.ItemPriceCents = &itemPrice
			}
		}
		if line.CartItemID == nil {
			out.UnmatchedLineIndices = append(out.UnmatchedLineIndices, i)
		}
	}
	if out.Lines == nil {
		out.Lines = []ReceiptLineMatch{}
	}
	return &out, nil
}

type rawReceipt struct {
	MatchedStoreID json.RawMessage  `json:"matched_store_id"`
	StoreName      string           `json:"store_name"`
	ReceiptDate    *string          `json:"receipt_date"`
	Lines          []rawReceiptLine `json:"lines"`
}

type rawReceiptLine struct {
	CartItemID      json.RawMessage `json:"cart_item_id"`
	Confidence      json.RawMessage `json:"confidence"`
	Description     string          `json:"description"`
	Quantity        json.RawMessage `json:"quantity"`
	TotalPriceCents json.RawMessage `json:"total_price_cents"`
	ItemPriceCents  json.RawMessage `json:"item_price_cents"`
}

func parseReceiptJSON(raw string) (ReceiptParseResult, error) {
	var in rawReceipt
	if err := json.Unmarshal([]byte(raw), &in); err != nil {
		return ReceiptParseResult{}, err
	}
	out := ReceiptParseResult{
		StoreName:   strings.TrimSpace(in.StoreName),
		ReceiptDate: in.ReceiptDate,
		Lines:       make([]ReceiptLineMatch, 0, len(in.Lines)),
	}
	if id, ok := parseFlexibleInt64(in.MatchedStoreID); ok {
		out.MatchedStoreID = &id
	}
	for _, rl := range in.Lines {
		line := ReceiptLineMatch{Description: strings.TrimSpace(rl.Description)}
		if id, ok := parseFlexibleInt64(rl.CartItemID); ok {
			line.CartItemID = &id
		}
		if f, ok := parseFlexibleFloat(rl.Confidence); ok {
			line.Confidence = f
		}
		if f, ok := parseFlexibleFloat(rl.Quantity); ok {
			line.Quantity = &f
		}
		if n, ok := parseFlexibleInt64(rl.TotalPriceCents); ok {
			line.TotalPriceCents = &n
		}
		if n, ok := parseFlexibleInt64(rl.ItemPriceCents); ok {
			line.ItemPriceCents = &n
		}
		out.Lines = append(out.Lines, line)
	}
	return out, nil
}

func buildReceiptPrompt(input ReceiptParseInput) string {
	storesJSON, _ := json.Marshal(input.Stores)
	cartJSON, _ := json.Marshal(input.CartItems)
	return fmt.Sprintf(`You are a grocery receipt parser. Read the attached receipt photo(s) and match each purchased line to the household's current In Cart items.

Return a single JSON object with keys:
- "matched_store_id": integer ID from the provided stores list when the receipt header clearly matches one, otherwise null
- "store_name": the store name printed on the receipt (empty string if unknown)
- "receipt_date": receipt date as "YYYY-MM-DD", or null
- "lines": array of objects, one per purchased line item, each with:
  - "cart_item_id": exact integer ID from the provided cart items when this receipt line matches one, otherwise null
  - "confidence": number from 0 to 1 indicating match confidence
  - "description": the receipt line text as printed
  - "quantity": numeric quantity ONLY when a quantity is printed on the receipt line; otherwise null. Never copy quantity from the provided cart items.
  - "total_price_cents": integer line total in minor units (e.g. cents for USD), or null
  - "item_price_cents": integer per-item price in minor units ONLY when the receipt explicitly prints a per-item price; otherwise null
- Copy quantity only from text printed on the receipt. Do not infer it from the matching cart item or from the line total.
- When the receipt shows a single price with no printed quantity (for example "571542 LEMON JUICE 9.99"), treat that price as the line total: set "total_price_cents", leave "quantity" and "item_price_cents" null. Do NOT put it in item_price_cents.
- When the receipt prints an explicit quantity and per-item price (for example "2x LEMON JUICE 4.99 9.98"), return the printed quantity, the explicit item price, and the line total.
- Prices MUST be non-negative integers in minor units of currency %s (never dollars as decimals).
- Match abbreviations and OCR noise to the most plausible In Cart item. Never invent cart_item_id or matched_store_id values that are not in the provided lists.
- If two photos overlap, deduplicate repeated lines.
- Do not create new products, stores, or categories.

Stores: %s
In Cart items: %s`, input.CurrencyCode, string(storesJSON), string(cartJSON))
}

// probePNGBytes is a minimal valid 1x1 transparent PNG used for fail-fast
// multimodal vision connection tests.
var probePNGBytes = []byte{
	0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
	0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
	0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
	0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
	0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
	0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
	0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
	0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
	0x42, 0x60, 0x82,
}

// TestReceiptVision sends a fail-fast multimodal probe with a 1x1 PNG image to
// verify the configured receipt model supports vision input.
func (c *Classifier) TestReceiptVision(ctx context.Context, cfg Config) error {
	if !cfg.ReceiptEnabled() {
		return fmt.Errorf("receipt matching is not configured")
	}
	probeCtx, cancel := withProbeTimeout(ctx)
	defer cancel()

	images := []ReceiptImage{{MIMEType: "image/png", Data: probePNGBytes}}
	out, err := c.invokeProviderWithImagesWithRetry(probeCtx, cfg, `Return {"ok":true}`, images, 32, false)
	if err != nil {
		return err
	}
	if strings.TrimSpace(out) == "" {
		return fmt.Errorf("empty %s response", cfg.Provider)
	}
	return nil
}

func (c *Classifier) invokeProviderWithImages(ctx context.Context, cfg Config, prompt string, images []ReceiptImage, maxTokens int) (string, error) {
	return c.invokeProviderWithImagesWithRetry(ctx, cfg, prompt, images, maxTokens, true)
}

func (c *Classifier) invokeProviderWithImagesWithRetry(ctx context.Context, cfg Config, prompt string, images []ReceiptImage, maxTokens int, retry bool) (string, error) {
	switch strings.ToLower(strings.TrimSpace(cfg.Provider)) {
	case "anthropic":
		return c.callAnthropicWithImages(ctx, cfg, prompt, images, maxTokens, retry)
	case "gemini":
		return c.callGeminiWithImages(ctx, cfg, prompt, images, retry)
	case "openai", "openai-compatible":
		return c.callOpenAIWithImages(ctx, cfg, prompt, images, retry)
	default:
		return "", fmt.Errorf("unsupported llm provider: %s", cfg.Provider)
	}
}

func dataURL(img ReceiptImage) string {
	return "data:" + img.MIMEType + ";base64," + base64.StdEncoding.EncodeToString(img.Data)
}

func (c *Classifier) callOpenAIWithImages(ctx context.Context, cfg Config, prompt string, images []ReceiptImage, retry bool) (string, error) {
	base := strings.TrimRight(cfg.BaseURL, "/")
	if base == "" {
		base = "https://api.openai.com/v1"
	}
	content := make([]map[string]any, 0, len(images)+1)
	content = append(content, map[string]any{"type": "text", "text": prompt})
	for _, img := range images {
		content = append(content, map[string]any{
			"type":      "image_url",
			"image_url": map[string]string{"url": dataURL(img)},
		})
	}
	payload := map[string]any{
		"model": cfg.ReceiptModel,
		"messages": []map[string]any{
			{"role": "system", "content": "Return only valid JSON matching the requested schema."},
			{"role": "user", "content": content},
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

func (c *Classifier) callAnthropicWithImages(ctx context.Context, cfg Config, prompt string, images []ReceiptImage, maxTokens int, retry bool) (string, error) {
	base := strings.TrimRight(cfg.BaseURL, "/")
	if base == "" {
		base = "https://api.anthropic.com"
	}
	if maxTokens <= 0 {
		maxTokens = 2048
	}
	content := make([]map[string]any, 0, len(images)+1)
	for _, img := range images {
		content = append(content, map[string]any{
			"type": "image",
			"source": map[string]string{
				"type":       "base64",
				"media_type": img.MIMEType,
				"data":       base64.StdEncoding.EncodeToString(img.Data),
			},
		})
	}
	content = append(content, map[string]any{"type": "text", "text": prompt})
	payload := map[string]any{
		"model":      cfg.ReceiptModel,
		"max_tokens": maxTokens,
		"messages": []map[string]any{
			{"role": "user", "content": content},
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

func (c *Classifier) callGeminiWithImages(ctx context.Context, cfg Config, prompt string, images []ReceiptImage, retry bool) (string, error) {
	base := strings.TrimRight(cfg.BaseURL, "/")
	if base == "" {
		base = "https://generativelanguage.googleapis.com"
	}
	endpoint := fmt.Sprintf("%s/v1beta/models/%s:generateContent", base, cfg.ReceiptModel)
	parts := make([]map[string]any, 0, len(images)+1)
	parts = append(parts, map[string]any{"text": prompt})
	for _, img := range images {
		parts = append(parts, map[string]any{
			"inlineData": map[string]string{
				"mimeType": img.MIMEType,
				"data":     base64.StdEncoding.EncodeToString(img.Data),
			},
		})
	}
	payload := map[string]any{
		"contents": []map[string]any{
			{"parts": parts},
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
