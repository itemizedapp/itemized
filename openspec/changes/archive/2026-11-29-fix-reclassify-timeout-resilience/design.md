# Design

## Context

See `proposal.md` for motivation. Currently:
- `internal/llm/llm.go` initializes `Classifier.HTTPClient` with a hardcoded `Timeout: 60 * time.Second` (in both `NewClassifier()` and `client()`).
- `Classifier.ReclassifyNames` sends all `items` passed to it in a single `invokeProvider` call (`maxTokens: 2048`). When `invokeProvider` returns any error—including a client timeout while reading the response body—`ReclassifyNames` immediately returns `nil, err`, causing `handleReclassifySuggest` to log `reclassify suggest warning` and return HTTP 502 `"classification unavailable"` for the entire chunk.
- `cmd/itemized/main.go` sets `ReadHeaderTimeout: 10 * time.Second` with no `WriteTimeout`, so the Go HTTP server itself does not prematurely abort long-running `/api/products/reclassify/suggest` responses.
- `web/src/pages/ProductsPage.tsx` uses `RECLASSIFY_CHUNK_SIZE = 10` and runs a `for` loop inside a single `try/catch`; a single failed chunk throws out of the loop, skips all remaining chunks, and offers no retry control.

## Goals / Non-Goals

**Goals:**
- Prevent premature `Client.Timeout` errors when classifying batches against slower, routed, or reasoning LLM models (such as `openrouter/auto` or local Ollama models).
- Ensure `Classifier.ReclassifyNames` handles arbitrarily sized batches (up to the API's 100-item limit) and upstream timeouts gracefully without discarding unaffected items.
- Make the Reclassify Products modal resilient to transient or per-chunk failures so users can complete reclassification of large selections (e.g., 37+ products) without losing progress.

**Non-Goals:**
- Adding a new database setting or UI field for configuring LLM timeout duration (a sensible 120s default + smaller chunks + split-on-timeout addresses the root cause with zero configuration overhead).
- Changing the `POST /api/products/reclassify/suggest` or `POST /api/products/reclassify/apply` JSON wire schema.
- Switching bulk reclassification to SSE/WebSocket streaming or background jobs.

## Decisions

### 1. Raise default LLM HTTP client timeout from 60s to 120s
- **Choice**: Set the default `http.Client{Timeout: 120 * time.Second}` in `NewClassifier()` and `Classifier.client()`.
- **Rationale**: Routed/reasoning models (e.g., `openrouter/auto`) often emit HTTP 200 headers immediately and hold the connection open while reasoning before sending the JSON body. 60 seconds is frequently exceeded on multi-item prompts; 120 seconds gives ample headroom per 5-item call without leaving connections stuck indefinitely.
- **Alternatives considered**:
  - *Removing `Client.Timeout` entirely*: Risky if an upstream stalls indefinitely without closing the socket.
  - *Adding an `LLM_TIMEOUT_SECONDS` setting/env var*: Unnecessary config surface for now; can be added later if users ever need >120s on a 5-item batch.

### 2. Bounded sub-batching and split-on-timeout inside `Classifier.ReclassifyNames`
- **Choice**:
  - Define `maxReclassifyBatchSize = 5` in `internal/llm/llm.go`. If `ReclassifyNames` receives more than 5 items (for example, a direct API call with 37 items), iterate in slices of up to 5 items and concatenate results in original order.
  - Extract an internal helper `reclassifyBatch(ctx, cfg, items, existingProducts, commonPrefixes)` for a single sub-batch.
  - Detect timeout errors via a helper `isTimeoutError(err)` checking `errors.Is(err, context.DeadlineExceeded)` or a `net.Error` with `Timeout() == true`—while checking `ctx.Err() == nil` so we never retry if the *caller* canceled or timed out the HTTP request.
  - When `invokeProvider` fails with a timeout error and `ctx.Err() == nil`:
    - If `len(items) > 1`: split `items` in half (`mid := len(items) / 2`) and recursively process the left and right halves, combining their results.
    - If `len(items) == 1`: return a single `ReclassifySuggestion` with `SuggestedName: items[0].CurrentName` and `Error: "classification timed out"` (preserving the existing HTTP 200 per-item error contract instead of failing the entire batch with 502).
  - Non-timeout provider errors (e.g. invalid API key, HTTP 401/403/500, connection refused) still return `nil, err` immediately so genuine misconfiguration or outage is surfaced cleanly rather than silently retried item-by-item.
- **Rationale**: Keeps fast-path latency low (1 LLM call per 5 items), avoids Anthropic `max_tokens: 2048` truncation on large direct API batches, and recovers automatically when a particular 5-item prompt triggers a slow reasoning path.
- **Alternatives considered**:
  - *Retrying the same batch size*: If a 5-item prompt caused the model to exceed 120s, retrying the exact same 5 items is likely to time out again; halving the batch directly reduces output tokens and reasoning time.

### 3. Smaller frontend chunks, non-aborting chunk loop, and `Retry Failed` action
- **Choice**:
  - Lower `RECLASSIFY_CHUNK_SIZE` in `web/src/pages/ProductsPage.tsx` from `10` to `5`.
  - Refactor chunk fetching into a helper that processes chunks sequentially: if `apiFetch` throws for a chunk (e.g. network blip or 502), append unchecked error rows (`error: err.message || "classification unavailable"`, `suggestedName: prod.name`, `newName: prod.name`, `included: false`) for every product in that chunk, update progress, and continue to the next chunk.
  - Add a `Retry Failed` button in the modal header/footer (visible when not loading/applying and at least one row has `row.error`). Clicking it re-runs `POST /api/products/reclassify/suggest` in chunks of 5 for only the failed product IDs, merging updated suggestions back into `reclassifyRows` in place while preserving all previously succeeded rows and any manual edits the user already made.
- **Rationale**: With 37 products, 8 chunks of 5 give responsive progress updates, cut per-request LLM generation time roughly in half, and guarantee that a transient failure on chunk 3 never discards chunks 1–2 or blocks chunks 4–8.

## Risks / Trade-offs

- **[Risk] Slightly more LLM HTTP round-trips for large selections (8 requests instead of 4 for 37 products)** → Mitigation: Each request is significantly smaller and faster; total wall-clock time is comparable or faster with far lower tail latency and timeout risk.
- **[Risk] Splitting a timed-out 5-item batch on the backend can take >120s total for a single HTTP request** → Mitigation: `cmd/itemized/main.go` has no `WriteTimeout`, browser `fetch` has no hardcoded timeout, and if the user closes the modal or disconnects, `ctx.Err() != nil` stops further retries immediately.
- **[Risk] Reverse proxies (e.g. nginx/Cloudflare) with a 60s upstream read timeout could still cut off a single slow request** → Mitigation: Reducing chunk size to 5 makes normal responses finish well under 60s, and the frontend's non-aborting chunk loop + `Retry Failed` recovers cleanly if a proxy ever returns 504.
