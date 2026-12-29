# Proposal

## Why

Even though Itemized configures SQLite with `SetMaxOpenConns(1)`, Go's `database/sql` returns that single connection to the pool between individual statements executed outside a transaction. An audit of item-mutation handlers found real TOCTOU race conditions and lost-update windows across `internal/api/items.go` and `internal/api/workflows.go`: two simultaneous `consume-next` or `open-next` taps can select and overwrite the exact same item while both returning HTTP `200`, leaving stock off by one; `handleBulkItems` runs non-atomically, ignores `RowsAffected()`, and performs network label printing inside its loop; `handleUpdateItem` and `handleBulkUpdateItems` read existing rows before `BeginTx`; `handleInventoryApply` pre-computes transfer plans before `BeginTx`; and `handlePurchaseWorkflow` backfills automatic due dates in a post-commit `UPDATE` loop.

This change is Wave 2 of the three-wave hardening plan (Security → Concurrency → Maintainability).

## What Changes

- **Transaction-aware query helpers (`sqlQuerier`):** Add `*With(ctx, q sqlQuerier, ...)` variants (`getItemByIDWith`, `getProductByIDWith`, `listAllLocationsWith`, `computeProductDueDateWith`, `resolveOptionalLocationScopeWith`) so transactional handlers never call `s.DB` while holding an open transaction (avoiding single-connection SQLite deadlocks).
- **Atomic, guarded item lifecycle mutations (`internal/api/items.go`):**
  - `handleConsumeNextProductItem`: wrap product check, location scope, FEFO selection, previous snapshot, and `UPDATE ... WHERE id = ? AND consumed_on_date IS NULL` (`RowsAffected == 1`) in a single `BeginTx`.
  - `handleOpenNextProductItem`: wrap product check, location scope, FEFO selection, previous snapshot, due-date calculation, and `UPDATE ... WHERE id = ? AND consumed_on_date IS NULL AND (opened_on_date IS NULL OR opened_on_date = '')` (`RowsAffected == 1`) in a single `BeginTx`; keep label printing and SSE strictly post-commit.
  - `handleConsumeItem`: wrap load, already-consumed check, and guarded `UPDATE ... WHERE id = ? AND consumed_on_date IS NULL` in `BeginTx`.
  - `handleOpenItem`: wrap load, already-opened check, product load, due-date calculation, and guarded `UPDATE` in `BeginTx`; keep label printing and SSE strictly post-commit.
  - `transferSingleItem`: wrap item load, location lookup, product lookup, freeze/thaw due-date calculation, and `UPDATE` in `BeginTx` (exposing `transferSingleItemTx` for bulk reuse); keep label printing and SSE strictly post-commit.
  - `handleBulkItems`: execute mutating actions (`consume`, `open`, `transfer`, `update_due_date`, `update_variant`) inside one `BeginTx`, increment `processed` strictly from `RowsAffected() > 0`, collect reprint jobs in memory, and run all printing and SSE broadcasts after `tx.Commit()` (leaving `print_label` read-only outside a write transaction).
  - `handleUpdateItem` and `handleBulkUpdateItems`: open `BeginTx` before loading existing item/product/location records and validating custom fields so concurrent updates serialize cleanly without lost updates; keep media orphan cleanup, label printing, partial-stock forecast reload, and SSE post-commit.
- **Transactional audit reconciliation and purchase due dates (`internal/api/workflows.go`):**
  - `handleInventoryApply`: move location lookup, `transferPlans` reads/freeze-thaw calculation, and `createDueDates` calculation inside `BeginTx` so audit reconciliation runs against one consistent snapshot; keep label printing and SSE post-commit.
  - `handlePurchaseWorkflow`: compute automatic `due_on_date` inside `tx` prior to inserting items so purchased units are committed atomically with their final due date, removing the post-commit `UPDATE items SET due_on_date = ?` backfill loop.
- **Concurrency regression tests:** Add goroutine-based concurrent HTTP tests (`sync.WaitGroup` + barrier channel) against a file-backed WAL SQLite database in `internal/api/concurrency_test.go` covering `consume-next`, `open-next`, `consume`, `open`, `bulk`, `transfer`, and `PATCH /api/items/{id}`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `inventory-catalog`: Specify atomic, concurrency-safe execution for item lifecycle, bulk, update, transfer, purchase auto-due-date, and inventory audit reconciliation mutations.

## Impact

- **Backend:** `internal/api/items.go`, `internal/api/catalog.go`, `internal/api/workflows.go`.
- **Tests:** New `internal/api/concurrency_test.go`.
- **Release notes:** `changelog.d/Fixed/harden-inventory-transaction-atomicity.md`.
- **Database / Frontend / Dependencies:** No SQLite schema migrations, no frontend changes, and no new external dependencies.
