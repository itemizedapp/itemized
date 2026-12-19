# Proposal

## Why

The Product detail screen (`/products/:id`) has become visually noisy and dense even though all of its data is valuable: competing solid indigo, amber, and rose buttons repeat across the header and every item row/card, the desktop `Items in Stock` table spans 9–10 cramped columns (including a mostly empty `Opened` column and tightly wrapped notes), mobile item cards carry 4-button footers, Price History renders its entire purchase ledger unconditionally, and every variant card permanently displays an inline barcode input form. Meanwhile, `BulkActionBar` already established a clean grouped overflow popover/sheet pattern and `ProductsPage` uses a calm neutral-until-hover `Consume` button, yet headers and individual rows across Product Detail, Locations, Categories, and Stores still expose noisy inline button clusters.

## What Changes

- **Shared `ActionMenu` primitive**: Extract `BulkActionBar`'s overflow popover/mobile bottom sheet language into a reusable `ActionMenu` component (`web/src/components/ActionMenu.tsx`) featuring a `w-48` adaptive desktop popover, `< lg` upward mobile bottom sheet, plain hairline group dividers, muted neutral slate icons, destructive rose styling at the bottom, and `Escape` / outside-click dismissal. Refactor `BulkActionBar` to reuse the same shared menu/sheet primitives.
- **Calm app-wide action hierarchy** (at most one solid indigo primary CTA per view, quiet neutral inline frequent action(s), and occasional or destructive actions inside `ActionMenu`):
  - **Product Detail header** (`web/src/pages/ProductDetailPage.tsx`): Display `[Add to List / On List]`, neutral secondary `[Edit]`, and a `[...]` `ActionMenu` (`Print Label` when `printers_enabled`, divider, destructive rose `Delete Product`), leaving **`+ Add Item`** as the single primary indigo CTA.
  - **Product Detail `Items in Stock` actions** (`web/src/pages/ProductDetailPage.tsx`): Replace per-item `Open`, solid amber `Consume`, `Edit`, and `Print` buttons with a single quiet neutral **`Consume`** button (warming to amber on hover, matching `ProductsPage`) plus a grouped `[...]` `ActionMenu` mirroring `ItemsBulkBar` (`Open` when unopened, `Edit`, `Mark Spoiled` | `Print Label` when `printers_enabled` | destructive rose `Delete Item` with confirmation prompt).
  - **Location Detail header** (`web/src/pages/TaxonomyPages.tsx`): Make **`Audit`** the single primary indigo CTA and style `Edit` and `Print Location Label` (when `printers_enabled`) as quiet neutral secondary buttons (fixing the current solid-indigo print button without introducing a 1-item overflow menu).
  - **Locations & Categories tree rows** (`web/src/pages/TaxonomyPages.tsx`): Keep each row's primary domain action (`Audit` on populated locations, `Fields` on categories) inline and move `Edit`, `Print Label` (on locations when `printers_enabled`), and destructive rose `Delete` into a `[...]` `ActionMenu`.
  - **Stores cards** (`web/src/pages/StoreLayoutsPage.tsx`): Replace inline `[Edit]` and red `[Delete]` buttons with a `[...]` `ActionMenu` (`Edit`, divider, destructive rose `Delete`).
- **Tighter `Items in Stock` presentation on `/products/:id`**:
  - Consolidate the desktop table from 9–10 columns to 5 breathable columns: `Item / Variant` (item name if set, variant name, per-item measurement pill anchored even when variant is unset, muted notes and item custom fields underneath), `Location`, `Purchase` (price + store on line 1, muted purchase date on line 2), `Due` (overdue/due-soon pills matching `ProductsPage`, plus a compact `Opened YYYY-MM-DD` badge only when opened), and `Actions` (`[Consume]` + `[...]`).
  - Tighten mobile item cards into scannable cards with checkbox, title/location, right-aligned due/opened status, muted purchase summary line, notes/custom fields only when present, and `[Consume] [...]` footer instead of the 4-button grid and empty `Opened —` slot.
- **Price History polish** (`web/src/components/products/PriceHistorySection.tsx`):
  - Tighten the store comparison summary grid to `sm:grid-cols-2 lg:grid-cols-3` so 3 stores sit evenly on one desktop row.
  - Show up to the latest 5 purchase history entries initially with an inline `"Show all N purchases"` / `"Show fewer"` toggle when `entries.length > 5` (omitting the toggle when there are 5 or fewer entries).
- **Collapsible `Variants & Barcodes` card actions** (`web/src/pages/ProductDetailPage.tsx`):
  - Collapse each variant card's paired `[Add barcode... | scan | qty | Add]` form behind a quiet `+ Add barcode` trigger that expands inline on demand, and move `Edit Variant` / `Delete Variant` into a `[...]` `ActionMenu` on each variant card.

## Capabilities

### New Capabilities

_(None — all changes refine existing frontend capabilities.)_

### Modified Capabilities

- `product-detail-responsive-ui`: Update product header action hierarchy, consolidate desktop `Items in Stock` to 5 columns with compact mobile cards, replace per-item 4-button controls with quiet `Consume` + grouped `ActionMenu` (adding single-item `Mark Spoiled` and `Delete Item`), add collapsible Add Barcode disclosure and `ActionMenu` on variant cards, and tighten Price History with a 3-column desktop store grid and 5-row initial purchase log cap.
- `web-ui`: Align product detail view and bulk/overflow summary with the new header/row/variant layout, update Categories/Locations/Location Detail/Stores action layouts, and generalize the bulk overflow popover/sheet into a shared reusable `ActionMenu` primitive across single-entity and bulk surfaces.

## Impact

- **Affected code** (frontend-only; no Go API or SQLite schema changes):
  - New: `web/src/components/ActionMenu.tsx`, `web/src/components/ActionMenu.test.tsx`
  - Modified: `web/src/components/BulkActionBar.tsx`, `web/src/pages/ProductDetailPage.tsx`, `web/src/components/products/PriceHistorySection.tsx`, `web/src/pages/TaxonomyPages.tsx`, `web/src/pages/StoreLayoutsPage.tsx`
  - Tests updated: `web/src/components/BulkActionBar.test.tsx`, `web/src/pages/ProductDetailPage.test.tsx`, `web/src/pages/TaxonomyPages.test.tsx`, `web/src/pages/StoreLayoutsPage.test.tsx`
- **APIs / Dependencies**: Zero backend changes, zero new npm or Go dependencies.
- **Docs**: `make docs-build` updates generated docs/in-app help if needed (screenshots are only regenerated during `release-prepare`).
