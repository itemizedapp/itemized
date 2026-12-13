# Proposal

## Why

On inventory product list views (`In Stock`, `Due Soon`, `Overdue`, `All Items`, and filtered category/location lists), `ProductsBulkBar` lets users consume a single next-due item per selected product (`Consume`) or mark one unit spoiled (`Mark Spoiled`), but clearing out an entire product with multiple units in stock requires either clicking `Consume` repeatedly or drilling into `/products/:id` to select all items. Adding **Consume All** to the product list bulk action bar `More` overflow provides a fast way to mark every unconsumed item for selected product(s) as consumed while keeping the action scoped exclusively to product list pages and reversible via the existing Undo toast.

## What Changes

- Add `POST /api/products/{id}/consume-all` in `internal/api/server.go` and `internal/api/items.go` to atomically mark all unconsumed (`consumed_on_date IS NULL`) items for a product as consumed (accepting optional `reason: "used" | "spoiled"`, defaulting to `"used"`, returning `{ "items", "consumed_count" }`, HTTP 404 when the product does not exist, HTTP 409 when no unconsumed items exist, and HTTP 422 on invalid reason), leaving already-consumed items untouched.
- Add `ConsumeAllItemsResponse` and `consumeAllProductItems` in `web/src/api.ts`.
- Add a **Consume All** action inside the `ProductsBulkBar` `More` overflow menu (desktop `bulk-more-menu`) and upward `More` sheet (mobile/tablet `bulk-mobile-sheet`) in `web/src/components/ProductsBulkBar.tsx`, shown whenever at least one selected product has `in_stock_count > 0` (`canConsume`), without modifying `ItemsBulkBar` or `/products/:id`.
- Wire `handleBulkConsumeAll` in `web/src/pages/ProductsPage.tsx` to prompt for confirmation via `window.confirm` summarizing the number of selected in-stock products and total units to consume (canceling makes no requests and preserves selection), then call `POST /api/products/{id}/consume-all` for each selected in-stock product via `Promise.allSettled`, clearing selection on full success (or keeping only failed product IDs on partial failure with an error banner), invalidating inventory/product queries, and showing the 8-second batch `Undo` toast containing all consumed item IDs.
- Add backend and frontend tests (`internal/api/quick_consume_test.go`, `web/src/components/ProductsBulkBar.test.tsx`, `web/src/pages/ProductsPage.test.tsx`) and update user and API documentation (`docs/use/inventory-and-expiration.md`, `docs/api.md`).

## Capabilities

### New Capabilities
<!-- None; extends existing inventory catalog and web UI capabilities. -->

### Modified Capabilities
- `inventory-catalog`: Add `POST /api/products/{id}/consume-all` requirement and extend consume disposition validation to cover it.
- `web-ui`: Add bulk **Consume All** action in the `ProductsBulkBar` `More` overflow on product list views only (desktop and mobile) with batch `Undo` and partial-failure handling.

## Impact

- **Backend / API**: `internal/api/server.go`, `internal/api/items.go`, `internal/api/quick_consume_test.go` (no database schema migration required).
- **Frontend**: `web/src/api.ts`, `web/src/components/ProductsBulkBar.tsx`, `web/src/components/ProductsBulkBar.test.tsx`, `web/src/pages/ProductsPage.tsx`, `web/src/pages/ProductsPage.test.tsx`.
- **Docs**: `docs/api.md`, `docs/use/inventory-and-expiration.md`.
