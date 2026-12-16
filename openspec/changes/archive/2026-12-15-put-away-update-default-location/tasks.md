# Tasks

## 1. Backend API & Transactional Default-Location Updates

- [x] 1.1 Refactor `placePutAwayItems` and `handleTransferPutAwayItems` in `internal/api/shopping.go` to execute atomically inside a single `sql.Tx`, accept optional `set_as_default_location`, update `products.default_location_id` for each distinct product actually transferred when `true`, return `default_location_updated`, publish both `put_away_updated` and inventory updates, and sync `items.location_id` to `products.default_location_id` on `POST /api/shopping/put-away/done` when a remaining item's location differs from its product's current default; verify via `go test ./internal/api -run TestShopping`.
- [x] 1.2 Add optional `set_as_default_location` handling inside the existing transactions of `handlePutAwayShoppingListProduct` (`internal/api/shopping_list.go`), `handlePurchaseWorkflow` (`internal/api/workflows.go`), and `handleCreateItems` (`internal/api/items.go`) so `products.default_location_id` updates atomically when `true` and a valid non-default `location_id` is supplied; verify via `go test ./internal/api/...`.
- [x] 1.3 Add Go API tests in `internal/api/shopping_test.go`, `internal/api/shopping_list_test.go`, and `internal/api/api_test.go` covering toggled-on, toggled-off, multi-item and multi-product Put Away transfers, stale item IDs, subsequent `Default Location` / `Done` placement after an earlier default update, and `POST /api/shopping-list/{id}/put-away`, `POST /api/workflows/purchase`, and `POST /api/items` paths, verifying all pass via `go test ./internal/api/...`.

## 2. Web UI

- [x] 2.1 Update `ShoppingTransferResponse` in `web/src/api.ts` and add the opt-in default-location checkbox to the Put Away `Set Location` modal in `web/src/pages/ShoppingPage.tsx` (hidden and reset when matching default or unselected, showing `"Also set as default location for <Product>"` for a single product or `"Set as default location"` for multiple products, sending `set_as_default_location: true` only when checked, refreshing shopping/product/inventory caches, and updating the status toast); verify by running `cd web && npm test -- ShoppingPage`.
- [x] 2.2 Add optional default-location toggle props and UI to `web/src/components/shopping/PurchaseItemForm.tsx` and wire them in `web/src/components/ScannerDrawer.tsx` and `web/src/components/products/AddItemModal.tsx` for immediate `Purchase` on existing products when a non-default location is selected; verify by running `cd web && npm test -- PurchaseItemForm Scanner`.
- [x] 2.3 Add Vitest tests in `web/src/pages/ShoppingPage.test.tsx`, `web/src/components/shopping/PurchaseItemForm.test.tsx`, and `web/src/components/Scanner.test.tsx` covering toggled-on, toggled-off, hidden-when-matching-default, and multi-item / multi-product put-away and query invalidation, verifying all pass via `cd web && npm test`.

## 3. Documentation

- [x] 3.1 Document the opt-in default storage location toggle on Put Away and immediate Purchase in `docs/use/shopping-mode.md` and `docs/api.md`, and verify executable API examples with `go test ./internal/docsverify/...`.

## 4. Verification & Changelog

- [x] 4.1 Run full verification suite: `go test ./...`, `go vet ./...`, `gopls check` on Go files, `cd web && npm test`, `make docs-build` (rebuilding generated docs, in-app help, and `README.md` without regenerating screenshots), and `make build` (rebuilding `web/dist` and the `./itemized` binary).
- [x] 4.2 Add changelog fragment `changelog.d/Added/put-away-update-default-location.md` following `.agents/rules/changelog.md` and verify formatting via `make release-check`.
