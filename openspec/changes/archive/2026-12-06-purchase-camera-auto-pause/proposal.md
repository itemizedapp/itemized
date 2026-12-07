# Proposal

## Why

In the `Scan` modal's **Purchase** workflow (both **Put Away Immediately** and **Add to Cart**), the live camera stays active after scanning a barcode while Open Facts / LLM lookup runs and while the user fills in quantity, dates, store, price, location/freezer, or new-product fields. On mobile devices where the camera auto-starts, holding or setting down the phone over groceries during data entry causes accidental rescans that disrupt lookups or overwrite form state.

## What Changes

- Automatically toggle the live camera off in the `Scan` modal's **Purchase** mode once a valid scan transitions into lookup or data entry (known barcode/product/item → `Confirm & Add`, unknown numeric retail barcode → Open Facts / LLM lookup and `Create Product`, text/non-numeric search → matching products or `Create Product`, and targeted primary/second barcode scan capture).
- Leave the `Scan` modal's UI and layout completely unchanged: users can still type a barcode or product name into the entry bar at the top of the screen and click the `Camera` button at any time to turn the camera back on.
- Automatically turn the camera back on once the user finishes and submits the purchase (or switches away from an auto-paused Purchase form to another mode), only when the camera was auto-paused by that purchase (preserving camera-off state if the camera was already off before the scan, such as desktop default or manually toggled off).
- Leave **Consume**, **Open**, **Transfer**, and **Inventory** modes unchanged so continuous back-to-back scanning continues working uninterrupted.
- Non-goals: No UI/layout adjustments, no backend/API/database changes, and no changes to `CartReviewModal` (where the camera already starts off by default), `BarcodeScanModal`, or Shopping `Set Location`.

## Capabilities

### New Capabilities
<!-- None; this extends the existing barcode-scanning capability. -->

### Modified Capabilities
- `barcode-scanning`: Add automatic camera pause on valid Purchase scans (entering lookup or data entry) and automatic camera resume upon Purchase completion, scoped strictly to `Purchase` mode while preserving manual entry and `Camera` button control.

## Impact

- Frontend components: `web/src/components/BarcodeScanner.tsx`, `web/src/components/ScannerDrawer.tsx`
- Frontend tests: `web/src/components/Scanner.test.tsx`
- User documentation: `docs/use/barcode-scanning.md` (brief Purchase workflow note)
- Changelog: `changelog.d/Changed/purchase-camera-auto-pause.md`
