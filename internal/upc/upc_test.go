package upc

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func jsonResponse(body string) *http.Response {
	return &http.Response{
		StatusCode: http.StatusOK,
		Header:     http.Header{"Content-Type": []string{"application/json"}},
		Body:       io.NopCloser(strings.NewReader(body)),
	}
}

func productResponse(productType string) *http.Response {
	return jsonResponse(fmt.Sprintf(`{
		"status": 1,
		"product": {
			"product_name": "Whole Cashews",
			"brands": "Planters",
			"generic_name": "Roasted cashews",
			"quantity": "16 oz",
			"product_type": %q
		}
	}`, productType))
}

func TestOpenFoodFactsLookup(t *testing.T) {
	var gotQuery string
	httpClient := &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			switch r.URL.Path {
			case "/api/v2/product/012345678905.json":
				gotQuery = r.URL.RawQuery
				return jsonResponse(`{
					"status": 1,
					"product": {
						"product_name": "Whole Cashews",
						"brands": "Planters",
						"generic_name": "Roasted cashews",
						"quantity": "16 oz"
					}
				}`), nil
			case "/api/v2/product/000000000000.json":
				return &http.Response{
					StatusCode: http.StatusNotFound,
					Body:       io.NopCloser(strings.NewReader(`{"status":0}`)),
				}, nil
			default:
				return &http.Response{
					StatusCode: http.StatusInternalServerError,
					Status:     "500 Internal Server Error",
					Body:       io.NopCloser(strings.NewReader(`error`)),
				}, nil
			}
		}),
	}

	client := &Client{BaseURL: "https://off.test", HTTPClient: httpClient}

	res, err := client.Lookup(context.Background(), "012345678905")
	if err != nil {
		t.Fatalf("Lookup failed: %v", err)
	}
	if res == nil || res.Title != "Planters Whole Cashews" || res.Measurement != "16 oz" {
		t.Fatalf("unexpected lookup result: %+v", res)
	}
	if gotQuery != "product_type=all" {
		t.Fatalf("expected product_type=all query, got %q", gotQuery)
	}
	if res.Source != "" {
		t.Fatalf("expected no source when product_type and host are unknown, got %q", res.Source)
	}

	missing, err := client.Lookup(context.Background(), "000000000000")
	if err != nil || missing != nil {
		t.Fatalf("expected (nil, nil) on 404, got (%+v, %v)", missing, err)
	}

	if _, err := client.Lookup(context.Background(), "999999999999"); err == nil {
		t.Fatalf("expected error on 500")
	}
}

func TestLookupSourceFromProductType(t *testing.T) {
	cases := map[string]string{
		"food":    "OpenFoodFacts",
		"product": "OpenProductsFacts",
		"beauty":  "OpenBeautyFacts",
		"petfood": "OpenPetFoodFacts",
		"":        "",
		"unknown": "",
	}
	for productType, want := range cases {
		t.Run(productType, func(t *testing.T) {
			httpClient := &http.Client{
				Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
					return productResponse(productType), nil
				}),
			}
			client := &Client{BaseURL: "https://off.test", HTTPClient: httpClient}
			res, err := client.Lookup(context.Background(), "012345678905")
			if err != nil {
				t.Fatalf("Lookup failed: %v", err)
			}
			if res == nil {
				t.Fatal("expected result")
			}
			if res.Source != want {
				t.Fatalf("product_type %q: got source %q, want %q", productType, res.Source, want)
			}
		})
	}
}

func TestLookupSourceFromHostFallback(t *testing.T) {
	// product_type is absent, so the source is derived from the final request host.
	httpClient := &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			resp := jsonResponse(`{
				"status": 1,
				"product": {
					"product_name": "Whole Cashews",
					"quantity": "16 oz"
				}
			}`)
			resp.Request = r
			return resp, nil
		}),
	}
	client := &Client{BaseURL: "https://world.openbeautyfacts.org", HTTPClient: httpClient}
	res, err := client.Lookup(context.Background(), "012345678905")
	if err != nil {
		t.Fatalf("Lookup failed: %v", err)
	}
	if res == nil || res.Source != "OpenBeautyFacts" {
		t.Fatalf("expected OpenBeautyFacts source from host fallback, got %+v", res)
	}
}

func TestLookupFollowsTrustedSiblingRedirect(t *testing.T) {
	var hosts []string
	httpClient := &http.Client{
		CheckRedirect: checkRedirect("https://world.openfoodfacts.org"),
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			hosts = append(hosts, r.URL.Host)
			if r.URL.Host == "world.openfoodfacts.org" {
				return &http.Response{
					StatusCode: http.StatusFound,
					Header:     http.Header{"Location": []string{"https://world.openbeautyfacts.org/api/v2/product/012345678905.json?product_type=all"}},
					Body:       io.NopCloser(strings.NewReader("")),
				}, nil
			}
			return productResponse("beauty"), nil
		}),
	}
	client := &Client{BaseURL: "https://world.openfoodfacts.org", HTTPClient: httpClient}
	res, err := client.Lookup(context.Background(), "012345678905")
	if err != nil {
		t.Fatalf("Lookup failed: %v", err)
	}
	if res == nil || res.Source != "OpenBeautyFacts" {
		t.Fatalf("expected OpenBeautyFacts result, got %+v", res)
	}
	if len(hosts) != 2 || hosts[1] != "world.openbeautyfacts.org" {
		t.Fatalf("expected redirect to sibling host, got %v", hosts)
	}
}

func TestLookupRejectsUntrustedRedirect(t *testing.T) {
	httpClient := &http.Client{
		CheckRedirect: checkRedirect("https://world.openfoodfacts.org"),
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			return &http.Response{
				StatusCode: http.StatusFound,
				Header:     http.Header{"Location": []string{"https://evil.example.com/steal"}},
				Body:       io.NopCloser(strings.NewReader("")),
			}, nil
		}),
	}
	client := &Client{BaseURL: "https://world.openfoodfacts.org", HTTPClient: httpClient}
	if _, err := client.Lookup(context.Background(), "012345678905"); err == nil {
		t.Fatal("expected error when redirect targets an untrusted host")
	}
}

func TestCheckRedirectBoundsHops(t *testing.T) {
	policy := checkRedirect("https://world.openfoodfacts.org")
	via := make([]*http.Request, maxLookupRedirects)
	req, err := http.NewRequest(http.MethodGet, "https://world.openfoodfacts.org/next", nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := policy(req, via); err == nil {
		t.Fatal("expected redirect limit error")
	}
}
