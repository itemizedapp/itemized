# Proposal

## Why

Using **Consume All** from the product list bulk action bar leaves `ConfirmModal` open after the request settles because `executeBulkConsumeAll` in `web/src/pages/ProductsPage.tsx` omits `setBulkConfirm(null)` in its `finally` block (a stray `setBulkConfirm(null)` was mistakenly placed in `handleBulkRemoveFromList`'s `finally` block in commit `be7e2c8`). Once `bulkAction` resets to `null`, the still-open modal reverts from `Consuming...` back to an active `Consume All` button, appearing as a second confirmation prompt; clicking confirm again re-submits `POST /api/products/{id}/consume-all` against empty stock (HTTP 409) and triggers false failure errors while leaving the modal open.

## What Changes

- Move `setBulkConfirm(null)` from `handleBulkRemoveFromList`'s `finally` block to `executeBulkConsumeAll`'s `finally` block in `web/src/pages/ProductsPage.tsx`, matching `executeBulkDelete`.
- Add regression assertions in `web/src/pages/ProductsPage.test.tsx` verifying the `Consume All Items` dialog closes after confirmation across desktop, mobile, location-scoped, and partial-failure flows.
- Clarify modal dismissal on confirmation settlement in the `web-ui` capability spec.

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `web-ui`: Explicitly require the **Consume All** `ConfirmModal` to stay busy (`Consuming...`) while requests are in flight and close once bulk `Consume All` requests settle on both full success and partial failure.

## Impact

- `web/src/pages/ProductsPage.tsx`
- `web/src/pages/ProductsPage.test.tsx`
- `changelog.d/Fixed/fix-bulk-consume-all-modal-close.md`
- No backend, database, API, or documentation changes.
