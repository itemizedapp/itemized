package api

import (
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"itemized/internal/db"
	"itemized/internal/llm"
	"itemized/internal/upc"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestHouseholdLanguageUsedForUPCAndLLMAndReceipt(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer conn.Close()

	srv := NewServer(conn, nil)
	h := srv.Handler()

	// Setup admin user and set personal language to French ("fr").
	setupRec := doAPICall(t, h, http.MethodPost, "/api/auth/setup", map[string]any{
		"email": "admin@example.com", "password": "password123",
	}, "")
	if setupRec.Code != http.StatusCreated {
		t.Fatalf("setup = %d: %s", setupRec.Code, setupRec.Body.String())
	}
	tok := loginBearer(t, h, "admin@example.com", "password123")
	if rec := doAPICall(t, h, http.MethodPatch, "/api/auth/account", map[string]any{"language": "fr"}, tok); rec.Code != http.StatusOK {
		t.Fatalf("set user language fr = %d: %s", rec.Code, rec.Body.String())
	}

	// Mock OpenFoodFacts returning English default + German + French localized names.
	srv.UPC = &upc.Client{
		BaseURL: "https://off.test",
		HTTPClient: &http.Client{
			Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
				return &http.Response{
					StatusCode: http.StatusOK,
					Header:     http.Header{"Content-Type": []string{"application/json"}},
					Body: io.NopCloser(strings.NewReader(`{
						"status": 1,
						"product": {
							"product_name": "Organic Whole Milk",
							"product_name_de": "Bio Vollmilch",
							"product_name_fr": "Lait entier bio",
							"generic_name": "Whole milk",
							"generic_name_de": "Vollmilch",
							"generic_name_fr": "Lait entier",
							"brands": "Hof",
							"product_type": "food"
						}
					}`)),
				}, nil
			}),
		},
	}

	// Mock OpenAI-compatible LLM endpoint capturing prompts.
	var lastPrompt string
	llmSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Messages []struct {
				Content any `json:"content"`
			} `json:"messages"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		for _, m := range body.Messages {
			switch c := m.Content.(type) {
			case string:
				lastPrompt = c
			case []any:
				for _, part := range c {
					if mp, ok := part.(map[string]any); ok && mp["type"] == "text" {
						if txt, ok := mp["text"].(string); ok {
							lastPrompt = txt
						}
					}
				}
			}
		}
		w.Header().Set("Content-Type", "application/json")
		if strings.Contains(lastPrompt, "grocery receipt parser") {
			_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"{\"matched_store_id\":null,\"store_name\":\"Rewe\",\"receipt_date\":\"2026-12-22\",\"lines\":[]}"}}]}`))
		} else if strings.Contains(lastPrompt, "standardizing product names") {
			_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"{\"items\":[{\"product_id\":1,\"suggested_name\":\"Milch, Voll\"}]}"}}]}`))
		} else {
			_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"{\"product_name\":\"Milch, Voll\",\"matched_product_id\":null,\"product_value\":1,\"product_unit_type\":\"volume\",\"product_unit\":\"l\",\"category_id\":null}"}}]}`))
		}
	}))
	defer llmSrv.Close()

	srv.LLMOverride = &llm.Config{
		Provider:     "openai-compatible",
		Model:        "test-model",
		ReceiptModel: "test-vision",
		BaseURL:      llmSrv.URL,
	}

	// Seed a category and product for reclassification test.
	catRec := doAPICall(t, h, http.MethodPost, "/api/categories", map[string]any{"name": "Lebensmittel"}, tok)
	if catRec.Code != http.StatusCreated {
		t.Fatalf("create category = %d: %s", catRec.Code, catRec.Body.String())
	}
	catID := int64(decodeMap(t, catRec)["category"].(map[string]any)["id"].(float64))
	locRec := doAPICall(t, h, http.MethodPost, "/api/locations", map[string]any{"name": "Kühlschrank"}, tok)
	if locRec.Code != http.StatusCreated {
		t.Fatalf("create location = %d: %s", locRec.Code, locRec.Body.String())
	}
	locID := int64(decodeMap(t, locRec)["location"].(map[string]any)["id"].(float64))
	prodRec := doAPICall(t, h, http.MethodPost, "/api/products", map[string]any{"name": "Bio Vollmilch", "category_id": catID, "default_location_id": locID}, tok)
	if prodRec.Code != http.StatusCreated {
		t.Fatalf("create product = %d: %s", prodRec.Code, prodRec.Body.String())
	}
	prodID := int64(decodeMap(t, prodRec)["product"].(map[string]any)["id"].(float64))

	// Case 1: Household default_language is unset (auto) while user language is "fr".
	// UPC lookup must use default English fields, NOT user's "fr".
	t.Setenv("DEFAULT_LANGUAGE", "")
	upcAuto := decodeMap(t, doAPICall(t, h, http.MethodPost, "/api/upc/lookup", map[string]any{"barcode": "4001234567890"}, tok))
	resAuto := upcAuto["result"].(map[string]any)
	if resAuto["title"] != "Hof Organic Whole Milk" {
		t.Fatalf("auto UPC lookup leaked user language: %+v", resAuto)
	}

	// LLM classify in auto mode must use auto preservation rule, NOT "French (fr)".
	_ = doAPICall(t, h, http.MethodPost, "/api/upc/classify", map[string]any{"title": "Bio Vollmilch"}, tok)
	if !strings.Contains(lastPrompt, "Do NOT translate product names into English") || strings.Contains(lastPrompt, "French (fr)") {
		t.Fatalf("auto classify prompt wrong: %s", lastPrompt)
	}

	// Case 2: Household default_language is "de" while user language is "fr".
	t.Setenv("DEFAULT_LANGUAGE", "de")
	upcDE := decodeMap(t, doAPICall(t, h, http.MethodPost, "/api/upc/lookup", map[string]any{"barcode": "4001234567890"}, tok))
	resDE := upcDE["result"].(map[string]any)
	if resDE["title"] != "Hof Bio Vollmilch" || resDE["description"] != "Vollmilch" {
		t.Fatalf("household de UPC lookup failed: %+v", resDE)
	}

	// LLM classify must use German (de), ignoring user's "fr".
	lastPrompt = ""
	rec := doAPICall(t, h, http.MethodPost, "/api/upc/classify", map[string]any{"title": "Bio Vollmilch"}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("classify = %d: %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(lastPrompt, "German (de)") || strings.Contains(lastPrompt, "French (fr)") {
		t.Fatalf("classify prompt did not follow household de: %s", lastPrompt)
	}

	// Bulk reclassify must use German (de), ignoring user's "fr".
	lastPrompt = ""
	rec = doAPICall(t, h, http.MethodPost, "/api/products/reclassify/suggest", map[string]any{"product_ids": []int64{prodID}}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("reclassify = %d: %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(lastPrompt, "German (de)") || strings.Contains(lastPrompt, "French (fr)") {
		t.Fatalf("reclassify prompt did not follow household de: %s", lastPrompt)
	}

	// Stage an item in the cart so match-receipt runs.
	cartRec := doAPICall(t, h, http.MethodPost, "/api/shopping/cart", map[string]any{"product_id": prodID, "quantity": 1}, tok)
	if cartRec.Code != http.StatusOK && cartRec.Code != http.StatusCreated {
		t.Fatalf("add cart item = %d: %s", cartRec.Code, cartRec.Body.String())
	}

	// Receipt match must include Household language: German (de), ignoring user's "fr".
	lastPrompt = ""
	var mpBuf bytes.Buffer
	mw := multipart.NewWriter(&mpBuf)
	fw, err := mw.CreateFormFile("files", "receipt.png")
	if err != nil {
		t.Fatal(err)
	}
	_, _ = fw.Write([]byte{0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 'I', 'H', 'D', 'R'})
	_ = mw.Close()

	req := httptest.NewRequest(http.MethodPost, "/api/shopping/cart/match-receipt", &mpBuf)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	req.Header.Set("Authorization", "Bearer "+tok)
	rr := httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusOK {
		t.Fatalf("match-receipt = %d: %s", rr.Code, rr.Body.String())
	}
	if !strings.Contains(lastPrompt, "Household language: German (de)") || strings.Contains(lastPrompt, "French (fr)") {
		t.Fatalf("receipt prompt did not follow household de: %s", lastPrompt)
	}
}
