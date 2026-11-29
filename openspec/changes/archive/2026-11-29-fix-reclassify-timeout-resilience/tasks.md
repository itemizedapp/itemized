# Tasks

## 1. Backend LLM Timeout & Sub-Batch Resilience

- [x] 1.1 Increase the default `http.Client` timeout in `internal/llm/llm.go` (`NewClassifier` and `Classifier.client`) from `60 * time.Second` to `120 * time.Second`, and verify existing unit tests in `internal/llm` pass (`go test ./internal/llm/...`).
- [x] 1.2 Update `Classifier.ReclassifyNames` in `internal/llm/llm.go` to process inputs in bounded sub-batches of at most 5 items, split and retry timed-out multi-item sub-batches in half while `ctx.Err() == nil` (checking `context.DeadlineExceeded` / `net.Error` timeout), and return sanitized per-item `"classification timed out"` error entries (with `SuggestedName` falling back to `CurrentName`) when single-item calls still time out while propagating non-timeout provider errors and caller context cancellations; add unit tests in `internal/llm/llm_test.go` covering bounded sub-batching, timeout split-and-retry recovery, single-item timeout fallback, and caller context cancellation, and verify with `go test -v ./internal/llm/...`.
- [x] 1.3 Add an integration test in `internal/api/api_test.go` verifying `POST /api/products/reclassify/suggest` returns HTTP 200 with recovered suggestions and per-item timeout errors when a mock LLM server times out on a multi-item sub-batch but succeeds on split sub-batches, and verify with `go test -v ./internal/api/... -run TestReclassify`.

## 2. Frontend Bulk Reclassify Chunking & Retry UX

- [x] 2.1 Update `web/src/pages/ProductsPage.tsx` to lower `RECLASSIFY_CHUNK_SIZE` from `10` to `5`, refactor the chunk loop so a failed chunk records unchecked error rows for that chunk's products and continues processing remaining chunks instead of aborting, and add a `Retry Failed` button in the Reclassify Products modal that re-fetches only failed rows in chunks of 5 and merges updated results in place without discarding existing rows or edits; verify the frontend type-checks and builds cleanly (`cd web && npm run build`).

## 3. End-to-End Verification

- [x] 3.1 Run `go test ./...`, `go vet ./...`, and `gopls check` on modified Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), plus `cd web && npm run build`, and confirm zero test failures or diagnostics.
