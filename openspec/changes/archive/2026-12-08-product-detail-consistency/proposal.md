# Proposal

## Why

The `/products/:id` product detail page relies on older, one-off UI patterns—such as an unconfigured `Quick Add Item` button, an inline bulk bar with scattered field controls, separate inline micro-editors for notes and store/price, and custom inline variant forms—that diverge from the rest of the application. Aligning `/products/:id` with the existing `PurchaseItemForm`, `ProductsBulkBar`/`useMobileDock`, `ModalBackdrop`, `MeasurementFields`, and floating toast patterns makes item and variant management consistent, faster, and complete across all item fields.

## What Changes

- Replace `Quick Add Item` in `Items in Stock` with `+ Add Item`, opening a product-scoped modal built around `PurchaseItemForm` (without a top barcode scanner strip, with variant selection readily accessible) that submits via `POST /api/workflows/purchase` and closes immediately on save.
- Replace the inline top bulk-action bar (and mobile header `Select all` checkbox) with a dedicated `ItemsBulkBar` matching `ProductsBulkBar`: a sticky floating bottom bar on desktop (`>= lg`) and a bottom navigation dock takeover (`useMobileDock`) with an upward `More` sheet on mobile/tablet (`< lg`), exposing `Consume` and `Edit` as primary actions and `Open` (when unopened items are selected) and `Reprint Labels` (when printers are configured) under `More`.
- Replace per-item inline `Store / Price` and `Notes` micro-editors with a unified `ItemEditModal` (accessible via a per-item `Edit` button for 1 item or bulk `Edit` for N items) supporting all item fields (`Variant`, `Location`, `Purchased Date`, `Opened Date`, `Due Date`, `Store`, `Price` with math expressions and `Each | Total` mode for 2+ items, and `Notes`), preserving untouched fields when editing multiple items.
- Extend `POST /api/items/bulk` with `action: "update"` and a partial `fields` payload to apply multi-field edits transactionally, including freezer freeze/thaw due-date recalculation and label reprint handling when `location_id` changes without an explicit `due_on_date`.
- Replace the hand-rolled inline Add/Edit Variant forms with a `VariantModal` using `ModalBackdrop` and the shared `MeasurementFields` component. In Add Variant mode, mirror the Purchase workflow by embedding the 1D-only `BarcodeScanner` (camera enabled by default on mobile via `isMobileDevice()` and auto-paused after capture), running duplicate-barcode resolution and UPC lookup + AI classification to pre-fill variant name and `MeasurementFields`, supporting dynamic paired barcode + pack quantity rows with per-row scan-to-fill and `+ Add another barcode`, and saving the variant and its barcodes atomically via `POST /api/products/{id}/variants`, while keeping inline barcode pills and the paired `Add barcode...` / `Scan` / `Qty` / `Add` row on variant cards.
- Align selection, feedback, and contrast polish on `/products/:id`: active-item selection pruning, indigo selected row/card highlights, `indeterminate` desktop select-all state, padded `h-5 w-5` mobile checkboxes, floating bottom status/error/8-second Consume Undo toasts, `Escape` key handling inside modals, light-mode mobile note box contrast, and light-mode variant barcode `Add` button hover text contrast.

## Capabilities

### New Capabilities
<!-- None — all changes refine existing capabilities. -->

### Modified Capabilities
- `product-detail-responsive-ui`: Replace per-item inline store/price and note micro-editors with a single per-item `Edit` button opening the unified edit modal, move bulk actions to the floating bar / mobile dock takeover, adopt floating status/Consume Undo toasts, and apply consistent selection highlights and mobile contrast fixes.
- `web-ui`: Replace `Quick Add Item` with the product-scoped `+ Add Item` modal (`PurchaseItemForm`, closes on submit), align bulk item controls to the floating bar / mobile dock pattern with `Consume`, `Edit`, and `More` (`Open`, `Reprint Labels`), add unified single/multi-item editing, and standardize modal `Escape` handling and Consume Undo toasts.
- `variant-and-barcode-management`: Move Add Variant and Edit Variant into a modal dialog using `MeasurementFields`, add Purchase-style 1D barcode scanning (mobile camera default + auto-pause), UPC lookup + classification auto-fill for variant name and measurement, and multi-barcode + pack quantity rows on Add Variant, while preserving inline barcode badge and `Add barcode` management on variant cards.
- `inventory-catalog`: Extend `POST /api/items/bulk` to support `action: "update"` with partial `fields`, input validation, transactional updates, and freeze/thaw due-date recalculation when `location_id` changes without an explicit `due_on_date`; extend `POST /api/products/{id}/variants` to accept an optional `barcodes` array persisted atomically in one transaction.

## Impact

- **Backend (`internal/api/`)**: `internal/api/items.go` (`handleBulkItems` `update` action and validation helpers), `internal/api/catalog.go` (`handleCreateVariant` optional atomic `barcodes` array), and `internal/api/api_test.go` / `internal/api/label_printing_test.go`.
- **Frontend (`web/src/`)**: `web/src/pages/ProductDetailPage.tsx`, new components (`ItemsBulkBar`, `AddItemModal`, `ItemEditModal`, `VariantModal`), `web/src/components/shopping/PurchaseItemForm.tsx` (ergonomic variant visibility for pre-selected products), and `web/src/pages/ProductDetailPage.test.tsx`.
- **Specs & Docs**: Delta specs across 4 existing capabilities; no database schema migrations.
