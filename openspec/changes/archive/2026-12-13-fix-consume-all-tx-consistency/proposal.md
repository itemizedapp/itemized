# Proposal

## Why

Pre-release security review of `v1.11.0..HEAD` (tracked in `itemizedapp/itemized#52`) surfaced two transactional consistency and failure-handling issues in `handleConsumeAllProductItems` (`POST /api/products/{id}/consume-all`, `internal/api/items.go:800-899`):

1. **Committed consumption can still return HTTP 500, losing the undo set (`Low`)**: The handler commits the `UPDATE` transaction and then performs a separate post-commit `s.queryItems(...)` re-query. If that read fails (e.g., DB unavailable/locked, canceled context, or deleted product rows), the endpoint returns HTTP `500` even though every in-stock item was already marked consumed. The client (`ProductsPage.handleBulkConsumeAll` in `web/src/pages/ProductsPage.tsx:509-568`) treats the product as failed, keeps it selected, produces no `Undo` toast, and subsequent retries hit `409 no in-stock items to consume`.
2. **`consumed_count` derived from post-commit re-query instead of `RowsAffected` (`Info`)**: The `UPDATE` result (`sql.Result`) is discarded and `consumed_count` is computed as `len(updated)` from a post-commit `SELECT ... WHERE i.id IN (...)`. Under SQLite `MaxOpenConns(1)` (`internal/db/db.go:43`), a concurrent request interleaved between commit and re-query (such as deleting an item or altering `consumed_reason`) can cause the reported `consumed_count` and `items` undo set to diverge from what this request actually updated.

## What Changes

- Refactor `handleConsumeAllProductItems` in `internal/api/items.go` to verify product existence, resolve location hierarchy names, capture the FEFO-ordered unconsumed `Item` snapshot, execute the `UPDATE`, and capture `res.RowsAffected()` all within the single SQLite transaction before `tx.Commit()`.
- Eliminate all post-commit database queries in `handleConsumeAllProductItems` so that once `tx.Commit()` succeeds, the handler publishes the inventory change event and returns HTTP `200` with the in-transaction `items` snapshot and `consumed_count` (`RowsAffected()`).
- Add internal helpers `sqlQuerier`, `locationHierarchyMap`, and `queryItemsWith` in `internal/api/items.go` (delegating `queryItems` to `queryItemsWith`) so item queries and location hierarchy resolution work safely inside `*sql.Tx` without re-entering `s.DB` (`s.listAllLocations`) and risking a `MaxOpenConns(1)` deadlock.
- Add an unexported `afterConsumeAllCommitHook func()` field on `Server` (`internal/api/server.go`) and regression tests in `internal/api/quick_consume_test.go` covering post-commit DB unavailability, concurrent post-commit delete/modify interleaving, and pre-commit rollback atomicity.
- No frontend (`web/`) changes or SQLite schema migrations are required.

## Capabilities

### New Capabilities
<!-- None -->

### Modified Capabilities
- `inventory-catalog`: Strengthen `Consume all unconsumed items for a product` (`POST /api/products/{id}/consume-all`) to require single-transaction execution with `RowsAffected()` count derivation, zero post-commit database reads, clean pre-commit rollback on failure, and post-commit HTTP `200` undo-set return guarantees.

## Impact

- **Backend**: `internal/api/items.go`, `internal/api/server.go`, `internal/api/quick_consume_test.go`.
- **API Contract**: HTTP status codes and JSON response structure (`{ "items", "consumed_count" }`) remain unchanged, with stronger transactional consistency and failure guarantees after commit.
- **Dependencies / Database**: None.
