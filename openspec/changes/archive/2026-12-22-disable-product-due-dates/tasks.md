# Tasks

## 1. Database Migration

- [x] 1.1 Add `internal/db/migrations/025_disable_due_date.sql` adding `disable_due_date INTEGER NOT NULL DEFAULT 0` to `products`. Add migration tests in `internal/db/db_test.go` covering fresh open and upgrade from an existing database (confirming existing products default to `0`); verify with `go test ./internal/db/...`.

## 2. Backend Catalog & Product Endpoints

- [x] 2.1 Extend `Product` and `productInput` in `internal/api/catalog.go` (plus `new_product` structs in `internal/api/workflows.go` and `internal/api/shopping.go`) with `DisableDueDate bool \`json:"disable_due_date"\``, reading and persisting `disable_due_date` non-destructively (leaving stored `default_due_days*`, `use_average_for_due_date`, and existing `items.due_on_date` untouched, and defaulting omitted JSON fields to `false`).
- [x] 2.2 Update catalog stat calculation in `internal/api/catalog.go` so products with `disable_due_date = true` return `next_due_on_date: null`, `due_soon: false`, `overdue: false`, and `calculated_due_days: null`, and order unconsumed items by `CASE WHEN p.disable_due_date != 0 OR i.due_on_date IS NULL OR i.due_on_date = '' THEN 1 ELSE 0 END ASC` so `next_location_name` / `next_item_id` use FIFO order (propagating to `resolve` and `summary`). Add API tests covering create/update defaults, non-destructive toggle off/on, and suppressed `next_due_on_date`/`due_soon`/`overdue`/`calculated_due_days` across product, catalog, resolve, and summary endpoints; verify with `go test ./internal/api -run "Product|Resolve|Summary"`.

## 3. Backend Item Lifecycle, Integrations, Shopping, Labels & Push Digests

- [x] 3.1 Suppress due-date auto-calculation and due-date-change label reprints when `disable_due_date = true` across:
  - `internal/api/items.go` (`computeProductDueDate`, `handleOpenItem`, bulk `open`, `transferItem`, bulk `update` on `location_id` change without explicit `due_on_date`, and label builders).
  - `internal/api/workflows.go` (`handlePurchaseWorkflow`, `handleTransferWorkflow`, and label builders).
  - `internal/api/shopping.go` (include `disable_due_date` on shopping list/cart responses, suppress `calculated_due_days` and `effective_due_on_date`, skip auto due-date calculation on cart commit, and skip freeze/thaw recalculation in put-away).
  - `internal/api/shopping_list.go` (skip auto due-date calculation for disabled products when applicable).
- [x] 3.2 Update `handleListItems` (`GET /api/items`) in `internal/api/items.go` to join/select `p.disable_due_date`, exclude `p.disable_due_date != 0` items from `due_after`/`due_before` filters, emit `due_on_date: null` for disabled-product items, and sort them after items with active due dates. Add API tests covering purchase, open, transfer, bulk update, cart commit, put-away, label suppression, and `GET /api/items` filtering/ordering; verify with `go test ./internal/api -run "Item|Purchase|Transfer|Cart|Shopping|Label"`.
- [x] 3.3 Update daily digest snapshot loading in `internal/notify/scheduler.go` to check `products.disable_due_date`, excluding disabled-product items from overdue/due-soon expiration digests while keeping them eligible for shopping list digests. Add tests in `internal/notify/` covering a disabled product with a legacy overdue item and low stock; verify with `go test ./internal/notify/...`.

## 4. Frontend API Types & Product Form Reorganization

- [x] 4.1 Extend `Product` and shopping list/cart item types in `web/src/api.ts` with `disable_due_date: boolean`.
- [x] 4.2 Reorganize due-date controls in `web/src/pages/ProductFormPage.tsx` into a single **Due Date Tracking** card:
  - Top **Track due dates** toggle (ON by default for new products; maps to `!disable_due_date`). When OFF, collapse the card to one row with helper copy while preserving `dueMode`, `dueDays`, `openDays`, `freezeDays`, and `thawDays` in state and in the save payload.
  - When ON, render a 3-way **Default on purchase** selector (`Rolling average` | `Fixed days` | `Manual`, defaulting to `Rolling average` on create and showing the `Due Days` numeric input only when `Fixed days` is selected).
  - Render a collapsible **Lifecycle rules (On Open, Freeze, Thaw)** drawer (collapsed with concise summary when empty, auto-expanded when any of `on_open`, `on_freeze`, or `on_thaw` is set).
  Update and expand `web/src/pages/ProductFormPage.test.tsx`; verify with `cd web && npm test -- ProductFormPage`.

## 5. Frontend Inline Creation & Workflow Modals

- [x] 5.1 Update `web/src/components/shopping/PurchaseItemForm.tsx` with:
  - Compact `Track due dates` toggle + 3-way due mode (`Rolling avg` | `Fixed` | `Manual`, showing `Due Days` when `Fixed`) in `creatingNew` mode, hiding the item `Due Date` field immediately when turned OFF.
  - `disableDueDate` prop for existing products that hides the `Due Date` input, adjusts responsive grid columns, and switches `Going to freezer` helper text to placement-only copy without mentioning freeze due days.
- [x] 5.2 Wire `disable_due_date` / `Track due dates` through `web/src/components/ScannerDrawer.tsx`, `web/src/components/products/AddItemModal.tsx`, `web/src/components/shopping/CartReviewModal.tsx`, and `web/src/components/products/ItemEditModal.tsx` (hiding `Due Date`, skipping due-date prefill, omitting `due_on_date` when disabled, and using a 2-column date row in `ItemEditModal`). Update and expand Vitest tests (`PurchaseItemForm.test.tsx`, `Scanner.test.tsx`, `CartReviewModal.test.tsx`, and relevant modal tests); verify with `cd web && npm test -- PurchaseItemForm Scanner CartReviewModal`.
- [x] 5.3 Refine inline due-date controls in `web/src/components/shopping/PurchaseItemForm.tsx` to remove the bordered container wrapper around `Track due dates` and place the compact `Rolling avg | Fixed | Manual` selector (and `Due Days` input when `Fixed`) inline beside the checkbox (wrapping cleanly on narrow screens) so `Track due dates` aligns visually with the adjacent unboxed `Variable measurement per item` checkbox above the boxed `Product Measurement (Optional)` disclosure; verify with `cd web && npm test -- PurchaseItemForm Scanner`.

## 6. Frontend Product Detail & QR Quick Actions

- [x] 6.1 Update `web/src/pages/ProductDetailPage.tsx` so when `product.disable_due_date` is `true`, the `Default Due Days` metadata tile is omitted (updating `tileCount`), the desktop `Items in Stock` table omits the `Due` column (4 data columns, showing any `Opened YYYY-MM-DD` badge inline under `Item / Variant`), and mobile item cards suppress due/overdue pills while keeping `Opened YYYY-MM-DD` visible. Update `web/src/pages/ProductDetailPage.test.tsx`; verify with `cd web && npm test -- ProductDetailPage`.
- [x] 6.2 Update `web/src/pages/QrActionPage.tsx` so when `product.disable_due_date` is `true`, **Quick Add (+1)** omits `due_on_date` and item rows / **Consume Next** suppress due-date text and badges. Update `web/src/pages/QrActionPage.test.tsx`; verify with `cd web && npm test -- QrActionPage`.

## 7. Documentation

- [x] 7.1 Document `disable_due_date`, its non-destructive suppression behavior across catalog/items/labels/digests, and the reorganized **Due Date Tracking** card in `docs/api.md`, `docs/use/inventory-and-expiration.md`, and `docs/use/barcode-scanning.md`. Verify doc checks pass with `go test ./internal/docsverify/...`.

## 8. Verification

- [x] 8.1 Run full verification: `cd web && npm test && npm run build`, `go test ./...`, `go vet ./...`, `gopls check` on Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), `make docs-build` (rebuilding generated docs, in-app help, and `README.md` without regenerating screenshots; do not run `make docs-screenshots`), and `make build` (rebuilding `web/dist` and the `./itemized` binary), confirming all checks pass cleanly.

## 9. Changelog

- [x] 9.1 Add a changelog fragment at `changelog.d/Added/disable-product-due-dates.md` following `.agents/rules/changelog.md` summarizing per-product due-date disabling, the reorganized **Due Date Tracking** card, and app-wide suppression across workflows, labels, and notifications, including an indented `Upgrade note:` line for SQLite migration `025_disable_due_date.sql`, and verify with `make release-check`.

## Workflow follow-up

- Implement this change via `/openspec-apply-change disable-product-due-dates`.
- Review and archive `disable-product-due-dates` after implementation and verification complete.
