# Tasks

## 1. Database & Backend Lifecycle

- [x] 1.1 Add additive SQLite migration under `internal/db/migrations/` adding nullable `consumed_reason TEXT CHECK (consumed_reason IS NULL OR consumed_reason IN ('used', 'spoiled', 'missing'))` to `items`, and verify `go test ./internal/db/...` passes on fresh and migrated databases.
- [x] 1.2 Update `Item` queries/serialization and consume/update handlers in `internal/api/items.go` (`handleConsumeItem`, `handleConsumeNextProductItem`, `handleBulkItems`, `handleUpdateItem`) to accept optional `reason` (`"used" | "spoiled"`), reject invalid values with HTTP 422, map legacy `NULL` consumed rows to `"used"`, clear `consumed_reason` when `consumed_on_date` is cleared to `null`, and include `recent_consumed` (up to 20 rows ordered `consumed_on_date DESC, id DESC`) in `GET /api/products/{id}` (`internal/api/catalog.go`), verified by Go API tests in `internal/api/api_test.go`, `internal/api/items_list_test.go`, and `internal/api/quick_consume_test.go`.
- [x] 1.3 Update `handleInventoryApply` in `internal/api/workflows.go` to stamp `consumed_reason = 'missing'` on items consumed during Audit reconciliation, and verify with audit workflow Go tests.
- [x] 1.4 Update `docs/api.md` to document `consumed_reason`, the optional `reason` payload on consume endpoints, and `recent_consumed` on `GET /api/products/{id}`, verifying API docs contract checks pass.

## 2. Frontend Types, Product Detail & Inventory Lists

- [x] 2.1 Update TypeScript `Item` and `ProductDetail` interfaces in `web/src/api.ts` and add `reason` support to consume API calls.
- [x] 2.2 Remove per-item row/card `Mark Spoiled` controls so `Mark Spoiled` is available only inside `ItemsBulkBar` (`More`) after selecting item(s), and add the collapsible **Consumed History** section with `Spoiled`/`Missing` badges and one-click **Restore** (`PATCH /api/items/{id}` with `consumed_on_date: null`) in `web/src/pages/ProductDetailPage.tsx` and `web/src/components/ItemsBulkBar.tsx`, verifying with `ProductDetailPage.test.tsx` and `ItemsBulkBar.test.tsx`.
- [x] 2.3 Add `Mark Spoiled` inside `ProductsBulkBar` (`More`) in `web/src/components/ProductsBulkBar.tsx` and wire it in `web/src/pages/ProductsPage.tsx` (keeping row quick-consume single-tap `used` and Undo toasts clean), verifying with `ProductsPage.test.tsx`.

## 3. Scanner Consume Toggle, QR Quick Actions & Docs

- [x] 3.1 Add the `[ Used | Spoiled ]` disposition toggle to `Consume` mode in `web/src/components/ScannerDrawer.tsx` (mirroring Purchase mode's destination toggle, defaulting and resetting to `Used`), pass the selected reason on QR and candidate item consumption, and verify with `Scanner.test.tsx`.
- [x] 3.2 Add secondary **Mark Spoiled** actions on item, product, and location QR quick-action flows in `web/src/pages/QrActionPage.tsx` and surface `Spoiled`/`Missing` disposition on already-consumed item QR views, verifying with `QrActionPage.test.tsx`.
- [x] 3.3 Update user docs (`docs/use/inventory-and-expiration.md`, `docs/use/barcode-scanning.md`) to describe bulk-only Product Detail spoiling, and run `make docs-build`, verifying docs checks pass.

## 4. Verification & Changelog

- [x] 4.1 Run `go test ./...`, `go vet ./...`, `gopls check` on modified/all Go files, and `make check`, confirming all Go, frontend, API doc contract, and documentation checks pass with zero errors.
- [x] 4.2 Add a changelog fragment at `changelog.d/Added/consumed-disposition-and-history.md` following `.agents/rules/changelog.md` (including an indented `Upgrade note:` line for the additive SQLite migration) and verify with `make release-check`.
