# Design

## Context

`internal/upc/upc.go` currently issues a single `GET` to `<BaseURL>/api/v2/product/<barcode>.json` (defaulting `BaseURL` to `https://world.openfoodfacts.org`) and decodes `status` plus `product` fields (`product_name`, `brands`, `generic_name`, `quantity`, `categories`).

Live verification of `https://world.openfoodfacts.org/api/v2/product/0822142250668.json?product_type=all` confirmed two important behaviors:
1. When a barcode belongs to a sibling database (such as OpenBeautyFacts), `world.openfoodfacts.org` returns an **HTTP 302 Found** redirect to the sibling host (for example, `https://world.openbeautyfacts.org/api/v2/product/0822142250668.json?product_type=all`).
2. The resulting JSON uses the identical `status` / `product` structure and includes `product.product_type` (`"food"`, `"beauty"`, `"product"`, or `"petfood"`). Missing or invalid barcodes return `status: 0` (HTTP 200 or HTTP 404).

See `proposal.md` for motivation and `specs/` for behavioral requirements.

## Goals / Non-Goals

**Goals:**
- Resolve unknown retail barcodes across OpenFoodFacts, OpenProductsFacts, OpenBeautyFacts, and OpenPetFoodFacts using a single upstream lookup path (`?product_type=all`).
- Enforce a bounded, allowlisted HTTP redirect policy on the UPC client to prevent SSRF via untrusted redirect targets while supporting cross-host sibling redirects.
- Surface accurate database source attribution (`OpenFoodFacts`, `OpenProductsFacts`, `OpenBeautyFacts`, `OpenPetFoodFacts`) in `LookupResult` and the Purchase scanner banner while preserving backward compatibility.
- Keep user documentation, developer package docs, generated in-app Help, and `README.md` accurate and passing `make docs-check`.

**Non-Goals:**
- Migrating to OpenFoodFacts API v3 or querying multiple independent base URLs in parallel when `product_type=all` already routes across all Open Facts databases.
- Adding new configuration flags, environment variables, or SQLite schema changes.
- Persisting the upstream Open Facts database source in the SQLite `products` or `barcodes` tables.

## Decisions

### 1. Single lookup request with `?product_type=all`
- **Decision**: Construct the endpoint in `internal/upc/upc.go` as `%s/api/v2/product/%s.json?product_type=all`.
- **Rationale**: OpenFoodFacts handles routing across `food`, `product` (OpenProductsFacts), `beauty` (OpenBeautyFacts), and `petfood` (OpenPetFoodFacts) via this query parameter, avoiding 3–4x outbound fan-out requests per barcode scan and staying within demo mode's per-IP rate limit.
- **Alternative considered**: Fanning out sequential or parallel HTTP requests to `world.openfoodfacts.org`, `world.openproductsfacts.org`, and `world.openbeautyfacts.org`. Rejected because it increases latency, rate-limit consumption, and partial-failure complexity when `product_type=all` is the native mechanism.

### 2. Bounded allowlisted `CheckRedirect` policy
- **Decision**: Extract a pure helper `checkRedirect(baseURL string) func(*http.Request, []*http.Request) error` and wire it into `NewClient()` as well as the fallback `http.Client` created when `c.HTTPClient == nil`. Limit redirects to at most 5 hops and permit redirects only to:
  - the same host as `baseURL` (preserving scheme or upgrading to `https`), or
  - `https` URLs whose hostname matches or is a subdomain of `openfoodfacts.org`, `openbeautyfacts.org`, `openproductsfacts.org`, or `openpetfoodfacts.org`.
- **Rationale**: `http.Client` follows 302 redirects by default without restricting destination hosts, which would expose an SSRF vector if an upstream or proxy returned an arbitrary `Location`. Extracting `checkRedirect` avoids mutating caller-supplied `c.HTTPClient` instances (preserving existing `httptest` and custom `RoundTripper` callers) while making the redirect policy directly unit-testable.
- **Alternative considered**: Disabling redirects and manually parsing `Location` in `Lookup`. Rejected because Go's `net/http` redirect loop already handles `301`/`302`/`307`/`308` and preserves `User-Agent` across `CheckRedirect`.

### 3. Optional `source` field on `LookupResult`
- **Decision**: Parse `ProductType string `json:"product_type"`` on `offResponse.Product` and add `Source string `json:"source,omitempty"`` to `LookupResult`. Map `strings.ToLower(strings.TrimSpace(productType))`:
  - `"food"` → `"OpenFoodFacts"`
  - `"beauty"` → `"OpenBeautyFacts"`
  - `"product"` → `"OpenProductsFacts"`
  - `"petfood"` → `"OpenPetFoodFacts"`
  If `product_type` is empty or unrecognized, infer the source from `resp.Request.URL.Host` when it belongs to one of those four Open Facts domains; otherwise omit `source`.
- **Rationale**: Returning `source` on `LookupResult` is backward-compatible (`omitempty`) and lets the frontend display the exact database without hardcoding `"OpenFoodFacts:"` for cosmetics or household products. Checking `resp.Request != nil && resp.Request.URL != nil` handles both real redirects and stubbed `RoundTripper` tests where `resp.Request` may be nil.
- **Alternative considered**: Always labeling every result `"Open Facts"`. Rejected because knowing whether a match came from OpenBeautyFacts vs. OpenFoodFacts is helpful context for users when reviewing raw titles.

### 4. Backward-compatible UI formatting & copy updates
- **Decision**:
  - In `web/src/utils/upcLookup.ts`, add `source?: string` to `UpcLookupResult` and update `formatUpcHint` to return `${result.source || "OpenFoodFacts"}: ${result.title || ""}${result.measurement ? ` (${result.measurement})` : ""}`.
  - In `web/src/components/ScannerDrawer.tsx`, update the loading status to `"Looking up barcode in Open Facts..."` and the not-found message to `"Barcode not found in Open Facts databases. Pick an existing product or create a new one."`.
- **Rationale**: Existing tests and callers that construct `UpcLookupResult` without `source` continue to format as `OpenFoodFacts: ...`, while responses with `source: "OpenBeautyFacts"` or `"OpenProductsFacts"` display their true source.

## Risks / Trade-offs

- **Redirect hop latency** → Following a 302 redirect to a sibling Open Facts host adds one TLS/HTTP round-trip; the existing 8-second client timeout and graceful degradation in `handleUPCLookup` (`found: false` on error) prevent blocking manual product creation if an upstream sibling host is slow or unreachable.
- **Localized or sparse metadata in sibling databases** → Some OpenBeautyFacts or OpenProductsFacts records contain non-English categories (observed `Cuidados com os cabelos, Hidratação` on `0822142250668`) or missing `generic_name`; the existing fallback from `generic_name` to `categories` and optional LLM normalization handle this without schema changes.
- **Strict docs & word-count checks** → `make docs-check` enforces `< 600` words on user guide pages, lowercase `itemized` mid-sentence, and generated `web/src/generated/help/index.ts` / `README.md` parity; running `make docs-build` and `make docs-check` as explicit tasks prevents drift.
