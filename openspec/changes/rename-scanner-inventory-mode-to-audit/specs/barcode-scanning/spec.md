# Spec Delta

## MODIFIED Requirements

### Requirement: Shared live scanner with mode switching
The web application SHALL provide a **`Scan`** modal (replacing `Scan / Action` and `Scan & Action` across triggers and modal headers; bottom-aligned on mobile, middle-aligned on desktop) with a mode switcher (`Purchase`, `Consume`, `Open`, `Transfer`, `Audit`) sharing one live camera stream, torch toggle, lens selector, audio feedback, and keyboard/HID input. Inside the `Scan` modal, inactive mode tabs SHALL remain muted neutral `slate`, while ONLY the active mode tab and its primary workflow submit button SHALL take the mode's semantic hue (`emerald` for `Purchase` and `Apply Reconciliation`, `amber` for `Consume` and `Open`, `indigo` for `Transfer` and `Audit`). The shared scanner text input SHALL use `"Scan barcode or type to search..."` as its default placeholder text without mentioning QR URLs, while continuing to accept scanned/entered barcodes, QR URLs, and product search queries. The camera SHALL auto-start on mobile devices and stay hidden by default on desktop. The modal SHALL stay compact when collapsed—with idle modes that have no mode-specific controls (`Purchase`, `Consume`, `Open`) rendering at the same compact height without extra empty spacing, while modes with default mode-specific controls (`Transfer`, `Audit`) expand to fit those controls—and expand vertically into available viewport height to avoid unnecessary scrolling. When the camera API is unavailable in an insecure HTTP context, the scanner SHALL display an actionable message explaining that live camera scanning requires HTTPS (such as via a reverse proxy). When starting the live camera in a secure context without an explicit lens selection, the scanner SHALL request the rear-facing camera by default and populate the lens selector after camera permission is granted. Duplicate-scan debouncing SHALL treat equivalent leading-zero numeric retail barcode representations (such as 12-digit UPC-A and its 13-digit leading-zero EAN-13 form) as the same physical barcode within the debounce window. Closing the `Scan` modal SHALL reset all transient workflow state (including partially entered form fields, search results, lookup banners and in-flight lookup requests, item selections, unknown-barcode association state, transfer destination, inventory audit progress, status/error messages, and undo toasts) so reopening starts clean, while persisting only the user's last selected scan mode in browser storage so subsequent opens on that browser (including after page reloads) default to the previously chosen mode (falling back to `Purchase` when no valid mode is stored).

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
- **WHEN** a user opens `Scan` in `Purchase` mode (idle, with no lookup banners, search results, or form open) and switches between `Purchase`, `Consume`, and `Open`
- **THEN** no empty workflow container or extra bottom spacing is rendered below the scanner bar in `Purchase` mode, so `Purchase`, `Consume`, and `Open` share the same compact default height, while `Transfer` and `Audit` remain taller only as needed for their default location selector controls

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

### Requirement: Inventory Audit workflow
In `Audit` mode, the user SHALL select, scan, or pre-select a `Location`, scan present items/products, review the reconciliation summary, toggle checkboxes, and apply selected actions in one batch—applying freeze/thaw due dates on transfers, default/rolling-average due dates on created items, and stamping `locations.last_audited_at` even on zero-change clean audits.

#### Scenario: Reconciling a location audit
- **WHEN** a user finishes scanning a location and submits the reconciliation summary (with item changes or with zero discrepancies)
- **THEN** the system atomically applies all selected consume, transfer (updating freeze/thaw due dates), and create actions, updates `locations.last_audited_at` to the current UTC timestamp, and reports the summary counts

#### Scenario: Opening Scanner directly in Audit mode for a specific location
- **WHEN** a user clicks **Audit** on a location from `/locations` or `/locations/:id`
- **THEN** the shared Scanner opens in `Audit` mode with that location pre-selected and ready for scanning
