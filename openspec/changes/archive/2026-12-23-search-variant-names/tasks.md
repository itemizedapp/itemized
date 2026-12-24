# Tasks

## 1. Domain Search Helper

- [x] 1.1 Add `MatchProductChildSearch(productName, childName, cleanQuery string, keywords []string) SearchMatch` and shared `keywordMatchesText` helper in `internal/domain/search.go` (running standalone `MatchProductSearch` on `childName` first, then guarded cross-field matching on `productName + " " + childName` when `len(keywords) >= 2` and at least one keyword matches each side), and verify `go vet ./internal/domain` passes cleanly.
- [x] 1.2 Add unit tests in `internal/domain/search_test.go` covering standalone child matches, multi-word cross-field matches (including reordered words and typos), rejection of single-keyword product-only queries, rejection of multi-word product-only queries, and rejection of queries containing unmatched tokens; verify with `go test ./internal/domain -run TestMatchProduct`.

## 2. Backend Catalog Search

- [x] 2.1 Add `MatchedVariantNames []string \`json:"matched_variant_names,omitempty"\`` to `Product` in `internal/api/catalog.go`, load all non-blank `variants.name` values during `fuzzyFilter` in `loadProducts()`, score variants and active items with `domain.MatchProductChildSearch`, deduplicate each matched list case-insensitively sorted by `(Tier desc, Similarity desc, strings.ToLower(name) asc)`, and omit `matched_variant_names` when empty or on empty/barcode queries. Verify `go vet ./internal/api` passes cleanly.
- [x] 2.2 Add API tests in `internal/api/named_items_test.go` (or a sibling variant search test file) verifying standalone variant matches (including out-of-stock variants under `status=all`), product-level `status=in_stock` filtering, multi-word cross-field `product + variant` and `product + item` matches, non-matching product-only queries omitting `matched_variant_names` and `matched_item_names`, case-insensitive deduplication and relevance ordering, barcode/empty query omission, and unchanged product-name-only behavior on `GET /api/resolve/product-name`. Verify with `go test ./internal/api -run "Test(NamedItems|VariantSearch|ResolveProductName)"`.

## 3. Frontend Types, Quick Search UI, and Locales

- [x] 3.1 Add optional `matched_variant_names?: string[]` to `Product` in `web/src/api.ts`, and update `web/src/components/QuickSearch.tsx` to combine `matched_variant_names` and `matched_item_names` (variants first, trimmed, case-insensitively deduplicated) into the existing inline accent slot with `2 names + N more` truncation (keeping `formatMatchedItemNames` exported for existing callers). Verify TypeScript compiles with `cd web && npx tsc --noEmit`.
- [x] 3.2 Update `quickSearch.emptyPrompt`, `quickSearch.footerScope`, and `shortcuts.quickSearch.description` in `web/src/locales/en.json`, `de.json`, `es.json`, `fr.json`, and `nl.json` to mention variants alongside products and named items. Verify with `cd web && npx vitest run` that locale/i18n checks pass.
- [x] 3.3 Extend `web/src/components/QuickSearch.test.tsx` and `web/src/pages/SearchPage.test.tsx` to cover rendering `matched_variant_names`, combining and deduplicating variant + item matches with `+N more` truncation, and preserving clean `ProductsPage` rows without inline variant subtitles. Verify with `cd web && npx vitest run src/components/QuickSearch.test.tsx src/pages/SearchPage.test.tsx src/pages/ProductsPage.test.tsx`.

## 4. Documentation and Full Verification

- [x] 4.1 Update `docs/use/search-and-shortcuts.md` to mention variant name search and cross-field product + variant/item queries (keeping the guide under 1,000 words with its leading screenshot, lowercase `itemized` outside sentence starts, and accurate `capabilities`/`screens` front matter).
- [x] 4.2 Run full verification: `go test ./...`, `go vet ./...`, `gopls check` on modified/all Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), `cd web && npx tsc --noEmit && npx vitest run`, `make docs-build` (without running `make docs-screenshots`), `make docs-check`, and `make build`. Fix any reported errors and note any 800+ word doc warnings.

## 5. Changelog

- [x] 5.1 Add a user-facing changelog fragment at `changelog.d/Added/search-variant-names.md` following `.agents/rules/changelog.md` (no `Upgrade note:` needed since there are no schema migrations, env vars, or operator steps).
