# Tasks

## 1. Resolve endpoint contract

- [x] 1.1 Add `ResolveCandidate` and `ResolveResponse` types plus `resolveMatchType` and `toResolveCandidate` in `internal/api/resolve.go`, keeping `category_id`, `default_location_id`, `category_name`, and `default_location_name` as non-null values; verify with a compile check and a JSON-marshal test asserting the documented keys and types.
- [x] 1.2 Implement `handleResolveProductName` query handling: trim `q`, reject blank with `400 "q is required"`, normalize and reject normalized-empty with `400 "q must contain at least one letter or number"`, parse `limit` with default 10 and 1–50 bounds, and return `400 "invalid limit"` otherwise; verify every invalid case in `internal/api/resolve_test.go`.
- [x] 1.3 Register `authed.HandleFunc("GET /api/resolve", s.handleResolveProductName)` in `internal/api/server.go` near the other read routes; verify an unauthenticated request returns 401 and an authenticated request reaches the handler.
- [x] 1.4 Ensure `candidates` is initialized as an empty slice so it serializes as `[]` and never `null`, and verify a no-match query returns 200 with `candidates: []`, `exact_match: false`, and `ambiguous: false`.
- [x] 1.5 Confirm `POST /api/scan/resolve` and `handleScanResolve` are untouched; verify the existing scan-resolve tests still pass.

## 2. Matching, ranking, and statistics

- [x] 2.1 Build the candidate set from `s.loadProducts(ctx, "")` using `domain.NormalizeSearchQuery`, `domain.SearchKeywords`, and `domain.MatchProductSearch`; do not call the barcode branch or filter products by stock.
- [x] 2.2 Sort matched products by tier descending, trigram similarity descending, case-insensitive name ascending, then product ID ascending; verify with the exact/prefix/whole-word/substring `milk` ordering test.
- [x] 2.3 Compute `exact_match` and `ambiguous` from the full ranked set before applying `limit`, then truncate; verify duplicate exact names report both candidates and two prefix matches with `limit=1` still report `ambiguous: true`.
- [x] 2.4 Map stock and list fields from `loadProducts` into candidates, including `next_item_id`, `next_due_on_date`, `on_shopping_list`, `manually_added_to_shopping_list`, `low_stock`, and `low_stock_amount`; verify out-of-stock products return `in_stock_count: 0` and `next_item_id: null`.
- [x] 2.5 Add tests proving `next_item_id` and `next_due_on_date` match `GET /api/summary` when items include undated units and due-date ties, and that manual pins and low-stock combinations populate the shopping-list fields.
- [x] 2.6 Add tests for fuzzy matching (`cashewz` → `Cashews` with `match_type: "fuzzy"`), numeric input returning no candidates without barcode lookup, and a resolve call leaving `GET /api/summary` counts and shopping-list state unchanged.
- [x] 2.7 Add limit boundary tests covering default 10, `limit=2`, `limit=50`, and `400` for `0`, negative, non-integer, and `51`.

## 3. Capability advertisement

- [x] 3.1 Add `"products.resolve": true` to the capability map in `internal/api/integrations.go` and update the expected map in `internal/api/integrations_test.go`; verify `go test ./internal/api -run TestIntegrationsDiscovery` passes.

## 4. Documentation

- [x] 4.1 Add the `products.resolve` row to the capability table in `docs/api.md` and a “Product name resolution” section between the product/barcode and Items sections covering read-only behavior, ranking, ambiguity semantics, `next_item_id`, current-name-only matching, barcode routing, and 400/401 behavior.
- [x] 4.2 Add the executable `GET /api/resolve` examples to `docs/api.md` after the product/barcode fixtures in the requested order with the specified `expect-status` and `expect-keys`; verify `go test ./internal/docsverify/...` passes.
- [x] 4.3 Add the iOS Shortcuts bullet for `GET /api/resolve?q=...` to `docs/configure/api-tokens-and-integrations.md`, keeping the leading screenshot and the page under 600 words; verify the rendered word count and that the screenshot line remains first.

## 5. Integration verification

- [x] 5.1 Run `go test ./...`, `go test ./internal/docsverify/...`, `go vet ./...`, and `make check`; fix all failures.
- [x] 5.2 Run `gopls check` on `internal/api/resolve.go`, `internal/api/server.go`, `internal/api/integrations.go`, `internal/api/resolve_test.go`, and `internal/api/integrations_test.go` (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`) and fix all diagnostics.

## 6. Changelog

- [x] 6.1 Add `changelog.d/Added/resolve-by-name.md` with a bold lead-in bullet describing read-only ranked product-name resolution for Assist and Shortcuts, and verify `make release-check` accepts the fragment.
