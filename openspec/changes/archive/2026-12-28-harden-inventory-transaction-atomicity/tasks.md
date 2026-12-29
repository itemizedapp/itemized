# Tasks

## 1. Transaction-Aware Query Helpers

- [x] 1.1 Add `getItemByIDWith`, `computeProductDueDateWith`, and `resolveOptionalLocationScopeWith` in `internal/api/items.go` and `getProductByIDWith` and `listAllLocationsWith` in `internal/api/catalog.go`, all accepting `sqlQuerier` and delegating the existing `s.DB` methods to them. Verify `go test ./internal/api -run 'TestQuickConsume|TestQuickOpen|TestConsumeAll'` passes.

## 2. Atomic Item Lifecycle and Bulk Handlers

- [x] 2.1 Wrap `handleConsumeNextProductItem`, `handleOpenNextProductItem`, `handleConsumeItem`, and `handleOpenItem` in `internal/api/items.go` in single `BeginTx` transactions using `*With(ctx, tx, ...)` helpers, conditional `WHERE` guards (`consumed_on_date IS NULL`, and `opened_on_date IS NULL OR opened_on_date = ''` for opens), `RowsAffected()` checks (returning HTTP `409` on `*-next` races and accurate `already_consumed`/`already_opened` flags), and in-tx snapshot reads; keep label printing and SSE strictly post-commit. Verify with `go test ./internal/api -run 'TestQuickConsume|TestQuickOpen|TestOpenItem|TestConsume'`.
- [x] 2.2 Refactor `transferSingleItem` into `transferSingleItemTx(ctx, tx, itemID, targetLocID)` wrapped in a transaction when called standalone, and wrap mutating actions (`consume`, `open`, `transfer`, `update_due_date`, `update_variant`) in `handleBulkItems` in one `BeginTx` incrementing `processed` strictly from `RowsAffected() > 0` while collecting reprint payloads and broadcasting SSE/printing strictly post-commit (leaving `print_label` read-only outside a write tx). Verify with `go test ./internal/api -run 'TestBulk|TestTransfer|TestOpenItem'`.
- [x] 2.3 Move `BeginTx` before DB reads and custom-field validation in `handleUpdateItem` and `handleBulkUpdateItems` in `internal/api/items.go` (using `*With(ctx, tx, ...)` helpers inside `tx`), keeping media orphan cleanup, forecast reload, label printing, and SSE post-commit. Verify with `go test ./internal/api -run 'TestUpdateItem|TestBulkUpdate|TestCustomField|TestPartialStock'`.

## 3. Transactional Purchase and Audit Reconciliation

- [x] 3.1 Move location lookup, `transferPlans` reads/freeze-thaw calculation, and `createDueDates` calculation inside `BeginTx` in `handleInventoryApply` (`internal/api/workflows.go`), collecting post-commit reprint snapshots before `tx.Commit()`. Verify with `go test ./internal/api -run 'TestInventory|TestLocationAudit'`.
- [x] 3.2 Compute automatic `due_on_date` inside `tx` via `getProductByIDWith` and `computeProductDueDateWith` before inserting items in `handlePurchaseWorkflow` (`internal/api/workflows.go`), removing the post-commit `UPDATE items SET due_on_date = ?` backfill loop. Verify with `go test ./internal/api -run 'TestPurchase|TestDisableDueDate'`.

## 4. Concurrency Regression Tests

- [x] 4.1 Create `internal/api/concurrency_test.go` using a file-backed WAL SQLite DB in `t.TempDir()` and `sync.WaitGroup` + barrier-synchronized concurrent HTTP requests covering: concurrent `consume-next` (2 items and 1 item), concurrent `open-next` (2 items and 1 item, verifying single reprint), concurrent `consume` and `open` on the same item ID (`already_*` flags), bulk `consume` accurate `processed` counts, and concurrent `transfer` + `PATCH /api/items/{id}` without lost updates. Verify with `go test -race -timeout 60s ./internal/api -run TestConcurrent`.

## 5. Verification

- [x] 5.1 Run `go test ./...`, `go vet ./...`, `gopls check` on modified/all Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), `make docs-build` (without regenerating screenshots), `make docs-check`, and `make build` (rebuilding `web/dist` and `./itemized`). Fix any diagnostics or failures reported.

## 6. Changelog Fragment

- [x] 6.1 Add `changelog.d/Fixed/harden-inventory-transaction-atomicity.md` following `.agents/rules/changelog.md` summarizing the transaction atomicity fixes across consume, open, transfer, update, bulk, audit apply, and purchase workflows. Verify formatting with `make release-check`.

## Workflow follow-up

- Review implementation and concurrent test coverage before archiving.
- Archive `harden-inventory-transaction-atomicity` with `/openspec-archive-change` once implemented and verified.
