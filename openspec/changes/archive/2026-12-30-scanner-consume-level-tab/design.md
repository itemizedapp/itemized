# Design

## Context

See `proposal.md` for motivation and scope.

In `web/src/components/Layout.tsx`, the mobile parent workspace header renders borderless underline tabs (`-mb-px border-b-2 text-base font-semibold`) sitting flush on the header divider (`border-indigo-600` / `border-emerald-600` when active, `border-transparent text-slate-500` when inactive). Adopting that same underline tab style for the `Scan` modal's 4 top-level tabs and placing the segmented control below the divider inside the modal body clearly separates primary modes from mode-specific sub-controls.

On the backend (already implemented in Tasks 1.1 and 1.2):
- `Item` carries `TrackPartialStock bool` (`json:"track_partial_stock"`) hydrated from `p.track_partial_stock`.
- `POST /api/scan/resolve` calls `hydrateScanItemForecasts(ctx, items)` using `db.LoadPartialStockForecasts(ctx, s.DB, productIDs, todayUTC())` across `item`, `product`, `barcode`, and `location` responses (plus bare UUID fallbacks).

For partial stock UI:
- `web/src/components/products/PartialStockControl.tsx` provides the shared 1–100% slider + `75% / 50% / 25%` preset buttons and handles both opened items (showing live `depletion_forecast.estimated_remaining_percent`) and unopened items (`Unopened` / `Setting % opens today`).
- `PATCH /api/items/:id` already validates `remaining_percent` (1–100), auto-opens unopened items today with due-date calculation, returns `pdf_urls` / `print_warnings`, and accepts full Undo patches (`{ opened_on_date, due_on_date, remaining_percent, remaining_updated_at }`).

## Goals / Non-Goals

**Goals:**
- Visually separate primary `Scan` modes from sub-controls using Style B underline tabs (matching `Layout.tsx`'s mobile parent nav) flush on the header divider, with the segmented control below the divider inside the modal body.
- Simplify `Consume` back to 3 sub-actions (`[ Used | Open | Spoiled ]`) by merging partial-stock `Level` updates directly into `Open`.
- Keep zero-tap continuous scanning for `Used`, `Spoiled`, and unopened Item QR `Open` scans with a clean `"Opened <item>"` + `Undo` toast (no `%` pills on the toast).
- Allow immediate level updates for already-opened tracked items (and tracked product/location lists with opened items first and 1-tap `Open` on unopened items), reusing `Purchase`'s camera auto-pause / auto-resume pattern.
- Support inline one-tap enablement of partial stock tracking when a user scans already-opened non-tracked item(s) in `Consume -> Open`.

**Non-Goals:**
- Changing partial stock forecasting math or database schema (no migrations).
- Adding `%` quick-preset pills to the `"Opened"` confirmation toast.
- Keeping a separate `Level` sub-action tab under `Consume`.
- Changing `Transfer`, `Audit`, or `Purchase` workflows (aside from moving `Purchase`'s destination segmented control below the header divider into the body).

## Decisions

### 1. Style B Header & Body Layout
- **Modal header (`px-4 pt-3` with `border-b border-slate-200 dark:border-slate-800`):**
  - Top row: `Scan` title, `Help` button, and `X` close button.
  - Bottom row: 4 borderless underline tabs (`grid grid-cols-4` or `flex justify-between gap-2`) using `-mb-px border-b-2 pb-2.5 text-sm font-semibold transition`:
    - `purchase`: active `border-emerald-600 text-slate-900 dark:border-emerald-400 dark:text-white`
    - `consume`: active `border-amber-600 text-slate-900 dark:border-amber-400 dark:text-white`
    - `transfer`: active `border-indigo-600 text-slate-900 dark:border-indigo-400 dark:text-white`
    - `inventory` (`Audit`): active `border-indigo-600 text-slate-900 dark:border-indigo-400 dark:text-white`
    - Inactive: `border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white`
- **Modal body (`data-testid="scanner-body"`):**
  - When `mode === "purchase"`: renders the 2-way `[ Put Away Immediately | Add to Cart ]` segmented control at the top of the body above `BarcodeScanner`.
  - When `mode === "consume"`: renders the 3-way `[ Used | Open | Spoiled ]` segmented control (`grid-cols-3`) at the top of the body above `BarcodeScanner`. Active styling: `Used` and `Open` in `amber`, `Spoiled` in `rose`.
  - Update idle compact-height test expectations accordingly (idle `Purchase` and `Consume` render segmented control + `BarcodeScanner`, with no empty workflow wrapper below).

_Alternative considered:_ Keeping stacked pill bars with smaller rounded chips (Style A). Rejected in favor of Style B because underline tabs directly match the mobile parent nav (`Inventory` / `Shopping`) and create the clearest hierarchy between primary modes and sub-controls.

### 2. State Model and Legacy `"open"` Migration
- `ScanMode = "purchase" | "consume" | "transfer" | "inventory"`.
- `ConsumeAction = "used" | "spoiled" | "open"` (reset to `"used"` whenever `open` becomes `true`).
- `normalizeScanMode` maps legacy `"open"` in `localStorage` (`itemized.scanMode`) or `requestedMode` to `"consume"`.
- Switching top tabs or `Consume` sub-actions clears transient state (`resetSubState()`), restores any auto-paused camera, and returns focus to the scanner input when the camera is off.

### 3. Merged `Consume -> Open` Dispatch Rules
Because `Open` handles both opening unopened items and adjusting partial-stock levels on opened items:

- **Item QR (`res.kind === "item"`):**
  - Already consumed -> cancel pending camera pause, show `alreadyConsumed` error.
  - Unopened (`!res.item.opened_on_date`) -> cancel pending camera pause, immediately `POST /api/items/${id}/open` (zero-tap, camera stays on, clean `"Opened <item>"` + `Undo` toast, open any `pdf_urls`). If concurrent race returns `already_opened: true`, re-route into the already-opened branch below using `resp.item` (inheriting `track_partial_stock` from `res.product ?? res.item`).
  - Already opened & tracked -> show single-item open/level card with `PartialStockControl` (`variant="card"`), pause live camera (~220ms hold).
  - Already opened & non-tracked -> cancel pending camera pause, show `"<item> was already opened (<date>)."` error notice with inline **`Enable partial stock tracking`** button (`POST /api/products/bulk` (`action: "update"`, `fields: { track_partial_stock: true }`) -> transitions immediately to `PartialStockControl` for that opened item and pauses live camera if active).

- **Product QR, retail barcode, or product search (`res.kind === "product" | "barcode"` or `loadProductCandidates`):**
  - Zero items -> cancel pending camera pause, show `noUnconsumedItems` / `noInStockItems`.
  - Non-tracked product:
    - Unopened items exist -> cancel pending camera pause, use existing unopened candidate checklist (`candidateItems` ordered soonest due, soonest pre-selected) + sticky footer `Apply open (N)`.
    - All in-stock items already opened -> cancel pending camera pause, show existing already-opened error (`alreadyOpened` / `allOpenedProduct`) with inline **`Enable partial stock tracking`** button (`POST /api/products/bulk` (`action: "update"`, `fields: { track_partial_stock: true }`) -> reveals `PartialStockControl` list for those opened items and pauses live camera if active).
  - Tracked product:
    - Render all unconsumed items in `openLevelItems` ordered **opened first**, then unopened (soonest `due_on_date` within each group), with no checkboxes and no sticky footer.
    - Opened items render inline `PartialStockControl`.
    - Unopened items render a 1-tap **`Open`** button (`POST /api/items/:id/open` -> clears list, clean `"Opened <item>"` + `Undo` toast, resumes camera / focuses input) alongside inline `PartialStockControl` (setting `%` auto-opens today with `Undo`).
    - Auto-pause live camera when `openLevelItems` is shown and auto-resume after opening or updating a level.

- **Location QR (`res.kind === "location"`):**
  - Compute eligible items: items with `(it.opened_on_date && it.track_partial_stock) || !it.opened_on_date`, ordered tracked-opened first, then unopened (soonest `due_on_date` within each group).
  - If zero eligible items -> cancel pending camera pause, show `allOpenedLocation` error (or `noUnconsumedItems` if location is completely empty).
  - If any eligible item has `track_partial_stock === true` -> render `openLevelItems` (opened tracked items with `PartialStockControl`, unopened tracked items with 1-tap **`Open`** + `PartialStockControl`, unopened non-tracked items with 1-tap **`Open`**), no checkboxes/footer, pausing/resuming camera.
  - Otherwise (all eligible items are unopened non-tracked items) -> cancel pending camera pause, render classic unopened `candidateItems` checklist + sticky footer `Apply open (N)`.

- **Unknown numeric retail barcode (`6–14` digits):**
  - Cancel pending camera pause, reuse `unknownBarcodeForAssoc`, and after linking route into the merged `Open` product handler using the fetched `{ product, items }` from `GET /api/products/:id`.

### 4. Camera Auto-Pause / Auto-Resume Rules
- `onScanCapture` locks frame decoding and records `lastCameraScanAtRef` when `(mode === "purchase" || (mode === "consume" && consumeAction === "open")) && source === "camera" && cameraEnabledRef.current`.
- Any `Open` outcome that does NOT display `openLevelItems` (unopened Item QR zero-tap open, already-consumed error, non-tracked checklist, non-tracked already-opened prompt before clicking enable, empty location/product, unknown barcode association, multi-hit search list, zero search hits, or API error) immediately cancels the pending pause (`clearPendingPurchasePause(true); lastCameraScanAtRef.current = null;`) so the camera stays active without stalling.
- Showing `openLevelItems` (directly or after clicking **`Enable partial stock tracking`**) pauses the camera (~220ms hold if triggered by a live camera scan).
- Completing an inline **`Open`** click or **`PartialStockControl`** save clears `openLevelItems`, shows the `Undo` toast, invalidates inventory queries, restores the camera if it was auto-paused, and returns focus to the scanner input if the camera is off.

## Risks / Trade-offs

- [Camera lock-on hold during unopened Item QR open] → Cancel the pending pause immediately when `res.kind === "item" && !res.item.opened_on_date` so continuous zero-tap opening feels instantaneous without stopping the stream.
- [Wait for `onScanCapture` lock before `/api/scan/resolve` completes] → While `/api/scan/resolve` is in flight, duplicate decodes are locked briefly; as soon as the response resolves to a continuous-scan outcome (unopened item, error, or checklist), decoding unlocks immediately.
- [Non-tracked already-opened error + enablement button layout] → Keep the error banner visually consistent (`rose` or `amber` with clear contrast) and place the `Enable partial stock tracking` button cleanly inside the same container so it works cleanly on narrow mobile viewports.
- [Unused `level` / `levelHeading` i18n keys] → Clean up obsolete keys or replace them with the merged `Open` keys across `en.json` and all 17 sibling locale files so `npm run i18n:check` stays green and tidy.
