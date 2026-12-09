# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Consume and Open workflows with continuous scan and undo
In `Consume` or `Open` mode, scanning an in-stock `Item` QR (`/go/i/:id`) SHALL immediately consume or open the item with continuous scanning, duplicate-scan debounce, and a temporary Undo toast. In both `Consume` and `Open` modes, each accepted scan SHALL trigger the unified spatial lock-on confirmation and scanner bar icon check alongside the two-note scan chime. Scanning an already-consumed `Item` QR or UUID SHALL NOT overwrite `consumed_on_date` and SHALL display an already-consumed notice naming the item. In `Open` mode, scanning an already-opened `Item` QR or UUID SHALL NOT overwrite `opened_on_date`, SHALL NOT display an "Opened" undo toast, and SHALL display an error message naming the item and its opened date. Scanning a `Product`, `Barcode`, or `Location` SHALL list unconsumed items ordered by soonest `due_on_date` in `Consume` mode, and SHALL list only unopened unconsumed items ordered by soonest `due_on_date` in `Open` mode (displaying an already-opened error message when in-stock items exist but all of them are already opened). Typing a non-barcode product search query SHALL search in-stock products; if multiple in-stock products match, the UI SHALL display a clickable `Matching Products` list (showing each product's name and category) so selecting a product loads its eligible unconsumed items (unopened only in `Open` mode, or an already-opened error if all in-stock items are already opened) into the item selection list; if exactly one in-stock product matches, the UI SHALL load its eligible items directly; if none match, the UI SHALL display a clear no-match status message.

#### Scenario: Continuous item scan with undo
- **WHEN** a user scans `/go/i/<uuid>` for an unconsumed item in Consume mode and taps Undo on the confirmation toast
- **THEN** the item's `consumed_on_date` is cleared and the item returns to available stock

#### Scenario: Visual flash accompanies beep on Consume scan
- **WHEN** a user scans a barcode or QR code in `Consume` (or `Open`) mode
- **THEN** the unified spatial lock-on confirmation (or center-reticle fallback) and scanner bar check icon trigger simultaneously with the scan chime without obscuring the viewfinder and clear automatically without blocking subsequent scans

#### Scenario: Scanning an already-consumed item displays already-consumed message with item name
- **WHEN** a user scans `/go/i/<id>` (or item UUID) in Consume mode for an item (e.g., `"Milk, Whole"`) that already has `consumed_on_date` set
- **THEN** the system does not overwrite the item's `consumed_on_date`, does not display a "Consumed" undo toast, and displays a message containing `"Milk, Whole"` stating that it was already consumed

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
