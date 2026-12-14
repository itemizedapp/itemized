# Tasks

## 1. Backend API (`internal/api/server.go`, `internal/api/workflows.go`, `internal/api/purchase_shortcuts_test.go`)

- [x] 1.1 Register `GET /api/workflows/purchase/shortcuts` under the authenticated mux in `internal/api/server.go` alongside `POST /api/workflows/purchase`, and verify route compilation with `go test ./internal/api -run TestPurchaseShortcuts`.
- [x] 1.2 Implement `handlePurchaseShortcuts` and `listPurchaseShortcutProductIDs` in `internal/api/workflows.go`: parse optional `limit` (default `8`, integer `1`–`20`, HTTP `400` `"invalid limit"` otherwise), filter out products with any barcode across any variant via `NOT EXISTS`, rank by purchase history presence, latest purchase date, purchase count, latest item creation, and fallback (`use_item_names DESC, p.created_at DESC, p.id DESC`), short-circuit empty results to `{"products": []}`, and hydrate matched IDs via `loadProducts` preserving SQL order.
- [x] 1.3 Add Go API tests in `internal/api/purchase_shortcuts_test.go` covering unauthenticated `401`, empty result `[]`, exclusion of barcoded single/multi-variant products, inclusion of zero-variant and barcode-less-variant products, ordering by recent purchase activity (including consumed items) and same-date count/recency tie-breaking, sparse-history fallback (`use_item_names` and creation recency), `limit` validation (`default`, `limit=2`, `0`, `21`, `"abc"`), and hydrated `Product` fields (`go test ./internal/api -run TestPurchaseShortcuts` passes).

## 2. Frontend UI (`web/src/api.ts`, `web/src/components/shopping/PurchaseItemForm.tsx`, `web/src/components/ScannerDrawer.tsx`, `web/src/components/Scanner.test.tsx`)

- [x] 2.1 Invalidate `["purchase-shortcuts"]` inside `invalidateInventoryQueries` in `web/src/api.ts` so purchase, item, and barcode mutations refresh shortcut chips automatically.
- [x] 2.2 Add optional `itemNameInputRef?: React.RefObject<HTMLInputElement | null>` to `PurchaseItemFormProps` in `web/src/components/shopping/PurchaseItemForm.tsx` and attach it to the `Item Name` `<input>`, verifying existing `PurchaseItemForm` unit tests stay green (`cd web && npm test -- PurchaseItemForm`).
- [x] 2.3 Update `web/src/components/ScannerDrawer.tsx` to fetch `/api/workflows/purchase/shortcuts?limit=8` (`queryKey: ["purchase-shortcuts"]`, `enabled: mode === "purchase"`), render the compact wrapping `"Quick Add"` strip (`data-testid="purchase-quick-add"`) below `BarcodeScanner` only when idle in `Purchase` mode with non-empty shortcuts, extend `applyPurchaseProduct` with `destinationOverride`, and implement `handleSelectPurchaseShortcut` so tapping a chip opens `PurchaseItemForm` pre-selected to that product (pausing an active camera, switching `use_item_names` products to `Put Away Immediately`, and focusing `Item Name` via a one-shot effect once mounted).
- [x] 2.4 Add Vitest tests in `web/src/components/Scanner.test.tsx` covering: displaying `Quick Add` chips in API order in idle `Purchase` mode and hiding them in `Consume`/`Open`/`Transfer`/`Audit` or when active; omitting any empty container when shortcuts are empty so `scanner-body` stays compact; tapping a standard barcode-less chip opens `PurchaseItemForm` pre-selected and submits cleanly (pausing/resuming camera); and tapping a `use_item_names` chip (`Leftovers`) from `Add to Cart` switches to `Put Away Immediately`, focuses `Item Name`, and submits `name` to `POST /api/workflows/purchase` (`cd web && npm test -- Scanner.test.tsx` passes).

## 3. Documentation (`docs/api.md`, `docs/use/barcode-scanning.md`)

- [x] 3.1 Document `GET /api/workflows/purchase/shortcuts` (parameters, filtering, ordering, and response shape) under `### Scan and workflows` in `docs/api.md` (with an `http run` snippet compatible with `make docs-check`).
- [x] 3.2 Update the **Purchase** workflow description in `docs/use/barcode-scanning.md` to document one-tap **Quick Add** shortcuts for barcode-less products.

## 4. Verification & Build

- [x] 4.1 Run `go test ./...`, `go vet ./...`, `gopls check` on Go files, `cd web && npm test`, `make docs-build` (rebuilding generated docs, in-app help, and `README.md` without regenerating screenshots), `make docs-check`, and `make build` (rebuilding `web/dist` and the `itemized` binary), fixing any diagnostics or test failures.

## 5. Changelog

- [x] 5.1 Add a changelog fragment at `changelog.d/Added/add-purchase-shortcuts.md` following `.agents/rules/changelog.md` describing Quick Add shortcuts for barcode-less products in `Scan → Purchase`, and verify fragment formatting with `make release-check`.
