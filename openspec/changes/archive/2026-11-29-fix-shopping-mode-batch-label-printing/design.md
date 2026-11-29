# Design

## Context

See `proposal.md` for motivation and `specs/` for behavioral requirements.

Currently, `handleCommitShoppingSession` (`internal/api/shopping.go`) commits all cart items in a single SQLite transaction, then loops through every batch and every created item synchronously on `r.Context()`:

1. Each label calls `printBatchForPurchase` → `printItemLabel` → `printToActivePrinters` → `s.Printer.Print`.
2. `printToActivePrinters` (`internal/api/workflows.go`) re-queries `listPrinters(ctx, true)` and `getTemplateOverride` per label and never logs errors (unlike `handleTestPrinter`).
3. `Service.Print` (`internal/printer/printer.go`) queries `drv.MediaReady(ctx, cfg.Endpoint)` before **every single label** whenever `auto_detect_media` is enabled (the default for Zebra ZSB `ipp_zpl`). A 10-label Shopping Mode commit therefore sends 20 consecutive IPP HTTP POST requests (`Get-Printer-Attributes` + `Print-Job`) to the ZSB printer with zero pacing and zero retry.
4. `IPPDriver.Print` (`internal/printer/drivers.go`) has no retry on transient busy/unavailable/connection-reset responses and silently ignores `respMsg.DecodeBytes` errors.
5. `handleCommitShoppingSession` passes `r.Context()` directly into printing; if the mobile client disconnects, locks its screen, or hits a reverse-proxy timeout while printing, `r.Context()` cancels and aborts remaining labels with zero server logs and no Transfer Mode reprint button to recover.
6. On `ProductDetailPage.tsx`, item-level `Print`, bulk `Reprint Labels`, and `Quick Add` ignore `res.print_warnings`.

## Goals / Non-Goals

**Goals:**
- Make multi-label Shopping Mode and purchase batch printing reliable on constrained IPP printers (especially Zebra ZSB `ipp_zpl`) without changing single-label test print semantics.
- Prevent client HTTP disconnects from aborting post-commit Shopping Mode batch printing.
- Ensure every server-side print failure or lookup error is logged clearly, and every frontend print action surfaces `print_warnings`.
- Provide an immediate **Reprint Labels** recovery action in Shopping Mode Transfer Mode.

**Non-Goals:**
- Introducing a persistent background print job queue or database table for print jobs.
- Concatenating multiple `^XA...^XZ` labels into a single IPP `Print-Job` document (Zebra ZSB firmware compatibility with multi-label ZPL streams over IPP is inconsistent; paced per-label `Print-Job` with retry is safer across all IPP printers).
- Changing `browser_pdf` consolidated batch PDF generation (which already uses `browserMixedBatchPDFURLs`).

## Decisions

### 0. Switch `EncodeZPL` from ASCII RLE to ZPL II `:Z64:` compression
- Replace `compressZPLHex` / `writeZPLRun` in `internal/printer/drivers.go` with standard Zebra ZPL II `:Z64:` encoding using Go stdlib `compress/zlib` and `encoding/base64`:
  - Compress the raw 1-bit monochrome bitmap (`totalBytes = rowBytes * h`, bit 1 = black, bit 0 = white) with `compress/zlib` (RFC 1950).
  - Base64-encode the compressed bytes with `base64.StdEncoding.EncodeToString` (no line breaks).
  - Compute CRC-16/XMODEM (polynomial `0x1021`, init `0x0000`, non-reflected, no final XOR) over the ASCII bytes of the Base64 string, formatted as 4 uppercase hex digits (`%04X`).
  - Emit `^XA\n^FO0,0^GFA,<totalBytes>,<totalBytes>,<rowBytes>,:Z64:<base64>:<crc16>^FS\n^XZ\n` (continuing to omit `^PW`/`^LL` for Zebra ZSB RFID cartridge compatibility).
- **Rationale**: Observed Zebra ZSB-DP14 (`V95.1.11.75591`) aborting individual labels (`Pages: 0 | Aborted`) even when IPP `Print-Job` returned `200 OK`, where two items on the same product differed only in their RLE `compressZPLHex` stream. `:Z64:` is Zebra's official graphic compression format, eliminates all RLE token edge cases, and reduces 300 DPI payloads to ~1–2 KB (3–5× smaller than RLE and ~30× smaller than uncompressed ~64 KB).
- **Alternatives considered**:
  - Uncompressed ASCII hex `^GFA` (~64 KB at 300 DPI): previously associated with ZSB-DP14 `Aborted` jobs when field buffers were exceeded.
  - Keeping custom ASCII RLE: still vulnerable to ZSB-DP14 RLE parser quirks and larger payloads on dense labels.

### 1. Batch-level print orchestration in `printer.Service` and `api.Server`
- Add `PrintJob` struct (`EntityType`, `OverrideTemplate`, `Payload`) and `Service.PrintBatch(ctx, cfg, jobs)` in `internal/printer/printer.go` (while keeping `Service.Print` as a single-item convenience wrapper).
- Inside `PrintBatch`, resolve `cfg.MediaSpec()` and (when `cfg.AutoDetectMedia && IsIPPDriver(cfg.Driver)`) call `drv.MediaReady(ctx, cfg.Endpoint)` **once** at the start of the batch, reusing the resolved `MediaSpec` for every job in that batch.
- For `IPPDriver`, add configurable pacing between consecutive jobs in a batch (`InterJobDelay`, defaulting to `250ms`, overridable to `0` in unit tests) so constrained embedded IPP servers like Zebra ZSB can finish accepting/queuing each job before the next arrives.
- Add `printBatchToActivePrinters(ctx, jobs)` in `internal/api/workflows.go` that loads active printers once, caches template overrides per `entityType` for the batch, skips `browser_pdf`, and invokes `s.Printer.PrintBatch` per active network printer. Use this helper in `handleCommitShoppingSession`, `printBatchForPurchase`, and `handleBulkItems` (`action: "print_label"`).
- **Alternative considered**: Concatenating multiple `^XA...^XZ` ZPL labels into one IPP `Print-Job`. Rejected because Zebra ZSB IPP firmware expects one label per `Print-Job` and this approach would not help `ipp_pdf` printers.

### 2. Transient retry & strict IPP response validation in `IPPDriver.Print`
- Treat the following as transient, retryable failures in `IPPDriver.Print`:
  - HTTP `503 Service Unavailable` or `429 Too Many Requests`
  - IPP status codes `StatusErrorBusy` (`0x0507`), `StatusErrorServiceUnavailable` (`0x0502`), `StatusErrorTemporaryError` (`0x0505`)
  - Network/transport errors (`io.EOF`, connection reset, temporary dial/write errors) when `ctx.Err() == nil`
- Retry up to 3 attempts (initial + 2 retries) with bounded backoff (e.g., `500ms`, `1500ms`; configurable/shortenable in tests via `RetryDelays []time.Duration` on `IPPDriver`), respecting `ctx.Done()`.
- When `respBytes` is non-empty and `respMsg.DecodeBytes(respBytes)` fails, return an error (`fmt.Errorf("decode ipp response: %w", decErr)`) instead of silently returning `nil`.
- **Alternative considered**: Retrying unconditionally on all 4xx/IPP client errors. Rejected because `client-error-bad-request` or `client-error-document-format-not-supported` are permanent and should fail fast.

### 3. Detached bounded context for Shopping Mode post-commit printing
- In `handleCommitShoppingSession` (`internal/api/shopping.go`), after `tx.Commit()`, create a detached context via `context.WithoutCancel(r.Context())` wrapped with `context.WithTimeout` (e.g. `max(30s, 10s * totalLabels)`, capped at `2m`) for `printBatchToActivePrinters`.
- Printing still completes before `writeJSON` when the client stays connected (so `print_warnings` are returned inline in the response as required by the existing API contract), while a mobile disconnect or reverse-proxy timeout no longer cancels the in-flight batch.
- **Alternative considered**: Always printing asynchronously in a goroutine and returning immediately. Rejected because it would break the existing synchronous `print_warnings` response contract tested in `shopping_test.go` and shown in `ShoppingPage.tsx`.

### 4. Structured server-side print logging
- Log in `printToActivePrinters` and `printBatchToActivePrinters` (`internal/api/workflows.go`):
  - `listPrinters` error: `log.Printf("label print: failed to list active printers: %v", err)`
  - Per-printer failure: `log.Printf("label print failed on printer %d (%s, driver=%s, entity=%s): %v", pr.ID, pr.Name, pr.Driver, job.EntityType, err)`
  - Batch summary when any failures occur (and when `r.Context().Err() != nil` on a detached shopping commit).

### 5. Transfer Mode Reprint Labels recovery & ProductDetailPage warning visibility
- In `ShoppingPage.tsx` (`transferring` phase), when `printersEnabled` is `true` and `session.transfer_items.length > 0`, render a **Reprint Labels** button (near the Transfer Mode controls) that posts to the existing `POST /api/items/bulk` endpoint with `action: "print_label"` and `item_ids: selectedTransferIds.length > 0 ? selectedTransferIds : session.transfer_items.map(t => t.item_id)`.
  - Reuses the existing bulk print endpoint (which now uses `printBatchToActivePrinters` and returns both `print_warnings` and consolidated `pdf_urls`), requiring zero new API endpoints.
  - Displays returned `print_warnings` in the existing Shopping Mode warnings banner and opens any `pdf_urls`.
- In `ProductDetailPage.tsx`, update `runBulk`, `quickAddOne`, and both mobile/desktop item `Print` handlers to display `res.print_warnings` in `setNotice` when non-empty.

## Risks / Trade-offs

- **[Slightly longer commit latency for large carts due to inter-job pacing]** → A `250ms` inter-job delay adds only ~2.5s for a 10-label cart while dramatically reducing ZSB IPP busy errors; the detached timeout prevents premature cancellation.
- **[Duplicate prints if a ZSB printer accepted a job right before dropping the TCP response]** → Only retry on explicit busy/503/EOF/reset before response; keep max retries small (2 retries) to limit duplicate risk.
- **[Reprinting in Transfer Mode prints `item` labels for all selected/untransferred items]** → Matches the committed items shown in Transfer Mode (each row is a physical item). For products that originally used `single` mode, reprinting in Transfer Mode prints individual item labels for the selected/untransferred items, which is still valid and scannable (`/go/i/:id`).
