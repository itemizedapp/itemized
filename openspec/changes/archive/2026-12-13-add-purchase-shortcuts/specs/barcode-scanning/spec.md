## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Shared live scanner with mode switching
The web application SHALL provide a **`Scan`** modal (replacing `Scan / Action` and `Scan & Action` across triggers and modal headers; bottom-aligned on mobile, middle-aligned on desktop) with a mode switcher (`Purchase`, `Consume`, `Open`, `Transfer`, `Audit`) sharing one live camera stream, torch toggle, lens selector, audio feedback, and keyboard/HID input. Inside the `Scan` modal, inactive mode tabs SHALL remain muted neutral `slate`, while ONLY the active mode tab and its primary workflow submit button SHALL take the mode's semantic hue (`emerald` for `Purchase` and `Apply Reconciliation`, `amber` for `Consume` and `Open`, `indigo` for `Transfer` and `Audit`). The shared scanner text input SHALL use `"Scan barcode or type to search..."` as its default placeholder text without mentioning QR URLs, while continuing to accept scanned/entered barcodes, QR URLs, and product search queries. The camera SHALL auto-start on mobile devices and stay hidden by default on desktop. The modal SHALL stay compact when collapsed—with idle `Consume`, `Open`, and empty-shortcut `Purchase` rendering at the same compact height without extra empty spacing, while idle `Purchase` with barcode-less shortcuts expands only for its compact `Quick Add` strip and `Transfer`/`Audit` expand for their default location controls—and expand vertically into available viewport height to avoid unnecessary scrolling. When the camera API is unavailable in an insecure HTTP context, the scanner SHALL display an actionable message explaining that live camera scanning requires HTTPS (such as via a reverse proxy). When starting the live camera in a secure context without an explicit lens selection, the scanner SHALL request the rear-facing camera by default and populate the lens selector after camera permission is granted. Duplicate-scan debouncing SHALL treat equivalent leading-zero numeric retail barcode representations (such as 12-digit UPC-A and its 13-digit leading-zero EAN-13 form) as the same physical barcode within the debounce window. Closing the `Scan` modal SHALL reset all transient workflow state (including partially entered form fields, search results, lookup banners and in-flight lookup requests, item selections, unknown-barcode association state, transfer destination, inventory audit progress, status/error messages, and undo toasts) so reopening starts clean, while persisting only the user's last selected scan mode in browser storage so subsequent opens on that browser (including after page reloads) default to the previously chosen mode (falling back to `Purchase` when no valid mode is stored).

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
- **WHEN** a user opens `Scan` on a mobile viewport or coarse-pointer touch device
- **THEN** the live camera viewfinder is enabled by default without requiring an extra tap on the Camera button, and the user can still toggle it off

#### Scenario: Camera stays hidden by default on desktop
- **WHEN** a user opens `Scan` on a desktop viewport
- **THEN** the live camera viewfinder remains hidden by default until the user clicks the Camera button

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
