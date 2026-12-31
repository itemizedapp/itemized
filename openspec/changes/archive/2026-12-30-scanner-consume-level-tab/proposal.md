# Proposal

## Why

The `Scan` modal needs a way to update an item's remaining percentage when a product tracks partial stock, without cluttering the interface with stacked 4-over-4 tab bars or forcing users to decide between separate `Open` and `Level` tabs before scanning. Because `Open` acts on unopened items and `Level` acts on opened items, merging them under a single `Open` sub-action inside `Consume`—paired with underline top-level tabs matching the mobile parent navigation—gives a cleaner visual hierarchy and simpler scan flow.

## What Changes

- **Style B top-level tabs and secondary control hierarchy**:
  - Consolidate top-level `Scan` tabs from 5 to 4 (`Purchase`, `Consume`, `Transfer`, `Audit`) rendered as borderless underline tabs (`-mb-px border-b-2`, matching the mobile `Inventory` / `Shopping` header tabs in `web/src/components/Layout.tsx`) flush against the modal header's bottom divider. Active tabs use semantic underlines (`emerald` for `Purchase`, `amber` for `Consume`, `indigo` for `Transfer` and `Audit`) with high-contrast text; inactive tabs stay muted neutral `slate`.
  - Move the secondary segmented control below the header divider into the top of the modal body (above `BarcodeScanner`) so it clearly reads as a control inside the active tab rather than a second tab bar.
  - Legacy `"open"` stored in browser `localStorage` (`itemized.scanMode`) migrates cleanly to `"consume"`.
- **3-way `Consume` segmented sub-action bar**: `[ Used | Open | Spoiled ]` (`amber` for `Used` and `Open`, `rose` for `Spoiled`). Closing and reopening the `Scan` modal resets the sub-action to `Used` so fresh sessions never carry over `Spoiled` or `Open`.
- **Preserve zero-tap continuous scanning for `Used`, `Spoiled`, and unopened `Open`**: Item QRs continue applying immediately with chime, spatial lock-on, clean `Undo` toast (no `%` pills on the `"Opened"` toast), and active live camera.
- **Merge partial-stock `Level` updates into `Consume -> Open`**:
  - **Item QR (unopened)**: Immediately calls `POST /api/items/:id/open` (zero-tap continuous scan, camera stays on, clean `"Opened <item>"` + `Undo` toast).
  - **Item QR (already opened, tracked)**: Displays that item with its live estimated remaining percentage and the existing `PartialStockControl` slider (`1–100%`) + `75% / 50% / 25%` presets, auto-pausing the live camera (~220ms lock-on hold), saving immediately via `PATCH /api/items/:id`, clearing the card, showing an `Undo` toast restoring previous `opened_on_date`, `due_on_date`, `remaining_percent`, and `remaining_updated_at`, and auto-resuming the camera (or returning focus to the scanner input when the camera is off).
  - **Item QR (already opened, non-tracked)**: Keeps the camera running and displays `"<Item> was already opened (<date>)."` with an inline one-tap **`Enable partial stock tracking`** button (`POST /api/products/bulk` (`action: "update"`, `fields: { track_partial_stock: true }`)) that immediately reveals `PartialStockControl` for that opened item and pauses the live camera if active.
  - **Product QR / retail barcode / product search**:
    - Non-tracked products keep the unopened candidate checklist + sticky `Apply open` footer (and when all in-stock items are already opened, show the already-opened error + inline **`Enable partial stock tracking`** button).
    - Tracked products display all unconsumed items ordered **opened first**, then unopened (soonest `due_on_date` within each group), with no checkboxes or sticky footer: opened items render inline `PartialStockControl`, and unopened items render a 1-tap **`Open`** button alongside inline `PartialStockControl` (setting `%` auto-opens today with `Undo`). Auto-pauses/resumes the camera around adjustments.
  - **Location QR**: Combines tracked already-opened items and all unopened items (ordered tracked opened first, then unopened). Renders inline open/level controls when any eligible item is tracked, the classic unopened checklist + `Apply open` footer when all eligible items are unopened and non-tracked, or the already-opened error if no items are eligible.
  - **Unknown numeric retail barcodes**: Retain inline product association and route into the merged `Consume -> Open` flow for that product.
- **Enrich `POST /api/scan/resolve` items with partial-stock metadata**: Return `track_partial_stock` and live `depletion_forecast` on resolved items so `Open` displays the same estimated percentage and depletion label as Product Detail and `Location` QR scans can evaluate per-item tracking.
- **Update translations and user documentation**: Update i18n keys across `web/src/locales/en.json` and sibling locale files, and update `docs/use/barcode-scanning.md` to reflect the four scanning workflows and merged `Consume -> Open` behavior.

## Capabilities

### New Capabilities

_(None — all changes evolve the existing `barcode-scanning` capability.)_

### Modified Capabilities

- `barcode-scanning`:
  - `Unified scan resolution endpoint`: Hydrate `track_partial_stock` and `depletion_forecast` on resolved items returned by `POST /api/scan/resolve`.
  - `Shared live scanner with mode switching`: Consolidate 5 top-level tabs into 4 underline tabs (`Purchase`, `Consume`, `Transfer`, `Audit`) matching mobile parent nav styling, move segmented sub-controls below the header divider into the modal body, migrate legacy saved `"open"` mode to `"consume"`, and reflect footer and idle-height behavior.
  - `Mode-scoped QR code filtering during live camera scanning`: Update QR-enabled mode references to `Consume` (`Used`, `Spoiled`, `Open`), `Transfer`, and `Audit`.
  - `Consume and Open workflows with continuous scan and undo`: Update `Consume` to the 3-way `[ Used | Open | Spoiled ]` bar and merge partial-stock level adjustment into `Open` (zero-tap unopened Item QR open with clean `Undo` toast, already-opened tracked slider with instant save/`Undo`, non-tracked inline `Enable partial stock tracking`, tracked product/barcode opened-first list with 1-tap `Open` + slider, mixed Location QR handling, and unknown barcode association).
  - `Automatic camera pause during Purchase lookup and data entry`: Extend auto-pause/auto-resume behavior to `Consume -> Open` when displaying adjustable open/level controls (while keeping `Used`, `Spoiled`, unopened Item QR opens, and non-tracked checklists continuous).
  - `Optional Item Name prompt in Purchase and display across scan workflows` and `Quick Add shortcut chips in Scanner Purchase mode`: Update mode list wording to remove standalone `Open` top-level tab references (`Consume`, `Transfer`, `Audit`).

## Impact

- **Backend**: `internal/api/items.go` (`Item.TrackPartialStock`), `internal/api/workflows.go` (`hydrateScanItemForecasts` on `POST /api/scan/resolve`), plus Go API tests in `internal/api/partial_stock_test.go`. _(Already implemented and verified.)_
- **Frontend**: `web/src/api.ts`, `web/src/components/ScannerDrawer.tsx`, `web/src/components/Scanner.test.tsx`. Reuses `web/src/components/products/PartialStockControl.tsx` without introducing new dependencies.
- **Localization**: `web/src/locales/en.json` and all 17 sibling locale JSON files under `web/src/locales/`.
- **Documentation**: `docs/use/barcode-scanning.md` (and rebuilt generated docs via `make docs-build`).
- **Backwards compatibility**: Existing `localStorage` value `"open"` migrates silently to `"consume"`. API additions (`track_partial_stock` and `depletion_forecast` on `POST /api/scan/resolve` items) are strictly additive.
