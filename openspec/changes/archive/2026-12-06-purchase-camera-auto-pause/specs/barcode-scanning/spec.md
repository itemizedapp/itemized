# Spec Delta

## ADDED Requirements

### Requirement: Automatic camera pause during Purchase lookup and data entry
In the shared `Scan` modal, while `Purchase` mode is active (for both `Put Away Immediately` and `Add to Cart`), when the live camera is enabled and a valid scan transitions into lookup or data entry—resolving a known barcode, product, or item; starting Open Facts / LLM lookup for an unknown numeric retail barcode; entering the Purchase form from search results or unmatched search; or capturing a targeted primary or second barcode inside `Variant & Barcode Details`—the system SHALL automatically toggle the camera off (stopping the active camera stream and collapsing the viewfinder using the existing camera-off state, with no other UI adjustments) so accidental rescans cannot occur during lookup or data entry.

While the camera is automatically paused during Purchase lookup or data entry, the top scanner entry bar and `Camera` toggle button SHALL remain unchanged and functional so the user can type a barcode or product name or click the `Camera` button to turn the camera back on.

When the user successfully completes and submits the purchase (`Confirm & Add` or `Add to Cart`), the system SHALL automatically turn the camera back on if it was turned off by the purchase scan, ready to scan the next item. If the camera was already off before the purchase scan (such as desktop default or after being manually disabled by the user), completing the purchase SHALL keep the camera off.

If a scan resolution request fails (network or server error), or if purchase validation or submission fails, the system SHALL NOT unexpectedly change camera state (remaining on after a failed scan resolution so the user can retry, and remaining off during a failed form validation or submission while the form stays open).

If the user switches away from an auto-paused `Purchase` form to `Consume`, `Open`, `Transfer`, or `Inventory`, the system SHALL restore the camera (while switching from idle `Purchase` with the camera already active continues preserving the existing camera stream and torch state without restarting).

Automatic camera pause SHALL apply only to `Purchase` mode; `Consume`, `Open`, `Transfer`, and `Inventory` modes SHALL keep the live camera running after scans to support continuous back-to-back scanning.

#### Scenario: Known barcode scan in Purchase pauses camera and resumes after submission
- **WHEN** the user is in `Purchase` mode (`Put Away Immediately` or `Add to Cart`) with the live camera active and scans a known barcode (or product/item QR) that opens `Confirm & Add`
- **THEN** the camera is immediately toggled off (stopping the video stream and collapsing the viewfinder with no other UI changes)
- **AND** after the user finishes data entry and submits the purchase, the camera automatically turns back on ready for the next scan

#### Scenario: Unknown retail barcode scan in Purchase pauses camera before lookup and resumes after creation
- **WHEN** the user is in `Purchase` mode with the live camera active and scans an unknown numeric retail barcode
- **THEN** the camera is toggled off as soon as Open Facts / LLM lookup and `Create Product` begin, preventing accidental rescans while lookup runs or while the user fills in fields
- **AND** after the user completes and submits the purchase, the camera automatically turns back on

#### Scenario: Manual entry and Camera toggle remain usable while paused in Purchase
- **WHEN** the camera has been automatically paused on the Purchase lookup or data entry screen
- **THEN** the user can type a barcode or product name in the top scanner entry bar or click the `Camera` button to turn the camera back on
- **AND** scanning a replacement barcode or targeting primary/second barcode capture in `Variant & Barcode Details` turns the camera back off again until the purchase is submitted

#### Scenario: Completing a purchase when the camera was already off keeps the camera off
- **WHEN** the user is in `Purchase` mode with the camera already off (such as on desktop by default or after manually toggling the camera off), enters or scans a barcode manually, and submits the purchase
- **THEN** the camera remains off after the purchase finishes

#### Scenario: Failed scan resolution or failed purchase submit preserves expected camera state
- **WHEN** a scan resolution request fails in `Purchase` mode while the camera is active
- **THEN** the camera stays on so the user can retry scanning
- **AND** when purchase validation or submission fails after the camera was paused, the camera remains off while the user corrects and resubmits the form

#### Scenario: Switching modes restores an auto-paused camera without disturbing idle mode switches
- **WHEN** the camera was automatically paused on an open `Purchase` form and the user switches to `Consume`, `Open`, `Transfer`, or `Inventory`
- **THEN** the camera turns back on automatically
- **AND** when switching from idle `Purchase` (with the camera active) to `Consume`, `Open`, `Transfer`, or `Inventory`, the active camera stream continues uninterrupted without restarting

#### Scenario: Consume, Open, Transfer, and Inventory keep the camera running for mass scanning
- **WHEN** the user is in `Consume`, `Open`, `Transfer`, or `Inventory` mode with the live camera active and scans items, products, barcodes, or locations
- **THEN** the live camera remains on after each scan so back-to-back scanning continues uninterrupted
