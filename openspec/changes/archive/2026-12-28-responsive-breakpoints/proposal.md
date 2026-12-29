# Proposal

## Why

The web UI's responsive breakpoints are currently inverted: the application shell switches between the persistent desktop sidebar (`256px`) and mobile navigation at `lg` (`1024px`), while data tables (`ProductsPage`, `Items in Stock`, `Price History`) remain in table view down to `md` (`768px`). As a result, at `1024px–1199px` the `256px` sidebar plus main padding (`288px` overhead) squeezes the 8-column `ProductsPage` table into `736px–911px` (clipping quick actions like `Consume` off-screen and wrapping text into 3–4 lines), and at `768px–1023px` users see mobile navigation paired with a still-clipped table.

## What Changes

- Introduce a custom Tailwind v4 theme breakpoint `--breakpoint-nav: 56rem` (`896px`) in `web/src/index.css` so mobile navigation applies below `896px` and the persistent desktop sidebar appears at `896px` and wider.
- Migrate all shell-coupled `lg:` responsive classes to `nav:` across `Layout.tsx`, `ProductsPage.tsx`, `ProductDetailPage.tsx`, `ShoppingPage.tsx`, `BulkActionBar.tsx`, `ActionMenu.tsx`, and `ContextualHelpDrawer.tsx` (covering the sidebar, mobile drawer, fixed/static header, `Inventory | Shopping` header tabs, mobile Quick Search button, bottom dock, segmented status strip, filter chips, action clusters, overlay sheets, help drawer, and toast clearance).
- Replace `md:` table-vs-card switches with local `@container` wrappers placed outside `<main>` (keeping inline `position: fixed` `ModalBackdrop` dialogs and page toasts viewport-fixed):
  - `ProductsPage`: switch between single-column cards (`grid-cols-1`) with toolbar sort (`products-mobile-sort`) and the 8-column table at container width `@[912px]` (corresponding to `>= 1200px` viewport with the desktop sidebar).
  - `ProductDetailPage` (`Items in Stock`): switch between stacked cards and the items table using `nav:@[740px]` (~`1060px` viewport with the desktop sidebar; the `nav:` prefix prevents container-width rebound in mobile-nav mode).
  - `PriceHistorySection`: switch between stacked purchase rows and the 6-column table using `nav:@[680px]` (~`1000px` viewport with the desktop sidebar; the `nav:` prefix prevents container-width rebound in mobile-nav mode).
- Raise `SectionNavLayout` (Settings and User Guide `240px` secondary sidebar) and `Layout`'s `splitPane` (`overflow-hidden p-0`) from `md` (`768px`) to `lg` (`1024px`) so two sidebars never appear simultaneously in the `896px–1023px` band.
- Add `Select all (N)` / `Deselect all` above a hairline divider at the top of the desktop `BulkActionBar` `More` popover (matching the mobile `More` sheet) so bulk selection remains complete in the `896px–1199px` middle zone where the desktop sidebar is shown alongside single-column cards with no table header checkbox.

## Capabilities

### New Capabilities

<!-- None -->

### Modified Capabilities

- `web-ui`: Update the shell/navigation/dock/overlay breakpoint from `1024px` to `896px` (`nav`), switch the `ProductsPage` table, single-column card list, and toolbar sort controls at local container width `@[912px]` (`1200px` viewport with sidebar), raise the Settings split-pane sub-navigation boundary from `md` (`768px`) to `lg` (`1024px`), update `ContextualHelpDrawer` safe-area clearance from `lg` to `nav`, and include `Select all` / `Deselect all` in the desktop `BulkActionBar` `More` popover.
- `product-detail-responsive-ui`: Switch `Items in Stock` between cards and table at `nav:@[740px]` (~`1060px` viewport with sidebar) and `Price History` purchase rows at `nav:@[680px]` (~`1000px` viewport with sidebar), update bulk/overlay breakpoints from `1024px` to `896px` (`nav`), and include `Select all` / `Deselect all` in the desktop `More` popover.
- `documentation`: Raise the in-app User Guide (`SectionNavLayout`) split-pane left sub-navigation vs grouped dropdown boundary from `md` (`768px`) to `lg` (`1024px`), matching Settings.
- `demo-mode`: Update the demo banner responsive viewport scenario boundary from `1024px` to `896px`.

## Impact

- **Affected frontend files (10 source files)**: `web/src/index.css`, `web/src/components/Layout.tsx`, `web/src/pages/ProductsPage.tsx`, `web/src/pages/ProductDetailPage.tsx`, `web/src/pages/ShoppingPage.tsx`, `web/src/components/BulkActionBar.tsx`, `web/src/components/ActionMenu.tsx`, `web/src/components/ContextualHelpDrawer.tsx`, `web/src/components/products/PriceHistorySection.tsx`, and `web/src/components/SectionNavLayout.tsx`, plus their corresponding Vitest unit tests.
- **Unchanged systems**: No backend, API, database, or environment variable changes. Desktop documentation screenshots (`1280x800` in `web/scripts/docs/screenshots.ts`) remain in desktop sidebar + full table view. `isMobileDevice()` in `web/src/utils/scannerPreferences.ts` (`max-width: 767px` + `pointer: coarse` for camera auto-start) remains unchanged.
