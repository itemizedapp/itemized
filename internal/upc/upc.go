package upc

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"itemized/internal/domain"
)

const DefaultOpenFoodFactsURL = "https://world.openfoodfacts.org"

// maxLookupRedirects bounds how many redirect hops a lookup may follow.
const maxLookupRedirects = 5

var trustedOpenFactsDomains = []string{
	"openfoodfacts.org",
	"openbeautyfacts.org",
	"openproductsfacts.org",
	"openpetfoodfacts.org",
}

type LookupResult struct {
	Barcode     string `json:"barcode"`
	Title       string `json:"title"`
	Description string `json:"description,omitempty"`
	Measurement string `json:"measurement,omitempty"`
	Source      string `json:"source,omitempty"`
}

type Client struct {
	BaseURL    string
	HTTPClient *http.Client
}

func NewClient() *Client {
	return &Client{
		BaseURL: DefaultOpenFoodFactsURL,
		HTTPClient: &http.Client{
			Timeout:       8 * time.Second,
			CheckRedirect: checkRedirect(DefaultOpenFoodFactsURL),
		},
	}
}

// checkRedirect builds a redirect policy that follows at most maxLookupRedirects
// hops and only permits the configured base host or HTTPS hosts within the
// trusted Open Facts family.
func checkRedirect(baseURL string) func(*http.Request, []*http.Request) error {
	baseHost := ""
	if u, err := url.Parse(baseURL); err == nil {
		baseHost = strings.ToLower(u.Hostname())
	}
	return func(req *http.Request, via []*http.Request) error {
		if len(via) >= maxLookupRedirects {
			return fmt.Errorf("stopped after %d redirects", maxLookupRedirects)
		}
		if req == nil || req.URL == nil {
			return fmt.Errorf("redirect to invalid URL")
		}
		host := strings.ToLower(req.URL.Hostname())
		if host == "" {
			return fmt.Errorf("redirect to empty host")
		}
		if baseHost != "" && host == baseHost {
			return nil
		}
		if req.URL.Scheme == "https" && isTrustedOpenFactsHost(host) {
			return nil
		}
		return fmt.Errorf("redirect to untrusted host %q", host)
	}
}

func isTrustedOpenFactsHost(host string) bool {
	for _, domain := range trustedOpenFactsDomains {
		if host == domain || strings.HasSuffix(host, "."+domain) {
			return true
		}
	}
	return false
}

func sourceFromProductType(productType string) string {
	switch strings.ToLower(strings.TrimSpace(productType)) {
	case "food":
		return "OpenFoodFacts"
	case "beauty":
		return "OpenBeautyFacts"
	case "product":
		return "OpenProductsFacts"
	case "petfood":
		return "OpenPetFoodFacts"
	default:
		return ""
	}
}

func sourceFromHost(host string) string {
	host = strings.ToLower(host)
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	for _, domain := range trustedOpenFactsDomains {
		if host == domain || strings.HasSuffix(host, "."+domain) {
			switch domain {
			case "openfoodfacts.org":
				return "OpenFoodFacts"
			case "openbeautyfacts.org":
				return "OpenBeautyFacts"
			case "openproductsfacts.org":
				return "OpenProductsFacts"
			case "openpetfoodfacts.org":
				return "OpenPetFoodFacts"
			}
		}
	}
	return ""
}

type offResponse struct {
	Status  int             `json:"status"`
	Product json.RawMessage `json:"product"`
}

type offProduct struct {
	ProductName string `json:"product_name"`
	Brands      string `json:"brands"`
	GenericName string `json:"generic_name"`
	Quantity    string `json:"quantity"`
	Categories  string `json:"categories"`
	ProductType string `json:"product_type"`
}

func localizedString(raw map[string]any, key string) string {
	if raw == nil {
		return ""
	}
	if s, ok := raw[key].(string); ok {
		return strings.TrimSpace(s)
	}
	return ""
}

// Lookup queries OpenFoodFacts for the given retail barcode using default fields.
// Returns (nil, nil) when the barcode is not found.
func (c *Client) Lookup(ctx context.Context, barcode string) (*LookupResult, error) {
	return c.LookupWithLanguage(ctx, barcode, "")
}

// LookupWithLanguage queries OpenFoodFacts for the given retail barcode,
// preferring localized product_name_<lang> and generic_name_<lang> fields when
// lang normalizes to a supported Tier 1 language code.
func (c *Client) LookupWithLanguage(ctx context.Context, barcode, lang string) (*LookupResult, error) {
	barcode = strings.TrimSpace(barcode)
	if barcode == "" {
		return nil, nil
	}
	base := strings.TrimRight(c.BaseURL, "/")
	if base == "" {
		base = DefaultOpenFoodFactsURL
	}
	endpoint := fmt.Sprintf("%s/api/v2/product/%s.json?product_type=all", base, url.PathEscape(barcode))

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Itemized/1.0 (self-hosted inventory)")

	httpClient := c.HTTPClient
	if httpClient == nil {
		httpClient = &http.Client{
			Timeout:       8 * time.Second,
			CheckRedirect: checkRedirect(base),
		}
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotFound {
		return nil, nil
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("openfoodfacts returned %s", resp.Status)
	}

	var parsed offResponse
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return nil, err
	}
	if parsed.Status != 1 {
		return nil, nil
	}

	var prod offProduct
	if len(parsed.Product) > 0 {
		if err := json.Unmarshal(parsed.Product, &prod); err != nil {
			return nil, err
		}
	}
	var rawProd map[string]any
	normLang := ""
	if strings.TrimSpace(lang) != "" {
		if code, err := domain.NormalizeLanguageCode(lang); err == nil {
			normLang = code
		}
	}
	if normLang != "" && len(parsed.Product) > 0 {
		_ = json.Unmarshal(parsed.Product, &rawProd)
	}

	title := ""
	desc := ""
	if normLang != "" {
		candidates := openFoodFactsLangCandidates(normLang)
		title = firstLocalizedString(rawProd, "product_name_", candidates)
		desc = firstLocalizedString(rawProd, "generic_name_", candidates)
	}
	if title == "" {
		title = strings.TrimSpace(prod.ProductName)
	}
	brands := strings.TrimSpace(prod.Brands)
	if brands != "" && title != "" && !strings.Contains(strings.ToLower(title), strings.ToLower(brands)) {
		title = brands + " " + title
	} else if title == "" {
		title = brands
	}
	if title == "" {
		return nil, nil
	}

	if desc == "" {
		desc = strings.TrimSpace(prod.GenericName)
	}
	if desc == "" {
		desc = strings.TrimSpace(prod.Categories)
	}

	source := sourceFromProductType(prod.ProductType)
	if source == "" && resp.Request != nil && resp.Request.URL != nil {
		source = sourceFromHost(resp.Request.URL.Hostname())
	}

	return &LookupResult{
		Barcode:     barcode,
		Title:       title,
		Description: desc,
		Measurement: strings.TrimSpace(prod.Quantity),
		Source:      source,
	}, nil
}

func openFoodFactsLangCandidates(normLang string) []string {
	primary := domain.PrimaryLanguageSubtag(normLang)
	if primary == "" {
		return nil
	}
	if normLang == "nb" {
		return []string{"nb", "no"}
	}
	return []string{primary}
}

func firstLocalizedString(raw map[string]any, prefix string, langs []string) string {
	for _, code := range langs {
		if val := localizedString(raw, prefix+code); val != "" {
			return val
		}
	}
	return ""
}
