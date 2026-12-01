# Proposal

## Why

The backend now exposes a layout-less, pending-aware shopping-list API, but the web Shopping List still reads the legacy `/api/products?status=shopping_list` catalog and offers only bulk inventory actions. Households that shop without a store layout cannot check items off, correct purchased quantities, or put purchases away, and items checked off on one device are not reflected as a "Ready to put away" queue.

## What Changes

- Migrate `/?status=shopping_list` to `GET /api/shopping-list` as its only data source, with client-side text/category/location filtering and sorting.
- Replace bulk selection on the Shopping List with check-off/uncheck controls that call `PUT /api/shopping-list/{id}`, including a quantity-correction editor on checked items.
- Add a "Ready to put away" section for checked items showing pending quantity and purchase date, with undo and a Put away action.
- Add a Put-Away dialog with partial/full quantity, location (including freezer-aware due-date defaults), purchase date, notes, label print mode, and non-blocking handling of `409` conflicts.
- Add Remove for manual, non-low-stock items via `DELETE /api/shopping-list/{id}`; low-stock items show a badge instead.
- Extract the due-date helpers from `ShoppingPurchaseModal` into a shared utility without changing Shopping Mode behavior.
- Update the user guide and regenerate the Shopping List screenshot with a checked-off item.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `web-ui`: The Products view requirement changes so bulk selection, merge, reclassify, and bulk delete apply only to inventory list views, while `/?status=shopping_list` becomes a dedicated put-away-aware Shopping List view.

## Impact

- Frontend: `web/src/api.ts`, `ProductsPage.tsx`, new shopping-list components and due-date utility, `ShoppingPurchaseModal.tsx` (imports only), frontend tests.
- Docs: `docs/use/shopping-list.md`, `docs/assets/shopping-list.png`, `web/scripts/docs/screenshots.ts`.
- Changelog: `changelog.d/Added/shopping-list-put-away-ui.md`.
- No Go backend, database, API, Shopping Mode cart/commit/transfer, sidebar badge, or `screens.ts` changes.
