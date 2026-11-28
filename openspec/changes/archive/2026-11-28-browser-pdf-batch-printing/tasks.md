# Tasks

## 1. Multi-Page PDF Encoder

- [x] 1.1 Refactor `internal/printer/pdf.go` to add `EncodeMultiPagePDF(labels []*RenderedLabel) ([]byte, error)` (one exact-size label per page, `/Count N`, individual page `/MediaBox` and `/FlateDecode` image XObjects) and delegate `(r *RenderedLabel) PDF()` to it; verify with unit tests in `internal/printer/printer_test.go` checking single-page and multi-page `/Count`, `/Kids`, `/MediaBox`, and `xref` structure.

## 2. Batch PDF Endpoint & Workflow Responses

- [x] 2.1 Add `GET /api/labels/batch/pdf` in `internal/api/server.go` and `internal/api/workflows.go` (accepting `entity_type`, comma-separated `ids` up to 200, and optional `printer_id`) and helper `browserBatchPDFURLs(ctx, entityType, ids)` returning consolidated PDF URLs for enabled `browser_pdf` printers; verify with API tests in `internal/api/label_printing_test.go` covering multi-page PDF output, invalid params (400/422), and member access.
- [x] 2.2 Update `POST /api/items/bulk` (`internal/api/items.go`), `POST /api/workflows/purchase` (`internal/api/workflows.go`), and `POST /api/items` (`internal/api/items.go`) to return `pdf_urls` for enabled `browser_pdf` printers (respecting `label_print_mode` `per_item`, `single`, and `none`, as well as `print_label` and due-date-change reprints on `open`/`transfer`); verify with API tests in `internal/api/label_printing_test.go`.
- [x] 2.3 Update single-item `POST /api/items/{id}/open` and `POST /api/items/{id}/transfer` in `internal/api/items.go` to return `pdf_urls` when a `per_item` product's `due_on_date` changes (on Open or freeze/thaw Transfer), and add API tests in `internal/api/label_printing_test.go` covering single-item open, single-item freeze/thaw transfer, bulk open, and bulk freeze/thaw transfer (including no-reprint when due date is unchanged or mode is not `per_item`).

## 3. Frontend Browser PDF Triggering & Docs

- [x] 3.1 Update `runBulk` and `quickAddOne` in `web/src/pages/ProductDetailPage.tsx` and `submitPurchase` / bulk actions in `web/src/components/ScannerDrawer.tsx` to call `openPDFForPrint(url)` for every URL in `res.pdf_urls`, and update `docs/configure/label-printing.md`; verify with Vitest tests in `ProductDetailPage.test.tsx` and `Scanner.test.tsx` plus `cd web && npm run docs:build && npm run docs:check`.
- [x] 3.2 Trigger `openPDFForPrint(url)` for returned `pdf_urls` in `web/src/pages/ProductDetailPage.tsx` (mobile and desktop per-item Open buttons), `web/src/components/ScannerDrawer.tsx` (single-item Open scan), and `web/src/pages/QrActionPage.tsx` (`handleOpen` and `handleConfirmTransfer`), update `docs/configure/label-printing.md`, and add Vitest tests in `ProductDetailPage.test.tsx`, `Scanner.test.tsx`, and `QrActionPage.test.tsx`.

## 4. Full Verification

- [x] 4.1 Run full Go verification (`CGO_ENABLED=0 go test ./...`, `go vet ./...`, and `gopls check` on all Go files) and frontend verification (`cd web && npm test && npm run build`) and confirm zero errors or diagnostics.
- [x] 4.2 Re-run full Go verification (`CGO_ENABLED=0 go test ./...`, `go vet ./...`, and `gopls check` on all Go files) and frontend verification (`cd web && npm run docs:build && npm test && npm run docs:check && npm run build`) after implementing tasks 2.3 and 3.2.
