# Proposal

## Why

Commit `0f2e659` introduced `HierarchyPath` inside `web/src/components/LocationBreakdown.tsx` to dim parent prefixes in `"Parent > Child > Grandchild"` paths on `ProductsPage` (and multi-location breakdowns in `QuickSearch`). Other high-impact screens still render flat `"Parent > Child"` strings—including single-location and category lines right inside `QuickSearch`—and the current `HierarchyPath` hardcodes `text-slate-700 dark:text-slate-300` for the leaf and `text-slate-400 dark:text-slate-500` for the parent. That hardcoded palette would brighten already de-emphasized metadata rows or clash with primary controls, indigo-highlighted selected dropdown rows, and excluded strikethrough rows.

## What Changes

- Extract a standalone `HierarchyPath` component and `splitHierarchyPath` helper into `web/src/components/HierarchyPath.tsx` (re-exporting compatibility aliases from `web/src/components/LocationBreakdown.tsx` as needed) where:
  - The **leaf segment inherits its container's existing text color** (never brightening de-emphasized text).
  - The **ancestor prefix including the trailing `" > "` separator dims relatively** (e.g., `opacity-60`, with an opt-out prop so already-muted excluded/strikethrough rows stay uniform).
- Apply `HierarchyPath` across all confirmed high-impact surfaces:
  1. `web/src/pages/ProductsPage.tsx` (update existing category and location table/mobile card usage to the inheriting component; keep desktop location column contrast aligned with category while honoring mobile metadata's existing muted color).
  2. `web/src/components/QuickSearch.tsx` (powers both Quick Search modal and `/search`: apply to category names and single/fallback location lines so they match `LocationBreakdownList`).
  3. `web/src/pages/ProductDetailPage.tsx` (header category subtitle, desktop and mobile in-stock item locations, and recently consumed item locations).
  4. `web/src/pages/ShoppingPage.tsx` (category section headers, hidden/dismissed item categories, and default/item locations across List, In Cart, and Put Away single, uniform-group, and expanded rows).
  5. `web/src/components/HierarchySelect.tsx` (selected trigger value, cross-hierarchy search results in both default and indigo-selected states, and drilled-in parent breadcrumb header).
  6. `web/src/components/ScannerDrawer.tsx` (product match categories in Purchase, Consume, Open, and Transfer; staged transfer item locations; and action candidate item locations).
  7. `web/src/components/shopping/StoreLayoutEditorModal.tsx` (flat draggable category rows: dim parents on active rows, leave excluded strikethrough rows uniformly muted).
  8. `web/src/pages/TaxonomyPages.tsx` (`CategoriesPage` default location badge on category rows).
- **Explicitly Out of Scope**:
  - Indented trees (`Layout.tsx` sidebar, `CategoriesPage`/`LocationsPage` item names).
  - `LocationDetailPage` ancestor-only subtitle (the leaf is already the `<h2>`).
  - Secondary modals/chips (`ProductsPage` mobile filter chips and Merge modal, `ProductFormPage` similar products warning, `CategoryCustomFieldsModal`, and `ScannerDrawer` audit inline `"from {{location}}"` text).
  - Plain-text toasts, tooltips, and labels.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `web-ui`: Render `" > "`-delimited category and location paths with relatively dimmed parent prefixes while preserving the leaf segment's existing container color across `ProductsPage`, `QuickSearch` (`/search` and modal), `ProductDetailPage`, `ShoppingPage`, `ScannerDrawer`, `StoreLayoutEditorModal`, and `CategoriesPage` default location badges.
- `hierarchy-navigation`: Render `" > "`-delimited paths inside `HierarchySelect` (trigger value, cross-hierarchy search results in both unselected and selected states, and drilled-in parent breadcrumb header) with relatively dimmed parent prefixes while leaving indented tree views unchanged.

## Impact

- **Frontend (React / TypeScript)**: New `web/src/components/HierarchyPath.tsx`; updates to `web/src/components/LocationBreakdown.tsx`, `web/src/components/QuickSearch.tsx`, `web/src/components/HierarchySelect.tsx`, `web/src/components/ScannerDrawer.tsx`, `web/src/components/shopping/StoreLayoutEditorModal.tsx`, `web/src/pages/ProductsPage.tsx`, `web/src/pages/ProductDetailPage.tsx`, `web/src/pages/ShoppingPage.tsx`, and `web/src/pages/TaxonomyPages.tsx`, plus targeted Vitest unit/component tests.
- **Changelog**: Fragment under `changelog.d/Changed/dim-hierarchy-parents.md`.
- **No backend, API, database migration, environment variable, or breaking changes.**
