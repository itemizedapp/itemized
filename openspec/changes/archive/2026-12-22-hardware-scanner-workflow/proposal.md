# Proposal

## Why

Users bulk-scanning inventory with Bluetooth or USB HID handheld barcode scanners (which behave like keyboards, typing the barcode and pressing `Enter`) hit three avoidable friction points today (reported in GitHub issue #77):

1. On mobile, tablet, and coarse-pointer devices, `isMobileDevice()` unconditionally auto-starts the on-device camera and disables `autoFocus` on the barcode input.
2. Completing a scan action (`Confirm & Add`, `Add to Cart`, `Apply consume` / `Apply open`, `Complete Transfer`, `Apply Reconciliation`) drops keyboard focus to `document.body` instead of returning focus to the scanner input for the next HID scan.
3. The primary action button (`Confirm & Add` / `Add to Cart`) sits at the bottom of the scrolling form body inside the modal, requiring users to scroll down to confirm on every item.

## What Changes

- **Device-local Scanner Camera preference (`Auto` | `On` | `Off`)**: Add a **Scanner Camera** segmented control in **Settings → Account & Preferences**, clearly labeled as applying to *this device only* and stored in browser `localStorage` (`itemized.scannerCameraDefault` as `"auto" | "on" | "off"`, defaulting to `"auto"`): **`Auto`** (on for mobile, off for desktop), **`On`** (always on), and **`Off`** (always off). Keep the manual `Camera` toggle button available in a pinch. Apply the preference consistently across all auto-starting scanner surfaces (`Scan`, `VariantModal`, and Shopping `Put Away → Set Location`), including in Demo Mode and Home Assistant auth mode.
- **Auto-focus and post-action focus return for HID scanners**: Whenever a scanner modal opens with the camera hidden by default, auto-focus the barcode/search input. In `Scan`, after submitting a workflow action (`Purchase`, `Consume`, `Open`, `Transfer`, `Audit`) or switching modes while the live camera is off (and not auto-resuming), automatically return focus to the shared barcode/search input—without interfering with `Item Name` focus when selecting a `use_item_names` Quick Add chip.
- **Sticky modal action footers**: Pin primary submit/confirmation actions into a fixed footer outside the scrollable modal body across active `Scan` workflows (`Purchase`, `Consume`/`Open` candidate selection, `Transfer`, and `Audit` reconciliation), `AddItemModal`, and `CartReviewModal`. Omit the footer in idle `Scan` states so idle compact height is preserved.
- **User documentation**: Update `docs/use/barcode-scanning.md`, `docs/configure/settings.md`, and `docs/configure/accounts-and-sso.md` to cover the device-local **Scanner Camera** setting and hardware scanner workflow.

## Capabilities

### New Capabilities
<!-- None; this extends existing scanning, settings, variant, and shopping capabilities. -->

### Modified Capabilities
- `barcode-scanning`: Honor the device-local `Scanner Camera` preference for auto-start and initial input focus, return focus to the scanner input after workflow actions and mode switches when the camera is off, and pin active primary workflow actions in a sticky modal footer outside the scrollable body.
- `web-ui`: Add the device-local **Scanner Camera** preference (`Auto` | `On` | `Off`) to **Settings → Account & Preferences** (working identically in local, Demo Mode, and Home Assistant modes), and pin primary footer actions outside the scrollable body in `AddItemModal` and `CartReviewModal`.
- `variant-and-barcode-management`: Qualify `Add Variant` camera auto-start to honor the device-local `Scanner Camera` preference (`Auto`, `On`, or `Off`, with manual `Camera` toggle still available).
- `shopping-mode`: Qualify camera auto-start in Shopping Mode scanners (`Scan to Cart` and `Put Away → Set Location`) to honor the device-local `Scanner Camera` preference (`Auto`, `On`, or `Off`).

## Impact

- **Frontend (`web/src/`)**: New shared helper `web/src/utils/scannerPreferences.ts`; updates to `AccountPreferencesPanel.tsx`, `BarcodeScanner.tsx`, `ScannerDrawer.tsx`, `PurchaseItemForm.tsx`, `AddItemModal.tsx`, `CartReviewModal.tsx`, `VariantModal.tsx`, `ShoppingPage.tsx`, and their Vitest test suites.
- **Docs (`docs/`)**: `docs/use/barcode-scanning.md`, `docs/configure/settings.md`, `docs/configure/accounts-and-sso.md`.
- **Backend / Schema / Env**: None. No Go API, SQLite schema, or environment variable changes.
