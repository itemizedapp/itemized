# Proposal

## Why

Non-barcode text search (`GET /api/products?q=...`) matches `products.name` and unconsumed `items.name`, but ignores `variants.name`. Users with multi-variant products (for example, `"Pasta"` with `"Penne 16 oz Box"` and `"Spaghetti 16 oz Box"`, or `"Sparkling Water"` with `"Lime 12-Pack"` and `"Grapefruit 16 fl_oz Can"`) cannot find those products by variant name or by combined product-and-variant queries such as `"pasta penne"` or `"lime water"`.

## What Changes

- Match all defined `variants.name` values on each product (regardless of whether that variant currently has unconsumed items) during non-barcode text searches in `GET /api/products?q=...`, preserving existing product-level `status` filtering (`in_stock`, `due_soon`, `overdue`, `all`).
- Add cross-field matching (`product + variant`, and `product + active item` for symmetry) for multi-word queries, guarded so a variant or active item only matches cross-field when at least one query keyword matches that variant/item and at least one query keyword matches the product name (preventing product-only queries from falsely flagging unrelated variants or items).
- Extend `Product` in `internal/api/catalog.go` (and `web/src/api.ts`) with an additive optional `matched_variant_names` (`json:"matched_variant_names,omitempty"`) field populated during non-barcode text searches with deduplicated, relevance-ordered matching variant names, and omitted when empty or on empty/barcode queries.
- Update the shared Quick Search modal and `/search` UI (`web/src/components/QuickSearch.tsx`) to render matched variant names inline alongside the product name, combining cleanly with `matched_item_names` (variants first, case-insensitively deduplicated, preserving the `2 names + N more` truncation). Keep `ProductsPage` inventory rows uncluttered without inline subtitles.
- Update Quick Search prompt, footer, and shortcut copy across all five locales (`en`, `de`, `es`, `fr`, `nl`) and `docs/use/search-and-shortcuts.md` to reflect variants alongside products and named items, then rebuild generated docs.

## Capabilities

### New Capabilities
<!-- None; refines existing inventory catalog and web UI search capabilities. -->

### Modified Capabilities
- `inventory-catalog`: Match non-barcode text queries against all defined `variants.name` values (standalone and guarded cross-field `product + variant`), expose additive `matched_variant_names` on `Product` responses when variants match, and apply the same guarded cross-field `product + item` matching to active named items.
- `web-ui`: Display matched variant names inline in the shared Quick Search modal and `/search` results (combined cleanly with `matched_item_names`), keep inventory list rows uncluttered, and update Quick Search prompt/footer/shortcut copy to reflect variant search.

## Impact

- **Backend**: `internal/domain/search.go`, `internal/domain/search_test.go`, `internal/api/catalog.go`, `internal/api/named_items_test.go`.
- **Frontend**: `web/src/api.ts`, `web/src/components/QuickSearch.tsx`, `web/src/components/QuickSearch.test.tsx`, `web/src/pages/SearchPage.test.tsx`, `web/src/locales/{en,de,es,fr,nl}.json`.
- **Docs & Changelog**: `docs/use/search-and-shortcuts.md`, regenerated outputs (`web/src/generated/help/index.ts`, `dist/docs/`, `README.md`), and `changelog.d/Added/search-variant-names.md`.
- **Out of scope**: `GET /api/resolve/product-name` (`internal/api/resolve.go`) remains product-name-only; no SQLite schema migration is required.
