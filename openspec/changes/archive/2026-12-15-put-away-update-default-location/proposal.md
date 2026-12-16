# Proposal

## Why

`products.default_location_id` is currently only set when a product is created or manually edited. When putting groceries away in Shopping Mode (`Put Away` -> `Set Location`) or immediately purchasing an existing product, users often place an item somewhere other than its original default location. Automatically mutating defaults from historical placements would cause unwanted drift (for example, temporarily placing an opened jar in the Fridge instead of the Pantry), so an explicit opt-in toggle gives users control with zero accidental drift.

## What Changes

- Accept an optional boolean `set_as_default_location` (default `false`) on `POST /api/shopping/put-away/transfer`, `POST /api/shopping-list/{id}/put-away`, `POST /api/workflows/purchase`, and `POST /api/items`.
- Refactor `placePutAwayItems` in `internal/api/shopping.go` so item location moves, due-date reconciliation, `shopping_put_away_items` deletions, and conditional `products.default_location_id` updates execute atomically inside a single SQLite transaction before post-commit label printing, publishing both shopping and inventory updates. Also ensure `POST /api/shopping/put-away/done` syncs `items.location_id` to `products.default_location_id` when a remaining put-away item's location differs from its product's current default (for example, after an earlier partial transfer updated the default).
- In the Shopping Mode `Put Away` `Set Location` modal (`web/src/pages/ShoppingPage.tsx`), reveal an unchecked opt-in checkbox (`"Also set as default location for <Product>"` when all selected items share one product, or `"Set as default location"` when multiple products are selected) whenever a chosen destination differs from at least one selected item's `default_location_id`, hiding and resetting it when no location is chosen or all selected items already default to that location.
- Extend immediate Purchase in `PurchaseItemForm` (`web/src/components/shopping/PurchaseItemForm.tsx`, wired in `web/src/components/ScannerDrawer.tsx` and `web/src/components/products/AddItemModal.tsx`) with the same opt-in checkbox when choosing a non-default location for an existing product.
- Refresh cached shopping, product, and inventory React Query caches after opt-in default-location updates and document the behavior in `docs/use/shopping-mode.md` and `docs/api.md`.

## Capabilities

### New Capabilities

### Modified Capabilities
- `shopping-mode`: Add opt-in default storage location update to `POST /api/shopping/put-away/transfer` and the `Put Away` `Set Location` modal, execute put-away placement atomically in a transaction, and align `Done` / `Default Location` item placement with updated product defaults.
- `barcode-scanning`: Add opt-in default storage location checkbox to immediate `Purchase` (`Put Away Immediately`) for existing products when selecting a location different from `product.default_location_id`.
- `inventory-catalog`: Support optional `set_as_default_location` on `POST /api/shopping-list/{id}/put-away`, `POST /api/workflows/purchase` (existing products), and `POST /api/items`.

## Impact

- **Database**: None (reuses existing `products.default_location_id` foreign key; no SQLite migration needed).
- **Backend**: `internal/api/shopping.go`, `internal/api/shopping_list.go`, `internal/api/workflows.go`, `internal/api/items.go`, plus Go API tests in `internal/api/shopping_test.go`, `internal/api/shopping_list_test.go`, and `internal/api/api_test.go`.
- **Frontend**: `web/src/api.ts`, `web/src/pages/ShoppingPage.tsx`, `web/src/components/shopping/PurchaseItemForm.tsx`, `web/src/components/ScannerDrawer.tsx`, `web/src/components/products/AddItemModal.tsx`, plus Vitest tests in `web/src/pages/ShoppingPage.test.tsx`, `web/src/components/shopping/PurchaseItemForm.test.tsx`, and `web/src/components/Scanner.test.tsx`.
- **Docs**: `docs/use/shopping-mode.md`, `docs/api.md`.
