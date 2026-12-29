# Tasks

## 1. Theme & Application Shell Breakpoint (`--breakpoint-nav: 56rem` / `896px`)

- [x] 1.1 Define `@theme { --breakpoint-nav: 56rem; }` in `web/src/index.css` and migrate all shell-coupled `lg:` classes to `nav:` in `web/src/components/Layout.tsx` (sidebar, mobile drawer, fixed/static header, `Inventory | Shopping` header tabs, mobile Quick Search button, bottom dock, demo banner safe-area top padding, drawer footer padding, and main bottom padding). Update `web/src/components/Layout.test.tsx` assertions to match `nav:` and verify `cd web && npm test -- src/components/Layout.test.tsx` passes.
- [x] 1.2 Migrate shell-coupled `lg:` classes to `nav:` in `web/src/components/ActionMenu.tsx`, `web/src/components/ContextualHelpDrawer.tsx`, `web/src/components/BulkActionBar.tsx`, `web/src/pages/ProductsPage.tsx` (status tabs, filter chips, toast bottom clearance), `web/src/pages/ProductDetailPage.tsx` (toast bottom clearance), and `web/src/pages/ShoppingPage.tsx` (desktop action clusters, toast bottom clearance). Update corresponding breakpoint class assertions in their unit tests (`ActionMenu`, `ContextualHelpDrawer`, `BulkActionBar`, `ProductsPage.test.tsx`, `ProductDetailPage.test.tsx`, `ShoppingPage.test.tsx`) and verify those tests pass.

## 2. Local `@container` Table/Card Switches & Single-Column Middle Zone

- [x] 2.1 In `web/src/pages/ProductsPage.tsx`, switch `products-mobile-sort` inside the toolbar `@container` from `md:hidden` to `@[912px]:hidden`, and wrap `products-card-list` (`grid-cols-1`) and `products-table` in a local `@container` div (keeping `BulkActionBar`, modals, and toasts outside it so `position: fixed` descendants stay viewport-fixed) switching at `@[912px]:hidden` / `hidden @[912px]:block`. Update `web/src/pages/ProductsPage.test.tsx` to verify the `@[912px]` container switches and `grid-cols-1` card layout, and confirm `cd web && npm test -- src/pages/ProductsPage.test.tsx` passes.
- [x] 2.2 In `web/src/pages/ProductDetailPage.tsx`, add `@container` to the `Items in Stock` card container and switch `items-mobile-list` and the desktop items table from `md:hidden` / `hidden md:block` to `nav:@[740px]:hidden` / `hidden nav:@[740px]:block`. In `web/src/components/products/PriceHistorySection.tsx`, add `@container` to the purchase history ledger wrapper and switch stacked rows and the 6-column table from `md:hidden` / `hidden md:block` to `nav:@[680px]:hidden` / `hidden nav:@[680px]:block`. Update unit tests in `ProductDetailPage.test.tsx` (and `PriceHistorySection` tests if present) to assert the new container-scoped classes and confirm they pass.
- [x] 2.3 Run `npm --prefix web run build` and inspect the emitted stylesheet under `web/dist/assets/*.css` to verify Tailwind v4 emits valid media + container rules for `--breakpoint-nav` (`56rem`), `@[912px]`, `nav:@[740px]`, and `nav:@[680px]`.

## 3. Split-Pane Double-Sidebar Prevention & Desktop Bulk Select All

- [x] 3.1 Update `web/src/components/SectionNavLayout.tsx` and the `splitPane` branch on `<main>` in `web/src/components/Layout.tsx` from `md:` (`768px`) to `lg:` (`1024px`) (`lg:overflow-hidden lg:p-0`, `lg:flex`, `lg:hidden`, `lg:block`, plus `nav:pb-0` for bottom-dock clearance so Settings/User Guide never show two sidebars simultaneously in `896px–1023px`). Update related tests (`Layout.test.tsx`, `SettingsPage.test.tsx`, `HelpPage.test.tsx`, or `SectionNavLayout` tests) and verify they pass.
- [x] 3.2 Update `web/src/components/BulkActionBar.tsx` to render `Select all (N)` / `Deselect all` above a plain hairline divider at the top of the desktop `More` popover (matching the mobile `ActionMenuSheet` `leadingItem`) so bulk selection remains complete in the `896px–1199px` desktop-sidebar card zone. Add/update unit tests verifying `Select all` / `Deselect all` appears and toggles selection in both the desktop `More` popover and mobile sheet, and verify `cd web && npm test -- src/pages/ProductsPage.test.tsx src/pages/ProductDetailPage.test.tsx` passes.

## 4. Verification

- [x] 4.1 Run `cd web && npm test`, `go test ./...`, `go vet ./...`, `gopls check` on Go files, `make docs-build` (rebuilding generated docs, in-app help, and `README.md` without running `make docs-screenshots`), `make docs-check`, and `make build` (rebuilding `web/dist` and the `itemized` binary), fixing any errors reported.

## 5. Changelog Fragment

- [x] 5.1 Add `changelog.d/Changed/responsive-breakpoints.md` following `.agents/rules/changelog.md` summarizing the updated mobile navigation (`896px`), container-aware table-to-card breakpoints (`~1200px` for inventory, `~1060px` for items, `~1000px` for price history), Settings/User Guide split-pane cutoff (`1024px`), and desktop `More` menu `Select all` / `Deselect all`.

## Workflow follow-up

- Archive the change once implementation and review checks are complete, and run `make release-check` to validate changelog fragment formatting.
