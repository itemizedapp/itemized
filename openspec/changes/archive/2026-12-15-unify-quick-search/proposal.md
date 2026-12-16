# Proposal

## Why

Search is currently fragmented across three disconnected surfaces:

1. A desktop-only Quick Search modal in `web/src/components/Layout.tsx` (`hidden lg:flex`) with bare result rows (`name` + `in_stock_count`), no keyboard shortcut to open, no arrow-key/`Enter` result navigation, and `Escape` failing to close while focus is inside the search input because the global keydown handler ignores typing elements.
2. An orphaned `/search` route (`web/src/pages/SearchPage.tsx`) that duplicates search UI and is no longer linked anywhere in navigation after the mobile bottom dock became a pure `Scan` action.
3. The inline `Filter products...` input in `web/src/pages/ProductsPage.tsx`, which only filters the active status/category/location slice rather than searching across all products globally.
4. `GET /api/products?q=...` already matches unconsumed custom `items.name` values (e.g., `"Chicken Tortilla Soup"` under `"Leftovers"`), but does not expose which custom item names matched, leaving search results without disambiguating context.

As a result, mobile users have no 1-tap global cross-status search affordance, and desktop Quick Search feels visually and functionally disconnected from the rest of the app.

## What Changes

- Introduce a shared Quick Search presentation (`web/src/components/QuickSearch.tsx`) exporting `QuickSearchContent` and `QuickSearchModal` that matches the app's modal/sheet chrome (`rounded-2xl`, solid surface, safe-area top-anchored mobile placement clear of soft keyboards, and centered desktop command palette with keyboard hints).
- Add a 1-tap `Quick Search` icon button in the mobile top `<header>` (`lg:hidden`) in `web/src/components/Layout.tsx` next to `Help` so global search is reachable from every screen without crowding or altering the pure-action mobile bottom dock.
- Add desktop keyboard shortcuts (`Cmd+K` / `Ctrl+K` globally including when focused in another input, and `/` outside inputs) plus full keyboard navigation (`ArrowDown`, `ArrowUp`, `Enter` to open the active result, `Esc` to close even while the search input is focused), and document the shortcut in `web/src/shortcuts.ts` (so it appears in the `?` shortcuts modal and generated docs).
- Unify `web/src/pages/SearchPage.tsx` so `/search` delegates to the shared `QuickSearchContent` component while preserving `?q=` URL synchronization, deep-linking, and scroll/back-navigation restoration.
- Extend `Product` in `internal/api/catalog.go` (and `web/src/api.ts`) with an additive optional `matched_item_names` (`json:"matched_item_names,omitempty"`) field populated during non-barcode text searches (`GET /api/products?q=...`) with deduplicated, relevance-ordered matching active (unconsumed) `items.name` values.
- Upgrade Quick Search result rows to display product name, matched custom item names (e.g., `Leftovers · Chicken Tortilla Soup`), category and location context (`next_location_name || default_location_name`), stock count pill (`N in stock`), and `Overdue`, `Due`, and `Shopping List` / `Need N` badges matching `ProductsPage`, while preserving iOS input-focus zoom prevention (`>= 16px`) and excluding bulk selection/merge controls.
- Update `docs/use/search-and-shortcuts.md` and rebuild generated docs (`make docs-build`), and add Go and Vitest coverage.

## Capabilities

### New Capabilities
<!-- None; refines existing web UI and inventory catalog capabilities. -->

### Modified Capabilities
- `web-ui`: Add a 1-tap mobile top-header Quick Search trigger, unify desktop Quick Search modal and `/search` onto a shared component with cohesive rich result rows (category/location metadata, stock & status badges, matched custom item names), add `Cmd+K` / `Ctrl+K` and `/` shortcuts plus `ArrowUp`/`ArrowDown`/`Enter`/`Esc` keyboard navigation, and document the Quick Search shortcut in the shortcuts help modal.
- `inventory-catalog`: Expose additive `matched_item_names` on `Product` objects returned by `GET /api/products?q=...` when unconsumed named items match a non-barcode text query.

## Impact

- **Backend**: `internal/api/catalog.go`, `internal/api/named_items_test.go`.
- **Frontend**: New `web/src/components/QuickSearch.tsx` and `web/src/components/QuickSearch.test.tsx`; updates to `web/src/api.ts`, `web/src/shortcuts.ts`, `web/src/components/Layout.tsx`, `web/src/components/Layout.test.tsx`, `web/src/pages/SearchPage.tsx`, and `web/src/pages/SearchPage.test.tsx`.
- **Docs & Changelog**: `docs/use/search-and-shortcuts.md`, regenerated `web/src/generated/help/index.ts`, `dist/docs/`, `README.md`, and `changelog.d/Changed/unify-quick-search.md`.
- **Out of scope**: Replacing the inline `Filter products...` slice filter in `web/src/pages/ProductsPage.tsx` or modifying the SQLite schema.
