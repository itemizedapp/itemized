# Design

## Context

See [proposal.md](proposal.md) for motivation and [specs/web-ui/spec.md](specs/web-ui/spec.md) and [specs/inventory-catalog/spec.md](specs/inventory-catalog/spec.md) for behavioral requirements.

Relevant current implementation constraints:
- `Layout.tsx` renders an inline Quick Search modal (`ariaLabel="Quick Search"`) driven by `["quick-search", searchQuery]`, triggered only by a `hidden lg:flex` desktop sidebar button (`Quick Search`). Its global `keydown` listener returns early whenever `isTyping` is true, so `Escape` does not close the modal while focus is inside the search input.
- `SearchPage.tsx` renders a standalone `/search` page with its own duplicated `["quick-search", query]` fetch, bare result rows (`p.name` + `p.in_stock_count`), `?q=` URL synchronization, and scroll/back-navigation integration with `ProductDetailPage.tsx` (`"Back to search results"` when `from.startsWith("/search")`).
- `ProductsPage.tsx` renders the inventory list's status badges (`Overdue`, `Due`, `Shopping List` / `Need N`), stock pills, and `category_name • next_location_name` metadata.
- `internal/api/catalog.go` (`loadProducts`) already queries unconsumed `items.name` values during non-barcode text searches (`fuzzyFilter`), scores each item name via `domain.MatchProductSearch`, and merges the best score onto the parent product, but discards the matched item names afterward.
- `web/src/shortcuts.ts` (`KEYBOARD_SHORTCUTS`) drives three consumers: `Layout.tsx` shortcut handling, the `?` Keyboard Shortcuts modal, and `web/scripts/docs/lib.ts` (`<!-- GENERATED:SHORTCUTS -->` in `docs/use/search-and-shortcuts.md`).
- `web/scripts/docs/screenshots.ts` automates the Quick Search screenshot via `page.getByRole("button", { name: /Quick Search/i }).first().click()` and `page.locator('input[placeholder="Search products..."]')`.

## Goals / Non-Goals

**Goals:**
- Provide 1-tap global Quick Search from the mobile top header on all main screens without modifying the pure-action mobile bottom dock.
- Unify desktop Quick Search, mobile Quick Search, and `/search` onto one shared component with cohesive app chrome, rich product rows, matched active custom item names, and full keyboard navigation.
- Add `Cmd+K` / `Ctrl+K` and `/` desktop shortcuts and document them in the `?` cheat sheet and user docs.
- Preserve existing iOS focus-zoom prevention (`>= 16px`), `?q=` deep-linking/back-navigation on `/search`, and existing test/docs-screenshot compatibility.

**Non-Goals:**
- Replacing or altering the inline `Filter products...` slice filter on `ProductsPage.tsx`.
- Adding item-level detail routes (clicking a result continues to open `/products/:id`).
- Modifying the SQLite schema or regenerating screenshot PNGs during implementation.

## Decisions

### 1. Additive `matched_item_names` on `Product` in `internal/api/catalog.go`
- **Choice**: Extend `Product` with `MatchedItemNames []string \`json:"matched_item_names,omitempty"\`` (and `matched_item_names?: string[]` in `web/src/api.ts`). Inside `loadProducts()`'s existing `fuzzyFilter` loop over `activeItemNames[p.ID]`, track every trimmed active item name where `im.Matched` is true, deduplicate case-insensitively keeping the highest `(Tier, Similarity)` score for each unique name, sort by `(Tier desc, Similarity desc, strings.ToLower(name) asc)`, and assign to `p.MatchedItemNames`.
- **Rationale**: Reuses the single SQL query `loadProducts` already executes, keeps `product.name` strictly unchanged, omits the field on non-matching/empty/barcode queries via `omitempty`, and requires zero schema changes.
- **Alternative considered**: Adding a dedicated `/api/search` endpoint returning a new wrapper type. Rejected because `/api/products?status=all&q=...` already supports barcode lookup, FTS5-style trigram/typo matching, status badges, and stock/location computation, and existing callers/tests expect `GET /api/products`.

### 2. Shared `QuickSearchContent` and `QuickSearchModal` in `web/src/components/QuickSearch.tsx`
- **Choice**: Create `QuickSearch.tsx` exporting:
  - `QuickSearchContent`: Shared search bar + query/result list (`["quick-search", trimmedQuery]` hitting `/api/products?status=all&q=...`), supporting controlled (`query`/`onQueryChange` for `/search` URL sync) or internal state (`QuickSearchModal`), `mode: "modal" | "page"`, `onSelectProduct(product)`, `onClose`, and `autoFocus`.
  - `QuickSearchModal`: Wraps `QuickSearchContent` inside `ModalBackdrop` (`ariaLabel="Quick Search"`). Uses top-anchored mobile positioning (`flex items-start justify-center p-3 pt-[calc(0.75rem+env(safe-area-inset-top))] sm:p-4 sm:pt-20`) and a constrained scrollable results container (`max-h-[min(60dvh,24rem)]`) so the input and top results stay visible above iOS/Android soft keyboards, styled with `rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950` matching `ScannerDrawer` and `CartReviewModal`, plus a desktop-only (`hidden sm:flex`) keyboard hint footer (`↑↓ Navigate · ↵ Open · Esc Close`).
- **Keyboard navigation & ARIA**:
  - Input uses `role="combobox"`, `aria-expanded`, `aria-controls`, `aria-activedescendant`, `placeholder="Search products..."`, and `text-base sm:text-sm` (matching `index.css` `@media (pointer: coarse)` / `@supports (-webkit-touch-callout: none)` `16px` rules to prevent iOS auto-zoom).
  - Results container uses `role="listbox"` with `role="option"` buttons (`aria-selected`).
  - `activeIndex` resets to `0` whenever the query or results change (`-1` when empty). `ArrowDown` / `ArrowUp` cycle through results (wrapping at ends) and call `scrollIntoView({ block: "nearest" })` defensively (`typeof el?.scrollIntoView === "function"` for jsdom). `Enter` navigates to the active product (or first result if none highlighted). `Escape` on the input or dialog invokes `onClose` (stopping propagation so `Layout`'s window listener doesn't also navigate away).
- **Rich result row layout**:
  - Primary row: Product name (`font-semibold`), followed when `matched_item_names?.length` is present by ` · ` and up to 2 matched item names (`Chicken Tortilla Soup`, plus `+N more` if more than 2), and right-aligned stock pill (`{p.in_stock_count} in stock`, tabular-nums).
  - Secondary metadata line: `category_name` and `next_location_name || default_location_name` joined with `•`.
  - Conditional badge row: `Overdue ({p.next_due_on_date})` (`rose`), `Due {p.next_due_on_date}` (`amber`), and `Shopping List` / `Need {p.low_stock_amount}` (`indigo`), reusing the exact icon/badge styling from `ProductsPage.tsx`. No selection checkboxes or merge controls.
- **Alternative considered**: Embedding `QuickSearchContent` inside a bottom sheet on mobile. Rejected because soft keyboards cover bottom-anchored inputs and top-anchored sheets keep the input and top results unobstructed.

### 3. Unified `/search` Page Delegation (`web/src/pages/SearchPage.tsx`)
- **Choice**: Refactor `SearchPage.tsx` to render `<QuickSearchContent mode="page" query={query} onQueryChange={handleQueryChange} onSelectProduct={...} onDataLoaded={...} />` inside its `data-testid="search-page-box"` container. `SearchPage` retains `?q=` URL parameter management, `saveMainScrollPosition(currentSearchUrl)`, `restoreMainScrollPosition(currentSearchUrl)`, and `navigate(`/products/${p.id}`, { state: { from: currentSearchUrl } })` so `ProductDetailPage` continues showing `"Back to search results"` and restoring scroll.
- **Rationale**: Eliminates UI divergence between `/search` and the Quick Search modal while keeping deep-linking and back-navigation behavior intact.

### 4. Mobile Header Trigger & Desktop Keyboard Shortcuts (`Layout.tsx`, `shortcuts.ts`)
- **Choice**:
  - In `Layout.tsx` `<header>` right-side action group (before the `Help` button), render a mobile/tablet-only (`lg:hidden`) `Quick Search` icon button (`aria-label="Quick Search"`, `title="Quick Search"`, matching `Help` button border/height chrome). Keep the desktop sidebar `<aside>` before `<header>` in DOM order so `.first()` in `screenshots.ts` and tests continues targeting the sidebar button on desktop, keeping the desktop sidebar `Quick Search` button in its clean icon + label layout without a trailing `<kbd>` shortcut badge (relying on the `?` shortcuts modal and docs for shortcut discovery).
  - In `Layout.tsx` global `keydown` listener:
    - Intercept `(e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k"` **before** the `isTyping` early return, call `e.preventDefault()`, close `helpOpen` if open, and toggle `searchOpen`.
    - Intercept `e.key === "/"` **after** the `isTyping` and modifier guards, call `e.preventDefault()`, clear `pendingPrefix`, close `helpOpen` if open, and open `searchOpen` (clearing stale state or keeping clean focus).
    - Keep `Escape` closing `searchOpen` cleanly even if focus is inside `QuickSearch` (handled inside `QuickSearch` `onKeyDown` with `stopPropagation`, plus `Layout`'s fallback).
  - Document the shortcut in `web/src/shortcuts.ts` with `{ keys: "Cmd/Ctrl+K or /", label: "Quick Search", description: "Open global Quick Search across all products and named items", category: "Actions", key: "k" }` (omitting `route` so plain `k` does not navigate).
- **Rationale**: `Cmd+K` / `Ctrl+K` is expected to work from anywhere in command-palette interfaces (even if an inline filter input is focused), while `/` must stay suppressed during text entry so users can type `/` in forms or search boxes.

## Risks / Trade-offs

- **Docs/help staleness** → Modifying `web/src/shortcuts.ts` changes generated shortcut tables in `web/src/generated/help/index.ts`, `dist/docs/`, and `README.md`. Mitigation: Update `docs/use/search-and-shortcuts.md` and run `make docs-build` and `make docs-check` during implementation.
- **Mobile header horizontal crowding on very narrow screens** → With `Inventory | Shopping` tabs on the left and `Quick Search` + `Help` on the right (and `headerActions` on `/products/:id`), space is tight at 360px. Mitigation: Make the mobile header `Quick Search` button icon-only (`p-1.5` / `h-8 w-8` matching `Help`'s height), preserving `Help`'s existing responsive text behavior (`hidden sm:inline`).
- **Playwright screenshot & existing test selectors** → `screenshots.ts` and `Layout.test.tsx` expect a button matching `/Quick Search/i` and `input[placeholder="Search products..."]`, and `SearchPage.test.tsx` expects `data-testid="search-page-box"`, `role="separator"`, `"Clear search"`, `"3 in stock"`, and `"No products match this search."`. Mitigation: Preserve these semantic attributes and labels across the refactored `QuickSearchContent` and `SearchPage`.
