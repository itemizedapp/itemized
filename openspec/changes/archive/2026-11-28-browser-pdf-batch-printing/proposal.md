# Proposal

## Why

When using a `browser_pdf` printer, bulk label reprints (`Reprint Labels` on selected items), Purchase / Quick Add workflows, and due-date-change reprints on Open or freeze/thaw Transfer currently report success without opening any PDF in the browser—leaving users with no printed labels. Supporting multi-page single-label-per-page PDFs for batch reprints and triggering browser PDF printing across purchases, opens, and freeze/thaw transfers makes `browser_pdf` a first-class experience across all inventory workflows.

## What Changes

- **Multi-page PDF encoding (one label per page)**: Extend the pure-Go PDF encoder in `internal/printer/pdf.go` to bundle multiple rendered labels into a single exact-size multi-page PDF document (one label per page).
- **Batch PDF endpoint**: Add `GET /api/labels/batch/pdf` (accepting `entity_type`, comma-separated `ids`, and optional `printer_id`) so any multi-item print workflow returns a single consolidated multi-page PDF URL per enabled `browser_pdf` printer.
- **Bulk actions (`POST /api/items/bulk`)**: Return `pdf_urls` for `print_label` (and for `open`/`transfer` when `per_item` due-date reprints are triggered) when a `browser_pdf` printer is enabled, and open the multi-page PDF in the browser from `ProductDetailPage` and `ScannerDrawer`.
- **Single-item Open & Transfer (`POST /api/items/{id}/open`, `POST /api/items/{id}/transfer`)**: Return `pdf_urls` when opening an item or transferring it into/out of a freezer (freeze/thaw) changes `due_on_date` on a `per_item` product, and open the updated label PDF in the browser from `ProductDetailPage`, `ScannerDrawer`, and `QrActionPage`.
- **Purchase & Quick Add flows (`POST /api/workflows/purchase`, `POST /api/items`)**: Return `pdf_urls` respecting the product's `label_print_mode` (`per_item` → multi-page item PDF for all created items; `single` → product label PDF; `none` → no PDF) when a `browser_pdf` printer is enabled, and automatically open the print PDF in the browser after purchase/quick-add succeeds.

## Capabilities

### New Capabilities

_(None — extends existing `label-printing` requirements.)_

### Modified Capabilities

- `label-printing`: Extend `Client-side single-label PDF printing` and `Label print mode enforcement` to support multi-page (one label per page) batch PDF rendering and automatic browser PDF printing on bulk `print_label`, Purchase, Quick Add, and due-date-change reprint workflows.

## Impact

- **Backend (`internal/printer/pdf.go`, `internal/api/server.go`, `internal/api/items.go`, `internal/api/workflows.go`)**: Multi-page PDF encoder, `GET /api/labels/batch/pdf` route, and `pdf_urls` returned from `POST /api/items/bulk`, `POST /api/workflows/purchase`, `POST /api/items`, and single-item open/transfer endpoints when reprints occur.
- **Frontend (`web/src/pages/ProductDetailPage.tsx`, `web/src/components/ScannerDrawer.tsx`, `web/src/pages/QrActionPage.tsx`)**: Handle returned `pdf_urls` via `openPDFForPrint` after bulk actions, Quick Add Item, Purchase submissions, and single-item Open / freeze-thaw Transfer actions.
- **Tests & Docs**: Unit tests for multi-page PDF encoding, batch PDF API endpoint, purchase/bulk/open/transfer `pdf_urls`, Vitest tests for `ProductDetailPage`, `ScannerDrawer`, and `QrActionPage`, and updated `docs/configure/label-printing.md`.
