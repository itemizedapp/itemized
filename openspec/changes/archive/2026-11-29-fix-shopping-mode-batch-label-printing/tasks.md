# Tasks

## 1. ZPL `:Z64:` Encoding, Resilient Batch IPP Printing & Strict Response Validation

- [x] 1.1 Replace ASCII RLE `compressZPLHex` in `EncodeZPL` (`internal/printer/drivers.go`) with standard ZPL II `:Z64:` encoding (`^GFA,<total>,<total>,<rowBytes>,:Z64:<base64(zlib(raw))>:<crc16-xmodem>^FS`, keeping `^PW`/`^LL` omitted) using Go stdlib `compress/zlib` and `encoding/base64` with CRC-16/XMODEM (`poly=0x1021`, `init=0x0000`) over the Base64 string; verify with round-trip decompression and CRC-16/XMODEM unit tests in `internal/printer/printer_test.go`.
- [x] 1.2 Add `PrintJob` and `Service.PrintBatch(ctx, cfg, jobs)` in `internal/printer/printer.go` so `MediaReady` is queried at most once per printer per batch when `auto_detect_media` is enabled, keeping `Service.Print` as a single-job wrapper, and add inter-job pacing (`InterJobDelay`, defaulting to `250ms` for IPP drivers) between consecutive batch jobs; verify with unit tests in `internal/printer/printer_test.go` asserting a 5-label `ipp_zpl` batch with `auto_detect_media=true` issues exactly 1 `Get-Printer-Attributes` request and 5 `Print-Job` requests.
- [x] 1.3 Add bounded transient retry with backoff (`RetryDelays`) to `IPPDriver.Print` in `internal/printer/drivers.go` for HTTP 503/429, IPP `server-error-busy`/`server-error-service-unavailable`/`server-error-temporary-error`, and transport EOF/reset errors, and return an error when a non-empty IPP response body fails `DecodeBytes`; verify with `httptest` unit tests in `internal/printer/printer_test.go` covering transient retry recovery, exhausted-retry failure, non-retryable 4xx fast-fail, and malformed IPP response body rejection.

## 2. Backend Batch Printing, Detached Commit Context & Server Logging

- [x] 2.1 Add `printBatchToActivePrinters` in `internal/api/workflows.go` (loading active printers once, caching template overrides per entity type, calling `s.Printer.PrintBatch` per network printer, and logging printer lookup errors, per-printer failures, and batch failure summaries with `log.Printf`), and add server-side error logging to `printToActivePrinters`; verify with API tests in `internal/api/label_printing_test.go` confirming errors are logged and remaining labels still print after a single-label failure.
- [x] 2.2 Update `handleCommitShoppingSession` (`internal/api/shopping.go`), `printBatchForPurchase` (`internal/api/workflows.go`), and `handleBulkItems` `print_label` (`internal/api/items.go`) to use `printBatchToActivePrinters`, and detach post-commit printing in `handleCommitShoppingSession` from client HTTP cancellation using `context.WithoutCancel(r.Context())` with a bounded server-side timeout; verify with tests in `internal/api/shopping_test.go` covering multi-item batch commits (single `MediaReady` probe) and continuing post-commit printing when the request context is canceled after DB commit.

## 3. Frontend Transfer Mode Reprint Recovery & Warning Visibility

- [x] 3.1 Add a **Reprint Labels** button in `web/src/pages/ShoppingPage.tsx` during `transferring` phase (visible only when `printersEnabled` is `true` and untransferred items exist) that calls `POST /api/items/bulk` with `action: "print_label"` for `selectedTransferIds` (or all untransferred item IDs when none are selected), surfaces `print_warnings`, and opens `pdf_urls`; verify with unit tests in `web/src/pages/ShoppingPage.test.tsx` covering selected items, all-items fallback, warning display, and hidden state when printers are disabled.
- [x] 3.2 Update item `Print` buttons (mobile and desktop), `runBulk`, and `quickAddOne` in `web/src/pages/ProductDetailPage.tsx` to display `res.print_warnings` when non-empty instead of an unconditional success notice; verify with unit tests in `web/src/pages/ProductDetailPage.test.tsx`.

## 4. Verification

- [x] 4.1 Run full backend verification (`go test ./...`, `go vet ./...`, and `gopls check` on all modified/all Go files) and frontend test suite (`npm --prefix web test`) and confirm all checks pass with zero diagnostics.
