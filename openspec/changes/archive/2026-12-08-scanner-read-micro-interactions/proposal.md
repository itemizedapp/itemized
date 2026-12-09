# Proposal

## Why

Successful barcode reads currently trigger a flat, full-frame green wash (`bg-emerald-400/45 ring-4 ring-inset ring-emerald-300`), clashing double green outlines on the scanner bar `<form>` and `<input>`, a raw single-tone 1046Hz sine beep, and a Consume-only visual flash flag. This makes successful scans look muddy, fails to show which barcode was actually read on multi-barcode packages, and leaves `Purchase`, `Open`, `Transfer`, `Inventory`, and standalone barcode capture modals without tactile visual feedback.

## What Changes

- Replace the full-frame green viewfinder wash and double-bordered scanner bar flash with crisp, unified scan-read micro-interactions across all `Scan` modes (`Purchase`, `Consume`, `Open`, `Transfer`, `Inventory`) and `BarcodeScanModal`.
- Add subtle idle corner-bracket framing guides inside the live camera viewfinder.
- Capture detected barcode corner coordinates from `zxing-wasm` (`position`) and native `BarcodeDetector` (`cornerPoints` / `boundingBox`), project them through the `<video>` `object-cover` crop and scale, expand thin 1D barcode strips into clean framing boxes, and animate crisp emerald 4-corner L-brackets (with contrast drop-shadow) plus a minimal floating emerald checkmark circle over the scanned barcode—falling back cleanly to snapping the center reticle when coordinates are unavailable or on manual/HID entry.
- Clean up top scanner bar feedback by removing the outer `<form>` green ring and `<input>` background wash, briefly swapping the left `Search` icon to an animated emerald `Check` icon, and applying a subtle single-border emerald highlight on `<input>` only when the camera is hidden.
- Replace the raw single-tone beep with a soft, click-free enveloped two-note rising chime (reusing a single `AudioContext`) alongside a short `navigator.vibrate(20)` haptic tap where supported.
- Hold the locked-on viewfinder frame briefly (~220ms) before collapsing the camera on `Purchase` auto-pause and before closing `BarcodeScanModal`, while locking out further frame decodes immediately at capture and letting `/api/scan/resolve` run in parallel with zero added API latency.
- Respect `prefers-reduced-motion: reduce` with calm opacity fade transitions.

## Capabilities

### New Capabilities
<!-- None; all changes extend or refine the existing barcode-scanning capability. -->

### Modified Capabilities
- `barcode-scanning`: Replace the Consume-only visual flash with unified spatial scan-read micro-interactions across all scan modes and `BarcodeScanModal`, add a brief (~220ms) locked-on frame hold with immediate decode lockout before `Purchase` auto-pause collapses the camera, and refine audio/haptic/bar feedback.

## Impact

- **Frontend components**: `web/src/components/BarcodeScanner.tsx`, `web/src/components/ScannerDrawer.tsx`, `web/src/components/BarcodeScanModal.tsx`, new geometry/projection helper (`web/src/components/barcodeOverlay.ts`), and `web/src/index.css`.
- **Tests**: `web/src/components/Scanner.test.tsx` and new unit tests for overlay geometry projection.
- **Backend / API / DB**: None (purely client-side UI, audio/haptics, and camera lifecycle timing).
