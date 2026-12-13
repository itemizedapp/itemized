# Proposal

## Why

`ProductsBulkBar` (product list pages) and `ItemsBulkBar` (product detail page) duplicate ~300 lines of floating-bar, popover, mobile-dock, and action-sheet markup and have drifted visually and functionally. Their `More` overflow menus currently render a flat ungrouped stack of bright multi-colored icons (mixing stock, shopping, and catalog actions), show `Consume All` even when every selected product only has 1 unit in stock (duplicating primary `Consume`), drift in popover width (`w-52` vs `w-48`), labels (`"Add to List"` vs `"Add to Shopping List"`), and mobile sheet nouns (`"selected items"` on product lists), and present `ProductsPage` bulk errors in a scrollable top banner rather than a floating toast matching `ProductDetailPage`.

## What Changes

- Extract a shared `BulkActionBar` primitive (`web/src/components/BulkActionBar.tsx`) used by both `ProductsBulkBar` and `ItemsBulkBar`, unifying the desktop sticky floating bar, `w-48` adaptive `More` popover (opening upward when space permits and flipping downward when near the top header/scroll container edge, with internal overflow scrolling on very short viewports), outside-click/`Escape` handling, mobile 4-slot bottom dock takeover, and mobile upward `More` sheet (`Select all` / `Deselect all`, grouped overflow actions, and automatic non-empty group dividers).
- Group overflow actions with plain hairline dividers (no section header labels):
  - `ProductsBulkBar` `More`: Stock (`Consume All`, `Mark Spoiled`) | Shopping (`Add to Cart`, `Add to List`, `Remove from List`) | Catalog (`Merge`, `Reclassify`) | Destructive (`Delete Product`).
  - `ItemsBulkBar` `More`: Stock (`Open`, `Mark Spoiled`) | Labels (`Reprint Labels`) | Destructive (`Delete Item`).
- Standardize the overflow icon palette to muted neutral slate (`text-slate-500 dark:text-slate-400`) for all non-destructive items in `More`, keeping semantic color on primary bar/dock actions and rose exclusively on destructive `Delete Product` / `Delete Item`.
- Refine `Consume All` in `ProductsBulkBar`: switch icon from `CheckCheck` to `PackageMinus` (pairing with `PackageCheck` and `PackageX`) and render `Consume All` only when at least one selected product has `in_stock_count > 1` (`hasMultiStockSelected`).
- Fix consistency polish items: entity-accurate mobile sheet header (`"Actions for N selected product(s)"` on `ProductsBulkBar`, `"Actions for N selected item(s)"` on `ItemsBulkBar`), consistent `"Add to List"` label across bar and overflow (replacing `"Add to Shopping List"`), consistent `w-48` desktop popover width, and a dismissible floating bottom error toast for `ProductsPage` bulk errors (matching `quickConsumeError` and `ProductDetailPage`).
- Update component and page tests (`web/src/components/BulkActionBar.test.tsx`, `web/src/components/ProductsBulkBar.test.tsx`, `web/src/components/ItemsBulkBar.test.tsx`, `web/src/pages/ProductsPage.test.tsx`, `web/src/pages/ProductDetailPage.test.tsx`).

## Capabilities

### New Capabilities
<!-- None; refines existing web UI and product-detail capabilities. -->

### Modified Capabilities
- `web-ui`: Standardize shared bulk action bar / overflow UX across product list views and product detail, add plain-divider domain grouping, neutral overflow icons, `PackageMinus` + `in_stock_count > 1` gating for `Consume All`, entity-accurate mobile sheet titles, consistent `"Add to List"` copy, and floating bulk error toasts on `ProductsPage`.
- `product-detail-responsive-ui`: Align `ItemsBulkBar` overflow grouping (`Open`, `Mark Spoiled` | `Reprint Labels` | `Delete Item`), ordering (`Open` above `Mark Spoiled`), and muted neutral icon styling with the shared `BulkActionBar` standard.

## Impact

- **Frontend**: New `web/src/components/BulkActionBar.tsx` and `web/src/components/BulkActionBar.test.tsx`; updates to `web/src/components/ProductsBulkBar.tsx`, `web/src/components/ProductsBulkBar.test.tsx`, `web/src/components/ItemsBulkBar.tsx`, `web/src/components/ItemsBulkBar.test.tsx`, `web/src/pages/ProductsPage.tsx`, `web/src/pages/ProductsPage.test.tsx`, and `web/src/pages/ProductDetailPage.test.tsx`.
- **Backend / Database**: None (pure frontend UI refactor and UX standardization).
- **Out of scope**: Shopping Put Away tab (`web/src/pages/ShoppingPage.tsx`) remains its own specialized workflow.
