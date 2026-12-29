# Design

## Context

See [proposal.md](proposal.md) for the concurrency audit findings. Key architectural constraints:

- `internal/db/db.go` opens SQLite in `WAL` mode with `conn.SetMaxOpenConns(1)`. Transactions serialize cleanly against each other, **but** calling `s.DB` while holding an open `*sql.Tx` immediately deadlocks waiting for the single pool connection.
- `internal/api/items.go` already defines `sqlQuerier` and `queryItemsWith(ctx, q sqlQuerier, ...)` and demonstrates the repository's reference single-transaction pattern in `handleConsumeAllProductItems`.
- Side effects—network label printing (`reprintIfDueDateChanged`, `printBatchToActivePrinters`), SSE broadcasts (`publishInventoryChanged`, `publishShoppingChanged`), and orphan media deletion (`cleanupUnreferencedImageIDs`)—must stay outside transactions so slow LAN printers never hold the SQLite write lock.

## Goals / Non-Goals

**Goals:**
- Make every item lifecycle, bulk, update, transfer, purchase auto-due-date, and inventory audit reconciliation mutation execute its read-modify-write cycle inside a single SQLite transaction with conditional `WHERE` guards and `RowsAffected` checks.
- Prevent single-connection deadlocks structurally by passing `sqlQuerier` to all query helpers invoked inside transactions.
- Keep all external I/O (printer jobs, PDF URL generation, media cleanup, SSE broadcasts) strictly post-commit.
- Prove concurrency correctness with real goroutine tests against a file-backed WAL SQLite database.

**Non-Goals:**
- Changing `SetMaxOpenConns(1)` or migrating off SQLite.
- Adding optimistic concurrency tokens (`version` columns, `ETag`/`If-Match`).
- Splitting large files or restructuring `internal/api` (Wave 3).
- Any SQLite schema migration or frontend change.

## Decisions

### 1. Extend the `sqlQuerier` (`*With`) helper family

Add transaction-aware variants alongside existing helpers (having existing `s.DB` methods delegate directly to `*With(..., s.DB, ...)`):
- `getItemByIDWith(ctx context.Context, q sqlQuerier, id int64) (*Item, error)` in `internal/api/items.go`
- `getProductByIDWith(ctx context.Context, q sqlQuerier, id int64) (*Product, error)` in `internal/api/catalog.go`
- `listAllLocationsWith(ctx context.Context, q sqlQuerier) ([]Location, map[int64]Location, error)` in `internal/api/catalog.go`
- `computeProductDueDateWith(ctx context.Context, q sqlQuerier, product *Product, purchasedOn time.Time) *string` in `internal/api/items.go`
- `resolveOptionalLocationScopeWith(ctx context.Context, q sqlQuerier, w http.ResponseWriter, locationID *int64) ([]int64, bool)` in `internal/api/items.go`

*Alternative considered:* Reading locations/products before `BeginTx`. Rejected because concurrent edits (e.g., changing `is_freezer`, `disable_due_date`, or `default_due_days_on_open`) could cause stale due-date calculations.

### 2. Conditional `WHERE` guards and `RowsAffected` checks

Every lifecycle state transition guards its `UPDATE` statement inside `tx`:
- `handleConsumeNextProductItem` & `handleConsumeItem`:
  `UPDATE items SET consumed_on_date = ?, consumed_reason = ?, updated_at = ? WHERE id = ? AND consumed_on_date IS NULL`
  - For `handleConsumeNextProductItem`, if `RowsAffected() == 0`, return HTTP `409 Conflict`.
  - For `handleConsumeItem`, if `prev.ConsumedOnDate != nil`, return `already_consumed: true` without updating; otherwise update with the `IS NULL` guard and return `already_consumed: false`.
- `handleOpenNextProductItem` & `handleOpenItem`:
  `UPDATE items SET opened_on_date = ?, due_on_date = ?, updated_at = ? WHERE id = ? AND consumed_on_date IS NULL AND (opened_on_date IS NULL OR opened_on_date = '')`
  - For `handleOpenNextProductItem`, if `RowsAffected() == 0`, return HTTP `409 Conflict`.
  - For `handleOpenItem`, if `prev.OpenedOnDate != nil`, return `already_opened: true` without updating or reprinting; otherwise guard the update and return `already_opened: false`.
- `transferSingleItem` / `transferSingleItemTx(ctx, tx, itemID, targetLocID)`:
  - Loads `prev`, `locMap`, and `prod` via `*With(ctx, tx, ...)`, computes `nextDue`, updates item inside `tx`, and reloads `updated` via `getItemByIDWith(ctx, tx, itemID)` before commit.
- `handleBulkItems`:
  - `print_label` remains read-only outside a write transaction.
  - All mutating actions (`consume`, `open`, `transfer`, `update_due_date`, `update_variant`) run inside one `BeginTx`.
  - Increment `processed` only when `res.RowsAffected() > 0` (fixing silent miscounts for already-consumed, already-opened, or nonexistent IDs).
  - Return a DB error immediately by rolling back the whole batch so bulk updates never partially commit.
  - Collect reprint payloads/IDs in memory during `tx`, commit `tx`, and only then run `printBatchToActivePrinters`, `reprintIfDueDateChanged`, `browserBatchPDFURLs`, and SSE broadcasts.

### 3. Move `BeginTx` before reads in `handleUpdateItem`, `handleBulkUpdateItems`, and `handleInventoryApply`

- `handleUpdateItem` and `handleBulkUpdateItems`: keep pure JSON decoding and stateless validation (field allowlist, numeric bounds, date syntax) before `BeginTx`, then execute all DB reads (`getItemByIDWith`, `listAllLocationsWith`, `patchOptionalStoreID`, `prepareCustomFieldOps`, `validateRequiredCustomFields`) and writes inside `tx`. Reload `updated` inside `tx` (or project), commit `tx`, and then run `cleanupUnreferencedImageIDs`, `attachProductDetailCustomFields` / partial-stock forecast reload (read-only), label printing, and SSE.
- `handleInventoryApply`: move `listAllLocationsWith`, `transferPlans` reads/freeze-thaw calculation, and `createDueDates` calculation inside `tx`. Collect updated `Item` snapshots needed for label reprints inside `tx`, commit `tx`, and only then publish events and print labels.

### 4. Compute automatic `due_on_date` inside `tx` in `handlePurchaseWorkflow`

- When `req.DueOnDate` is empty, load the product via `getProductByIDWith(ctx, tx, productID)` inside `tx` and compute `autoDue` via `computeProductDueDateWith(ctx, tx, prod, purchDate)` (when `!prod.DisableDueDate`) **before** inserting the new items.
- Insert each item with its final `due_on_date` in the initial `INSERT INTO items` statement and remove the post-commit `UPDATE items SET due_on_date = ?` backfill loop.
- Keep `cleanupUnreferencedImageIDs`, `printBatchForPurchase`, `purchasePDFURLs`, and SSE strictly post-commit.

### 5. In-tx snapshot responses & post-commit side effects

- Build returned `prev` and `updated` item structs inside `tx` (via `getItemByIDWith(ctx, tx, ...)` or column projection) so HTTP responses reflect the exact committed transition even if another request deletes or mutates the row immediately after `tx.Commit()`.
- Note: `reprintIfDueDateChanged` / `printItemLabel` still perform read-only template/printer lookups after commit (safe because `tx` is already committed).

### 6. Real concurrency regression tests (`internal/api/concurrency_test.go`)

- Open a file-backed WAL SQLite database in `t.TempDir()` via `db.Open`.
- Spawn concurrent goroutines synchronized with a `start := make(chan struct{})` barrier channel and `sync.WaitGroup` (iterating across multiple rounds where appropriate to catch scheduling variance).
- Assert exact HTTP status distributions, distinct item IDs, final database row states, accurate `processed` counts, and zero deadlocks (with `go test -race`).

## Risks / Trade-offs

- **Risk:** Calling any `s.DB`-bound helper inside an open `tx` deadlocks under `SetMaxOpenConns(1)`. → **Mitigation:** Audit every call inside every `tx` block and run `go test -timeout 60s ./...` plus `-race` concurrency tests.
- **Risk:** `handleBulkItems` `processed` count changes from counting `err == nil` to counting `RowsAffected() > 0`. → **Mitigation:** This aligns with the existing `inventory-catalog` spec (`Bulk open skips already-opened items`) and fixes overcounting on already-consumed or missing IDs; verify existing tests pass.
- **Risk:** Holding `tx` slightly longer during `handleUpdateItem` / `handleBulkUpdateItems` validation reads. → **Mitigation:** All reads inside `tx` are fast local SQLite queries (microseconds); all network/filesystem I/O remains strictly post-commit.

## Migration Plan

- No database migrations required.
- Deploy updated binary/image normally; rollback requires only reverting to the previous binary/image tag.
