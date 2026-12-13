# Tasks

## 1. Refactor item querying and Consume All transaction handling

- [x] 1.1 Add `sqlQuerier` interface, `locationHierarchyMap(ctx, q)`, and `queryItemsWith(ctx, q, query, args...)` in `internal/api/items.go` (updating `queryItems` to delegate to `queryItemsWith(ctx, s.DB, ...)`) and verify existing `internal/api` tests pass via `go test ./internal/api/...`.
- [x] 1.2 Add unexported `afterConsumeAllCommitHook func()` field to `Server` in `internal/api/server.go` and verify `go build ./...` compiles cleanly.
- [x] 1.3 Update `handleConsumeAllProductItems` in `internal/api/items.go` to check product existence, capture the FEFO-ordered unconsumed `Item` snapshot, run the `UPDATE`, capture `res.RowsAffected()`, populate updated consumption fields on the snapshot, commit `tx`, call `afterConsumeAllCommitHook` when non-nil, publish inventory changed, and return HTTP `200` `{ "items": updated, "consumed_count": consumedCount }` with zero post-commit DB queries; verify `TestConsumeAllProductItems` in `internal/api/quick_consume_test.go` passes.

## 2. Add regression tests

- [x] 2.1 Add a regression test in `internal/api/quick_consume_test.go` using a temp-file SQLite DB and `afterConsumeAllCommitHook` to close `srv.DB` right after commit, asserting HTTP `200` with the full FEFO `items` undo set (including `location_name`, `product_name`, `consumed_on_date`, `consumed_reason`, and `updated_at`) and `consumed_count`, and verifying durable persistence after reopening the DB; run `go test ./internal/api -run TestConsumeAll`.
- [x] 2.2 Add a regression test in `internal/api/quick_consume_test.go` using `afterConsumeAllCommitHook` to delete one consumed item and alter another's `consumed_reason` right after commit, asserting HTTP `200` still reports `consumed_count` from `RowsAffected()` and the exact in-transaction `items` snapshot; run `go test ./internal/api -run TestConsumeAll`.
- [x] 2.3 Add a regression test in `internal/api/quick_consume_test.go` injecting a pre-commit SQLite `BEFORE UPDATE ON items` abort trigger, asserting HTTP `500` leaves all items unconsumed and retrying after removing the trigger succeeds with HTTP `200`; run `go test ./internal/api -run TestConsumeAll`.

## 3. Verification and documentation

- [x] 3.1 Run `go test ./...`, `go vet ./...`, `gopls check` on Go files, and `make build` (rebuilding `web/dist` and the `itemized` binary), followed by `make docs-screenshots && make docs-build` (regenerating light and dark screenshots and rebuilding docs), fixing any reported issues and confirming all commands exit 0.

## 4. Changelog fragment

- [x] 4.1 Add a changelog fragment at `changelog.d/Fixed/fix-consume-all-tx-consistency.md` following `.agents/rules/changelog.md` describing the Consume All consistency and undo-set fix, and validate it with `make release-check` (or `openspec validate` + changelog formatting check).
