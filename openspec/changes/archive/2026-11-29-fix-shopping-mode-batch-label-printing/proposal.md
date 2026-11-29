# Proposal

## Why

Label printing to Zebra ZSB (`ipp_zpl`, e.g. ZSB-DP14) printers silently aborts (`Pages: 0 | Aborted` on the printer) on certain labels — both on single-label reprints and during Shopping Mode **Finish & Print** — while returning `{"ok":true,"print_warnings":null}` and logging nothing on the server. Investigation confirmed that identical-product items differ only in their RLE-compressed `^GFA` bitmap stream (`compressZPLHex`), tripping the ZSB-DP14's ZPL parser or field buffer, while Shopping Mode's synchronous per-label IPP loop also fires redundant `media-ready` queries without pacing, retry, client-disconnect protection, server-side logging, or Transfer Mode reprint recovery.

## What Changes

- **Switch ZPL `^GFA` graphics from ASCII RLE to `:Z64:` compression**: Replace custom ASCII RLE (`compressZPLHex`) in `EncodeZPL` with Zebra's standard `:Z64:` format (`^GFA,<total>,<total>,<rowBytes>,:Z64:<zlib-base64>:<crc16-xmodem>^FS`, keeping `^PW`/`^LL` omitted), producing 3–5× smaller payloads (~1–2 KB) with zero RLE token edge cases.
- **Batch-aware IPP / network label printing**: Resolve `media-ready` dimensions once per printer per batch (instead of re-querying `Get-Printer-Attributes` before every individual label), add transient retry with backoff and gentle inter-job pacing for IPP `Print-Job` requests so constrained printers like Zebra ZSB are not overwhelmed by multi-label bursts, and surface malformed IPP responses rather than silently ignoring decode failures.
- **Resilient post-commit batch printing in Shopping Mode**: Detach post-commit network printing in `POST /api/shopping/sessions/{id}/commit` from client HTTP cancellation (using a bounded server-side timeout) so a mobile disconnect, screen lock, or proxy timeout cannot abort remaining labels mid-batch after items have already been committed.
- **Structured server-side print logging**: Log printer lookup errors, per-printer print failures (printer ID, name, driver, entity type, and underlying error), and batch print summaries in `printToActivePrinters` / batch print helpers to match `handleTestPrinter` observability.
- **Transfer Mode label reprint recovery**: Add a **Reprint Labels** action in Shopping Mode's `transferring` phase (reprinting selected items, or all untransferred committed items when none are selected) when `printers_enabled` is `true`, surfacing `print_warnings` and opening `pdf_urls` for `browser_pdf` printers.
- **Consistent `print_warnings` display on Product Detail**: Surface `res.print_warnings` on item-level **Print**, bulk **Reprint Labels**, and **Quick Add** actions in `ProductDetailPage.tsx` instead of discarding them.

## Capabilities

### New Capabilities
<!-- None — this change refines existing label printing and Shopping Mode capabilities. -->

### Modified Capabilities
- `label-printing`: Switch ZPL `^GFA` encoding to standard `:Z64:` (zlib + Base64 + CRC-16/XMODEM), require batch-level IPP media-ready caching (once per batch per printer), transient retry and pacing for multi-label IPP batches, surfacing malformed IPP responses, server-side error logging on normal/batch print failures, and displaying `print_warnings` across product/item print actions.
- `shopping-mode`: Require post-commit batch printing to survive client request cancellation with a bounded server-side timeout and provide a Transfer Mode **Reprint Labels** recovery action when printers are enabled.

## Impact

- **Backend printer package**: `internal/printer/printer.go`, `internal/printer/drivers.go`, `internal/printer/printer_test.go`
- **Backend API handlers**: `internal/api/workflows.go`, `internal/api/shopping.go`, `internal/api/items.go`, `internal/api/shopping_test.go`, `internal/api/label_printing_test.go`
- **Frontend UI**: `web/src/pages/ShoppingPage.tsx`, `web/src/pages/ShoppingPage.test.tsx`, `web/src/pages/ProductDetailPage.tsx`, `web/src/pages/ProductDetailPage.test.tsx`
- **No database schema changes or breaking API changes.**
