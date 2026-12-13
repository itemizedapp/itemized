# Design

## Context

See `proposal.md` for motivation and issue `itemizedapp/itemized#52`.

SQLite connections in `internal/db/db.go:43` are configured with `conn.SetMaxOpenConns(1)`. Because of this single-connection pool, calling `s.queryItems(ctx, ...)` inside an open `*sql.Tx` would deadlock when `queryItems` calls `s.listAllLocations(ctx)` on `s.DB` (`internal/api/items.go:120`, `internal/api/catalog.go:298`). To avoid that deadlock, `handleConsumeAllProductItems` (`internal/api/items.go:800-899`) originally committed the `UPDATE` transaction first and then re-queried `s.queryItems` post-commit, discarding the `UPDATE` `sql.Result` and using `len(updated)` as `consumed_count`.

That post-commit read created two defects:
1. A post-commit query failure (DB closed/unavailable, canceled context, deleted product rows) returns HTTP `500` after the items are already committed as consumed, causing `ProductsPage.handleBulkConsumeAll` (`web/src/pages/ProductsPage.tsx:509-568`) to treat the product as failed and lose the `Undo` toast while a retry returns `409 Conflict`.
2. Concurrent requests can run on the single-connection pool between `tx.Commit()` and `s.queryItems`, altering or deleting rows before the response snapshot is read and causing `consumed_count` and `items` to diverge from what this request updated.

Inspection of `internal/db/migrations/` confirms `items` has no `UPDATE` triggers or generated columns that mutate other columns on update, and neither `s.publishInventoryChanged()` (`internal/api/event_broker.go:21`) nor `writeJSON(...)` (`internal/api/server.go:406`) accesses `s.DB`.

## Goals / Non-Goals

**Goals:**
- Execute all database reads and writes for `handleConsumeAllProductItems` inside a single SQLite transaction, with zero database queries after `tx.Commit()`.
- Derive `consumed_count` directly from `res.RowsAffected()` on the `UPDATE` statement.
- Capture the full FEFO-ordered `[]Item` snapshot (including resolved `ProductName`, `VariantName`, `StoreName`, and `LocationName` hierarchy) inside the same transaction before commit.
- Provide deterministic regression tests covering post-commit DB unavailability, concurrent post-commit delete/modify interleaving, and pre-commit rollback atomicity.

**Non-Goals:**
- Changing the HTTP status codes or JSON response payload shape (`{ "items", "consumed_count" }`).
- Modifying `web/src/pages/ProductsPage.tsx` (the client already handles HTTP `200` `{ items, consumed_count }` accurately once returned).
- Refactoring unrelated endpoints (`handleConsumeNextProductItem`, `handleBulkItems`).

## Decisions

### 1. Transaction-Safe `sqlQuerier`, `locationHierarchyMap`, and `queryItemsWith`
- **Decision**: Define an unexported `sqlQuerier` interface in `internal/api/items.go`:
  ```go
  type sqlQuerier interface {
      QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
  }
  ```
  Both `*sql.DB` and `*sql.Tx` satisfy `sqlQuerier`. Add `locationHierarchyMap(ctx context.Context, q sqlQuerier) (map[int64]string, error)` querying `SELECT id, name, parent_id FROM locations` on `q` and assembling each location's `HierarchyName` using the existing `buildLocationPath` helper (`internal/api/catalog.go:374`). Extract `queryItemsWith(ctx context.Context, q sqlQuerier, query string, args ...any) ([]Item, error)` using `locationHierarchyMap(ctx, q)` and `q.QueryContext(ctx, query, args...)`, and make `(s *Server) queryItems` delegate to `s.queryItemsWith(ctx, s.DB, query, args...)`.
- **Rationale**: Allows `queryItemsWith` to execute on `*sql.Tx` without touching `s.DB` (preventing `MaxOpenConns(1)` deadlocks) and avoids `listAllLocations`'s extra `items` count aggregation query when only hierarchy names are needed.
- **Alternatives considered**:
  - Passing `locMap` into `queryItems` from outside the transaction: rejected because location rows could change between reading `locMap` on `s.DB` and starting `tx`, and it would still fail if locations were queried outside the snapshot.
  - Refactoring `listAllLocations` to accept `sqlQuerier`: rejected as unnecessary churn across `catalog.go` when `queryItems` only uses `l.HierarchyName`.

### 2. Single-Transaction Execution in `handleConsumeAllProductItems`
- **Decision**:
  1. Validate `productID` (`400 Bad Request`) and `parseConsumeReason` (`422 Unprocessable Entity`) before starting the transaction.
  2. Begin `tx, err := s.DB.BeginTx(r.Context(), nil)` with `defer tx.Rollback()`.
  3. Verify the product exists inside `tx`: `tx.QueryRowContext(r.Context(), "SELECT 1 FROM products WHERE id = ?", productID).Scan(&exists)` → `404 Not Found` on `sql.ErrNoRows`, `500` on other errors.
  4. Query all unconsumed items for the product in FEFO order using `s.queryItemsWith(r.Context(), tx, ... WHERE i.product_id = ? AND i.consumed_on_date IS NULL ORDER BY CASE WHEN i.due_on_date IS NULL THEN 1 ELSE 0 END, i.due_on_date ASC, i.id ASC, productID)`.
  5. If `len(updated) == 0`, return `409 Conflict` (`"no in-stock items to consume"`).
  6. Execute `res, err := tx.ExecContext(r.Context(), "UPDATE items SET consumed_on_date = ?, consumed_reason = ?, updated_at = ? WHERE product_id = ? AND consumed_on_date IS NULL", today, reason, now, productID)` and capture `consumedCount, err := res.RowsAffected()`. (Return `500` on exec/`RowsAffected` error; if `consumedCount == 0`, return `409 Conflict`.)
  7. Populate the newly committed fields on each `Item` in `updated`: allocate distinct string values per item for `ConsumedOnDate` (`today`) and `ConsumedReason` (`reason`), and set `UpdatedAt = now`.
  8. Call `tx.Commit()`.
  9. Post-commit (with zero further `s.DB` calls): invoke `if s.afterConsumeAllCommitHook != nil { s.afterConsumeAllCommitHook() }`, call `s.publishInventoryChanged()`, and write HTTP `200` with `{ "items": updated, "consumed_count": consumedCount }`.
- **Rationale**: Checking product existence, reading the FEFO snapshot, updating the rows, and recording `RowsAffected()` all inside a single transaction eliminates the post-commit read window entirely. Because SQLite write transactions serialize writers and `items` has no `UPDATE` triggers modifying other columns, the in-transaction `SELECT` + in-memory assignment of `consumed_on_date`, `consumed_reason`, and `updated_at` matches the committed rows identically.
- **Alternatives considered**:
  - `SELECT id` → `UPDATE` → second `SELECT ... WHERE i.id IN (...)` inside `tx`: rejected because it performs two queries over `items` and requires dynamic `IN (?, ...)` placeholder construction for an arbitrary number of items, with no benefit when `items` has no `UPDATE` triggers.
  - Continuing to run `s.queryItems` post-commit and falling back to partial/empty JSON on error: rejected because it still allows concurrent post-commit mutations to skew `consumed_count` and `items`, and would still lose the undo set if the post-commit read failed.

### 3. Deterministic Regression Tests via Package-Internal Post-Commit Hook
- **Decision**: Add an unexported `afterConsumeAllCommitHook func()` field to `Server` (`internal/api/server.go`), invoked only if non-nil immediately after `tx.Commit()` in `handleConsumeAllProductItems`. Write three regression tests in `internal/api/quick_consume_test.go`:
  1. **Post-commit DB unavailability**: Open a file-backed SQLite DB in `t.TempDir()`, close `srv.DB` inside `afterConsumeAllCommitHook`, assert `POST /api/products/{id}/consume-all` returns HTTP `200` with `consumed_count == 3` and the full FEFO `items` snapshot (verifying `location_name`, `product_name`, `consumed_on_date`, `consumed_reason`, and `updated_at`), then reopen the DB file to verify all 3 items were durably committed.
  2. **Concurrent post-commit delete/modify interleave**: Inside `afterConsumeAllCommitHook`, delete one of the newly consumed items (`DELETE FROM items WHERE id = ?`) and update another's `consumed_reason` to `'spoiled'`, then assert HTTP `200` still reports `consumed_count == 3`, all 3 original item IDs in FEFO order, and `consumed_reason == "used"` on all 3.
  3. **Pre-commit rollback atomicity**: Install a temporary SQLite `BEFORE UPDATE ON items` trigger (`SELECT RAISE(ABORT, 'injected failure')`), assert `POST /api/products/{id}/consume-all` returns HTTP `500` and leaves all items unconsumed (`consumed_on_date IS NULL`), then drop the trigger and verify a retry succeeds with HTTP `200`.
- **Rationale**: In-process HTTP handler tests with a single-connection SQLite pool cannot reliably interleave work between `tx.Commit()` and the next line of handler code using goroutines alone without flakiness. An unexported `Server` field makes the commit boundary 100% deterministic with zero runtime cost when `nil`.
- **Alternatives considered**: Race-based goroutine stress loops: rejected because they are non-deterministic and can pass even when the bug exists.

## Risks / Trade-offs

- **In-memory projection of updated columns relies on absence of `items` `UPDATE` triggers** → Verified `internal/db/migrations/` defines zero triggers on `items`. Document the invariant in a brief comment in `handleConsumeAllProductItems` so any future migration adding `items` triggers knows to update or re-query inside `tx`.
- **Test-only unexported hook field on `Server`** → Unexported and `nil` in all production paths (`NewServer` and embedders); only executes a single `nil` pointer check.
