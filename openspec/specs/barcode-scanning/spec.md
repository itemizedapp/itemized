# barcode-scanning Specification

## Purpose

Provides unified QR and retail barcode resolution, legacy QR redirect compatibility, a shared multi-mode camera and HID scanner interface, and streamlined Purchase, Consume/Open, Transfer, and Inventory Audit workflows.

## Requirements

### Requirement: Legacy QR code redirect routes
The system SHALL serve the web application SPA directly on `GET /go/i/:id`, `GET /go/p/:id`, and `GET /go/l/:id` (instead of issuing server-side HTTP 302 redirects to `/products/:id` or `/locations/:id`) so scanning any printed QR code lands directly on the QR Quick Action screen at that URL. Both newly printed integer IDs and previously printed `legacy_uuid` tokens—as well as merged product aliases on `/go/p/:id`—SHALL resolve cleanly through the QR Quick Action screen once authenticated (or automatically in demo mode).

#### Scenario: Scanning an existing legacy UUID item QR with phone camera
- **WHEN** an authenticated user navigates to `/go/i/<legacy-uuid>`
- **THEN** the server serves the web application SPA at `/go/i/<legacy-uuid>` and the QR Quick Action screen resolves the item by `legacy_uuid` (displaying an already-consumed state with restore option if already consumed)

#### Scenario: Scanning a newly printed integer item QR with phone camera
- **WHEN** an authenticated user navigates to `/go/i/<int-id>`
- **THEN** the server serves the web application SPA at `/go/i/<int-id>` and the QR Quick Action screen resolves the item by integer `id`

#### Scenario: Scanning an unknown identifier
- **WHEN** an authenticated user navigates to `/go/i/<unknown-id>`
- **THEN** the server serves the web application SPA at `/go/i/<unknown-id>` and the QR Quick Action screen displays an item-not-found state with a link back to Inventory

#### Scenario: Scanning a merged product integer QR with phone camera
- **WHEN** Product A (ID `12`) was merged into Product B (ID `4`) and an authenticated user navigates to `/go/p/12`
- **THEN** the server serves the web application SPA at `/go/p/12` and the QR Quick Action screen resolves the merge alias to Product B

#### Scenario: Scanning a merged product legacy UUID QR with phone camera
- **WHEN** Product A (with `legacy_uuid`) was merged into Product B (ID `4`) and an authenticated user navigates to `/go/p/<product-a-legacy-uuid>`
- **THEN** the server serves the web application SPA at `/go/p/<product-a-legacy-uuid>` and the QR Quick Action screen resolves the merge alias to Product B

#### Scenario: Unauthenticated user scans a QR code
- **WHEN** an unauthenticated user navigates to `/go/i/42`
- **THEN** the web application renders the sign-in screen while preserving `/go/i/42` as the post-login destination so the user lands directly on `/go/i/42` after signing in

### Requirement: Unified scan resolution endpoint
The system SHALL provide `POST /api/scan/resolve` accepting raw scanned input (QR URL on any hostname containing `/go/{i,l,p}/<id-or-uuid>`, bare UUID, or retail barcode string) and returning the resolved entity kind (`item`, `product`, `location`, `barcode`, or `unknown`) with associated unconsumed items. When a scanned product QR URL (`/go/p/<id-or-uuid>`) or bare legacy UUID refers to a product that was merged into another product, `POST /api/scan/resolve` SHALL follow the merge alias and return `{ "kind": "product", "product": <destination-product>, "items": <destination-unconsumed-items> }` so all scanner workflows act against the destination product. When resolving a retail barcode against `barcodes`, the system SHALL first attempt an exact match on the trimmed input; if no exact match exists and the input is a numeric retail barcode (6–14 digits), the system SHALL fall back to matching equivalent leading-zero UPC/EAN/GTIN forms (such as 12-digit UPC-A ↔ 13-digit EAN-13 with a leading `0` ↔ 14-digit GTIN-14 with leading `0`/`00`, and 11-digit UPC-A without a leading `0` ↔ 12-digit UPC-A) and return `{ "kind": "barcode", ... }` with the matched variant and product. For `kind: "barcode"` responses, the system SHALL include an additive `variant` object containing the matched variant's `id`, `product_id`, `name`, and optional measurement fields (`volume_value`, `volume_unit`, `weight_value`, `weight_unit`, `length_value`, `length_unit`, `count_value`, `count_unit`) alongside the existing top-level `variant_id` and `variant_name` fields.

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

### Requirement: Shared live scanner with mode switching
The web application SHALL provide a **`Scan`** modal (replacing `Scan / Action` and `Scan & Action` across triggers and modal headers; bottom-aligned on mobile, middle-aligned on desktop) with a mode switcher (`Purchase`, `Consume`, `Open`, `Transfer`, `Audit`) sharing one live camera stream, torch toggle, lens selector, audio feedback, and keyboard/HID input. Inside the `Scan` modal, inactive mode tabs SHALL remain muted neutral `slate`, while ONLY the active mode tab and its primary workflow submit button SHALL take the mode's semantic hue (`emerald` for `Purchase` and `Apply Reconciliation`, `amber` for `Consume` and `Open`, `indigo` for `Transfer` and `Audit`). The shared scanner text input SHALL use `"Scan barcode or type to search..."` as its default placeholder text without mentioning QR URLs, while continuing to accept scanned/entered barcodes, QR URLs, and product search queries. Camera auto-start SHALL honor the device-local `Scanner Camera` browser preference: when set to `Auto` (default), the camera SHALL auto-start on mobile devices and stay hidden by default on desktop; when set to `On`, the camera SHALL auto-start by default on all devices (including desktop) while still allowing the user to toggle it off; when set to `Off`, the camera SHALL remain hidden by default on all devices while keeping the manual `Camera` button usable. Whenever `Scan` opens with the camera hidden by default, the shared scanner text input SHALL receive focus automatically. After completing a scan workflow action (`Purchase` submit, `Consume`/`Open` candidate apply, `Transfer` add or complete, or `Audit` reconciliation apply) or switching scan modes while the live camera is off (and not auto-resuming), focus SHALL automatically return to the shared scanner text input so consecutive HID hardware scans proceed without re-clicking the input, without interfering with explicit `Item Name` focus when selecting a `use_item_names` Quick Add chip. Active primary workflow actions (`Confirm & Add` / `Add to Cart`, `Apply consume` / `Apply open`, `Add to Transfer List` / `Complete Transfer`, and `Apply Reconciliation`) SHALL render in a pinned modal footer outside the scrollable modal body so users do not have to scroll to confirm, while idle `Purchase`, `Consume`, `Open`, and un-reviewed `Audit` states SHALL omit the footer to preserve compact height. The modal SHALL stay compact when collapsed—with idle `Consume`, `Open`, and empty-shortcut `Purchase` rendering at the same compact height without extra empty spacing, while idle `Purchase` with barcode-less shortcuts expands only for its compact `Quick Add` strip and `Transfer`/`Audit` expand for their default location controls—and expand vertically into available viewport height to avoid unnecessary scrolling. When the camera API is unavailable in an insecure HTTP context, the scanner SHALL display an actionable message explaining that live camera scanning requires HTTPS (such as via a reverse proxy). When starting the live camera in a secure context without an explicit lens selection, the scanner SHALL request the rear-facing camera by default and populate the lens selector after camera permission is granted. Duplicate-scan debouncing SHALL treat equivalent leading-zero numeric retail barcode representations (such as 12-digit UPC-A and its 13-digit leading-zero EAN-13 form) as the same physical barcode within the debounce window. Closing the `Scan` modal SHALL reset all transient workflow state (including partially entered form fields, search results, lookup banners and in-flight lookup requests, item selections, unknown-barcode association state, transfer destination, inventory audit progress, status/error messages, and undo toasts) so reopening starts clean, while persisting only the user's last selected scan mode in browser storage so subsequent opens on that browser (including after page reloads) default to the previously chosen mode (falling back to `Purchase` when no valid mode is stored).

#### Scenario: Default scanner input placeholder omits QR URL
- **WHEN** a user opens `Scan` in any mode (`Purchase`, `Consume`, `Open`, `Transfer`, or `Audit`)
- **THEN** the modal header reads `Scan` (without `/ Action` or `& Action`), the scanner text input displays `"Scan barcode or type to search..."` as its placeholder text and does not mention QR URLs, and manual entry or scans of barcodes, QR URLs, and search terms continue working

#### Scenario: Active mode tab and primary action reflect semantic mode color while inactive tabs remain muted
- **WHEN** a user switches between `Purchase`, `Consume`, `Open`, `Transfer`, and `Audit` in the `Scan` modal
- **THEN** inactive mode tabs remain muted neutral `slate` while the active tab and its primary submit action reflect `emerald` (`Purchase`), `amber` (`Consume` / `Open`), or `indigo` (`Transfer` / `Audit`, with `Apply Reconciliation` in `emerald`)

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
- **WHEN** the live camera is off (and not auto-resuming) in `Scan` and the user completes a `Purchase` submit (`Confirm & Add` or `Add to Cart`), applies `Consume`/`Open` candidates, adds candidates to or completes a `Transfer`, applies an `Audit` reconciliation, or switches mode tabs
- **THEN** keyboard focus automatically returns to the shared barcode/search input ready for the next hardware scanner read
- **AND** selecting a `use_item_names` Quick Add chip in `Purchase` still focuses the `Item Name` input without focus being stolen back to the scanner input

#### Scenario: Sticky modal footer keeps active workflow actions pinned without changing idle height
- **WHEN** a user opens `Purchase` (`Confirm & Add` / `Add to Cart`), selects candidates in `Consume`/`Open` (`Apply consume` / `Apply open`), uses `Transfer` (`Add to Transfer List` or `Complete Transfer`), or reviews an `Audit` reconciliation (`Apply Reconciliation`)
- **THEN** the primary action button renders in a pinned modal footer outside the scrollable modal body so it remains reachable without scrolling
- **AND** idle `Purchase`, `Consume`, `Open`, and pre-review `Audit` states omit the footer so compact idle height is preserved

#### Scenario: Modal expands into available vertical space without clipping dropdowns
- **WHEN** a user opens a location or category selector inside `Scan` while vertical viewport space is available
- **THEN** the selector menu is displayed without clipping or forced internal scrolling inside a short modal, while keeping the modal middle-aligned on desktop and bottom-aligned on mobile (scrolling only if content exceeds viewport height)

#### Scenario: Idle modes without extra controls share the same compact height
- **WHEN** a user opens `Scan` in `Purchase` mode (idle, with no lookup banners, search results, form open, or barcode-less shortcuts) and switches between `Purchase`, `Consume`, and `Open`
- **THEN** no empty workflow container or extra bottom spacing is rendered below the scanner bar in `Purchase` mode, so `Purchase`, `Consume`, and `Open` share the same compact default height, while `Purchase` with barcode-less shortcuts expands only as needed for the `Quick Add` chip strip and `Transfer` and `Audit` remain taller as needed for their default location selector controls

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
- **WHEN** a user enters data or starts a workflow inside `Scan` (such as scanning an unknown barcode and typing a new product name in `Purchase`, selecting candidate items in `Consume`, choosing a destination in `Transfer`, or scanning items in `Audit`), closes the modal, and reopens it
- **THEN** all previously entered fields, search hits, candidate lists, destination/audit selections, status/error banners, and undo toasts are cleared and the modal opens in a fresh state

#### Scenario: In-flight barcode lookup from a closed modal is discarded
- **WHEN** a user scans an unknown barcode in `Purchase` mode, closes the modal before OpenFoodFacts or LLM classification finishes, and reopens the modal
- **THEN** the late response from the closed session does not populate form fields, banners, or search hits in the reopened modal

#### Scenario: Selected scan mode persists across modal reopens and browser reloads
- **WHEN** a user opens `Scan`, switches from `Purchase` to `Consume`, closes the modal, and later reopens `Scan` (either in the same session or after reloading the page on the same browser)
- **THEN** the modal opens with `Consume` selected as the active mode

#### Scenario: Default scan mode falls back to Purchase when storage is empty or invalid
- **WHEN** a user opens `Scan` in a browser with no saved scan mode (or an unrecognized/unavailable stored value)
- **THEN** the modal opens in `Purchase` mode without errors

### Requirement: Live barcode and QR decoding without native BarcodeDetector
The live camera scanner SHALL continuously decode 1D retail barcodes (UPC-A, UPC-E, EAN-13, EAN-8, Code 128, Code 39, ITF) and—when QR scanning is enabled for the active workflow—2D QR codes from the active video stream on browsers that do not implement the native `BarcodeDetector` API (including iOS Safari), using a self-hosted WebAssembly decoder bundled with the application (with no external CDN requests), without stalling on already-playing video elements or terminating on transient frame decode errors, and surfacing an error if the decoder fails to initialize.

#### Scenario: Decoding UPC or QR codes on iOS Safari without native BarcodeDetector
- **WHEN** the live camera stream starts and begins playing in a browser where `window.BarcodeDetector` is unavailable and QR scanning is enabled
- **THEN** the scanner captures frames from the active video stream once dimensions are available (`readyState >= 2`, `videoWidth > 0`, `videoHeight > 0`), decodes them using the self-hosted WebAssembly decoder, and emits decoded UPC barcodes and printed QR URLs to the active scan workflow

#### Scenario: Transient frame error does not halt continuous scanning
- **WHEN** a frame decode attempt fails with a transient error (such as no barcode in frame or an unready frame)
- **THEN** the scanner continues scheduling subsequent frame decode attempts until the camera is stopped or unmounted

#### Scenario: High-resolution rear camera constraints requested for sharp 1D/2D scanning
- **WHEN** the scanner starts the live camera
- **THEN** it requests ideal HD video dimensions (`1280x720`) alongside the selected camera constraint so fine 1D UPC bars and small printed QR codes remain legible on mobile devices

#### Scenario: Decoder initialization failure is surfaced to the user
- **WHEN** the self-hosted WebAssembly decoder fails to load or initialize
- **THEN** the scanner displays a visible error message in the camera banner instead of failing silently

### Requirement: Mode-scoped QR code filtering during live camera scanning
In the shared Scanner modal, the live camera scanner SHALL ignore QR codes and decode only 1D retail barcode formats (UPC-A, UPC-E, EAN-13, EAN-8, Code 128, Code 39, ITF) while `Purchase` mode is active (including when targeting primary or second barcode inputs inside Purchase). While `Consume`, `Open`, `Transfer`, or `Inventory` mode is active, the live camera scanner SHALL decode both 1D retail barcodes and 2D QR codes. Switching between `Purchase` and any QR-enabled mode SHALL update QR decoding immediately across both native `BarcodeDetector` and WebAssembly decoders without restarting the camera stream or resetting the torch state.

#### Scenario: Live camera ignores QR codes in Purchase mode
- **WHEN** the Scanner modal is in `Purchase` mode with the live camera active and a QR code is in the viewfinder (alone or next to a retail UPC barcode)
- **THEN** the scanner excludes QR code formats from live camera decoding so the QR code does not trigger a scan, beep, or lookup, while an adjacent 1D retail barcode in the viewfinder decodes normally

#### Scenario: Live camera decodes QR codes in Consume, Open, Transfer, and Inventory modes
- **WHEN** the Scanner modal is in `Consume`, `Open`, `Transfer`, or `Inventory` mode with the live camera active and a QR code is in the viewfinder
- **THEN** the scanner includes QR code decoding and emits the decoded QR payload to the active workflow

#### Scenario: Switching between Purchase and Consume updates QR filtering without restarting camera
- **WHEN** a user has the live camera active in `Purchase` mode (with QR decoding disabled) and switches to `Consume` mode (or switches back from `Consume` to `Purchase`)
- **THEN** QR code decoding is immediately enabled in `Consume` and disabled in `Purchase` without stopping or restarting the active camera `MediaStream` or resetting the torch preference

### Requirement: Streamlined Purchase workflow
The Purchase workflow in `Scan` SHALL include a destination toggle ordered left-to-right as **`Put Away Immediately`** (left) and **`Add to Cart`** (right) (matching the app's `Inventory` | `Shopping` workspace order), defaulting to **`Add to Cart`** when opened from `/shopping` and **`Put Away Immediately`** when opened elsewhere (while letting the user flip between them without losing resolved product context). In both destinations, the Purchase form SHALL use one cohesive layout matching the Cart Enrichment sheet—displaying `Quantity`, `Purchased Date`, conditional `Due Date` (hidden when an existing product has `disable_due_date = true` or when `Track due dates` is turned OFF during inline new-product creation), conditional `Label Mode` (hidden when `printers_enabled` is `false`; initialized to the household `default_label_print_mode` for newly created products—including after clicking `"Create new product instead"` following an LLM match—and to `product.label_print_mode` for existing products), a placement slot (**`Going to freezer`** checkbox when `Add to Cart` is active; freezer-aware **`Location`** selector when `Put Away Immediately` is active), optional `Notes`, and collapsible `Variant & Barcode Details` (including an existing-variant selector alongside barcode/pack-quantity/measurement controls)—and its submit button inside `Scan` SHALL use `emerald` semantic styling matching `Purchase` mode. During inline new-product creation, the form SHALL provide a compact **Track due dates** toggle (ON by default) and 3-way mode selector (`Rolling avg`, `Fixed`, `Manual`, revealing `Due Days` when `Fixed`) so users can disable due dates at creation time. When `use_item_measurements` is `true` (on an existing product or during inline new-product creation with **Variable measurement per item** enabled) and the user has not manually edited `Item Measurement`, scanning a known measured variant barcode, selecting an existing measured variant, matching an existing variable-measurement product via UPC+LLM classification with a detected measurement, or entering a positive inline `Variant Measurement` SHALL pre-fill `Item Measurement` with that measurement (switching to an unmeasured variant or clearing selection reverts `Item Measurement` to the product's default unit, manual edits are preserved across subsequent variant changes, and the pre-filled value remains editable and is persisted on submit). When `use_item_measurements` is `false`, `Item Measurement` SHALL NOT be populated from variants or reveal per-item measurement inputs.

In **`Put Away Immediately`** for an existing product (`!creatingNew`), selecting a `Location` differing from `product.default_location_id` SHALL reveal an unchecked opt-in `"Also set as default location for <Product>"` checkbox (hidden for newly created products or when the chosen location matches the product's current `default_location_id`); submitting with the checkbox enabled SHALL send `set_as_default_location: true` to `POST /api/workflows/purchase` and refresh cached product, inventory, and shopping queries, while submitting with it disabled SHALL leave `products.default_location_id` unchanged.

When **`Put Away Immediately`** is selected, submitting SHALL create items immediately via `/api/workflows/purchase`, clear manual shopping-list pins and any stale cart entries for that product, and trigger label printing per `label_print_mode`. When **`Add to Cart`** is selected, submitting SHALL stage into `shopping_cart_items` with `details_confirmed = true` (auto-merging into any existing unreviewed `details_confirmed = false` cart entries for the same product by replacing or decrementing their quantity, and pre-populating `Quantity` with the unreviewed count + banner when an unreviewed entry is detected), reset sub-state with a confirmation banner, and keep the scanner open for continuous scanning.

All barcode resolution, Open Facts UPC lookup (OpenFoodFacts, OpenProductsFacts, OpenBeautyFacts, and OpenPetFoodFacts), opt-in LLM classification (`matched_product_id` auto-selection with `"Create new product instead"`), live debounced similar-product suggestions, and required `Category` / `Location` validation for newly created products SHALL apply consistently across both destinations.

#### Scenario: Purchase destination toggle renders Put Away Immediately on the left and Add to Cart on the right
- **WHEN** a user opens `Scan` in `Purchase` mode from any route
- **THEN** the `Purchase destination` radiogroup renders **`Put Away Immediately`** as the first (left) radio option and **`Add to Cart`** as the second (right) radio option

#### Scenario: Opening Scan / Action from Shopping defaults Purchase to Add to Cart
- **WHEN** a user opens `Scan` while on `/shopping`
- **THEN** `Purchase` mode defaults its destination toggle to **`Add to Cart`**, shows the `Going to freezer` placement slot, and keeps the toggle switchable to **`Put Away Immediately`**

#### Scenario: Opening Scan / Action outside Shopping defaults Purchase to Put Away Immediately
- **WHEN** a user opens `Scan` from Inventory or another non-shopping route
- **THEN** `Purchase` mode defaults its destination toggle to **`Put Away Immediately`**, shows the freezer-aware `Location` selector, and keeps the toggle switchable to **`Add to Cart`**

#### Scenario: Scanning a barcode in Add to Cart auto-merges into an unreviewed cart item
- **WHEN** `"Milk, Whole"` is already in `In Cart` with `quantity = 2` and `details_confirmed = false`, and the user scans a barcode for `"Milk, Whole"` in `Scan` (`Purchase` -> `Add to Cart`)
- **THEN** the Purchase form displays a banner indicating `"2 unreviewed in cart"`, pre-fills `Quantity` with `2` (or barcode pack quantity if larger), and submitting atomically replaces or decrements the unreviewed entry and stages the confirmed entry (`details_confirmed = true`) before resetting the scanner for the next scan

#### Scenario: Purchasing a known barcode
- **WHEN** a user scans a known retail barcode in Purchase mode for a product with `disable_due_date = false` and `calculated_due_days = 34` (or `default_due_days = 34`)
- **THEN** the UI proceeds directly to the Confirm & Add step pre-populated with the matched product, variant, default quantity, `Purchased Date` (today), `Due Date` set to `today + 34 days`, and either default `Location` (`Put Away Immediately`) or `Going to freezer` (`Add to Cart`), without calling `/api/upc/lookup` or `/api/upc/classify`

#### Scenario: Scanning a known measured variant barcode pre-fills Item Measurement
- **WHEN** a user scans a known barcode in `Scan -> Purchase` (`Put Away Immediately` or `Add to Cart`) whose product has `use_item_measurements = true` (default unit `ml`) and whose variant has measurement `750 ml`
- **THEN** `Item Measurement` is immediately pre-filled with `750 ml` (using the `variant` fields returned by `POST /api/scan/resolve`, with async fallback once product variants load)
- **AND** entering a price in `Unit` mode calculates and allows submission immediately, while the user can tweak the measurement before submitting

#### Scenario: Switching variants or clearing selection in Scan -> Purchase updates or reverts Item Measurement
- **WHEN** a user is in `Scan -> Purchase` for an existing product with `use_item_measurements = true` (default unit `ml`), switches from a `750 ml` variant to a `1 l` variant, and then switches to an unmeasured variant or clears selection
- **THEN** `Item Measurement` updates to `1 l` and then reverts to `ml` with an empty numeric value
- **AND** manual edits to `Item Measurement` are preserved if the user changes variants afterward

#### Scenario: Unknown barcode LLM match on variable-measurement product pre-fills Item Measurement
- **WHEN** a user scans an unknown retail barcode in `Scan -> Purchase` and UPC+LLM classification matches an existing product with `use_item_measurements = true` while returning measurement `750 ml`
- **THEN** `Item Measurement` is pre-filled with `750 ml` alongside `Variant Measurement` so the user can review, tweak, or submit immediately

#### Scenario: Measured variant on fixed-measurement product keeps Item Measurement hidden in Scan -> Purchase
- **WHEN** a user scans a barcode or selects a measured variant in `Scan -> Purchase` for a product with `use_item_measurements = false`
- **THEN** `Item Measurement` is not populated and the per-item measurement inputs and `Unit` price mode remain hidden

#### Scenario: Purchasing an existing product with disabled due dates hides Due Date
- **WHEN** a user scans a known barcode or selects an existing product in Purchase mode whose `disable_due_date` is `true`
- **THEN** the `Due Date` input is hidden in Confirm & Add and submitting omits `due_on_date` so created or staged items have no due date

#### Scenario: Creating a new product inline with Track due dates disabled
- **WHEN** a user enters Create New Product inside Scanner Purchase mode, unchecks `Track due dates`, and submits
- **THEN** the inline due-mode selector and the item `Due Date` input are hidden immediately and the `new_product` payload sends `disable_due_date: true` without `due_on_date`

#### Scenario: Known barcode scan cancels in-flight lookup and clears stale classification UI
- **WHEN** an unknown barcode lookup or LLM classification is in flight (or its banner/search hits are visible) in Purchase mode and the user scans a barcode that resolves to an existing variant
- **THEN** the UI immediately clears lookup/classification loading indicators, banners, warnings, and search hits, displays Confirm & Add for the matched product and variant, and discards any late response from the earlier lookup or classification request

#### Scenario: Purchasing an unknown barcode
- **WHEN** a user scans an unknown retail barcode in Purchase mode
- **THEN** the system looks up the barcode via UPC lookup (and optional LLM classification), lets the user select or create a product, associates the barcode, and either creates items + triggers label printing (`Put Away Immediately`) or adds the confirmed entry to `In Cart` (`Add to Cart`)

#### Scenario: Loading indicators during unknown barcode lookup and classification
- **WHEN** a user scans an unknown retail barcode in Purchase mode
- **THEN** the UI displays a loading indicator while querying Open Facts (`Looking up barcode in Open Facts...`), immediately displays the source-attributed title banner once returned (e.g., `OpenFoodFacts: Pepsi Cola (67.63 fl oz)` or `OpenBeautyFacts: Paul Mitchell Awapuhi Shampoo (150 ml)`, defaulting to `OpenFoodFacts` when `source` is omitted), and displays a classification loading indicator (`Classifying product...`) while the optional LLM classifier runs in the background before clearing it on completion or failure

#### Scenario: Unknown barcode not found across Open Facts databases
- **WHEN** a user scans an unknown retail barcode in Purchase mode and `/api/upc/lookup` returns `found: false`
- **THEN** the UI displays `"Barcode not found in Open Facts databases. Pick an existing product or create a new one."` and opens the product selection/creation workflow

#### Scenario: Variant name pre-filled from OpenFoodFacts title
- **WHEN** the Open Facts UPC lookup returns a product title (e.g., `"Pepsi Cola"`) for an unknown barcode in Purchase mode
- **THEN** the `Variant name` input in `Variant & Barcode Details` is automatically pre-populated with that title while remaining editable by the user

#### Scenario: LLM measurement pre-fill and persistence in Purchase workflow
- **WHEN** the LLM classifier returns a measurement (`product_value`, `product_unit_type`, `product_unit`) for an unknown barcode in Purchase mode
- **THEN** the collapsible optional measurement fields for both the new product and the variant are pre-populated with that measurement, can be expanded and adjusted or cleared by the user, and are persisted on the created product and variant when confirmed

#### Scenario: Selecting an existing product from Purchase search pre-fills Due Date
- **WHEN** a user searches for or selects an existing product in Purchase mode that has `disable_due_date = false` and a rolling-average or fixed default due days
- **THEN** the `Due Date` input is immediately pre-populated with `today + effectiveDueDays` while remaining editable before confirming

#### Scenario: Unknown barcode auto-selects LLM-matched existing product
- **WHEN** a user scans an unknown retail barcode in Purchase mode and `/api/upc/classify` returns `matched_product_id` for existing product `"Mustard, Dijon"`
- **THEN** the UI automatically selects `"Mustard, Dijon"` in Confirm & Add with the scanned barcode and pre-filled variant name/measurement ready to attach, displays a banner indicating the matched existing product, and provides a `"Create new product instead"` button

#### Scenario: Switching from auto-matched product to Create New
- **WHEN** the Purchase workflow auto-selected an LLM-matched existing product and the user clicks `"Create new product instead"`
- **THEN** the UI switches to the Create New Product form pre-filled with the LLM's suggested `product_name`, `category_id` (if returned), and measurements while preserving the scanned barcode and variant details, resets `Location` to unselected so the user must choose a location before confirming, and resets `Label Mode` to the household `default_label_print_mode` instead of retaining the matched product's mode

#### Scenario: New product in Purchase initializes Label Mode from household default
- **WHEN** the household `default_label_print_mode` is `"none"` (or `"single"`) and a user starts a new product in `Scan -> Purchase` (via unknown barcode scan, unmatched text search, or form reset)
- **THEN** `Label Mode` initializes to `"none"` (or `"single"`), while scanning or selecting an existing product still pre-fills that product's own `label_print_mode`

#### Scenario: Unknown barcode with no LLM match or disabled LLM supports searching or creating
- **WHEN** a user scans an unknown retail barcode in Purchase mode and LLM classification is disabled or returns `matched_product_id: null`
- **THEN** the UI lets the user search existing products by search terms (and displays any fuzzy matches) to attach the barcode to an existing product, or proceed to create a new product

#### Scenario: Typing a new product name in Purchase mode shows live similar products
- **WHEN** a user types a product name in the Purchase Create New form that resembles existing catalog products
- **THEN** the UI displays a debounced list of similar existing products and lets the user click one to switch to that existing product instead of creating a duplicate

#### Scenario: New product without LLM category or default location leaves dropdowns unselected and blocks submission
- **WHEN** a user enters the Purchase Create New Product form (via an unknown barcode when the UPC lookup has no match or LLM classification is disabled/returns `category_id: null`, or via a text search with zero results)
- **THEN** neither `Category` nor `Location` defaults to the first item in its respective dropdown, both display unselected placeholders, and submission is prevented until the user explicitly selects both a `Category` and a `Location`

#### Scenario: New product with LLM-classified category still requires explicit Location selection
- **WHEN** a user scans an unknown barcode in Purchase mode and LLM classification returns a valid `category_id` with `matched_product_id: null`
- **THEN** `Category` is pre-populated with the LLM-classified category (unless the user already manually selected a category while classification was in flight), `Location` remains unselected, and submission remains blocked until the user selects a `Location`

#### Scenario: User-selected category is preserved when LLM classification completes later
- **WHEN** a user manually selects a `Category` in the Purchase Create New Product form while LLM classification is still in flight, and classification later resolves with a different `category_id`
- **THEN** the user's manually selected `Category` is preserved and not overwritten by the late LLM response

#### Scenario: Quantity resets to 1 after submitting a purchase with a custom quantity
- **WHEN** a user purchases a product in Purchase mode with `Quantity` set to `10` (and optionally custom primary/second pack quantities) and submits, and then starts a next purchase for a new product (via an unknown retail barcode or an unmatched text search) or selects an existing product from search results
- **THEN** `Quantity` defaults to `1` (and primary/second pack quantities default to `1`) instead of retaining `10`

#### Scenario: Quantity resets to 1 when starting a new unknown-barcode or text-search purchase before submitting
- **WHEN** a user enters `Quantity` of `10` for a purchase in Purchase mode and then scans a different unknown retail barcode or submits a new unmatched text search without submitting the previous form
- **THEN** `Quantity` resets to `1` for the newly initiated purchase

#### Scenario: Immediate Purchase toggled-on updates existing product default location
- **WHEN** an authenticated user purchases an existing product `"Milk, Whole"` (defaulting to `"Fridge"`) in **`Put Away Immediately`** (via `Scan` or `Add Item`), selects `"Chest Freezer"` as the destination `Location`, enables `"Also set as default location for Milk, Whole"`, and submits
- **THEN** `POST /api/workflows/purchase` receives `set_as_default_location: true`, updates `"Milk, Whole"`'s `default_location_id` to `"Chest Freezer"` in the same transaction as creating the item(s), and refreshes cached product/inventory/shopping queries

#### Scenario: Immediate Purchase toggled-off or matching default leaves default location unchanged
- **WHEN** the chosen `Location` in **`Put Away Immediately`** matches the existing product's `default_location_id`
- **THEN** the `"Also set as default location"` checkbox is hidden
- **AND** when the user selects a different `Location` and leaves the checkbox unchecked before submitting, `products.default_location_id` remains unchanged

#### Scenario: Create New Product in Purchase omits default-location toggle
- **WHEN** the Purchase workflow is in Create New Product mode (`creatingNew = true`)
- **THEN** the `"Also set as default location"` checkbox is not shown because the new product's `Default Location` is already selected directly

### Requirement: Consume and Open workflows with continuous scan and undo
In `Consume` or `Open` mode, scanning an in-stock `Item` QR (`/go/i/:id`) SHALL immediately consume or open the item with continuous scanning, duplicate-scan debounce, and a temporary Undo toast. In `Consume` mode, the scanner SHALL provide a `[ Used | Spoiled ]` disposition toggle mirroring `Purchase` mode's destination toggle—defaulting to `Used`, resetting to `Used` when the scanner closes/reopens, and sending `{ "reason": "used" | "spoiled" }` on scanned `Item` QR consumption and candidate item confirmation (reflected in the confirmation and Undo toast message). In both `Consume` and `Open` modes, each accepted scan SHALL trigger the unified spatial lock-on confirmation and scanner bar icon check alongside the two-note scan chime. Scanning an already-consumed `Item` QR or UUID SHALL NOT overwrite `consumed_on_date` or `consumed_reason` and SHALL display an already-consumed notice naming the item. In `Open` mode, scanning an already-opened `Item` QR or UUID SHALL NOT overwrite `opened_on_date`, SHALL NOT display an "Opened" undo toast, and SHALL display an error message naming the item and its opened date. Scanning a `Product`, `Barcode`, or `Location` SHALL list unconsumed items ordered by soonest `due_on_date` in `Consume` mode, and SHALL list only unopened unconsumed items ordered by soonest `due_on_date` in `Open` mode (displaying an already-opened error message when in-stock items exist but all of them are already opened). Typing a non-barcode product search query SHALL search in-stock products; if multiple in-stock products match, the UI SHALL display a clickable `Matching Products` list (showing each product's name and category) so selecting a product loads its eligible unconsumed items (unopened only in `Open` mode, or an already-opened error if all in-stock items are already opened) into the item selection list; if exactly one in-stock product matches, the UI SHALL load its eligible items directly; if none match, the UI SHALL display a clear no-match status message.

#### Scenario: Continuous item scan with undo
- **WHEN** a user scans `/go/i/<uuid>` for an unconsumed item in Consume mode and taps Undo on the confirmation toast
- **THEN** the item's `consumed_on_date` and `consumed_reason` are cleared and the item returns to available stock

#### Scenario: Marking scanned items spoiled using the Consume disposition toggle
- **WHEN** a user switches the `Consume` mode toggle to `Spoiled` and scans an in-stock item QR (or confirms a candidate item from a product/barcode scan)
- **THEN** the system sends `reason: "spoiled"` to `POST /api/items/:id/consume`, displays a spoiled confirmation toast with `Undo`, and closing/reopening the scanner resets the toggle back to `Used`

#### Scenario: Visual flash accompanies beep on Consume scan
- **WHEN** a user scans a barcode or QR code in `Consume` (or `Open`) mode
- **THEN** the unified spatial lock-on confirmation (or center-reticle fallback) and scanner bar check icon trigger simultaneously with the scan chime without obscuring the viewfinder and clear automatically without blocking subsequent scans

#### Scenario: Scanning an already-consumed item displays already-consumed message with item name
- **WHEN** a user scans `/go/i/<id>` (or item UUID) in Consume mode for an item (e.g., `"Milk, Whole"`) that already has `consumed_on_date` set
- **THEN** the system does not overwrite the item's `consumed_on_date` or `consumed_reason`, does not display a "Consumed" undo toast, and displays a message containing `"Milk, Whole"` stating that it was already consumed

#### Scenario: Scanning an already-opened item in Open mode displays already-opened error with item name
- **WHEN** a user scans `/go/i/<id>` (or item UUID) in `Open` mode for an item (e.g., `"Beans, Black"`) that already has `opened_on_date` set (e.g., `"2026-11-28"`)
- **THEN** the system does not overwrite the item's `opened_on_date`, does not display an "Opened" undo toast, and displays an error message containing `"Beans, Black"` and `"2026-11-28"` stating that it was already opened

#### Scenario: Scanning a product or barcode in Open mode when all in-stock items are already opened
- **WHEN** a user in `Open` mode scans a product QR, scans a retail barcode, or selects a product from search whose in-stock items all already have `opened_on_date` set
- **THEN** the UI does not show an item selection list and displays an error message stating that the product's in-stock item(s) were already opened

#### Scenario: Scanning a product or barcode in Open mode filters out already-opened items
- **WHEN** a user in `Open` mode scans a product QR, scans a retail barcode, or selects a product from search that has both already-opened and unopened in-stock items
- **THEN** the UI lists only the unopened in-stock items (ordered by soonest `due_on_date`, with the soonest-due unopened item pre-selected)

#### Scenario: Unknown barcode in Consume mode
- **WHEN** a user scans an unrecognized retail barcode in Consume mode
- **THEN** the UI offers inline association of that barcode to an existing product without leaving the workflow

#### Scenario: Searching by product name with multiple matching in-stock products
- **WHEN** a user types a product name query (e.g., `"Bagel"`) in `Consume` or `Open` mode that matches multiple in-stock products
- **THEN** the UI displays a clickable `Matching Products` list showing up to 8 matching products with their category names, and clicking a product clears the matching-products list and loads that product's eligible unconsumed items (unopened only in `Open` mode) into the item selection list (with the soonest-due eligible item pre-selected)

#### Scenario: Searching by product name with a single matching in-stock product
- **WHEN** a user types a product name query in `Consume` or `Open` mode that matches exactly one in-stock product
- **THEN** the UI directly loads that product's eligible unconsumed items into the item selection list without requiring an extra product-picker click

#### Scenario: Searching by product name with no matching in-stock products
- **WHEN** a user types a product name query in `Consume` or `Open` mode that matches zero in-stock products
- **THEN** the UI displays a status message indicating no matching in-stock products were found and does not show a product-creation form

### Requirement: Transfer workflow
In `Transfer` mode, the user SHALL scan one or more `Item` QRs, `Product` QRs, or retail UPCs—or search for in-stock products by typing a product name—to stage in-stock items in a visible transfer list, then complete the transfer by scanning or keying in/selecting a destination `Location`. Scanning a `Product` QR SHALL list all in-stock items of that product for multi-select staging, and scanning a UPC SHALL list all in-stock items of that variant for multi-select staging. Typing a non-barcode product search query SHALL search in-stock products; if multiple in-stock products match, the UI SHALL display a clickable `Matching Products` list so selecting a product lists all of its in-stock items for multi-select staging; if exactly one in-stock product matches, the UI SHALL load its in-stock items directly for multi-select staging; if none match, the UI SHALL display a clear no-match status message. Completing the transfer SHALL move all staged items, apply freeze/thaw due-date rules, and clear the list.

#### Scenario: Batch transfer into a freezer location
- **WHEN** a user in Transfer mode scans two in-stock item QRs and then scans a destination location QR with `is_freezer=true`
- **THEN** both items appear in the visible transfer list as they are scanned, and scanning the location QR transfers both items to that location, applies `default_due_days_on_freeze` if configured, clears the transfer list, and displays a confirmation message

#### Scenario: Completing transfer by keying in or selecting a destination location
- **WHEN** a user in Transfer mode has one or more items in the visible transfer list, keys in or selects a destination location in the location selector, and confirms the transfer
- **THEN** all staged items are transferred to the selected destination location, the transfer list is cleared, and a confirmation message is displayed

#### Scenario: Scanning a product QR lists all in-stock items of that product for selection
- **WHEN** a user in Transfer mode scans a product QR (`/go/p/:id`) for a product with multiple in-stock items across variants or locations
- **THEN** the UI displays all in-stock items of that product and lets the user select one or more items to add to the visible transfer list without immediately executing the transfer

#### Scenario: Scanning a retail UPC lists all in-stock items of that variant for selection
- **WHEN** a user in Transfer mode scans a retail UPC associated with Variant A of a product that has in-stock items in both Variant A and Variant B
- **THEN** the UI displays only the in-stock items belonging to Variant A and lets the user select one or more of those items to add to the visible transfer list

#### Scenario: Removing a staged item before completing transfer
- **WHEN** a user removes an item from the visible transfer list and then completes the transfer to a destination location
- **THEN** only the remaining staged items are transferred to the destination location

#### Scenario: Scanning an already-consumed item in Transfer mode displays already-consumed notice
- **WHEN** a user in Transfer mode scans an item QR for an item (e.g., `"Milk, Whole"`) that already has `consumed_on_date` set
- **THEN** the item is not added to the transfer list and the UI displays a message containing `"Milk, Whole"` stating that it was already consumed

#### Scenario: Scanning a location QR with an empty transfer list prompts to scan items first
- **WHEN** a user in Transfer mode scans a destination location QR before any items are in the transfer list
- **THEN** no transfer is executed and the UI prompts the user to scan one or more items first

#### Scenario: Searching by product name with multiple matching in-stock products in Transfer mode
- **WHEN** a user types a product name query in `Transfer` mode that matches multiple in-stock products
- **THEN** the UI displays a clickable `Matching Products` list showing up to 8 matching products with their category names, and clicking a product clears the matching-products list and lists that product's in-stock items for multi-select staging into the transfer list (pre-selecting the first unstaged item)

#### Scenario: Searching by product name with a single matching in-stock product in Transfer mode
- **WHEN** a user types a product name query in `Transfer` mode that matches exactly one in-stock product
- **THEN** the UI directly lists that product's in-stock items for multi-select staging into the transfer list (pre-selecting the first unstaged item)

#### Scenario: Searching by product name with no matching in-stock products in Transfer mode
- **WHEN** a user types a product name query in `Transfer` mode that matches zero in-stock products
- **THEN** the UI displays a status message indicating no matching in-stock products were found

#### Scenario: Scanning an unrecognized numeric barcode in Transfer mode
- **WHEN** a user scans an unrecognized 6–14 digit retail barcode in `Transfer` mode
- **THEN** the UI displays `"Unrecognized barcode or QR code."` instead of performing a product-name text search

### Requirement: Inventory Audit workflow
In `Audit` mode, the user SHALL select, scan, or pre-select a `Location`, scan present items/products, review the reconciliation summary, toggle checkboxes, and apply selected actions in one batch—stamping `consumed_reason = "missing"` on consumed items, applying freeze/thaw due dates on transfers, applying default/rolling-average due dates on created items, and stamping `locations.last_audited_at` even on zero-change clean audits.

#### Scenario: Reconciling a location audit
- **WHEN** a user finishes scanning a location and submits the reconciliation summary (with item changes or with zero discrepancies)
- **THEN** the system atomically applies all selected consume (recording `consumed_reason = "missing"`), transfer (updating freeze/thaw due dates), and create actions, updates `locations.last_audited_at` to the current UTC timestamp, and reports the summary counts

#### Scenario: Opening Scanner directly in Audit mode for a specific location
- **WHEN** a user clicks **Audit** on a location from `/locations` or `/locations/:id`
- **THEN** the shared Scanner opens in `Audit` mode with that location pre-selected and ready for scanning

### Requirement: Automatic camera pause during Purchase lookup and data entry
In the shared `Scan` modal, while `Purchase` mode is active (for both `Put Away Immediately` and `Add to Cart`), when the live camera is enabled and a valid scan transitions into lookup or data entry—resolving a known barcode, product, or item; starting Open Facts / LLM lookup for an unknown numeric retail barcode; entering the Purchase form from search results or unmatched search; or capturing a targeted primary or second barcode inside `Variant & Barcode Details`—the system SHALL immediately lock out further camera frame decoding at scan capture, hold the locked-on viewfinder frame briefly (~220ms) while scan resolution runs in parallel, and then toggle the camera off (stopping the active camera stream and collapsing the viewfinder using the existing camera-off state, with no other UI adjustments) so accidental rescans cannot occur during lookup or data entry.

While the camera is automatically paused during Purchase lookup or data entry, the top scanner entry bar and `Camera` toggle button SHALL remain unchanged and functional so the user can type a barcode or product name or click the `Camera` button to turn the camera back on.

When the user successfully completes and submits the purchase (`Confirm & Add` or `Add to Cart`), the system SHALL automatically turn the camera back on if it was turned off by the purchase scan, ready to scan the next item. If the camera was already off before the purchase scan (such as desktop default or after being manually disabled by the user), completing the purchase SHALL keep the camera off.

If a scan resolution request fails (network or server error), or if purchase validation or submission fails, the system SHALL NOT unexpectedly change camera state (cancelling any pending camera pause and unlocking frame decoding after a failed scan resolution so the camera stays on and the user can retry, and remaining off during a failed form validation or submission while the form stays open).

If the user switches away from an auto-paused `Purchase` form to `Consume`, `Open`, `Transfer`, or `Inventory`, the system SHALL restore the camera (while switching from idle `Purchase` with the camera already active continues preserving the existing camera stream and torch state without restarting).

Automatic camera pause SHALL apply only to `Purchase` mode; `Consume`, `Open`, `Transfer`, and `Inventory` modes SHALL keep the live camera running after scans to support continuous back-to-back scanning.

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
- **WHEN** the camera was automatically paused on an open `Purchase` form and the user switches to `Consume`, `Open`, `Transfer`, or `Inventory`
- **THEN** the camera turns back on automatically
- **AND** when switching from idle `Purchase` (with the camera active) to `Consume`, `Open`, `Transfer`, or `Inventory`, the active camera stream continues uninterrupted without restarting

#### Scenario: Consume, Open, Transfer, and Inventory keep the camera running for mass scanning
- **WHEN** the user is in `Consume`, `Open`, `Transfer`, or `Inventory` mode with the live camera active and scans items, products, barcodes, or locations
- **THEN** the live camera remains on after each scan so back-to-back scanning continues uninterrupted

### Requirement: Spatial viewfinder lock-on feedback across all scan workflows
The live viewfinder SHALL show subtle corner framing guides at rest and trigger an immediate, non-blocking lock-on confirmation on every decoded barcode across all `Scan` modes and `BarcodeScanModal` without a full-frame color wash. When barcode corner coordinates exist, emerald 4-corner L-brackets and a minimal floating checkmark circle SHALL animate over the barcode (expanding thin 1D strips); otherwise, the center reticle SHALL snap to emerald.

#### Scenario: Spatial lock-on frames a 1D retail barcode on multi-barcode packaging
- **WHEN** the live camera decodes a 1D retail barcode with corner coordinates (even as a thin scanline strip) in any scan mode or `BarcodeScanModal`
- **THEN** the coordinates are mapped through the viewfinder's cropped display transform and expanded perpendicular to the barcode's long axis so crisp emerald 4-corner L-brackets and a minimal floating emerald checkmark circle animate directly over that barcode without covering the rest of the video feed

#### Scenario: Spatial lock-on frames a 2D QR code at its detected angle
- **WHEN** the live camera decodes a QR code with corner coordinates in a QR-enabled mode (`Consume`, `Open`, `Transfer`, `Inventory`, or `BarcodeScanModal`)
- **THEN** emerald 4-corner L-brackets and a minimal floating emerald checkmark circle animate directly over the QR code's detected bounds

#### Scenario: Center-reticle fallback when coordinates are unavailable
- **WHEN** a scan succeeds from a live camera decoder without corner coordinates (or via manual/HID entry while the camera is visible)
- **THEN** the viewfinder's center corner-bracket reticle snaps to emerald alongside the minimal floating checkmark circle

#### Scenario: Immediate capture feedback triggers before scan resolution finishes
- **WHEN** the live camera decodes an unrecognized barcode in any scan mode
- **THEN** the spatial lock-on confirmation triggers immediately at decode time (before `/api/scan/resolve` completes), while the workflow banner below separately reports whether the barcode matched or is unrecognized

#### Scenario: Rapid consecutive scans re-trigger cleanly without blocking
- **WHEN** the user scans two different items in quick succession while the first lock-on animation is still playing
- **THEN** the overlay immediately resets and replays the lock-on confirmation on the newly scanned barcode without dropping or delaying the second scan

#### Scenario: Reduced-motion preference uses calm fade transitions
- **WHEN** the user's environment enables `prefers-reduced-motion: reduce`
- **THEN** the lock-on brackets and checkmark appear and clear using a calm opacity fade without spring overshoot scaling

### Requirement: Clean scanner entry bar read confirmation
On any scan or manual barcode submission, the scanner entry bar SHALL avoid rendering double emerald outlines across both the outer form container and text input. Instead, it SHALL briefly swap the leading search icon inside the input to an emerald checkmark icon, and SHALL apply a subtle single-border emerald highlight on the text input only when the live camera viewfinder is hidden.

#### Scenario: Camera-active scan swaps input icon without double green borders
- **WHEN** a barcode scan succeeds while the live camera viewfinder is enabled
- **THEN** the leading search icon inside the scanner input briefly swaps to an emerald checkmark icon, and neither the outer scanner bar form nor the input renders clashing double green rings

#### Scenario: Camera-off or HID scan uses subtle single-border highlight and icon swap
- **WHEN** a barcode is submitted via HID keyboard wedge or manual entry while the live camera viewfinder is hidden
- **THEN** the leading search icon briefly swaps to an emerald checkmark icon and the text input shows a subtle single-border emerald highlight for the confirmation duration

### Requirement: Two-note scan chime and haptic tap
On each accepted scan, the scanner SHALL play a soft, click-free enveloped two-note rising chime using a shared `AudioContext` lifecycle and SHALL trigger a brief haptic vibration pulse when supported by the device browser.

#### Scenario: Accepted scan plays two-note chime and optional haptic pulse
- **WHEN** a barcode or QR scan is accepted (not rejected by duplicate-scan debounce)
- **THEN** the scanner plays an enveloped two-note rising chime without audio click artifacts and invokes a brief vibration pulse if `navigator.vibrate` is available

### Requirement: Brief locked-on hold before standalone barcode modal close
When the standalone `BarcodeScanModal` captures a barcode via the live camera, it SHALL immediately lock out further camera frame decodes and hold the locked-on viewfinder confirmation briefly (~220ms) before closing and returning the captured barcode.

#### Scenario: Standalone barcode modal holds locked-on frame before closing
- **WHEN** a user scans a barcode with the live camera inside `BarcodeScanModal`
- **THEN** further frame decoding stops immediately, the spatial lock-on confirmation remains visible for ~220ms so the user sees which barcode was captured, and the modal then closes with the captured value

### Requirement: Optional Item Name prompt in Purchase and display across scan workflows
In `Scan → Purchase`, the `use_item_names` toggle SHALL never appear when creating a product inline; when selecting an existing product with `use_item_names: true` in direct put-away mode, `Purchase` SHALL show an optional `Item Name` input without forcing entry. `Consume`, `Open`, `Transfer`, and `Audit` workflows SHALL display `item.name` alongside `product_name` in item candidate lists and confirmations when present.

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
- **WHEN** a user scans a product, barcode, or item QR for `"Leftovers"` items named `"Beef Chili"` and `"Chicken Soup"` in `Consume`, `Open`, `Transfer`, or `Audit` mode
- **THEN** candidate rows and scan confirmation banners display each item's `name` alongside `product_name`

### Requirement: Purchase shortcuts endpoint for barcode-less products
The system SHALL expose an authenticated `GET /api/workflows/purchase/shortcuts` endpoint accepting an optional `limit` query parameter (default `8`, integer `1`–`20`, HTTP `400` `"invalid limit"` otherwise) that returns `{ "products": [...] }` containing hydrated `Product` records with zero barcodes across all variants, ordered by recent purchase date, purchase count, and latest item creation, falling back to `use_item_names` and recently created barcode-less products.

#### Scenario: Filtering out products with barcodes across single and multiple variants
- **WHEN** the catalog contains products with zero variants, products with variants that have zero barcodes, a product whose only variant has a barcode, and a multi-variant product where one variant has a barcode and another does not
- **THEN** `GET /api/workflows/purchase/shortcuts` returns only the zero-variant and zero-barcode-variant products and excludes every product with at least one barcode

#### Scenario: Ordering by most recent and frequent purchase activity including consumed history
- **WHEN** barcode-less products have purchase history (including products whose items are all consumed)
- **THEN** `GET /api/workflows/purchase/shortcuts` returns products with purchase history before products with zero items, ordered by most recent purchase date descending, then total purchased item count descending, then latest item `created_at` and `id` descending

#### Scenario: Sparse or empty purchase history fallback
- **WHEN** barcode-less products have zero purchased items
- **THEN** `GET /api/workflows/purchase/shortcuts` orders `use_item_names = true` products ahead of `use_item_names = false` products, then by product `created_at` descending and `id` descending

#### Scenario: Limit query parameter validation and hydration
- **WHEN** a client requests `GET /api/workflows/purchase/shortcuts` with `limit=3`, an omitted `limit`, or an invalid `limit` (`0`, `21`, or `"abc"`)
- **THEN** `limit=3` returns at most 3 hydrated `Product` objects (with `calculated_due_days`, `default_location_id`, `use_item_names`, and category metadata), omitted `limit` defaults to 8, and invalid values return HTTP `400` with `"invalid limit"`

#### Scenario: Unauthenticated request and empty shortcut set
- **WHEN** an unauthenticated client calls `GET /api/workflows/purchase/shortcuts`, or an authenticated client calls it when every product has at least one barcode
- **THEN** the unauthenticated request returns HTTP `401`, and the authenticated empty result returns HTTP `200` with `{ "products": [] }`

### Requirement: Quick Add shortcut chips in Scanner Purchase mode
In `Scan` modal `Purchase` mode, the UI SHALL fetch `GET /api/workflows/purchase/shortcuts?limit=8` and render a compact wrapping `"Quick Add"` chip strip below the scanner bar when idle and non-empty, hiding it cleanly otherwise. Tapping a chip SHALL open `PurchaseItemForm` pre-selected to that product, switching `use_item_names = true` products to `Put Away Immediately` and focusing `Item Name`, and inventory mutations SHALL refresh the shortcut query.

#### Scenario: Displaying Quick Add chips in idle Purchase mode and hiding in other states
- **WHEN** `Scan` is open in idle `Purchase` mode with barcode-less shortcuts returned by the API
- **THEN** the `"Quick Add"` chip strip renders below the scanner bar with wrapping pills truncated cleanly for mobile and desktop viewports, and hides immediately when switching to `Consume`, `Open`, `Transfer`, or `Audit`, or while a lookup, search hit list, selected product, or new-product form is active

#### Scenario: Hiding the Quick Add strip cleanly when no barcode-less products exist
- **WHEN** `Scan` is open in idle `Purchase` mode and `GET /api/workflows/purchase/shortcuts?limit=8` returns `{ "products": [] }`
- **THEN** no `"Quick Add"` heading, container, or extra spacing is rendered below the scanner bar

#### Scenario: Tapping a standard barcode-less shortcut opens PurchaseItemForm pre-selected
- **WHEN** a user taps a shortcut chip for a barcode-less product with `use_item_names = false` (such as `"Bananas"`) in `Purchase` mode
- **THEN** `PurchaseItemForm` opens immediately pre-selected to `"Bananas"` with its default location/freezer state, due date, and label mode populated in the active destination (pausing an active live camera and resuming after submit)

#### Scenario: Tapping a use_item_names shortcut switches to Put Away Immediately and focuses Item Name
- **WHEN** a user in `Purchase` mode with `Add to Cart` selected taps a shortcut chip for a product with `use_item_names = true` (such as `"Leftovers"`)
- **THEN** the Purchase destination switches to `Put Away Immediately`, `PurchaseItemForm` opens pre-selected to `"Leftovers"`, the optional `Item Name` input is displayed and focused for immediate typing, and submitting persists `name` via `POST /api/workflows/purchase` and refreshes `["purchase-shortcuts"]`
