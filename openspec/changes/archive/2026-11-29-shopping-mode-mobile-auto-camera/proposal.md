# Proposal

## Why

In Shopping Mode on mobile devices, tapping **Scan / Add Item** (during `shopping` phase) or **Scan Location** (during `transferring` phase) opens the scanner with the live camera hidden, forcing an extra tap on the Camera button before scanning. Matching the existing `Scan / Action` behavior—auto-starting the live camera on mobile while keeping it hidden by default on desktop—removes friction during hands-busy grocery shopping and put-away workflows.

## What Changes

- Auto-start the live camera viewfinder by default when opening the Shopping Mode **Scan / Add Item** drawer (`ShoppingPurchaseModal`) on mobile viewports or coarse-pointer touch devices, while keeping the camera hidden by default on non-mobile (desktop) devices.
- Auto-start the live camera viewfinder by default when opening the Shopping Mode **Scan Location** modal (`BarcodeScanModal` in `transferring` phase) on mobile viewports or coarse-pointer touch devices, while keeping the camera hidden by default on non-mobile (desktop) devices.
- Align the **Scan Location QR Code** modal (`BarcodeScanModal`) visually with the **Scan & Add to Cart** modal (`ShoppingPurchaseModal`): full-width bottom-docked sheet on mobile (`rounded-t-2xl`, no outer mobile padding, `max-w-2xl` centered on larger viewports), bordered header bar, `text-base font-semibold` title, optional helper subtitle, and matching `h-5 w-5` close button and body padding.
- Reuse the same mobile detection logic (`max-width: 767px` or `pointer: coarse`) already used by `Scan / Action` (`ScannerDrawer`), preserving the user's ability to toggle the camera off or type/search manually.

## Capabilities

### New Capabilities

### Modified Capabilities
- `shopping-mode`: Require the Shopping Mode **Scan / Add Item** drawer and Transfer Mode **Scan Location** scanner to auto-start the live camera on mobile devices and keep the camera hidden by default on desktop, matching `Scan / Action`, and require **Scan Location** to match the **Scan & Add to Cart** modal layout and typography.

## Impact

- Frontend components:
  - `web/src/components/BarcodeScanner.tsx` (or shared helper) to share `isMobileDevice()` across scanner entry points
  - `web/src/components/ScannerDrawer.tsx` to use the shared `isMobileDevice()` helper
  - `web/src/components/shopping/ShoppingPurchaseModal.tsx` to pass `defaultCameraEnabled={isMobileDevice()}` to `BarcodeScanner`
  - `web/src/components/BarcodeScanModal.tsx` to accept and forward an optional `defaultCameraEnabled` prop and optional `subtitle` prop, and align its modal container/header layout and typography with `ShoppingPurchaseModal`
  - `web/src/pages/ShoppingPage.tsx` to pass `defaultCameraEnabled={isMobileDevice()}` and a Transfer Mode `subtitle` to `BarcodeScanModal`
- Frontend tests: `web/src/pages/ShoppingPage.test.tsx` (verify mobile vs desktop default camera behavior for both **Scan / Add Item** and **Scan Location**, plus **Scan Location** modal presentation).
- No backend, API, or database changes.
