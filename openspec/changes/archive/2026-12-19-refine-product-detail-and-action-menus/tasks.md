# Tasks

## 1. Shared `ActionMenu` Primitive & `BulkActionBar` Refactor

- [x] 1.1 Create `web/src/components/ActionMenu.tsx` exporting `ActionMenu`, `ActionMenuGroups`, `ActionMenuSheet`, `ActionMenuGroup`, and `ActionMenuItem` with a `w-48` portal-rendered (`createPortal(..., document.body)`) adaptive desktop popover (viewport-clamped `fixed` positioning, scroll/resize handling, `Escape` and outside-click dismissal) and `< lg` upward mobile bottom sheet (`role="dialog"`, title header, close button, backdrop/`Escape` dismissal), hairline group dividers only between non-empty groups, muted neutral slate icons, and destructive rose styling.
- [x] 1.2 Add unit tests in `web/src/components/ActionMenu.test.tsx` covering grouped dividers (no empty/leading/duplicate dividers), neutral vs. destructive styling, `Escape` and outside-click/backdrop dismissal, adaptive placement, and mobile sheet rendering; verify with `cd web && npm test -- ActionMenu`.
- [x] 1.3 Refactor `web/src/components/BulkActionBar.tsx` to reuse `ActionMenuGroups` and `ActionMenuSheet` (passing `Select all / Deselect all` as the mobile leading item) while preserving all existing `data-testid` attributes and props; verify with `cd web && npm test -- BulkActionBar`.

## 2. Product Detail Header, Items in Stock & Variants

- [x] 2.1 Update the `/products/:id` header in `web/src/pages/ProductDetailPage.tsx` to show `Add to List` / `On List`, neutral secondary `Edit`, and a `[...]` `ActionMenu` (`Print Label` when `printers_enabled` | divider | destructive rose `Delete Product`), keeping `+ Add Item` as the sole solid indigo primary CTA and preserving single-row responsive wrapping with wrapping title/category subtitle.
- [x] 2.2 Consolidate `Items in Stock` in `web/src/pages/ProductDetailPage.tsx` to the 5-column desktop table (`Item / Variant` with item name, variant name, inline measurement pill even when variant is unset, muted notes and item custom fields; `Location`; `Purchase` with price/store and purchase date; `Due` with overdue pill via `localTodayISO()` and `Opened YYYY-MM-DD` badge only when set; `Actions`) and compact mobile cards (checkbox, title/location, right-aligned due/opened badge, muted purchase line, optional notes/custom fields, right-aligned action footer).
- [x] 2.3 Replace per-item inline 4-button controls on desktop rows and mobile cards with a quiet neutral `Consume` button (matching `ProductsPage`, warming to amber on hover) plus a `[...]` `ActionMenu` mirroring `ItemsBulkBar` (`Open` when unopened, `Edit`, `Mark Spoiled` | `Print Label` when `printers_enabled` | destructive rose `Delete Item`), adding `handleSingleMarkSpoiled` (`POST /api/items/bulk` with `reason: "spoiled"` and 8-second Undo toast) and `handleSingleDelete` (`window.confirm("Delete this item?")` then `DELETE /api/items/:id`).
- [x] 2.4 Update `Variants & Barcodes` cards in `web/src/pages/ProductDetailPage.tsx` to move `Edit Variant` and divider-separated destructive rose `Delete Variant` into a `[...]` `ActionMenu`, and collapse the paired `[Add barcode... | scan | qty | Add]` form behind a quiet `+ Add barcode` trigger (preserving `barcodeDrafts` across collapse/expand and keeping the form open after adding).
- [x] 2.5 Update `web/src/pages/ProductDetailPage.test.tsx` to cover the new header/item/variant `ActionMenu` interactions, single-item `Mark Spoiled` and `Delete Item`, `printers_enabled: false` divider omission, already-opened `Opened` badge and omitted `Open`, 5-column desktop layout, compact mobile cards, and collapsible barcode form; verify with `cd web && npm test -- ProductDetailPage`.

## 3. Price History Grid & Purchase Ledger Cap

- [x] 3.1 Update `web/src/components/products/PriceHistorySection.tsx` to use `sm:grid-cols-2 lg:grid-cols-3` for the store comparison summary grid and initially display the 5 most recent entries across both mobile and desktop views with an inline `Show all N purchases` / `Show fewer` toggle (`aria-expanded`) when `entries.length > 5`, resetting to collapsed when `productId` or `range` changes.
- [x] 3.2 Add/update tests in `web/src/pages/ProductDetailPage.test.tsx` covering the 3-column desktop store grid, initial 5-row cap with expand/collapse toggle and reset on range change, and omission of the toggle for 5 or fewer entries; verify with `cd web && npm test -- ProductDetailPage`.

## 4. App-Wide `ActionMenu` & Action Hierarchy Rollout

- [x] 4.1 Update `LocationDetailPage` header in `web/src/pages/TaxonomyPages.tsx` so `Audit` is the sole solid indigo primary CTA and `Edit` and (when `printers_enabled`) `Print Location Label` render as quiet neutral secondary buttons.
- [x] 4.2 Update `LocationsPage` and `CategoriesPage` tree rows in `web/src/pages/TaxonomyPages.tsx` to keep `Audit` (populated locations) and `Fields` (categories) inline and group `Edit`, `Print Label` (locations when `printers_enabled`), and divider-separated destructive rose `Delete` inside a `[...]` `ActionMenu`.
- [x] 4.3 Update `StoreLayoutsPage` cards in `web/src/pages/StoreLayoutsPage.tsx` to replace inline `Edit` and red `Delete` buttons with a `[...]` `ActionMenu` (`Edit` | divider | destructive rose `Delete`).
- [x] 4.4 Update `web/src/pages/TaxonomyPages.test.tsx` and `web/src/pages/StoreLayoutsPage.test.tsx` for the new `ActionMenu` interactions and `LocationDetailPage` button hierarchy; verify with `cd web && npm test -- TaxonomyPages StoreLayoutsPage`.

## 5. Verification

- [x] 5.1 Run full frontend and backend verification: `cd web && npm test && npm run build`, `go test ./...`, `go vet ./...`, `gopls check` on Go files, `make docs-build` (without regenerating screenshots), and `make build`, confirming all checks pass cleanly.

## 6. Changelog

- [x] 6.1 Add a changelog fragment at `changelog.d/Changed/refine-product-detail-and-action-menus.md` following `.agents/rules/changelog.md` summarizing the calmer Product Detail layout, shared `ActionMenu`, and app-wide action hierarchy updates, and verify with `make release-check`.

## Workflow follow-up

- Review and archive `refine-product-detail-and-action-menus` after implementation and verification complete.
