# Design

## Context

See `proposal.md` for motivation. Currently, `internal/printer/pdf.go` encodes only a single `RenderedLabel` into a 1-page PDF, and only single-entity manual print endpoints (`POST /api/{items,products,locations}/{id}/print-label`) return `pdf_urls`. Multi-item bulk reprints (`POST /api/items/bulk`) and Purchase / Quick Add workflows (`POST /api/workflows/purchase`, `POST /api/items`) dispatch only to server-side LAN printers and return no `pdf_urls`, so users with a `browser_pdf` printer see a success banner without any print dialog.

## Goals / Non-Goals

**Goals:**
- Encode multiple rendered labels into a single valid multi-page PDF 1.4 document (one exact-size label per page) in pure Go with zero new dependencies.
- Expose a batch PDF endpoint (`GET /api/labels/batch/pdf`) and return consolidated `pdf_urls` from `POST /api/items/bulk`, `POST /api/workflows/purchase`, `POST /api/items`, `POST /api/items/{id}/open`, and `POST /api/items/{id}/transfer` whenever a `browser_pdf` printer is enabled and labels should print.
- Trigger `openPDFForPrint` automatically in the frontend for returned `pdf_urls` after bulk actions, Quick Add Item, Purchase workflows, and single-item Open / freeze-thaw Transfer actions (`ProductDetailPage`, `ScannerDrawer`, and `QrActionPage`).

**Non-Goals:**
- Multi-label grid sheets (e.g., Avery 5160 letter/A4 sheets) — each page remains one exact-size label matching the printer's configured `label_width_mm × label_height_mm`.
- Changing LAN printer behavior (`ipp_zpl`, `raw_tcp_zpl`, `ipp_pdf`, `brother_ql_tcp`, `tspl_tcp`).

## Decisions

### 1. Pure-Go Multi-Page PDF Encoder (`EncodeMultiPagePDF`)
- **Decision**: Refactor `internal/printer/pdf.go` so `EncodeMultiPagePDF(labels []*RenderedLabel) ([]byte, error)` writes a PDF 1.4 document with:
  - Object 1: `/Catalog` pointing to `/Pages 2 0 R`
  - Object 2: `/Pages` with `/Kids [3 0 R 6 0 R ...]` and `/Count N`
  - For each label `i` (`0..N-1`), 3 objects: Page (`3+3i`), Content stream (`4+3i`), and 1-bit `/FlateDecode` Image XObject (`5+3i`), each with its exact `MediaBox [0 0 W_pt H_pt]`.
  - `(r *RenderedLabel) PDF()` delegates directly to `EncodeMultiPagePDF([]*RenderedLabel{r})`.
- **Rationale**: Reuses the exact same minimal stdlib `compress/zlib` PDF writer with zero new dependencies and guarantees identical single-page and multi-page rendering.

### 2. Batch PDF Endpoint (`GET /api/labels/batch/pdf`)
- **Decision**: Add `GET /api/labels/batch/pdf?entity_type=item&ids=1,2,3&printer_id=4` (authenticated for both `admin` and `member`, capped at e.g. 200 IDs per request to prevent abuse).
  - Resolves the target `MediaSpec` from `printer_id` (or first enabled `browser_pdf` printer).
  - Loads each requested entity in order (skipping missing IDs, returning 404 if none found), renders each `RenderedLabel`, encodes via `printer.EncodeMultiPagePDF`, and returns `Content-Type: application/pdf`.
  - Add a server helper `browserBatchPDFURLs(ctx, entityType, ids []int64) []string`: returns `nil` in `DemoMode` or when `len(ids) == 0`; for a single ID returns `/api/labels/{entityType}/{id}/pdf?printer_id={p.ID}`, and for multiple IDs returns `/api/labels/batch/pdf?entity_type={entityType}&ids={csv}&printer_id={p.ID}` for each enabled `browser_pdf` printer.
- **Rationale**: Consolidates any multi-item print into a single HTTP request and a single browser print dialog (one label per page) instead of spawning N separate print iframes/popups.

### 3. Workflow Integration (`bulk`, `purchase`, `quick add`, `open`, `transfer`)
- **Decision**:
  - `POST /api/items/bulk`: Collect item IDs printed (all processed IDs for `action: "print_label"`, or items whose `due_on_date` changed on `open`/`transfer` for `per_item` products) and include `"pdf_urls": s.browserBatchPDFURLs(r.Context(), printer.EntityItem, printedIDs)` in the JSON response.
  - `POST /api/items/{id}/open` and `POST /api/items/{id}/transfer`: Add a helper `reprintPDFURLsIfDueDateChanged(ctx, p, prevDue, updated)` in `internal/api/items.go` that returns `s.browserPDFURLs(ctx, printer.EntityItem, updated.ID)` when `p.LabelPrintMode == "per_item"` and `dueDateChanged(prevDue, updated.DueOnDate)` (including freeze/thaw due-date changes on transfer), and `nil` otherwise; include `"pdf_urls"` in both JSON responses.
  - `POST /api/workflows/purchase` and `POST /api/items`: Based on resolved `label_print_mode`:
    - `"per_item"` → `browserBatchPDFURLs(ctx, EntityItem, createdItemIDs)`
    - `"single"` → `browserPDFURLs(ctx, EntityProduct, p.ID)`
    - `"none"` → `nil`
    Include `"pdf_urls"` in both responses.
  - Frontend:
    - `ProductDetailPage.tsx`: `runBulk`, `quickAddOne`, and both mobile and desktop per-item `Open` buttons inspect `res.pdf_urls` and call `openPDFForPrint(url)` for each URL.
    - `ScannerDrawer.tsx`: `submitPurchase`, single-item scan `open` (`/api/items/{id}/open`), and bulk `open`/`transfer` handlers inspect `res.pdf_urls` and call `openPDFForPrint(url)` for each URL.
    - `QrActionPage.tsx`: `handleOpen` and `handleConfirmTransfer` inspect `res.pdf_urls` and call `openPDFForPrint(url)` for each URL.

## Risks / Trade-offs

- **Very large purchase quantities (e.g., 50+ items)** → Cap batch PDF rendering at 200 labels per request (returning 422 if exceeded) and keep rendering fast (~5 ms/label in pure Go).
- **Multiple `browser_pdf` printers configured** → Returning one URL per enabled `browser_pdf` printer is consistent with existing single-label print behavior; typical households configure at most one `browser_pdf` printer.
