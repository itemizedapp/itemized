# Design

## Context

All product search surfaces (`QuickSearchModal`, `/search`, Shopping quick-add, and `ProductsPage` filtering) route through `loadProducts()` in `internal/api/catalog.go`, which uses `domain.MatchProductSearch` (`internal/domain/search.go`) for non-barcode text queries. Today `loadProducts()` checks `products.name` and unconsumed `items.name`, returning additive `matched_item_names` on matching products, while ignoring `variants.name`. See `proposal.md` for motivation and scope.

## Goals / Non-Goals

**Goals:**
- Match all defined `variants.name` values on each product (regardless of whether that variant currently has unconsumed items) during non-barcode text search on `GET /api/products?q=...`.
- Support multi-word cross-field queries (`product + variant`, and `product + active item` for symmetry) without falsely flagging unrelated variants or items on product-name-only queries.
- Expose additive `matched_variant_names` on `Product` responses matching the existing `matched_item_names` deduplication, ordering, and omission semantics.
- Render matched variant names inline in the shared Quick Search modal and `/search` UI, merging cleanly with `matched_item_names` while keeping `ProductsPage` rows uncluttered.

**Non-Goals:**
- Changing `GET /api/resolve/product-name` (`internal/api/resolve.go`), which stays product-name-only (matching how it already excludes `items.name`).
- Changing product-level `status` filtering (`in_stock`, `due_soon`, `overdue`, `all`) to per-variant filtering.
- Adding SQLite schema migrations or FTS5 table changes.
- Adding inline variant/item subtitles to `ProductsPage` table rows or mobile cards.

## Decisions

### 1. Guarded cross-field helper in `internal/domain/search.go`
- **Choice**: Add `MatchProductChildSearch(productName, childName, cleanQuery string, keywords []string) SearchMatch` alongside `MatchProductSearch`:
  1. Run `MatchProductSearch(childName, cleanQuery, keywords)`. If it matches, return that match immediately so pure variant/item hits retain their exact standalone tier and similarity.
  2. Otherwise, when `len(keywords) >= 2`, check whether at least one keyword matches `childName` AND at least one keyword matches `productName` via a small shared helper `keywordMatchesText(kw, lowerText, words)` (case-insensitive substring match, or for keywords `>= 3` runes, per-word trigram similarity `>= WordSimilarityThreshold`).
  3. Only when both guards hold, evaluate `MatchProductSearch(productName+" "+childName, cleanQuery, keywords)` and return the result.
- **Why**:
  - Prevents single-keyword product-only queries like `"pasta"` from triggering cross-field matches across every variant of `"Pasta"`.
  - Prevents multi-word product-only queries like `"sparkling water"` from flagging unrelated variants like `"Lime 12-Pack"`.
  - Prevents unmatched tokens like `"pasta xyzzy"` from succeeding because the combined `MatchProductSearch` still requires all keywords (or trigram threshold).
- **Alternative considered**: Running `MatchProductSearch(productName+" "+childName, ...)` unconditionally. Rejected because any query matching the product name would trivially match the concatenated string and falsely populate `matched_variant_names` / `matched_item_names`.

### 2. Loading and scoring variants in `loadProducts()` (`internal/api/catalog.go`)
- **Choice**: Inside the `fuzzyFilter` branch (non-empty, non-barcode query), run:
  ```sql
  SELECT product_id, name
  FROM variants
  WHERE name IS NOT NULL AND TRIM(name) != ''
  ```
  alongside the existing active `items.name` query, storing `variantNames map[int64][]string`.
  For each product:
  - Score `p.Name` with `domain.MatchProductSearch`.
  - Score each trimmed variant name with `domain.MatchProductChildSearch(p.Name, trimmedName, cleanQ, keywords)`, keeping the best `(Tier, Similarity)` across product, variants, and active items for product-level ranking.
  - Score each trimmed active item name with `domain.MatchProductChildSearch(p.Name, trimmedName, cleanQ, keywords)`.
  - Deduplicate matched variant names case-insensitively (retaining the highest `(Tier, Similarity)` per unique lowercased name), sort by `(Tier desc, Similarity desc, strings.ToLower(name) asc)`, and assign to `p.MatchedVariantNames` (`[]string` with `json:"matched_variant_names,omitempty"`). Apply the identical pipeline to `p.MatchedItemNames`.
- **Why**: Preserves existing API contracts (`matched_item_names` remains untouched for consumers that inspect it), keeps sorting consistent across product, variant, and item matches, and omits both fields on empty, barcode, or product-only queries.
- **Alternative considered**: Restricting variant matching to variants that currently have unconsumed items. Rejected because Quick Search and Shopping quick-add use `status=all`, and users often search out-of-stock variants to re-add them or check price history.

### 3. Additive `matched_variant_names` and combined inline display in `QuickSearch.tsx`
- **Choice**:
  - Add `matched_variant_names?: string[]` to `Product` in `web/src/api.ts`.
  - In `web/src/components/QuickSearch.tsx`, combine `p.matched_variant_names` and `p.matched_item_names` (variants first, trimmed, deduplicated case-insensitively) and pass the combined list into the existing `2 names + N more` formatter. Keep `formatMatchedItemNames` exported so existing callers/tests remain compatible (either delegating to a shared `formatMatchedNames` helper or reusing it directly).
  - Update `quickSearch.emptyPrompt`, `quickSearch.footerScope`, and `shortcuts.quickSearch.description` across `web/src/locales/{en,de,es,fr,nl}.json` to mention variants alongside products and named items.
- **Why**: Reuses the existing inline accent slot (`Product · Match Name`) without adding vertical clutter or changing modal/page layout density.

### 4. Documentation updates
- **Choice**: Update `docs/use/search-and-shortcuts.md` to mention variant name matching and cross-field queries (keeping it under 1,000 words with its leading screenshot, lowercase `itemized` outside sentence starts, and accurate `capabilities`/`screens` front matter), then rebuild generated docs via `make docs-build` (without regenerating screenshots).

## Risks / Trade-offs

- **Extra SQLite query on text searches** → A single `SELECT product_id, name FROM variants` during `fuzzyFilter` scans a small single-household table and adds negligible latency.
- **Products with a literal `"Default"` variant** → Searching `"default"` will match those products. This is acceptable and accurately reflects the stored variant name; special-casing `"Default"` would be fragile for users who name variants intentionally.
- **Product-level `status=in_stock` filter with mixed-stock variants** → A product with an in-stock variant A and an out-of-stock variant B will appear under `GET /api/products?status=in_stock&q=<variant B>`. This is an intentional trade-off of Option A (all defined variants) while keeping status filtering product-level.
- **Single-token typo against cross-field text** → Cross-field matching only runs when `len(keywords) >= 2`, so single-word typos continue to be handled by standalone `MatchProductSearch` on each field.
