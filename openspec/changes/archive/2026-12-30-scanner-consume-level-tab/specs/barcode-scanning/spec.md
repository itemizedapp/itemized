# Spec Delta

## MODIFIED Requirements

### Requirement: Unified scan resolution endpoint
The system SHALL provide `POST /api/scan/resolve` accepting raw scanned input (QR URL on any hostname containing `/go/{i,l,p}/<id-or-uuid>`, bare UUID, or retail barcode string) and returning the resolved entity kind (`item`, `product`, `location`, `barcode`, or `unknown`) with associated unconsumed items. When a scanned product QR URL (`/go/p/<id-or-uuid>`) or bare legacy UUID refers to a product that was merged into another product, `POST /api/scan/resolve` SHALL follow the merge alias and return `{ "kind": "product", "product": <destination-product>, "items": <destination-unconsumed-items> }` so all scanner workflows act against the destination product. When resolving a retail barcode against `barcodes`, the system SHALL first attempt an exact match on the trimmed input; if no exact match exists and the input is a numeric retail barcode (6–14 digits), the system SHALL fall back to matching equivalent leading-zero UPC/EAN/GTIN forms (such as 12-digit UPC-A ↔ 13-digit EAN-13 with a leading `0` ↔ 14-digit GTIN-14 with leading `0`/`00`, and 11-digit UPC-A without a leading `0` ↔ 12-digit UPC-A) and return `{ "kind": "barcode", ... }` with the matched variant and product. For `kind: "barcode"` responses, the system SHALL include an additive `variant` object containing the matched variant's `id`, `product_id`, `name`, and optional measurement fields (`volume_value`, `volume_unit`, `weight_value`, `weight_unit`, `length_value`, `length_unit`, `count_value`, `count_unit`) alongside the existing top-level `variant_id` and `variant_name` fields. For resolved items returned across `item`, `product`, `barcode`, and `location` responses, the system SHALL include `track_partial_stock` reflecting the item's product setting and SHALL hydrate `depletion_forecast` on unconsumed items whose product has `track_partial_stock = true`.

#### Scenario: Resolving a legacy QR URL from an old hostname
- **WHEN** a client sends `{ "input": "https://my.itemizedapp.com/go/i/<legacy-uuid>" }` to `POST /api/scan/resolve`
- **THEN** the system extracts `<legacy-uuid>` regardless of hostname, looks up the item by `legacy_uuid`, and returns `{ "kind": "item", ... }` with the item and product metadata

#### Scenario: Resolving a newly printed integer QR URL
- **WHEN** a client sends `{ "input": "https://itemized.local/go/i/42" }` to `POST /api/scan/resolve`
- **THEN** the system extracts `42`, looks up the item by integer `id`, and returns `{ "kind": "item", ... }` with the item and product metadata

#### Scenario: Resolving an unrecognized retail barcode
- **WHEN** a client sends a retail UPC not present in `barcodes` (under either exact or equivalent leading-zero retail barcode forms)
- **THEN** the system returns `{ "kind": "unknown", "barcode": "<upc>" }`

#### Scenario: Resolving a merged product QR URL by integer ID
- **WHEN** Product A (ID `12`) was merged into Product B (ID `4`) and a client sends `{ "input": "https://itemized.local/go/p/12" }` to `POST /api/scan/resolve`
- **THEN** the system resolves the merge alias and returns `{ "kind": "product", "product": <Product B>, "items": <Product B unconsumed items> }`

#### Scenario: Resolving a merged product legacy UUID via QR URL or bare UUID
- **WHEN** Product A (with `legacy_uuid`) was merged into Product B (ID `4`) and a client sends `{ "input": "https://my.itemizedapp.com/go/p/<product-a-legacy-uuid>" }` or `{ "input": "<product-a-legacy-uuid>" }` to `POST /api/scan/resolve`
- **THEN** the system resolves the merge alias and returns `{ "kind": "product", "product": <Product B>, "items": <Product B unconsumed items> }`

#### Scenario: Resolving a 13-digit EAN-13 scan against a stored 12-digit UPC-A barcode
- **WHEN** a variant has stored barcode `"048121277079"` and a client sends `{ "input": "0048121277079" }` to `POST /api/scan/resolve`
- **THEN** the system matches the existing variant barcode and returns `{ "kind": "barcode", ... }` with that variant and its mapped product

#### Scenario: Resolving a 12-digit UPC-A scan against a stored 13-digit leading-zero EAN-13 barcode
- **WHEN** a variant has stored barcode `"0810732022887"` and a client sends `{ "input": "810732022887" }` to `POST /api/scan/resolve`
- **THEN** the system matches the existing variant barcode and returns `{ "kind": "barcode", ... }` with that variant and its mapped product

#### Scenario: Exact barcode match takes precedence over leading-zero equivalents
- **WHEN** `barcodes` contains an exact match for the scanned input alongside another leading-zero-equivalent barcode
- **THEN** `POST /api/scan/resolve` returns the exact-matching barcode record

#### Scenario: Barcode scan resolution returns variant measurement fields
- **WHEN** a variant has `volume_value = 750` and `volume_unit = "ml"` and a client sends its barcode to `POST /api/scan/resolve`
- **THEN** the response returns `kind: "barcode"`, top-level `variant_id` and `variant_name`, and a `variant` object including `id`, `product_id`, `name`, `volume_value: 750`, `volume_unit: "ml"`, and the remaining measurement fields as `null`

#### Scenario: Scan resolution hydrates partial stock metadata and depletion forecast
- **WHEN** a client sends an item QR, product QR, retail barcode, or location QR to `POST /api/scan/resolve` containing unconsumed items of a product with `track_partial_stock = true` alongside items of a non-tracked product
- **THEN** tracked items return `track_partial_stock: true` with `depletion_forecast` populated when forecastable (matching `GET /api/products/:id`), and non-tracked items return `track_partial_stock: false` with `depletion_forecast: null`

### Requirement: Shared live scanner with mode switching
The web application SHALL provide a **`Scan`** modal (replacing `Scan / Action` and `Scan & Action` across triggers and modal headers; bottom-aligned on mobile, middle-aligned on desktop) with a 4-tab underline mode switcher (`Purchase`, `Consume`, `Transfer`, `Audit`) sitting flush on the modal header's bottom divider (matching the mobile workspace underline header tabs), sharing one live camera stream, torch toggle, lens selector, audio feedback, and keyboard/HID input. Mode-specific segmented sub-controls (`Purchase`: `[ Put Away Immediately | Add to Cart ]`; `Consume`: `[ Used | Open | Spoiled ]`) SHALL render below the header divider inside the modal body so they clearly read as controls inside the active tab rather than a second tab bar. Inside the `Scan` modal, inactive mode tabs SHALL remain muted neutral `slate` with a transparent bottom border, while ONLY the active mode tab's underline and its primary workflow submit button SHALL take the mode's semantic hue (`emerald` for `Purchase` and `Apply Reconciliation`, `amber` for `Consume`, `indigo` for `Transfer` and `Audit`). The shared scanner text input SHALL use `"Scan barcode or type to search..."` as its default placeholder text without mentioning QR URLs, while continuing to accept scanned/entered barcodes, QR URLs, and product search queries. Camera auto-start SHALL honor the device-local `Scanner Camera` browser preference: when set to `Auto` (default), the camera SHALL auto-start on mobile devices and stay hidden by default on desktop; when set to `On`, the camera SHALL auto-start by default on all devices (including desktop) while still allowing the user to toggle it off; when set to `Off`, the camera SHALL remain hidden by default on all devices while keeping the manual `Camera` button usable. Whenever `Scan` opens with the camera hidden by default, the shared scanner text input SHALL receive focus automatically. After completing a scan workflow action (`Purchase` submit, `Consume` candidate apply, inline `Open` or level update, `Transfer` add or complete, or `Audit` reconciliation apply) or switching scan modes or `Consume` sub-actions while the live camera is off (and not auto-resuming), focus SHALL automatically return to the shared scanner text input so consecutive HID hardware scans proceed without re-clicking the input, without interfering with explicit `Item Name` focus when selecting a `use_item_names` Quick Add chip. Active primary workflow actions (`Confirm & Add` / `Add to Cart`, `Apply consume` / `Apply open`, `Add to Transfer List` / `Complete Transfer`, and `Apply Reconciliation`) SHALL render in a pinned modal footer outside the scrollable modal body so users do not have to scroll to confirm, while idle `Purchase`, `Consume`, inline tracked `Open` level lists, and un-reviewed `Audit` states SHALL omit the footer to preserve compact height. The modal SHALL stay compact when collapsed—with idle `Consume` and empty-shortcut `Purchase` rendering compactly without extra empty spacing, while idle `Purchase` with barcode-less shortcuts expands only for its compact `Quick Add` strip and `Transfer`/`Audit` expand for their default location controls—and expand vertically into available viewport height to avoid unnecessary scrolling. When the camera API is unavailable in an insecure HTTP context, the scanner SHALL display an actionable message explaining that live camera scanning requires HTTPS (such as via a reverse proxy). When starting the live camera in a secure context without an explicit lens selection, the scanner SHALL request the rear-facing camera by default and populate the lens selector after camera permission is granted. Duplicate-scan debouncing SHALL treat equivalent leading-zero numeric retail barcode representations (such as 12-digit UPC-A and its 13-digit leading-zero EAN-13 form) as the same physical barcode within the debounce window. Closing the `Scan` modal SHALL reset all transient workflow state (including partially entered form fields, search results, lookup banners and in-flight lookup requests, item selections, unknown-barcode association state, transfer destination, inventory audit progress, status/error messages, undo toasts, and the `Consume` sub-action back to `Used`) so reopening starts clean, while persisting only the user's last selected top-level scan mode in browser storage so subsequent opens on that browser (including after page reloads) default to the previously chosen mode (mapping a legacy stored `"open"` value to `Consume`, and falling back to `Purchase` when no valid mode is stored).

#### Scenario: Default scanner input placeholder omits QR URL
- **WHEN** a user opens `Scan` in any mode (`Purchase`, `Consume`, `Transfer`, or `Audit`)
- **THEN** the modal header reads `Scan` (without `/ Action` or `& Action`), the scanner text input displays `"Scan barcode or type to search..."` as its placeholder text and does not mention QR URLs, and manual entry or scans of barcodes, QR URLs, and search terms continue working

#### Scenario: Active mode tab and primary action reflect semantic mode color while inactive tabs remain muted
- **WHEN** a user switches between `Purchase`, `Consume`, `Transfer`, and `Audit` in the `Scan` modal
- **THEN** inactive mode tabs remain muted neutral `slate` with transparent bottom borders while the active underline tab reflects `border-emerald-600` (`Purchase`), `border-amber-600` (`Consume`), or `border-indigo-600` (`Transfer` / `Audit`) and primary submit actions reflect `emerald` (`Purchase` and `Apply Reconciliation`), `amber` (`Consume`), or `indigo` (`Transfer` / `Audit`)
- **AND** mode-specific segmented sub-controls (`Purchase` destination toggle and `Consume` `[ Used | Open | Spoiled ]` bar) render below the header divider inside the modal body rather than stacked inside the header

#### Scenario: Switching scan modes preserves camera session
- **WHEN** a user switches from `Purchase` to `Consume` in the Scanner view
- **THEN** the active camera stream and torch preference remain active without restarting the camera

#### Scenario: Camera starts automatically on mobile devices
- **WHEN** a user opens `Scan` on a mobile viewport or coarse-pointer touch device with the device-local `Scanner Camera` preference set to `Auto` (the default)
- **THEN** the live camera viewfinder is enabled by default without requiring an extra tap on the Camera button, and the user can still toggle it off

#### Scenario: Camera stays hidden by default on desktop
- **WHEN** a user opens `Scan` on a desktop viewport with the device-local `Scanner Camera` preference set to `Auto` (the default)
- **THEN** the live camera viewfinder remains hidden by default until the user clicks the Camera button

#### Scenario: Device-local Scanner Camera set to On auto-starts camera on desktop
- **WHEN** a user sets the device-local `Scanner Camera` preference to `On` and opens `Scan` on a desktop viewport
- **THEN** the live camera viewfinder is enabled by default without requiring an extra tap on the Camera button, and the user can still toggle it off

#### Scenario: Device-local Scanner Camera set to Off disables mobile auto-start and focuses input
- **WHEN** a user sets the device-local `Scanner Camera` preference to `Off` and opens `Scan` on a mobile viewport or coarse-pointer touch device
- **THEN** the live camera viewfinder remains hidden by default, the shared barcode/search input receives focus automatically on open, and clicking the `Camera` button still enables the live camera on demand

#### Scenario: Focus returns to scanner input after workflow actions and mode switches when camera is off
- **WHEN** the live camera is off (and not auto-resuming) in `Scan` and the user completes a `Purchase` submit (`Confirm & Add` or `Add to Cart`), applies `Consume` (`Used` / `Spoiled` / `Open`) candidates, completes an inline `Open` or level update, adds candidates to or completes a `Transfer`, applies an `Audit` reconciliation, or switches mode tabs or `Consume` sub-actions
- **THEN** keyboard focus automatically returns to the shared barcode/search input ready for the next hardware scanner read
- **AND** selecting a `use_item_names` Quick Add chip in `Purchase` still focuses the `Item Name` input without focus being stolen back to the scanner input

#### Scenario: Sticky modal footer keeps active workflow actions pinned without changing idle height
- **WHEN** a user opens `Purchase` (`Confirm & Add` / `Add to Cart`), selects candidates in `Consume` (`Used` / `Spoiled` / non-tracked `Open`: `Apply consume` / `Apply open`), uses `Transfer` (`Add to Transfer List` or `Complete Transfer`), or reviews an `Audit` reconciliation (`Apply Reconciliation`)
- **THEN** the primary action button renders in a pinned modal footer outside the scrollable modal body so it remains reachable without scrolling
- **AND** idle `Purchase`, `Consume`, inline tracked `Open` level lists, and pre-review `Audit` states omit the footer so compact idle height is preserved

#### Scenario: Modal expands into available vertical space without clipping dropdowns
- **WHEN** a user opens a location or category selector inside `Scan` while vertical viewport space is available
- **THEN** the selector menu is displayed without clipping or forced internal scrolling inside a short modal, while keeping the modal middle-aligned on desktop and bottom-aligned on mobile (scrolling only if content exceeds viewport height)

#### Scenario: Idle modes without extra controls share the same compact height
- **WHEN** a user opens `Scan` in `Purchase` mode (idle, with no lookup banners, search results, form open, or barcode-less shortcuts) and switches between `Purchase` and `Consume` (across `Used`, `Spoiled`, and `Open`)
- **THEN** each renders its own body segmented control and the scanner bar with no empty workflow container or extra bottom spacing below it, so `Purchase` and `Consume` share the same compact default height, while `Purchase` with barcode-less shortcuts expands only as needed for the `Quick Add` chip strip and `Transfer` and `Audit` remain taller as needed for their default location selector controls

#### Scenario: Insecure HTTP context displays HTTPS guidance
- **WHEN** a user enables the camera in a non-secure context (e.g., `http://192.168.1.21:8080`) where `navigator.mediaDevices.getUserMedia` is unavailable
- **THEN** the scanner displays an error explaining that live camera scanning requires HTTPS (for example, placing Itemized behind an HTTPS reverse proxy) while keeping manual/HID barcode input usable

#### Scenario: Secure context without camera API displays browser-unavailable error
- **WHEN** a user enables the camera in a secure context whose browser lacks `navigator.mediaDevices.getUserMedia`
- **THEN** the scanner displays `"Camera API unavailable in this browser."`

#### Scenario: Rear camera is preferred by default and lens selector populates after permission
- **WHEN** a user starts the live camera in a secure context without having manually switched lenses
- **THEN** the scanner requests `{ facingMode: "environment" }` and refreshes the list of available video input devices after the camera stream starts so the lens switcher can cycle between cameras on iOS and other mobile browsers

#### Scenario: Equivalent UPC-A and EAN-13 decodes within debounce window emit only once
- **WHEN** the scanner decodes `"048121277079"` and then `"0048121277079"` within the 1500ms duplicate-scan debounce window
- **THEN** the second decode is ignored as a duplicate scan

#### Scenario: Closing and reopening resets all transient workflow state
- **WHEN** a user enters data or starts a workflow inside `Scan` (such as scanning an unknown barcode and typing a new product name in `Purchase`, selecting `Spoiled`/`Open` or candidate/level items in `Consume`, choosing a destination in `Transfer`, or scanning items in `Audit`), closes the modal, and reopens it
- **THEN** all previously entered fields, search hits, candidate lists, level prompts, destination/audit selections, status/error banners, and undo toasts are cleared, the `Consume` sub-action resets to `Used`, and the modal opens in a fresh state

#### Scenario: In-flight barcode lookup from a closed modal is discarded
- **WHEN** a user scans an unknown barcode in `Purchase` mode, closes the modal before OpenFoodFacts or LLM classification finishes, and reopens the modal
- **THEN** the late response from the closed session does not populate form fields, banners, or search hits in the reopened modal

#### Scenario: Selected scan mode persists across modal reopens and browser reloads
- **WHEN** a user opens `Scan`, switches from `Purchase` to `Consume`, closes the modal, and later reopens `Scan` (either in the same session or after reloading the page on the same browser)
- **THEN** the modal opens with `Consume` selected as the active mode

#### Scenario: Legacy saved open mode migrates cleanly to Consume
- **WHEN** a browser has `"open"` stored in `localStorage` under `itemized.scanMode` and the user opens `Scan`
- **THEN** the modal opens with the `Consume` tab active and its sub-action reset to `Used`, without errors

#### Scenario: Default scan mode falls back to Purchase when storage is empty or invalid
- **WHEN** a user opens `Scan` in a browser with no saved scan mode (or an unrecognized/unavailable stored value)
- **THEN** the modal opens in `Purchase` mode without errors

### Requirement: Mode-scoped QR code filtering during live camera scanning
In the shared Scanner modal, the live camera scanner SHALL ignore QR codes and decode only 1D retail barcode formats (UPC-A, UPC-E, EAN-13, EAN-8, Code 128, Code 39, ITF) while `Purchase` mode is active (including when targeting primary or second barcode inputs inside Purchase). While `Consume` (including all sub-actions: `Used`, `Spoiled`, and `Open`), `Transfer`, or `Audit` mode is active, the live camera scanner SHALL decode both 1D retail barcodes and 2D QR codes. Switching between `Purchase` and any QR-enabled mode SHALL update QR decoding immediately across both native `BarcodeDetector` and WebAssembly decoders without restarting the camera stream or resetting the torch state.

#### Scenario: Live camera ignores QR codes in Purchase mode
- **WHEN** the Scanner modal is in `Purchase` mode with the live camera active and a QR code is in the viewfinder (alone or next to a retail UPC barcode)
- **THEN** the scanner excludes QR code formats from live camera decoding so the QR code does not trigger a scan, beep, or lookup, while an adjacent 1D retail barcode in the viewfinder decodes normally

#### Scenario: Live camera decodes QR codes in Consume, Open, Transfer, and Inventory modes
- **WHEN** the Scanner modal is in `Consume` (`Used`, `Spoiled`, or `Open`), `Transfer`, or `Audit` mode with the live camera active and a QR code is in the viewfinder
- **THEN** the scanner includes QR code decoding and emits the decoded QR payload to the active workflow

#### Scenario: Switching between Purchase and Consume updates QR filtering without restarting camera
- **WHEN** a user has the live camera active in `Purchase` mode (with QR decoding disabled) and switches to `Consume` mode (or switches back from `Consume` to `Purchase`)
- **THEN** QR code decoding is immediately enabled in `Consume` and disabled in `Purchase` without stopping or restarting the active camera `MediaStream` or resetting the torch preference

### Requirement: Consume and Open workflows with continuous scan and undo
Under the unified `Consume` tab, the scanner SHALL provide a 3-way segmented sub-action bar ordered `[ Used | Open | Spoiled ]` below the header divider inside the modal body—defaulting to `Used` and resetting to `Used` whenever the scanner closes and reopens. `Used` and `Open` SHALL use `amber` active styling and `Spoiled` SHALL use `rose` active styling.

In `Used` or `Spoiled`, scanning an in-stock `Item` QR (`/go/i/:id`) SHALL immediately consume the item with `{ "reason": "used" | "spoiled" }`, continuous scanning, duplicate-scan debounce, and a temporary Undo toast. Scanning a `Product`, `Barcode`, or `Location` SHALL list unconsumed items ordered by soonest `due_on_date` with a sticky `Apply consume` footer.

In `Open`, both opening unopened items and updating partial-stock levels on opened items SHALL live under the single **`Open`** sub-action:
- Scanning an **unopened** in-stock `Item` QR (`/go/i/:id`) SHALL immediately open the item (`POST /api/items/:id/open`) with continuous scanning, duplicate-scan debounce, and a clean `"Opened <item>"` + `Undo` toast (without percentage preset pills on the toast).
- Scanning an **already-opened** `Item` QR or UUID SHALL NOT overwrite `opened_on_date` and SHALL NOT show an `"Opened"` undo toast. If the item's product has `track_partial_stock = true`, the scanner SHALL display that item with its live estimated remaining percentage and an inline `1–100%` slider with `75%`, `50%`, and `25%` presets; tapping a preset or releasing the slider SHALL immediately send `PATCH /api/items/:id` with `{ "remaining_percent": <value> }`, open any returned `pdf_urls`, clear the card, and show an `Undo` toast restoring `opened_on_date`, `due_on_date`, `remaining_percent`, and `remaining_updated_at`. If the item's product has `track_partial_stock = false`, the scanner SHALL display an error message naming the item and its opened date alongside an inline **`Enable partial stock tracking`** button that sends `POST /api/products/bulk` with `{ "action": "update", "product_ids": [<id>], "fields": { "track_partial_stock": true } }` and immediately displays the level control for that item.
- Scanning a `Product` QR, retail `Barcode`, or selecting a product from search in `Open`:
  - For a **non-tracked** product (`track_partial_stock = false`), if unopened items exist the UI SHALL list only the unopened in-stock items (ordered by soonest `due_on_date`, soonest pre-selected) with a sticky `Apply open` footer; if all in-stock items are already opened, the UI SHALL display the already-opened error message alongside an inline **`Enable partial stock tracking`** button that enables tracking and immediately displays level controls for those opened items.
  - For a **tracked** product (`track_partial_stock = true`), the UI SHALL list all unconsumed items ordered **opened first**, then unopened (soonest `due_on_date` within each group), with no checkboxes or sticky footer: opened items render inline level controls (instant save + `Undo`), and unopened items render a 1-tap **`Open`** button (`POST /api/items/:id/open` -> clears list, clean `"Opened <item>"` + `Undo` toast) alongside inline level controls (setting `%` auto-opens today with `Undo`).
- Scanning a `Location` QR in `Open` SHALL consider eligible items to be tracked already-opened items plus all unopened items (ordered tracked opened first, then unopened, soonest due within each group). If none are eligible, the UI SHALL display the already-opened error. If any eligible item has `track_partial_stock = true`, the UI SHALL render the inline open/level list (opened tracked items with level controls, unopened tracked items with 1-tap **`Open`** + level controls, unopened non-tracked items with 1-tap **`Open`**) with no checkboxes or footer; otherwise it SHALL render the unopened candidate checklist with `Apply open`.

Across all `Consume` sub-actions, each accepted scan SHALL trigger the unified spatial lock-on confirmation and scanner bar icon check alongside the two-note scan chime. Scanning an already-consumed `Item` QR or UUID SHALL NOT overwrite `consumed_on_date`, `consumed_reason`, `opened_on_date`, or `remaining_percent` and SHALL display an already-consumed notice naming the item. Typing a non-barcode product search query SHALL search in-stock products; if multiple in-stock products match, the UI SHALL display a clickable `Matching Products` list (showing each product's name and category) so selecting a product loads its eligible items into the active sub-action view; if exactly one in-stock product matches, the UI SHALL load its eligible items directly; if none match, the UI SHALL display a clear no-match status message. Unknown numeric retail barcodes SHALL offer inline association to an existing product and route into the active sub-action's flow for that product.

#### Scenario: Continuous item scan with undo
- **WHEN** a user scans `/go/i/<uuid>` for an unconsumed item in `Consume` (`Used`) and taps Undo on the confirmation toast
- **THEN** the item's `consumed_on_date` and `consumed_reason` are cleared and the item returns to available stock

#### Scenario: Marking scanned items spoiled using the Consume disposition toggle
- **WHEN** a user switches the `Consume` sub-action bar to `Spoiled` and scans an in-stock item QR (or confirms a candidate item from a product/barcode scan)
- **THEN** the system sends `reason: "spoiled"` to `POST /api/items/:id/consume`, displays a spoiled confirmation toast with `Undo`, and closing/reopening the scanner resets the sub-action back to `Used`

#### Scenario: Visual flash accompanies beep on Consume scan
- **WHEN** a user scans a barcode or QR code in `Consume` (`Used`, `Spoiled`, or `Open`)
- **THEN** the unified spatial lock-on confirmation (or center-reticle fallback) and scanner bar check icon trigger simultaneously with the scan chime without obscuring the viewfinder and clear automatically without blocking subsequent scans

#### Scenario: Scanning an already-consumed item displays already-consumed message with item name
- **WHEN** a user scans `/go/i/<id>` (or item UUID) in `Consume` (`Used`, `Spoiled`, or `Open`) for an item (e.g., `"Milk, Whole"`) that already has `consumed_on_date` set
- **THEN** the system does not overwrite the item's `consumed_on_date`, `consumed_reason`, `opened_on_date`, or `remaining_percent`, does not display an undo toast, and displays a message containing `"Milk, Whole"` stating that it was already consumed

#### Scenario: Scanning an already-opened item in Open mode displays already-opened error with item name
- **WHEN** a user scans `/go/i/<id>` (or item UUID) in `Consume` (`Open`) for a non-tracked item (e.g., `"Beans, Black"`) that already has `opened_on_date` set (e.g., `"2026-11-28"`)
- **THEN** the system does not overwrite the item's `opened_on_date`, does not display an "Opened" undo toast, displays an error message containing `"Beans, Black"` and `"2026-11-28"` stating that it was already opened, and shows an inline **`Enable partial stock tracking`** button
- **AND** clicking **`Enable partial stock tracking`** sends `POST /api/products/bulk` with `{ "action": "update", "product_ids": [<id>], "fields": { "track_partial_stock": true } }`, clears the error notice, and immediately displays the level control for that opened item

#### Scenario: Scanning an unopened item QR in Open immediately opens it with clean Undo toast
- **WHEN** a user scans `/go/i/<id>` for an unopened in-stock item (tracked or non-tracked) in `Consume` (`Open`)
- **THEN** the system immediately sends `POST /api/items/<id>/open` without requiring another tap, displays a clean `"Opened <item>"` toast with `Undo` (and no percentage preset pills on the toast), and keeps the live camera running

#### Scenario: Scanning an already-opened tracked item QR in Open displays current level and saves instantly with Undo
- **WHEN** a user in `Consume` (`Open`) scans an already-opened tracked item QR (`/go/i/<id>`) whose live forecast estimates `45%` remaining and taps the `25%` preset (or releases the slider at `30%`)
- **THEN** the system does not call `/open`, displays the item with `~45% left` and its depletion label, tapping `25%` immediately sends `PATCH /api/items/<id>` with `{ "remaining_percent": 25 }`, clears the card, and shows an `Undo` toast that restores the item's previous `opened_on_date`, `due_on_date`, `remaining_percent`, and `remaining_updated_at`

#### Scenario: Scanning a product or barcode in Open mode when all in-stock items are already opened
- **WHEN** a user in `Consume` (`Open`) scans a product QR, scans a retail barcode, or selects a non-tracked product from search whose in-stock items all already have `opened_on_date` set
- **THEN** the UI does not show an item selection checklist, displays an error message stating that the product's in-stock item(s) were already opened, and shows an inline **`Enable partial stock tracking`** button that enables tracking and immediately reveals level controls for those opened items

#### Scenario: Scanning a product or barcode in Open mode filters out already-opened items
- **WHEN** a user in `Consume` (`Open`) scans a product QR, scans a retail barcode, or selects a non-tracked product from search that has both already-opened and unopened in-stock items
- **THEN** the UI lists only the unopened in-stock items (ordered by soonest `due_on_date`, with the soonest-due unopened item pre-selected) with a sticky `Apply open` footer

#### Scenario: Scanning a tracked product or barcode in Open lists opened items with level controls before unopened items
- **WHEN** a user in `Consume` (`Open`) scans a product QR or retail barcode (or selects a product from search) for a tracked product with both opened and unopened in-stock items
- **THEN** all unconsumed items render inline with no checkboxes or sticky footer, ordered with opened items first and unopened items after (soonest `due_on_date` within each group)
- **AND** opened items display level controls (saving immediately with `Undo`), while unopened items display a 1-tap **`Open`** button alongside level controls (where setting `%` auto-opens today with `Undo`)

#### Scenario: Scanning a location QR in Open combines tracked opened items and unopened items
- **WHEN** a user in `Consume` (`Open`) scans a location QR containing a tracked opened item, a non-tracked opened item, and an unopened item
- **THEN** the UI renders the tracked opened item (with level control) ahead of the unopened item (with 1-tap **`Open`**), excludes the non-tracked opened item, and renders no checkboxes or sticky footer
- **AND** when all eligible items in the location are unopened and non-tracked, the UI renders the classic unopened candidate checklist with `Apply open`
- **AND** when no eligible items exist, the UI displays the already-opened error message

#### Scenario: Unknown barcode in Consume mode
- **WHEN** a user scans an unrecognized retail barcode in `Consume` (`Used`, `Spoiled`, or `Open`)
- **THEN** the UI offers inline association of that barcode to an existing product without leaving the workflow, and after linking routes into the active sub-action (`Used`/`Spoiled` candidate checklist or merged `Open` flow)

#### Scenario: Searching by product name with multiple matching in-stock products
- **WHEN** a user types a product name query (e.g., `"Bagel"`) in `Consume` (`Used`, `Spoiled`, or `Open`) that matches multiple in-stock products
- **THEN** the UI displays a clickable `Matching Products` list showing up to 8 matching products with their category names, and clicking a product clears the matching-products list and loads that product's eligible unconsumed items into the active sub-action view

#### Scenario: Searching by product name with a single matching in-stock product
- **WHEN** a user types a product name query in `Consume` (`Used`, `Spoiled`, or `Open`) that matches exactly one in-stock product
- **THEN** the UI directly loads that product's eligible unconsumed items without requiring an extra product-picker click

#### Scenario: Searching by product name with no matching in-stock products
- **WHEN** a user types a product name query in `Consume` (`Used`, `Spoiled`, or `Open`) that matches zero in-stock products
- **THEN** the UI displays a status message indicating no matching in-stock products were found and does not show a product-creation form

### Requirement: Automatic camera pause during Purchase lookup and data entry
In the shared `Scan` modal, while `Purchase` mode is active (for both `Put Away Immediately` and `Add to Cart`), when the live camera is enabled and a valid scan transitions into lookup or data entry—resolving a known barcode, product, or item; starting Open Facts / LLM lookup for an unknown numeric retail barcode; entering the Purchase form from search results or unmatched search; or capturing a targeted primary or second barcode inside `Variant & Barcode Details`—the system SHALL immediately lock out further camera frame decoding at scan capture, hold the locked-on viewfinder frame briefly (~220ms) while scan resolution runs in parallel, and then toggle the camera off (stopping the active camera stream and collapsing the viewfinder using the existing camera-off state, with no other UI adjustments) so accidental rescans cannot occur during lookup or data entry. The same auto-pause and auto-resume behavior SHALL apply in `Consume` (`Open`) when a scan (or clicking **`Enable partial stock tracking`**) displays inline open/level controls.

While the camera is automatically paused during Purchase lookup/data entry or `Consume` (`Open`) adjustment, the top scanner entry bar and `Camera` toggle button SHALL remain unchanged and functional so the user can type a barcode or product name or click the `Camera` button to turn the camera back on.

When the user successfully completes and submits the purchase (`Confirm & Add` or `Add to Cart`) or completes an inline **`Open`** or level update in `Consume` (`Open`), the system SHALL automatically turn the camera back on if it was turned off by the scan, ready to scan the next item. If the camera was already off before the scan (such as desktop default or after being manually disabled by the user), completing the action SHALL keep the camera off.

If a scan resolution request fails (network or server error), resolves to an unopened item QR, non-tracked checklist, non-tracked already-opened notice, empty/already-consumed result in `Consume` (`Open`), or if purchase validation or submission fails, the system SHALL NOT unexpectedly change camera state (cancelling any pending camera pause and unlocking frame decoding after a failed scan resolution or non-adjustable `Open` result so the camera stays on and the user can retry, and remaining off during a failed form validation or submission while the form stays open).

If the user switches away from an auto-paused `Purchase` form or `Consume` (`Open`) inline open/level view to another top-level mode or `Consume` sub-action, the system SHALL restore the camera (while switching from idle `Purchase` with the camera already active continues preserving the existing camera stream and torch state without restarting).

Automatic camera pause SHALL apply only to `Purchase` mode and adjustable `Consume` (`Open`) inline open/level results; `Consume` (`Used`, `Spoiled`, unopened `Open` item QRs, and non-tracked checklists), `Transfer`, and `Audit` modes SHALL keep the live camera running after scans to support continuous back-to-back scanning.

#### Scenario: Known barcode scan in Purchase pauses camera and resumes after submission
- **WHEN** the user is in `Purchase` mode (`Put Away Immediately` or `Add to Cart`) with the live camera active and scans a known barcode (or product/item QR) that opens `Confirm & Add`
- **THEN** further frame decoding is locked out immediately while `/api/scan/resolve` fires without delay, the locked-on viewfinder confirmation remains visible for ~220ms so the user sees which barcode was scanned, and the camera then toggles off (stopping the video stream and collapsing the viewfinder with no other UI changes)
- **AND** after the user finishes data entry and submits the purchase, the camera automatically turns back on ready for the next scan

#### Scenario: Unknown retail barcode scan in Purchase pauses camera before lookup and resumes after creation
- **WHEN** the user is in `Purchase` mode with the live camera active and scans an unknown numeric retail barcode
- **THEN** further frame decoding locks out immediately, the locked-on frame holds briefly (~220ms) before toggling the camera off as Open Facts / LLM lookup and `Create Product` begin, preventing accidental rescans while lookup runs or while the user fills in fields
- **AND** after the user completes and submits the purchase, the camera automatically turns back on

#### Scenario: Manual entry and Camera toggle remain usable while paused in Purchase
- **WHEN** the camera has been automatically paused on the Purchase lookup or data entry screen
- **THEN** the user can type a barcode or product name in the top scanner entry bar or click the `Camera` button to turn the camera back on
- **AND** scanning a replacement barcode or targeting primary/second barcode capture in `Variant & Barcode Details` locks out further decodes immediately, shows the ~220ms lock-on beat, and turns the camera back off again until the purchase is submitted

#### Scenario: Completing a purchase when the camera was already off keeps the camera off
- **WHEN** the user is in `Purchase` mode with the camera already off (such as on desktop by default or after manually toggling the camera off), enters or scans a barcode manually, and submits the purchase
- **THEN** the camera remains off after the purchase finishes

#### Scenario: Failed scan resolution or failed purchase submit preserves expected camera state
- **WHEN** a scan resolution request fails in `Purchase` mode while the camera is active
- **THEN** any pending camera pause is cancelled, frame decoding unlocks, and the camera stays on so the user can retry scanning
- **AND** when purchase validation or submission fails after the camera was paused, the camera remains off while the user corrects and resubmits the form

#### Scenario: Switching modes restores an auto-paused camera without disturbing idle mode switches
- **WHEN** the camera was automatically paused on an open `Purchase` form (or `Consume` `Open` inline level control) and the user switches to another top-level mode or `Consume` sub-action
- **THEN** the camera turns back on automatically
- **AND** when switching from idle `Purchase` (with the camera active) to `Consume`, `Transfer`, or `Audit`, the active camera stream continues uninterrupted without restarting

#### Scenario: Tracked already-opened scan in Open pauses camera and resumes after saving
- **WHEN** the user is in `Consume` (`Open`) with the live camera active and scans an already-opened tracked item QR or a tracked product/barcode/location that displays inline open/level controls
- **THEN** further frame decoding locks out immediately, the locked-on viewfinder holds briefly (~220ms), and the camera pauses while the user adjusts a level slider/preset or taps **`Open`**
- **AND** after saving a level update or tapping **`Open`**, the camera automatically turns back on ready for the next scan

#### Scenario: Unopened item QR or non-tracked already-opened notice in Open keeps camera running
- **WHEN** the user is in `Consume` (`Open`) with the live camera active and scans an unopened item QR, a non-tracked product checklist, or a non-tracked already-opened item/product notice
- **THEN** any pending camera pause is cancelled and the live camera remains on
- **AND** clicking **`Enable partial stock tracking`** on a non-tracked already-opened notice pauses the live camera as the level controls appear

#### Scenario: Consume, Open, Transfer, and Inventory keep the camera running for mass scanning
- **WHEN** the user is in `Consume` (`Used`, `Spoiled`, or unopened Item QR `Open`), `Transfer`, or `Audit` mode with the live camera active and scans items, products, barcodes, or locations
- **THEN** the live camera remains on after each scan so back-to-back scanning continues uninterrupted

### Requirement: Optional Item Name prompt in Purchase and display across scan workflows
In `Scan → Purchase`, the `use_item_names` toggle SHALL never appear when creating a product inline; when selecting an existing product with `use_item_names: true` in direct put-away mode, `Purchase` SHALL show an optional `Item Name` input without forcing entry. `Consume` (including `Used`, `Spoiled`, and `Open`), `Transfer`, and `Audit` workflows SHALL display `item.name` alongside `product_name` in item candidate lists, open/level cards, and confirmations when present.

#### Scenario: Purchase Create New Product omits use_item_names toggle
- **WHEN** a user enters inline Create New Product in `Scan → Purchase`
- **THEN** no `Name individual items` (`use_item_names`) checkbox is displayed

#### Scenario: Selecting an existing use_item_names product in Purchase prompts optional Item Name
- **WHEN** a user types `"Leftovers"` (`use_item_names: true`) in `Scan → Purchase` (`Put Away Immediately`)
- **THEN** an optional `Item Name` input appears on the Purchase form, submitting with `"Beef Chili"` persists `name: "Beef Chili"`, and submitting with it blank succeeds with `name: null`

#### Scenario: Normal products hide Item Name in Purchase
- **WHEN** a user selects a product with `use_item_names: false` in `Scan → Purchase`
- **THEN** no `Item Name` input is displayed

#### Scenario: Consume, Open, Transfer, and Audit display item names
- **WHEN** a user scans a product, barcode, or item QR for `"Leftovers"` items named `"Beef Chili"` and `"Chicken Soup"` in `Consume` (`Used`, `Spoiled`, or `Open`), `Transfer`, or `Audit` mode
- **THEN** candidate rows, open/level cards, and scan confirmation banners display each item's `name` alongside `product_name`

### Requirement: Quick Add shortcut chips in Scanner Purchase mode
In `Scan` modal `Purchase` mode, the UI SHALL fetch `GET /api/workflows/purchase/shortcuts?limit=8` and render a compact wrapping `"Quick Add"` chip strip below the scanner bar when idle and non-empty, hiding it cleanly otherwise. Tapping a chip SHALL open `PurchaseItemForm` pre-selected to that product, switching `use_item_names = true` products to `Put Away Immediately` and focusing `Item Name`, and inventory mutations SHALL refresh the shortcut query.

#### Scenario: Displaying Quick Add chips in idle Purchase mode and hiding in other states
- **WHEN** `Scan` is open in idle `Purchase` mode with barcode-less shortcuts returned by the API
- **THEN** the `"Quick Add"` chip strip renders below the scanner bar with wrapping pills truncated cleanly for mobile and desktop viewports, and hides immediately when switching to `Consume`, `Transfer`, or `Audit`, or while a lookup, search hit list, selected product, or new-product form is active

#### Scenario: Hiding the Quick Add strip cleanly when no barcode-less products exist
- **WHEN** `Scan` is open in idle `Purchase` mode and `GET /api/workflows/purchase/shortcuts?limit=8` returns `{ "products": [] }`
- **THEN** no `"Quick Add"` heading, container, or extra spacing is rendered below the scanner bar

#### Scenario: Tapping a standard barcode-less shortcut opens PurchaseItemForm pre-selected
- **WHEN** a user taps a shortcut chip for a barcode-less product with `use_item_names = false` (such as `"Bananas"`) in `Purchase` mode
- **THEN** `PurchaseItemForm` opens immediately pre-selected to `"Bananas"` with its default location/freezer state, due date, and label mode populated in the active destination (pausing an active live camera and resuming after submit)

#### Scenario: Tapping a use_item_names shortcut switches to Put Away Immediately and focuses Item Name
- **WHEN** a user in `Purchase` mode with `Add to Cart` selected taps a shortcut chip for a product with `use_item_names = true` (such as `"Leftovers"`)
- **THEN** the Purchase destination switches to `Put Away Immediately`, `PurchaseItemForm` opens pre-selected to `"Leftovers"`, the optional `Item Name` input is displayed and focused for immediate typing, and submitting persists `name` via `POST /api/workflows/purchase` and refreshes `["purchase-shortcuts"]`
