# Tasks

## 1. Backend Open Facts Lookup & Redirect Policy

- [x] 1.1 Update `internal/upc/upc.go` to query `%s/api/v2/product/%s.json?product_type=all`, parse `product.product_type`, add optional `Source string` (`json:"source,omitempty"`) to `LookupResult`, and resolve `Source` (`OpenFoodFacts`, `OpenProductsFacts`, `OpenBeautyFacts`, `OpenPetFoodFacts`) from `product_type` with a final `resp.Request.URL.Host` fallback; verify `Lookup` preserves backward compatibility when `product_type` and `resp.Request` are absent.
- [x] 1.2 Add a bounded allowlisted `checkRedirect(baseURL string) func(*http.Request, []*http.Request) error` helper in `internal/upc/upc.go` (max 5 hops, permitting the configured `BaseURL` host or HTTPS requests to `openfoodfacts.org`, `openbeautyfacts.org`, `openproductsfacts.org`, `openpetfoodfacts.org` and their subdomains) and configure it on `NewClient()` and the fallback `http.Client` when `c.HTTPClient == nil` without mutating caller-supplied clients.
- [x] 1.3 Expand `internal/upc/upc_test.go` to verify `?product_type=all` is sent, `source` is populated for `food`, `product`, `beauty`, and `petfood` responses (plus host fallback), 302 redirects to sibling Open Facts hosts succeed, and redirects to untrusted external hosts are rejected; verify with `go test ./internal/upc/...`.

## 2. Frontend Scanner UI & Source Attribution

- [x] 2.1 Update `web/src/utils/upcLookup.ts` to add `source?: string` to `UpcLookupResult` and update `formatUpcHint` to use `${result.source || "OpenFoodFacts"}: ...` while keeping existing output identical when `source` is omitted.
- [x] 2.2 Update `web/src/components/ScannerDrawer.tsx` loading status text to `"Looking up barcode in Open Facts..."` and not-found banner text to `"Barcode not found in Open Facts databases. Pick an existing product or create a new one."`.
- [x] 2.3 Update `web/src/components/Scanner.test.tsx` to assert the updated Open Facts loading and not-found messages and add unit tests covering non-food source attribution (e.g., `OpenBeautyFacts` and `OpenProductsFacts`) alongside default `OpenFoodFacts` fallback; verify with `cd web && npm test`.

## 3. Documentation & Generated Assets

- [x] 3.1 Update `docs/configure/upc-and-ai.md`, `docs/use/barcode-scanning.md`, `docs/get-started/demo-mode.md`, `docs/architecture.md`, and `docs/contributing/packages.md` to document retail barcode lookup across OpenFoodFacts, OpenProductsFacts, OpenBeautyFacts, and OpenPetFoodFacts (keeping user guide pages under 600 words and `itemized` lowercase mid-sentence).
- [x] 3.2 Run `make docs-build` and `make docs-check` to regenerate `web/src/generated/help/index.ts` and `README.md` and verify all documentation, link, word-count, and brand-casing checks pass.

## 4. Verification & Changelog

- [x] 4.1 Run full integration verification across backend, frontend, and documentation: `go vet ./...`, `go test ./...`, `gopls check` on modified/all Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), `cd web && npm test`, and `make docs-check`, confirming all checks pass with zero diagnostics.
- [x] 4.2 Add a changelog fragment at `changelog.d/Changed/expand-openfacts-upc-lookup.md` following `.agents/rules/changelog.md` (no `Upgrade note:` needed) and run `make release-check` to validate formatting.

## Workflow follow-up

- Archive the change with `openspec archive` once implementation and verification are complete and approved.
