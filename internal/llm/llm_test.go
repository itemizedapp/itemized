package llm

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestClassifierUnconfiguredAndOpenAICompat(t *testing.T) {
	c := NewClassifier()

	// Unconfigured returns (nil, nil) gracefully.
	res, err := c.Classify(context.Background(), Config{}, "Planters Cashews", "16 oz", nil)
	if err != nil || res != nil {
		t.Fatalf("expected (nil, nil) when unconfigured, got (%+v, %v)", res, err)
	}

	var callNum int
	c.HTTPClient = &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			callNum++
			body := `{"choices":[{"message":{"content":"{\"product_name\":\"Nuts, Cashews, Whole\",\"product_value\":16,\"product_unit_type\":\"weight\",\"product_unit\":\"oz\",\"category_id\":42}"}}]}`
			if callNum == 2 {
				body = `{"choices":[{"message":{"content":"{\"product_name\":\"Nuts, Cashews, Whole\",\"product_value\":16,\"product_unit_type\":\"weight\",\"product_unit\":\"oz\",\"category_id\":999}"}}]}`
			}
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(body)),
			}, nil
		}),
	}

	cfg := Config{Provider: "openai-compatible", Model: "llama3.2", BaseURL: "http://ollama.test/v1"}
	cats := []CategoryOption{{ID: 42, Name: "Snacks"}}

	got, err := c.Classify(context.Background(), cfg, "Planters Cashews", "16 oz", cats)
	if err != nil {
		t.Fatalf("Classify failed: %v", err)
	}
	if got.ProductName != "Nuts, Cashews, Whole" || got.CategoryID == nil || *got.CategoryID != 42 {
		t.Fatalf("unexpected classification: %+v", got)
	}

	// Invented category_id (999) must be coerced to nil.
	got2, err := c.Classify(context.Background(), cfg, "Planters Cashews", "16 oz", cats)
	if err != nil {
		t.Fatalf("second Classify failed: %v", err)
	}
	if got2.CategoryID != nil {
		t.Fatalf("expected invented category_id to be nil, got %v", *got2.CategoryID)
	}
}

func TestClassifierUnitValidationAndPrompt(t *testing.T) {
	prompt := buildPrompt("Pepsi Cola", "67.63 fl oz", nil)
	for _, want := range []string{`"fl_oz"`, `"short_ton"`, `"volume"`, `"weight"`, `"length"`, `"count"`, `"ct"`} {
		if !strings.Contains(prompt, want) {
			t.Fatalf("expected prompt to contain canonical token %s", want)
		}
	}

	responses := []string{
		// Valid canonical volume unit
		`{"choices":[{"message":{"content":"{\"product_name\":\"Soda, Cola\",\"product_value\":67.63,\"product_unit_type\":\"volume\",\"product_unit\":\"fl_oz\",\"category_id\":null}"}}]}`,
		// Non-canonical unit string ("fl oz" with space) -> coerced to nil
		`{"choices":[{"message":{"content":"{\"product_name\":\"Soda, Cola\",\"product_value\":67.63,\"product_unit_type\":\"volume\",\"product_unit\":\"fl oz\",\"category_id\":null}"}}]}`,
		// Mismatched unit type (volume with weight unit "oz") -> coerced to nil
		`{"choices":[{"message":{"content":"{\"product_name\":\"Soda, Cola\",\"product_value\":12,\"product_unit_type\":\"volume\",\"product_unit\":\"oz\",\"category_id\":null}"}}]}`,
		// Valid count measurement
		`{"choices":[{"message":{"content":"{\"product_name\":\"Eggs, Large\",\"product_value\":18,\"product_unit_type\":\"count\",\"product_unit\":\"ct\",\"category_id\":null}"}}]}`,
		// Invalid count unit "dozen" -> coerced to nil
		`{"choices":[{"message":{"content":"{\"product_name\":\"Eggs, Large\",\"product_value\":12,\"product_unit_type\":\"count\",\"product_unit\":\"dozen\",\"category_id\":null}"}}]}`,
		// Invalid count unit "pods" -> coerced to nil
		`{"choices":[{"message":{"content":"{\"product_name\":\"Dishwasher Pods\",\"product_value\":36,\"product_unit_type\":\"count\",\"product_unit\":\"pods\",\"category_id\":null}"}}]}`,
	}
	idx := 0
	c := NewClassifier()
	c.HTTPClient = &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			body := responses[idx]
			idx++
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(body)),
			}, nil
		}),
	}
	cfg := Config{Provider: "openai-compatible", Model: "llama3.2", BaseURL: "http://ollama.test/v1"}

	got1, err := c.Classify(context.Background(), cfg, "Pepsi Cola", "67.63 fl oz", nil)
	if err != nil {
		t.Fatalf("Classify 1 failed: %v", err)
	}
	if got1.ProductValue == nil || *got1.ProductValue != 67.63 || got1.ProductUnitType == nil || *got1.ProductUnitType != "volume" || got1.ProductUnit == nil || *got1.ProductUnit != "fl_oz" {
		t.Fatalf("expected valid canonical measurement preserved, got %+v", got1)
	}

	got2, err := c.Classify(context.Background(), cfg, "Pepsi Cola", "67.63 fl oz", nil)
	if err != nil {
		t.Fatalf("Classify 2 failed: %v", err)
	}
	if got2.ProductValue != nil || got2.ProductUnitType != nil || got2.ProductUnit != nil {
		t.Fatalf("expected non-canonical unit coerced to nil, got %+v", got2)
	}

	got3, err := c.Classify(context.Background(), cfg, "Pepsi Cola", "12 oz", nil)
	if err != nil {
		t.Fatalf("Classify 3 failed: %v", err)
	}
	if got3.ProductValue != nil || got3.ProductUnitType != nil || got3.ProductUnit != nil {
		t.Fatalf("expected mismatched unit type coerced to nil, got %+v", got3)
	}

	got4, err := c.Classify(context.Background(), cfg, "Eggs, Large", "18 ct", nil)
	if err != nil {
		t.Fatalf("Classify 4 failed: %v", err)
	}
	if got4.ProductValue == nil || *got4.ProductValue != 18 || got4.ProductUnitType == nil || *got4.ProductUnitType != "count" || got4.ProductUnit == nil || *got4.ProductUnit != "ct" {
		t.Fatalf("expected valid count measurement preserved, got %+v", got4)
	}

	got5, err := c.Classify(context.Background(), cfg, "Eggs, Large", "12 count", nil)
	if err != nil {
		t.Fatalf("Classify 5 failed: %v", err)
	}
	if got5.ProductValue != nil || got5.ProductUnitType != nil || got5.ProductUnit != nil {
		t.Fatalf("expected invalid count unit \"dozen\" coerced to nil, got %+v", got5)
	}

	got6, err := c.Classify(context.Background(), cfg, "Dishwasher Pods", "36 count", nil)
	if err != nil {
		t.Fatalf("Classify 6 failed: %v", err)
	}
	if got6.ProductValue != nil || got6.ProductUnitType != nil || got6.ProductUnit != nil {
		t.Fatalf("expected invalid count unit \"pods\" coerced to nil, got %+v", got6)
	}
}

func TestClassifierFlexibleJSONParsing(t *testing.T) {
	c := NewClassifier()
	c.HTTPClient = &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			// Markdown fence + stringified product_value and category_id
			body := `{"choices":[{"message":{"content":"Here is the result:\n` + "```json\\n" + `{\"product_name\":\"Soda, Cola\",\"product_value\":\"67.63\",\"product_unit_type\":\"volume\",\"product_unit\":\"fl_oz\",\"category_id\":\"7\"}` + "\\n```" + `"}}]}`
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(body)),
			}, nil
		}),
	}
	cfg := Config{Provider: "openai-compatible", Model: "llama3.2", BaseURL: "http://ollama.test/v1"}
	got, err := c.Classify(context.Background(), cfg, "Pepsi Cola", "67.63 fl oz", []CategoryOption{{ID: 7, Name: "Beverages"}})
	if err != nil {
		t.Fatalf("Classify failed: %v", err)
	}
	if got.ProductName != "Soda, Cola" || got.ProductValue == nil || *got.ProductValue != 67.63 || got.CategoryID == nil || *got.CategoryID != 7 {
		t.Fatalf("unexpected flexible parse result: %+v", got)
	}
}

func TestClassifierGeminiUsesHeaderAuth(t *testing.T) {
	c := NewClassifier()
	var capturedURL string
	var capturedHeader string
	c.HTTPClient = &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			capturedURL = r.URL.String()
			capturedHeader = r.Header.Get("x-goog-api-key")
			body := `{"candidates":[{"content":{"parts":[{"text":"{\"product_name\":\"Milk, Whole\",\"product_value\":1,\"product_unit_type\":\"volume\",\"product_unit\":\"gal\",\"category_id\":null}"}]}}]}`
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(body)),
			}, nil
		}),
	}

	cfg := Config{
		Provider: "gemini",
		Model:    "gemini-2.5-flash",
		APIKey:   "super-secret-gemini-key",
		BaseURL:  "https://gemini.test",
	}
	got, err := c.Classify(context.Background(), cfg, "Horizon Whole Milk", "1 gal", nil)
	if err != nil {
		t.Fatalf("Classify gemini failed: %v", err)
	}
	if got == nil || got.ProductName != "Milk, Whole" {
		t.Fatalf("unexpected gemini classification: %+v", got)
	}
	if strings.Contains(capturedURL, "key=") || strings.Contains(capturedURL, "super-secret-gemini-key") {
		t.Fatalf("expected API key NOT in request URL, got %q", capturedURL)
	}
	if capturedHeader != "super-secret-gemini-key" {
		t.Fatalf("expected x-goog-api-key header, got %q", capturedHeader)
	}
}

func TestClassifierCatalogContextAndMatchedProductValidation(t *testing.T) {
	ctx := ClassifyContext{
		Description: "Organic dijon mustard condiment",
		ExistingProducts: []ProductCandidate{
			{ID: 10, Name: "Mustard, Dijon"},
			{ID: 11, Name: "Mustard, Yellow"},
		},
		CommonPrefixes: []string{"Apples", "Mustard", "Cheese"},
	}
	prompt := buildPromptWithContext("Burman's Dijon Mustard", "12 oz", []CategoryOption{{ID: 1, Name: "Condiments"}}, ctx)
	for _, want := range []string{
		"Item, Variety, Detail",
		"NEVER a broad store-department prefix",
		"NEVER change the fundamental product type",
		"Soup, Italian Bean",
		"Organic dijon mustard condiment",
		"Mustard, Dijon",
		`"Apples"`,
		`"matched_product_id"`,
	} {
		if !strings.Contains(prompt, want) {
			t.Fatalf("expected prompt to contain %q", want)
		}
	}

	responses := []string{
		`{"choices":[{"message":{"content":"{\"matched_product_id\":10,\"product_name\":\"Mustard, Dijon\",\"product_value\":12,\"product_unit_type\":\"weight\",\"product_unit\":\"oz\",\"category_id\":1}"}}]}`,
		`{"choices":[{"message":{"content":"{\"matched_product_id\":999,\"product_name\":\"Mustard, Spicy Brown\",\"product_value\":null,\"product_unit_type\":null,\"product_unit\":null,\"category_id\":null}"}}]}`,
	}
	idx := 0
	c := NewClassifier()
	c.HTTPClient = &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			body := responses[idx]
			idx++
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(body)),
			}, nil
		}),
	}
	cfg := Config{Provider: "openai-compatible", Model: "llama3.2", BaseURL: "http://ollama.test/v1"}

	got1, err := c.ClassifyWithContext(context.Background(), cfg, "Burman's Dijon Mustard", "12 oz", []CategoryOption{{ID: 1, Name: "Condiments"}}, ctx)
	if err != nil {
		t.Fatalf("ClassifyWithContext 1 failed: %v", err)
	}
	if got1.MatchedProductID == nil || *got1.MatchedProductID != 10 {
		t.Fatalf("expected matched_product_id=10, got %+v", got1)
	}

	got2, err := c.ClassifyWithContext(context.Background(), cfg, "Gulden's Spicy Brown Mustard", "12 oz", nil, ctx)
	if err != nil {
		t.Fatalf("ClassifyWithContext 2 failed: %v", err)
	}
	if got2.MatchedProductID != nil {
		t.Fatalf("expected invalid matched_product_id to be nil, got %v", *got2.MatchedProductID)
	}
	if got2.ProductName != "Mustard, Spicy Brown" {
		t.Fatalf("unexpected product name: %q", got2.ProductName)
	}
}

func TestReclassifyNamesBatchAndFallback(t *testing.T) {
	c := NewClassifier()
	if _, err := c.ReclassifyNames(context.Background(), Config{}, []ReclassifyInput{{ProductID: 1, CurrentName: "Apple, Gala"}}, nil, nil); err == nil {
		t.Fatalf("expected error when LLM is unconfigured")
	}

	cfg := Config{Provider: "openai-compatible", Model: "llama3.2", BaseURL: "http://ollama.test/v1"}
	inputs := []ReclassifyInput{
		{ProductID: 1, CurrentName: "Apple, Gala", VariantNames: []string{"Organic Gala Apples"}},
		{ProductID: 2, CurrentName: "Meat, Chicken, Breast", VariantNames: []string{"Perdue Chicken Breasts"}},
	}

	// Batch JSON wrapper response
	c.HTTPClient = &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			body := `{"choices":[{"message":{"content":"{\"items\":[{\"product_id\":1,\"suggested_name\":\"Apples, Gala\"},{\"product_id\":\"2\",\"suggested_name\":\"Chicken, Breast\"}]}"}}]}`
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(body)),
			}, nil
		}),
	}
	got, err := c.ReclassifyNames(context.Background(), cfg, inputs, []ProductCandidate{{ID: 9, Name: "Chicken, Breast"}}, []string{"Apples", "Chicken"})
	if err != nil {
		t.Fatalf("ReclassifyNames batch failed: %v", err)
	}
	if len(got) != 2 || got[0].SuggestedName != "Apples, Gala" || got[1].SuggestedName != "Chicken, Breast" {
		t.Fatalf("unexpected batch suggestions: %+v", got)
	}

	// Malformed batch response falls back to per-item calls
	callCount := 0
	c.HTTPClient = &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			callCount++
			var content string
			switch callCount {
			case 1:
				content = "not valid json"
			case 2:
				content = `[{"product_id":1,"suggested_name":"Apples, Gala"}]`
			default:
				content = `{"items":[{"product_id":2,"suggested_name":"Chicken, Breast"}]}`
			}
			body := `{"choices":[{"message":{"content":` + strings.ReplaceAll(strings.ReplaceAll(`"`+strings.ReplaceAll(content, `"`, `\"`)+`"`, "\n", ""), "\r", "") + `}}]}`
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(body)),
			}, nil
		}),
	}
	gotFallback, err := c.ReclassifyNames(context.Background(), cfg, inputs, nil, nil)
	if err != nil {
		t.Fatalf("ReclassifyNames fallback failed: %v", err)
	}
	if len(gotFallback) != 2 || gotFallback[0].SuggestedName != "Apples, Gala" || gotFallback[1].SuggestedName != "Chicken, Breast" {
		t.Fatalf("unexpected fallback suggestions: %+v", gotFallback)
	}
}

func TestConfigEnabledIndependentOfReceiptModel(t *testing.T) {
	base := Config{Provider: "openai"}
	if base.Enabled() || base.ReceiptEnabled() {
		t.Fatalf("expected both features disabled without models")
	}
	classificationOnly := Config{Provider: "openai", Model: "gpt-4o-mini"}
	if !classificationOnly.Enabled() || classificationOnly.ReceiptEnabled() {
		t.Fatalf("expected only classification enabled, got enabled=%v receipt=%v", classificationOnly.Enabled(), classificationOnly.ReceiptEnabled())
	}
	receiptOnly := Config{Provider: "openai", ReceiptModel: "gpt-4o"}
	if receiptOnly.Enabled() || !receiptOnly.ReceiptEnabled() {
		t.Fatalf("expected only receipt enabled, got enabled=%v receipt=%v", receiptOnly.Enabled(), receiptOnly.ReceiptEnabled())
	}
	both := Config{Provider: "openai", Model: "gpt-4o-mini", ReceiptModel: "gpt-4o"}
	if !both.Enabled() || !both.ReceiptEnabled() {
		t.Fatalf("expected both features enabled")
	}
	if (Config{ReceiptModel: "gpt-4o"}).ReceiptEnabled() {
		t.Fatalf("expected receipt disabled without provider")
	}
}

func TestClassifierBlocksCrossHostRedirects(t *testing.T) {
	var mu sync.Mutex
	targetHits := 0
	leakedHeaders := http.Header{}
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		targetHits++
		leakedHeaders = r.Header.Clone()
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"{\"product_name\":\"Milk, Whole\"}"}}]}`))
	}))
	defer target.Close()

	redirector := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Location", target.URL+r.URL.Path)
		w.WriteHeader(http.StatusTemporaryRedirect)
	}))
	defer redirector.Close()

	cases := []Config{
		{Provider: "openai", Model: "gpt-4o-mini", APIKey: "secret-openai", BaseURL: redirector.URL},
		{Provider: "anthropic", Model: "claude-3-5-haiku-latest", APIKey: "secret-anthropic", BaseURL: redirector.URL},
		{Provider: "gemini", Model: "gemini-2.5-flash", APIKey: "secret-gemini", BaseURL: redirector.URL},
	}
	for _, cfg := range cases {
		c := NewClassifier()
		if _, err := c.Classify(context.Background(), cfg, "Horizon Whole Milk", "1 gal", nil); err == nil {
			t.Fatalf("expected cross-host redirect to be rejected for provider %s", cfg.Provider)
		}
	}

	mu.Lock()
	defer mu.Unlock()
	if targetHits != 0 {
		t.Fatalf("expected redirect target to receive 0 requests, got %d", targetHits)
	}
	for _, header := range []string{"Authorization", "x-api-key", "x-goog-api-key"} {
		if got := leakedHeaders.Get(header); got != "" {
			t.Fatalf("expected %s not to be forwarded to redirect target, got %q", header, got)
		}
	}
}

func TestParseReceiptMultimodalPayloadsAcrossProviders(t *testing.T) {
	const receiptJSON = `{"matched_store_id":1,"store_name":"Costco","receipt_date":"2026-08-01","lines":[` +
		`{"cart_item_id":10,"confidence":0.9,"description":"MILK","quantity":2,"total_price_cents":898,"item_price_cents":null},` +
		`{"cart_item_id":999,"confidence":0.5,"description":"BANANAS","quantity":1,"total_price_cents":null,"item_price_cents":-5},` +
		`{"cart_item_id":null,"confidence":0.2,"description":"UNKNOWN","quantity":"3","total_price_cents":"600","item_price_cents":null}]}`

	images := []ReceiptImage{
		{MIMEType: "image/jpeg", Data: []byte("receipt-image-one")},
		{MIMEType: "image/png", Data: []byte("receipt-image-two")},
	}
	input := ReceiptParseInput{
		CurrencyCode: "USD",
		Stores:       []ReceiptStore{{ID: 1, Name: "Costco"}},
		CartItems:    []ReceiptCartItem{{CartItemID: 10, ProductName: "Milk, Whole", Quantity: 2}},
	}

	providers := []string{"openai", "openai-compatible", "anthropic", "gemini"}
	for _, provider := range providers {
		provider := provider
		t.Run(provider, func(t *testing.T) {
			var captured string
			var capturedURL string
			c := NewClassifier()
			c.HTTPClient = &http.Client{
				Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
					b, _ := io.ReadAll(r.Body)
					captured = string(b)
					capturedURL = r.URL.String()
					var body string
					switch provider {
					case "anthropic":
						body = `{"content":[{"text":` + strconvQuote(receiptJSON) + `}]}`
					case "gemini":
						body = `{"candidates":[{"content":{"parts":[{"text":` + strconvQuote(receiptJSON) + `}]}}]}`
					default:
						body = `{"choices":[{"message":{"content":` + strconvQuote(receiptJSON) + `}}]}`
					}
					return &http.Response{
						StatusCode: http.StatusOK,
						Header:     http.Header{"Content-Type": []string{"application/json"}},
						Body:       io.NopCloser(strings.NewReader(body)),
					}, nil
				}),
			}
			cfg := Config{Provider: provider, ReceiptModel: "vision-model", APIKey: "secret", BaseURL: "http://llm.test"}
			got, err := c.ParseReceipt(context.Background(), cfg, images, input)
			if err != nil {
				t.Fatalf("ParseReceipt failed: %v", err)
			}
			if !strings.Contains(captured, "vision-model") && !strings.Contains(capturedURL, "vision-model") {
				t.Fatalf("expected receipt model in request payload or URL")
			}
			if strings.Count(captured, "cmVjZWlwdC1pbWFnZS1vbmU=") != 1 || strings.Count(captured, "cmVjZWlwdC1pbWFnZS10d28=") != 1 {
				t.Fatalf("expected both images in request payload")
			}
			if got.MatchedStoreID == nil || *got.MatchedStoreID != 1 || got.StoreName != "Costco" {
				t.Fatalf("unexpected store match: %+v", got)
			}
			if got.ReceiptDate == nil || *got.ReceiptDate != "2026-08-01" {
				t.Fatalf("unexpected receipt date: %+v", got.ReceiptDate)
			}
			if len(got.Lines) != 3 {
				t.Fatalf("expected 3 lines, got %d", len(got.Lines))
			}
			if got.Lines[0].ItemPriceCents == nil || *got.Lines[0].ItemPriceCents != 449 {
				t.Fatalf("expected computed item price 449, got %+v", got.Lines[0])
			}
			if got.Lines[1].CartItemID != nil || got.Lines[1].ItemPriceCents != nil {
				t.Fatalf("expected invalid cart id and negative price cleared, got %+v", got.Lines[1])
			}
			if got.Lines[2].ItemPriceCents == nil || *got.Lines[2].ItemPriceCents != 200 {
				t.Fatalf("expected string values parsed and item price fallback, got %+v", got.Lines[2])
			}
			if len(got.UnmatchedLineIndices) != 2 || got.UnmatchedLineIndices[0] != 1 || got.UnmatchedLineIndices[1] != 2 {
				t.Fatalf("unexpected unmatched indices: %v", got.UnmatchedLineIndices)
			}
		})
	}
}

func TestParseReceiptStripsHallucinatedStoreAndInvalidDate(t *testing.T) {
	c := NewClassifier()
	c.HTTPClient = &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			body := `{"choices":[{"message":{"content":` + strconvQuote(`{"matched_store_id":999,"store_name":"Ghost","receipt_date":"08/01/2026","lines":[]}`) + `}}]}`
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(body)),
			}, nil
		}),
	}
	cfg := Config{Provider: "openai", ReceiptModel: "vision-model", BaseURL: "http://llm.test"}
	got, err := c.ParseReceipt(context.Background(), cfg, []ReceiptImage{{MIMEType: "image/jpeg", Data: []byte("x")}}, ReceiptParseInput{
		CurrencyCode: "USD",
		Stores:       []ReceiptStore{{ID: 1, Name: "Costco"}},
	})
	if err != nil {
		t.Fatalf("ParseReceipt failed: %v", err)
	}
	if got.MatchedStoreID != nil {
		t.Fatalf("expected hallucinated store id cleared, got %v", *got.MatchedStoreID)
	}
	if got.ReceiptDate != nil {
		t.Fatalf("expected invalid date cleared, got %v", *got.ReceiptDate)
	}
	if got.Lines == nil || len(got.Lines) != 0 {
		t.Fatalf("expected empty non-nil lines, got %+v", got.Lines)
	}
}

func TestParseReceiptQuantityAwarePricing(t *testing.T) {
	const receiptJSON = `{"matched_store_id":1,"store_name":"Costco","receipt_date":null,"lines":[` +
		`{"cart_item_id":10,"confidence":0.97,"description":"571542 LEMON JUICE","quantity":null,"total_price_cents":999,"item_price_cents":null},` +
		`{"cart_item_id":11,"confidence":0.95,"description":"2x LEMON JUICE 4.99 9.98","quantity":2,"total_price_cents":998,"item_price_cents":499}]}`

	var capturedPrompt string
	c := NewClassifier()
	c.HTTPClient = &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			b, _ := io.ReadAll(r.Body)
			capturedPrompt = string(b)
			body := `{"choices":[{"message":{"content":` + strconvQuote(receiptJSON) + `}}]}`
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(body)),
			}, nil
		}),
	}
	cfg := Config{Provider: "openai", ReceiptModel: "vision-model", BaseURL: "http://llm.test"}
	got, err := c.ParseReceipt(context.Background(), cfg, []ReceiptImage{{MIMEType: "image/jpeg", Data: []byte("x")}}, ReceiptParseInput{
		CurrencyCode: "USD",
		Stores:       []ReceiptStore{{ID: 1, Name: "Costco"}},
		CartItems: []ReceiptCartItem{
			{CartItemID: 10, ProductName: "Juice, Lemon", Quantity: 2},
			{CartItemID: 11, ProductName: "Juice, Lemon"}, // cart quantity intentionally irrelevant for line 2
		},
	})
	if err != nil {
		t.Fatalf("ParseReceipt failed: %v", err)
	}
	if len(got.Lines) != 2 {
		t.Fatalf("expected 2 lines, got %d", len(got.Lines))
	}

	// A single printed price with no printed quantity is a line total, not an item price.
	noQty := got.Lines[0]
	if noQty.Quantity != nil {
		t.Fatalf("expected missing printed quantity to stay null, got %v", *noQty.Quantity)
	}
	if noQty.TotalPriceCents == nil || *noQty.TotalPriceCents != 999 {
		t.Fatalf("expected total_price_cents=999, got %+v", noQty.TotalPriceCents)
	}
	if noQty.ItemPriceCents != nil {
		t.Fatalf("expected no item price fallback without a printed quantity, got %v", *noQty.ItemPriceCents)
	}

	// An explicit printed quantity preserves the printed item price.
	withQty := got.Lines[1]
	if withQty.Quantity == nil || *withQty.Quantity != 2 {
		t.Fatalf("expected printed quantity 2, got %+v", withQty.Quantity)
	}
	if withQty.ItemPriceCents == nil || *withQty.ItemPriceCents != 499 {
		t.Fatalf("expected explicit item price 499, got %+v", withQty.ItemPriceCents)
	}
	if withQty.TotalPriceCents == nil || *withQty.TotalPriceCents != 998 {
		t.Fatalf("expected total 998, got %+v", withQty.TotalPriceCents)
	}

	for _, want := range []string{
		"ONLY when a quantity is printed",
		"Never copy quantity from the provided cart items",
		"single price with no printed quantity",
		"2x LEMON JUICE 4.99 9.98",
	} {
		if !strings.Contains(capturedPrompt, want) {
			t.Fatalf("expected receipt prompt to contain %q", want)
		}
	}
}

func TestParseReceiptItemDiscountsAndCostcoFallback(t *testing.T) {
	prompt := buildReceiptPrompt(ReceiptParseInput{CurrencyCode: "USD"})
	for _, want := range []string{
		"discount_cents",
		"0000406416 /1726089",
		"PRE-discount",
		"basket-level",
	} {
		if !strings.Contains(prompt, want) {
			t.Fatalf("expected receipt prompt to contain %q", want)
		}
	}

	makeClassifier := func(payload string) *Classifier {
		c := NewClassifier()
		c.HTTPClient = &http.Client{
			Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
				body := `{"choices":[{"message":{"content":` + strconvQuote(payload) + `}}]}`
				return &http.Response{
					StatusCode: http.StatusOK,
					Header:     http.Header{"Content-Type": []string{"application/json"}},
					Body:       io.NopCloser(strings.NewReader(body)),
				}, nil
			}),
		}
		return c
	}

	cfg := Config{Provider: "openai", ReceiptModel: "vision-model", BaseURL: "http://llm.test"}
	imgs := []ReceiptImage{{MIMEType: "image/jpeg", Data: []byte("x")}}
	input := ReceiptParseInput{
		CurrencyCode: "USD",
		Stores:       []ReceiptStore{{ID: 1, Name: "Costco"}},
		CartItems: []ReceiptCartItem{
			{CartItemID: 10, ProductName: "Coffee, KS House", Quantity: 1},
			{CartItemID: 11, ProductName: "Juice, Lemon", Quantity: 2},
			{CartItemID: 12, ProductName: "Milk, Whole", Quantity: 1},
		},
	}

	t.Run("costco discount_cents extraction nets single-price line without setting item_price_cents", func(t *testing.T) {
		c := makeClassifier(`{"matched_store_id":1,"store_name":"Costco","receipt_date":"2026-12-16","lines":[` +
			`{"cart_item_id":10,"confidence":0.96,"description":"1726089 KS HOUSE","quantity":null,"total_price_cents":1799,"item_price_cents":null,"discount_cents":500}]}`)
		got, err := c.ParseReceipt(context.Background(), cfg, imgs, input)
		if err != nil {
			t.Fatalf("ParseReceipt failed: %v", err)
		}
		if len(got.Lines) != 1 || len(got.UnmatchedLineIndices) != 0 {
			t.Fatalf("expected 1 matched line, got lines=%+v unmatched=%v", got.Lines, got.UnmatchedLineIndices)
		}
		line := got.Lines[0]
		if line.TotalPriceCents == nil || *line.TotalPriceCents != 1299 {
			t.Fatalf("expected net total_price_cents=1299, got %+v", line.TotalPriceCents)
		}
		if line.ItemPriceCents != nil {
			t.Fatalf("expected item_price_cents=nil when quantity absent, got %+v", line.ItemPriceCents)
		}
		if line.DiscountCents == nil || *line.DiscountCents != 500 {
			t.Fatalf("expected discount_cents=500, got %+v", line.DiscountCents)
		}
	})

	for _, tc := range []struct {
		name        string
		rebatePrice int
	}{
		{name: "stray costco rebate with negative price (-500)", rebatePrice: -500},
		{name: "stray costco rebate with positive price (500)", rebatePrice: 500},
	} {
		t.Run(tc.name, func(t *testing.T) {
			payload := fmt.Sprintf(`{"matched_store_id":1,"store_name":"Costco","receipt_date":null,"lines":[`+
				`{"cart_item_id":10,"confidence":0.95,"description":"1726089 KS HOUSE","quantity":null,"total_price_cents":1799,"item_price_cents":null},`+
				`{"cart_item_id":null,"confidence":0.1,"description":"0000406416 /1726089","quantity":null,"total_price_cents":%d,"item_price_cents":null},`+
				`{"cart_item_id":null,"confidence":0.2,"description":"1067610 ORG EGGNOG","quantity":null,"total_price_cents":799,"item_price_cents":null}]}`, tc.rebatePrice)
			got, err := makeClassifier(payload).ParseReceipt(context.Background(), cfg, imgs, input)
			if err != nil {
				t.Fatalf("ParseReceipt failed: %v", err)
			}
			if len(got.Lines) != 2 {
				t.Fatalf("expected stray rebate line dropped leaving 2 lines, got %d (%+v)", len(got.Lines), got.Lines)
			}
			if got.Lines[0].TotalPriceCents == nil || *got.Lines[0].TotalPriceCents != 1299 {
				t.Fatalf("expected folded net total 1299, got %+v", got.Lines[0])
			}
			if got.Lines[0].DiscountCents == nil || *got.Lines[0].DiscountCents != 500 {
				t.Fatalf("expected folded discount_cents=500, got %+v", got.Lines[0])
			}
			if got.Lines[0].ItemPriceCents != nil {
				t.Fatalf("expected item_price_cents to remain nil, got %+v", got.Lines[0].ItemPriceCents)
			}
			if len(got.UnmatchedLineIndices) != 1 || got.UnmatchedLineIndices[0] != 1 {
				t.Fatalf("expected unmatched_line_indices=[1] after dropping stray line, got %v", got.UnmatchedLineIndices)
			}
		})
	}

	t.Run("duplicate stray costco rebate line does not double-subtract", func(t *testing.T) {
		payload := `{"matched_store_id":1,"store_name":"Costco","receipt_date":null,"lines":[` +
			`{"cart_item_id":10,"confidence":0.95,"description":"1726089 KS HOUSE","quantity":null,"total_price_cents":1799,"item_price_cents":null,"discount_cents":500},` +
			`{"cart_item_id":null,"confidence":0.1,"description":"E 0000406416 /1726089","quantity":null,"total_price_cents":-500,"item_price_cents":null}]}`
		got, err := makeClassifier(payload).ParseReceipt(context.Background(), cfg, imgs, input)
		if err != nil {
			t.Fatalf("ParseReceipt failed: %v", err)
		}
		if len(got.Lines) != 1 {
			t.Fatalf("expected duplicate stray line dropped, got %+v", got.Lines)
		}
		if got.Lines[0].TotalPriceCents == nil || *got.Lines[0].TotalPriceCents != 1299 || got.Lines[0].DiscountCents == nil || *got.Lines[0].DiscountCents != 500 {
			t.Fatalf("expected no double subtraction (net 1299, discount 500), got %+v", got.Lines[0])
		}
	})

	t.Run("multi-quantity discount recomputes net total and item price and clamps at zero", func(t *testing.T) {
		payload := `{"matched_store_id":1,"store_name":"Costco","receipt_date":null,"lines":[` +
			`{"cart_item_id":11,"confidence":0.95,"description":"2x LEMON JUICE 4.99 9.98","quantity":2,"total_price_cents":998,"item_price_cents":499,"discount_cents":100},` +
			`{"cart_item_id":12,"confidence":0.9,"description":"1/2 GAL MILK","quantity":null,"total_price_cents":400,"item_price_cents":null,"discount_cents":500},` +
			`{"cart_item_id":null,"confidence":0.3,"description":"BANANAS","quantity":1,"total_price_cents":null,"item_price_cents":-5}]}`
		got, err := makeClassifier(payload).ParseReceipt(context.Background(), cfg, imgs, input)
		if err != nil {
			t.Fatalf("ParseReceipt failed: %v", err)
		}
		if len(got.Lines) != 3 {
			t.Fatalf("expected 3 lines (1/2 GAL MILK not treated as rebate), got %+v", got.Lines)
		}
		if got.Lines[0].TotalPriceCents == nil || *got.Lines[0].TotalPriceCents != 898 || got.Lines[0].ItemPriceCents == nil || *got.Lines[0].ItemPriceCents != 449 || got.Lines[0].DiscountCents == nil || *got.Lines[0].DiscountCents != 100 {
			t.Fatalf("unexpected multi-qty discounted line: %+v", got.Lines[0])
		}
		if got.Lines[1].TotalPriceCents == nil || *got.Lines[1].TotalPriceCents != 0 || got.Lines[1].DiscountCents == nil || *got.Lines[1].DiscountCents != 400 {
			t.Fatalf("expected zero-clamped net price and clamped discount=400, got %+v", got.Lines[1])
		}
		if got.Lines[2].ItemPriceCents != nil || got.Lines[2].TotalPriceCents != nil || got.Lines[2].DiscountCents != nil {
			t.Fatalf("expected normal negative price cleared without affecting other lines, got %+v", got.Lines[2])
		}
	})
}

func TestParseReceiptUnconfigured(t *testing.T) {
	c := NewClassifier()
	got, err := c.ParseReceipt(context.Background(), Config{}, nil, ReceiptParseInput{})
	if err != nil || got != nil {
		t.Fatalf("expected (nil, nil) when unconfigured, got (%+v, %v)", got, err)
	}
}

func strconvQuote(s string) string {
	b, _ := json.Marshal(s)
	return string(b)
}

func extractReclassifyPromptItems(t *testing.T, r *http.Request) []ReclassifyInput {
	t.Helper()
	var reqBody struct {
		Messages []struct {
			Role    string `json:"role"`
			Content string `json:"content"`
		} `json:"messages"`
	}
	if err := json.NewDecoder(r.Body).Decode(&reqBody); err != nil {
		t.Fatalf("decode openai request: %v", err)
	}
	if len(reqBody.Messages) < 2 {
		t.Fatalf("expected user prompt message, got %d messages", len(reqBody.Messages))
	}
	content := reqBody.Messages[1].Content
	const marker = "Products to standardize: "
	idx := strings.Index(content, marker)
	if idx < 0 {
		t.Fatalf("prompt missing marker %q", marker)
	}
	var items []ReclassifyInput
	if err := json.Unmarshal([]byte(content[idx+len(marker):]), &items); err != nil {
		t.Fatalf("unmarshal prompt items: %v", err)
	}
	return items
}

func mockOpenAIReclassifyResp(items []ReclassifyInput) *http.Response {
	type outItem struct {
		ProductID     int64  `json:"product_id"`
		SuggestedName string `json:"suggested_name"`
	}
	out := make([]outItem, 0, len(items))
	for _, it := range items {
		out = append(out, outItem{
			ProductID:     it.ProductID,
			SuggestedName: "Std, " + it.CurrentName,
		})
	}
	inner, _ := json.Marshal(map[string]any{"items": out})
	outer, _ := json.Marshal(map[string]any{
		"choices": []map[string]any{
			{"message": map[string]string{"content": string(inner)}},
		},
	})
	return &http.Response{
		StatusCode: http.StatusOK,
		Header:     http.Header{"Content-Type": []string{"application/json"}},
		Body:       io.NopCloser(strings.NewReader(string(outer))),
	}
}

func TestReclassifyNamesSubBatchingAndTimeoutRecovery(t *testing.T) {
	c := NewClassifier()
	if c.HTTPClient.Timeout != 120*time.Second {
		t.Fatalf("expected default timeout 120s, got %v", c.HTTPClient.Timeout)
	}

	cfg := Config{Provider: "openai", Model: "openrouter/auto", BaseURL: "http://llm.test/v1", APIKey: "k"}

	// 1. Bounded sub-batching: 12 items -> sub-batches of 5, 5, 2 in order.
	inputs12 := make([]ReclassifyInput, 12)
	for i := range inputs12 {
		inputs12[i] = ReclassifyInput{
			ProductID:   int64(i + 1),
			CurrentName: fmt.Sprintf("Item %d", i+1),
		}
	}
	var batchSizes []int
	c.HTTPClient = &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			items := extractReclassifyPromptItems(t, r)
			batchSizes = append(batchSizes, len(items))
			return mockOpenAIReclassifyResp(items), nil
		}),
	}
	got12, err := c.ReclassifyNames(context.Background(), cfg, inputs12, nil, nil)
	if err != nil {
		t.Fatalf("ReclassifyNames(12) failed: %v", err)
	}
	if len(batchSizes) != 3 || batchSizes[0] != 5 || batchSizes[1] != 5 || batchSizes[2] != 2 {
		t.Fatalf("expected sub-batch sizes [5 5 2], got %v", batchSizes)
	}
	if len(got12) != 12 {
		t.Fatalf("expected 12 suggestions, got %d", len(got12))
	}
	for i, s := range got12 {
		wantID := int64(i + 1)
		wantName := fmt.Sprintf("Std, Item %d", i+1)
		if s.ProductID != wantID || s.SuggestedName != wantName || s.Error != "" {
			t.Fatalf("unexpected suggestion[%d]: %+v", i, s)
		}
	}

	// 2. Timeout on multi-item batch splits in half; persistent single-item timeout yields per-item error.
	inputs4 := inputs12[:4]
	var splitSizes []int
	c.HTTPClient = &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			items := extractReclassifyPromptItems(t, r)
			splitSizes = append(splitSizes, len(items))
			// Simulate timeout for any batch > 2, and for item 3 even when isolated.
			if len(items) > 2 {
				return nil, context.DeadlineExceeded
			}
			for _, it := range items {
				if it.ProductID == 3 {
					return nil, context.DeadlineExceeded
				}
			}
			return mockOpenAIReclassifyResp(items), nil
		}),
	}
	gotSplit, err := c.ReclassifyNames(context.Background(), cfg, inputs4, nil, nil)
	if err != nil {
		t.Fatalf("ReclassifyNames split recovery failed: %v", err)
	}
	if len(gotSplit) != 4 {
		t.Fatalf("expected 4 suggestions, got %d", len(gotSplit))
	}
	if gotSplit[0].SuggestedName != "Std, Item 1" || gotSplit[0].Error != "" {
		t.Fatalf("expected item 1 recovered, got %+v", gotSplit[0])
	}
	if gotSplit[1].SuggestedName != "Std, Item 2" || gotSplit[1].Error != "" {
		t.Fatalf("expected item 2 recovered, got %+v", gotSplit[1])
	}
	if gotSplit[2].SuggestedName != "Item 3" || gotSplit[2].Error != "classification timed out" {
		t.Fatalf("expected item 3 per-item timeout fallback, got %+v", gotSplit[2])
	}
	if gotSplit[3].SuggestedName != "Std, Item 4" || gotSplit[3].Error != "" {
		t.Fatalf("expected item 4 recovered, got %+v", gotSplit[3])
	}

	// 3. Caller context cancellation propagates immediately without splitting.
	cancelCalls := 0
	ctx, cancel := context.WithCancel(context.Background())
	c.HTTPClient = &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			cancelCalls++
			cancel()
			return nil, context.DeadlineExceeded
		}),
	}
	if _, err := c.ReclassifyNames(ctx, cfg, inputs4, nil, nil); err == nil {
		t.Fatalf("expected error when caller context is canceled")
	}
	if cancelCalls != 1 {
		t.Fatalf("expected 1 call before stopping on canceled context, got %d", cancelCalls)
	}

	// 4. Non-timeout provider error propagates immediately without splitting.
	errCalls := 0
	c.HTTPClient = &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			errCalls++
			return nil, errors.New("connection refused")
		}),
	}
	if _, err := c.ReclassifyNames(context.Background(), cfg, inputs4, nil, nil); err == nil {
		t.Fatalf("expected error on non-timeout provider failure")
	}
	if errCalls != 1 {
		t.Fatalf("expected 1 call on non-timeout failure, got %d", errCalls)
	}
}

func TestClassifierTransientRetriesOn429And503(t *testing.T) {
	t.Run("503 followed by 200 recovers transparently for classification and receipt", func(t *testing.T) {
		var delays []time.Duration
		attempts := 0
		c := NewClassifier()
		c.sleepFn = func(ctx context.Context, d time.Duration) error {
			delays = append(delays, d)
			return nil
		}
		c.HTTPClient = &http.Client{
			Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
				attempts++
				b, _ := io.ReadAll(r.Body)
				if len(b) == 0 {
					t.Fatalf("expected non-empty request body on attempt %d", attempts)
				}
				if attempts == 1 {
					return &http.Response{
						StatusCode: http.StatusServiceUnavailable,
						Header:     http.Header{},
						Body:       io.NopCloser(strings.NewReader(`{"error":"model busy"}`)),
					}, nil
				}
				return &http.Response{
					StatusCode: http.StatusOK,
					Header:     http.Header{"Content-Type": []string{"application/json"}},
					Body:       io.NopCloser(strings.NewReader(`{"candidates":[{"content":{"parts":[{"text":"{\"product_name\":\"Milk, Whole\"}"}]}}]}`)),
				}, nil
			}),
		}

		cfg := Config{Provider: "gemini", Model: "gemini-flash-lite-latest", APIKey: "k", BaseURL: "https://gemini.test"}
		got, err := c.Classify(context.Background(), cfg, "Whole Milk", "1 gal", nil)
		if err != nil {
			t.Fatalf("expected recovery after 503, got err: %v", err)
		}
		if got == nil || got.ProductName != "Milk, Whole" {
			t.Fatalf("unexpected classification: %+v", got)
		}
		if attempts != 2 || len(delays) != 1 || delays[0] != time.Second {
			t.Fatalf("expected 2 attempts and [1s] delay, got attempts=%d delays=%v", attempts, delays)
		}

		// Receipt parsing also retries on 503 with fresh body
		attempts = 0
		delays = nil
		c.HTTPClient = &http.Client{
			Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
				attempts++
				b, _ := io.ReadAll(r.Body)
				if !strings.Contains(string(b), "cmVjZWlwdA==") {
					t.Fatalf("expected receipt payload intact on attempt %d", attempts)
				}
				if attempts == 1 {
					return &http.Response{
						StatusCode: http.StatusTooManyRequests,
						Header:     http.Header{"Retry-After": []string{"2"}},
						Body:       io.NopCloser(strings.NewReader(`rate limit`)),
					}, nil
				}
				return &http.Response{
					StatusCode: http.StatusOK,
					Header:     http.Header{"Content-Type": []string{"application/json"}},
					Body:       io.NopCloser(strings.NewReader(`{"candidates":[{"content":{"parts":[{"text":"{\"matched_store_id\":null,\"store_name\":\"Market\",\"receipt_date\":null,\"lines\":[]}"}]}}]}`)),
				}, nil
			}),
		}
		cfg.ReceiptModel = "gemini-flash-latest"
		rOut, err := c.ParseReceipt(context.Background(), cfg, []ReceiptImage{{MIMEType: "image/jpeg", Data: []byte("receipt")}}, ReceiptParseInput{CurrencyCode: "USD"})
		if err != nil {
			t.Fatalf("expected receipt recovery after 429, got %v", err)
		}
		if rOut.StoreName != "Market" || attempts != 2 || len(delays) != 1 || delays[0] != 2*time.Second {
			t.Fatalf("unexpected receipt retry result: out=%+v attempts=%d delays=%v", rOut, attempts, delays)
		}
	})

	t.Run("persistent 503 stops after 3 attempts and respects Retry-After clamp", func(t *testing.T) {
		var delays []time.Duration
		attempts := 0
		c := NewClassifier()
		c.sleepFn = func(ctx context.Context, d time.Duration) error {
			delays = append(delays, d)
			return nil
		}
		c.HTTPClient = &http.Client{
			Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
				attempts++
				return &http.Response{
					StatusCode: http.StatusServiceUnavailable,
					Header:     http.Header{"Retry-After": []string{"30"}},
					Body:       io.NopCloser(strings.NewReader(`busy`)),
				}, nil
			}),
		}
		cfg := Config{Provider: "openai", Model: "gpt-4o-mini", APIKey: "k", BaseURL: "https://openai.test/v1"}
		_, err := c.Classify(context.Background(), cfg, "Milk", "1 gal", nil)
		if err == nil {
			t.Fatalf("expected error after persistent 503")
		}
		var provErr *ProviderError
		if !errors.As(err, &provErr) || provErr.StatusCode != http.StatusServiceUnavailable {
			t.Fatalf("expected ProviderError 503, got %v", err)
		}
		if attempts != 3 || len(delays) != 2 || delays[0] != 5*time.Second || delays[1] != 5*time.Second {
			t.Fatalf("expected 3 attempts with clamped [5s 5s] delays, got attempts=%d delays=%v", attempts, delays)
		}
	})

	t.Run("401 does not retry and canceled context aborts backoff", func(t *testing.T) {
		attempts := 0
		c := NewClassifier()
		c.sleepFn = func(ctx context.Context, d time.Duration) error {
			t.Fatalf("sleep should not be called on 401")
			return nil
		}
		c.HTTPClient = &http.Client{
			Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
				attempts++
				return &http.Response{
					StatusCode: http.StatusUnauthorized,
					Header:     http.Header{},
					Body:       io.NopCloser(strings.NewReader(`bad key`)),
				}, nil
			}),
		}
		cfg := Config{Provider: "anthropic", Model: "claude-3-5-haiku-latest", APIKey: "bad", BaseURL: "https://anth.test"}
		if _, err := c.Classify(context.Background(), cfg, "Milk", "1 gal", nil); err == nil {
			t.Fatalf("expected 401 error")
		}
		if attempts != 1 {
			t.Fatalf("expected 1 attempt on 401, got %d", attempts)
		}

		// Canceled context during sleep stops immediately.
		ctx, cancel := context.WithCancel(context.Background())
		c2 := NewClassifier()
		c2.sleepFn = func(sctx context.Context, d time.Duration) error {
			cancel()
			return sctx.Err()
		}
		c2Calls := 0
		c2.HTTPClient = &http.Client{
			Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
				c2Calls++
				return &http.Response{
					StatusCode: http.StatusServiceUnavailable,
					Header:     http.Header{},
					Body:       io.NopCloser(strings.NewReader(`busy`)),
				}, nil
			}),
		}
		_, err := c2.Classify(ctx, cfg, "Milk", "1 gal", nil)
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("expected context.Canceled, got %v", err)
		}
		if c2Calls != 1 {
			t.Fatalf("expected 1 attempt before cancel aborted backoff, got %d", c2Calls)
		}
	})
}

func TestConnectionProbesAcrossProvidersAndSanitization(t *testing.T) {
	providers := []string{"anthropic", "openai", "gemini", "openai-compatible"}
	for _, provider := range providers {
		provider := provider
		t.Run(provider, func(t *testing.T) {
			var capturedHeader string
			var capturedBody string
			c := NewClassifier()
			c.HTTPClient = &http.Client{
				Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
					b, _ := io.ReadAll(r.Body)
					capturedBody = string(b)
					if provider == "gemini" {
						capturedHeader = r.Header.Get("x-goog-api-key")
					}
					var respBody string
					switch provider {
					case "anthropic":
						respBody = `{"content":[{"text":"{\"ok\":true}"}]}`
					case "gemini":
						respBody = `{"candidates":[{"content":{"parts":[{"text":"{\"ok\":true}"}]}}]}`
					default:
						respBody = `{"choices":[{"message":{"content":"{\"ok\":true}"}}]}`
					}
					return &http.Response{
						StatusCode: http.StatusOK,
						Header:     http.Header{"Content-Type": []string{"application/json"}},
						Body:       io.NopCloser(strings.NewReader(respBody)),
					}, nil
				}),
			}
			cfg := Config{Provider: provider, Model: "text-model", ReceiptModel: "vision-model", APIKey: "secret-key", BaseURL: "http://llm.test"}
			if err := c.TestClassification(context.Background(), cfg); err != nil {
				t.Fatalf("TestClassification(%s) failed: %v", provider, err)
			}
			if provider == "gemini" && capturedHeader != "secret-key" {
				t.Fatalf("expected x-goog-api-key header, got %q", capturedHeader)
			}

			if err := c.TestReceiptVision(context.Background(), cfg); err != nil {
				t.Fatalf("TestReceiptVision(%s) failed: %v", provider, err)
			}
			if !strings.Contains(capturedBody, "iVBORw0KGgo") {
				t.Fatalf("expected embedded 1x1 PNG base64 in vision probe payload")
			}
		})
	}

	// Probes are fail-fast (no retries on 503) and SanitizeProbeError strips secrets/URLs.
	attempts := 0
	c := NewClassifier()
	c.HTTPClient = &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			attempts++
			return &http.Response{
				StatusCode: http.StatusServiceUnavailable,
				Header:     http.Header{},
				Body:       io.NopCloser(strings.NewReader(`secret-key https://internal.example.com/v1`)),
			}, nil
		}),
	}
	err := c.TestClassification(context.Background(), Config{Provider: "gemini", Model: "m", APIKey: "secret-key", BaseURL: "https://internal.example.com"})
	if attempts != 1 {
		t.Fatalf("expected fail-fast probe with 1 attempt, got %d", attempts)
	}
	sanitized := SanitizeProbeError(err)
	if strings.Contains(sanitized, "secret-key") || strings.Contains(sanitized, "internal.example.com") {
		t.Fatalf("sanitized error leaked sensitive info: %q", sanitized)
	}
	if sanitized != "Provider model is temporarily busy (try again shortly)" {
		t.Fatalf("unexpected sanitized error: %q", sanitized)
	}
}

func TestBuildPromptsRespectLanguageAndAutoMode(t *testing.T) {
	items := []ReclassifyInput{{ProductID: 1, CurrentName: "Bio Vollmilch"}}
	cats := []CategoryOption{{ID: 1, Name: "Lebensmittel"}}

	cases := []struct {
		lang       string
		wantSubstr string
		notSubstr  string
	}{
		{"de", "German (de)", "Kirkland Signature"},
		{"fr", "French (fr)", "Kirkland Signature"},
		{"es", "Spanish (es)", "Kirkland Signature"},
		{"nl", "Dutch (nl)", "Kirkland Signature"},
		{"it", "Italian (it)", "Kirkland Signature"},
		{"pt-BR", "Brazilian Portuguese (pt-BR)", "Kirkland Signature"},
		{"pl", "Polish (pl)", "Kirkland Signature"},
		{"sv", "Swedish (sv)", "Kirkland Signature"},
		{"nb", "Norwegian Bokmål (nb)", "Kirkland Signature"},
		{"da", "Danish (da)", "Kirkland Signature"},
		{"fi", "Finnish (fi)", "Kirkland Signature"},
		{"cs", "Czech (cs)", "Kirkland Signature"},
		{"ja", "Japanese (ja)", "Title Case"},
		{"zh-CN", "Simplified Chinese (zh-CN)", "Title Case"},
		{"zh-TW", "Traditional Chinese (zh-TW)", "Title Case"},
		{"ko", "Korean (ko)", "Title Case"},
		{"tr", "Turkish (tr)", "Kirkland Signature"},
		{"en", "English (en)", "Alnatura"},
		{"", "Do NOT translate product names into English", "German (de)"},
	}
	for _, tc := range cases {
		classifyPrompt := buildPromptWithContext("Bio Vollmilch", "1 l", cats, ClassifyContext{Language: tc.lang})
		if !strings.Contains(classifyPrompt, tc.wantSubstr) {
			t.Errorf("classify lang=%q missing %q in prompt", tc.lang, tc.wantSubstr)
		}
		if strings.Contains(classifyPrompt, tc.notSubstr) {
			t.Errorf("classify lang=%q unexpectedly contained %q", tc.lang, tc.notSubstr)
		}

		reclassifyPrompt := buildReclassifyPrompt(items, nil, nil, tc.lang)
		if !strings.Contains(reclassifyPrompt, tc.wantSubstr) {
			t.Errorf("reclassify lang=%q missing %q in prompt", tc.lang, tc.wantSubstr)
		}
		if strings.Contains(reclassifyPrompt, tc.notSubstr) {
			t.Errorf("reclassify lang=%q unexpectedly contained %q", tc.lang, tc.notSubstr)
		}
	}

	// Verify ReclassifyNamesWithLanguage sends localized prompt through the classifier.
	var capturedPrompt string
	c := NewClassifier()
	c.HTTPClient = &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			var body struct {
				Messages []struct {
					Content string `json:"content"`
				} `json:"messages"`
			}
			_ = json.NewDecoder(r.Body).Decode(&body)
			if len(body.Messages) > 1 {
				capturedPrompt = body.Messages[1].Content
			}
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(`{"choices":[{"message":{"content":"{\"items\":[{\"product_id\":1,\"suggested_name\":\"Milch, Voll\"}]}"}}]}`)),
			}, nil
		}),
	}
	out, err := c.ReclassifyNamesWithLanguage(context.Background(), Config{Provider: "openai", Model: "gpt-4o-mini"}, items, nil, nil, "de")
	if err != nil {
		t.Fatalf("ReclassifyNamesWithLanguage: %v", err)
	}
	if len(out) != 1 || out[0].SuggestedName != "Milch, Voll" {
		t.Fatalf("unexpected suggestions: %+v", out)
	}
	if !strings.Contains(capturedPrompt, "German (de)") {
		t.Fatalf("expected German (de) in sent prompt, got: %s", capturedPrompt)
	}
}

func TestMultilingualReceiptPromptCommaDecimalsAndUnitAliases(t *testing.T) {
	promptDE := buildReceiptPrompt(ReceiptParseInput{CurrencyCode: "EUR", Language: "de"})
	if !strings.Contains(promptDE, "Household language: German (de)") {
		t.Fatalf("expected household language line in receipt prompt, got: %s", promptDE)
	}
	if !strings.Contains(promptDE, "10,99") || !strings.Contains(promptDE, "1,44 kg") {
		t.Fatalf("expected comma-decimal guidance in receipt prompt")
	}

	promptAuto := buildReceiptPrompt(ReceiptParseInput{CurrencyCode: "EUR", Language: ""})
	if strings.Contains(promptAuto, "Household language:") {
		t.Fatalf("did not expect Household language line when auto")
	}
	if !strings.Contains(promptAuto, "10,99") {
		t.Fatalf("expected comma-decimal guidance even in auto mode")
	}

	// parseFlexibleFloat accepts unambiguous comma decimals and rejects ambiguous strings.
	if v, ok := parseFlexibleFloat(json.RawMessage(`"1,44"`)); !ok || v != 1.44 {
		t.Fatalf("expected 1.44 for \"1,44\", got (%v, %v)", v, ok)
	}
	if v, ok := parseFlexibleFloat(json.RawMessage(`"2,5"`)); !ok || v != 2.5 {
		t.Fatalf("expected 2.5 for \"2,5\", got (%v, %v)", v, ok)
	}
	for _, bad := range []string{`"1,234.56"`, `"1,2,3"`} {
		if v, ok := parseFlexibleFloat(json.RawMessage(bad)); ok {
			t.Fatalf("expected rejection for ambiguous %s, got %v", bad, v)
		}
	}

	// Tier 1 receipt unit abbreviations normalize to canonical units.
	unitCases := map[string]string{
		"Stk.":      "ct",
		"St.":       "ct",
		"Stück":     "ct",
		"stck":      "ct",
		"pce":       "ct",
		"pièce":     "ct",
		"ud.":       "ct",
		"uds":       "ct",
		"unidad":    "ct",
		"stuks":     "ct",
		"stuk":      "ct",
		"Gramm":     "g",
		"gr.":       "g",
		"Kilogramm": "kg",
		"kilo":      "kg",
		"Litro":     "l",
		"mililitro": "ml",
		"Zentimeter": "cm",
		"mètre":     "m",
	}
	for raw, want := range unitCases {
		if got := normalizeReceiptMeasurementUnit(raw); got != want {
			t.Errorf("normalizeReceiptMeasurementUnit(%q) = %q, want %q", raw, got, want)
		}
	}
}
