# Proposal

## Why

On `/products/:id`, users can select in-stock items to `Consume`, `Edit`, `Mark Spoiled`, `Open`, or `Reprint Labels`, and the backend already provides `DELETE /api/items/{id}`, yet there is no UI action to permanently delete mistakenly added or duplicate items without deleting the entire product. Adding `Delete Item` to the item bulk actions `More` overflow brings parity with `Delete Product` in `ProductsBulkBar`.

## What Changes

- Add a divider-separated, destructive-styled `Delete Item` action (`Trash2` icon, rose text/hover) at the bottom of the `More` overflow menu on desktop (`items-bulk-more-menu`) and upward `More` sheet on mobile/tablet (`items-bulk-mobile-sheet`) in `web/src/components/ItemsBulkBar.tsx`.
- Wire bulk item deletion in `web/src/pages/ProductDetailPage.tsx` with a `window.confirm` confirmation prompt in the same style as `ProductsPage`'s `Delete Product` confirmation (`Delete N selected item(s)?`), issuing `DELETE /api/items/{id}` via `Promise.allSettled`, preserving only failed IDs on partial failure, refreshing inventory/product queries, and displaying floating status/error toast feedback.
- Add unit and page integration tests in `web/src/components/ItemsBulkBar.test.tsx` and `web/src/pages/ProductDetailPage.test.tsx`.

## Capabilities

### New Capabilities
<!-- None; extends existing UI capabilities. -->

### Modified Capabilities
- `product-detail-responsive-ui`: Add divider-separated destructive `Delete Item` action and confirmation/partial-failure behavior to the `Items in Stock` bulk `More` overflow on desktop and mobile.
- `web-ui`: Update `Product detail view and bulk item management` to document `Mark Spoiled` and divider-separated destructive `Delete Item` in the bulk `More` overflow across desktop and mobile.

## Impact

- **Frontend**: `web/src/components/ItemsBulkBar.tsx`, `web/src/components/ItemsBulkBar.test.tsx`, `web/src/pages/ProductDetailPage.tsx`, and `web/src/pages/ProductDetailPage.test.tsx`.
- **Backend / Database**: No changes required; reuses the existing `DELETE /api/items/{id}` endpoint (`internal/api/items.go`) and SQLite `ON DELETE CASCADE` foreign keys.
