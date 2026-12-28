# Proposal

## Why

Users reorganizing categories, default locations, due-date policies, replenishment rules, or label print modes across multiple products currently have to open `/products/:id/edit` one product at a time. Items on `/products/:id` already support bulk editing through `ItemsBulkBar` -> `ItemEditModal` -> `POST /api/items/bulk`, and bringing the same modal and atomic partial-patch pattern to the Products bulk action bar makes catalog maintenance fast and consistent.

## What Changes

- Add an atomic `POST /api/products/bulk` (`action: "update"`) endpoint supporting partial updates across core organization and rule fields: `category_id`, `default_location_id`, `disable_due_date`, `use_average_for_due_date`, `default_due_days`, `default_due_days_on_open`, `default_due_days_on_freeze`, `default_due_days_on_thaw`, `minimum_value`, `track_partial_stock`, `replenish_lead_days`, and `label_print_mode`.
- Mirror `POST /api/items/bulk` by skipping required category custom-field enforcement during bulk product updates while preserving existing stored product, variant, and item custom field values across category moves.
- Add **`Edit`** (pencil icon) at the top of the **`Catalog`** group inside the **`More`** menu/sheet on `ProductsBulkBar` (above `Merge` and `Reclassify`) whenever one or more products are selected, leaving the two primary bar/dock action slots unchanged.
- Add `ProductBulkEditModal` opened from `ProductsPage` for both single (`1`) and multi (`N`) product selections, using inline category/location creation, coupled due-date and replenishment controls, and (for `N > 1`) an iTunes-style checkbox + `"Varies"` mass-edit UX: label aligned above the control, apply-checkbox directly to the left of the value control (hidden when `N = 1`), shared values pre-shown or `"Varies"` when differing, editing auto-checks the box, unchecking excludes the field and restores its initial value / `"Varies"`, and checking a blank nullable field clears it (`Will clear`).
- Update `ItemEditModal` (used for bulk item edits on `/products/:id`) to reuse the same shared `BulkFieldRow` checkbox + `"Varies"` UX when editing multiple items (`N > 1`) for consistency across both bulk edit modals.
- Exclude `name`, default measurements, `use_item_names`, `use_item_measurements`, and custom fields from bulk editing.
- Add translations across all `web/src/locales/*.json` files, update `docs/use/inventory-and-expiration.md` and `docs/api.md`, add API and UI tests, and add a changelog fragment under `changelog.d/Added/bulk-edit-products.md`.

## Capabilities

### New Capabilities

_(none)_

### Modified Capabilities

- `inventory-catalog`: Add atomic partial-patch bulk product metadata updates via `POST /api/products/bulk` (`action: "update"`), including coupled due-date/replenishment rules and skipping required custom-field checks while preserving stored values.
- `web-ui`: Add **`Edit`** to the `ProductsBulkBar` `Catalog` overflow group and define the `ProductBulkEditModal` workflow for single and multi-product selections on the Products list.

## Impact

- Backend: `internal/api/server.go`, `internal/api/catalog.go`, and Go tests (`internal/api/products_bulk_test.go` or `internal/api/catalog_test.go`).
- Frontend: `web/src/components/BulkFieldRow.tsx`, `web/src/components/ProductsBulkBar.tsx`, `web/src/components/ProductsBulkBar.test.tsx`, `web/src/components/products/ProductBulkEditModal.tsx`, `web/src/components/products/ProductBulkEditModal.test.tsx`, `web/src/components/products/ItemEditModal.tsx`, `web/src/pages/ProductsPage.tsx`, `web/src/pages/ProductsPage.test.tsx`, `web/src/pages/ProductDetailPage.test.tsx`, and `web/src/locales/*.json`.
- Documentation & release notes: `docs/use/inventory-and-expiration.md`, `docs/api.md`, and `changelog.d/Added/bulk-edit-products.md`.
- No SQLite schema migrations, new dependencies, or environment variable changes.
