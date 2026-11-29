# Proposal

## Why

Bulk product reclassification fails with `context deadline exceeded (Client.Timeout or context cancellation while reading body)` when classifying larger selections (such as 37 products) against slower or routed LLM models like `openrouter/auto`. The LLM HTTP client uses a hardcoded 60-second timeout, a single batch timeout fails the entire `POST /api/products/reclassify/suggest` request with HTTP 502 instead of splitting and retrying, and a single failed chunk in the Products UI aborts all remaining chunks with no way to retry only the failed products.

## What Changes

- Increase the default LLM HTTP client timeout from 60s to 120s so slower upstream or reasoning models can finish generating structured JSON responses without premature client timeouts.
- Make `Classifier.ReclassifyNames` resilient to large batches and upstream timeouts by capping per-call LLM batch size (5 items per call) and recursively splitting a timed-out multi-item batch in half when the caller context is still active, falling back to sanitized per-item errors instead of failing the entire response when individual items still time out.
- Reduce the Products page bulk reclassify chunk size from 10 to 5 products per request, continue processing subsequent chunks if a chunk fails (recording per-item error rows instead of aborting the rest of the selection), and add a `Retry Failed` action in the Reclassify Products modal to re-run only failed rows while preserving already-classified suggestions.

## Capabilities

### New Capabilities

### Modified Capabilities
- `upc-and-classification`: Require bulk reclassification to process requests in bounded LLM sub-batches with a higher default upstream timeout, split and retry timed-out multi-item sub-batches while the caller context remains active, and return sanitized per-item error entries when individual items time out instead of failing the entire batch.
- `web-ui`: Require the Reclassify Products modal to continue processing remaining chunks if a chunk fails (surfacing per-row errors for failed items) and allow retrying failed rows without losing already-fetched suggestions.

## Impact

- **Backend (Go)**: `internal/llm/llm.go` (default HTTP client timeout, internal batching and timeout split/fallback in `ReclassifyNames`), `internal/llm/llm_test.go`, `internal/api/api_test.go`.
- **Frontend (React/TypeScript)**: `web/src/pages/ProductsPage.tsx` (smaller chunk size, resilient per-chunk error handling, and `Retry Failed` button in the Reclassify Products modal).
- **APIs**: Backward-compatible behavior improvement on `POST /api/products/reclassify/suggest` (same request/response JSON schema; per-item `error` field already exists).
