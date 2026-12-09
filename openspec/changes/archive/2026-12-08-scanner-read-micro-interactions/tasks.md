# Tasks

## 1. Geometry Projection & Motion Primitives

- [x] 1.1 Create `web/src/components/barcodeOverlay.ts` implementing `object-cover` coordinate projection (for `zxing-wasm` `position` in capture-canvas space and native `BarcodeDetector` `cornerPoints` / `boundingBox` in intrinsic video space), oriented 1D thin-strip expansion with padding and viewport clamping, and `null` fallback for missing/zero-area/out-of-bounds geometry; verify with `web/src/components/barcodeOverlay.test.ts` covering rotated 1D strips, 2D QR quads, cropped portrait/landscape `object-cover` viewports, and degenerate fallbacks.
- [x] 1.2 Add scan lock-on CSS keyframes (4-corner bracket spring/settle, minimal checkmark circle pop, subtle pulse fill) and `@media (prefers-reduced-motion: reduce)` opacity-fade overrides in `web/src/index.css`; verify `npm run build` in `web/` compiles cleanly with the updated stylesheet.

## 2. Unified `BarcodeScanner` Micro-Interactions & Audio/Haptics

- [x] 2.1 Update `web/src/components/BarcodeScanner.tsx` to render an idle corner-bracket reticle in the live viewfinder, extract barcode coordinates from both `BarcodeDetector` and `zxing-wasm`, render crisp emerald 4-corner L-brackets (with contrast drop-shadow) plus a minimal floating emerald checkmark circle on every accepted scan (falling back to snapping the center reticle when coordinates are unavailable), remove the full-frame green wash and double emerald `<form>`/`<input>` borders, swap the leading `Search` icon to an animated emerald `Check` icon (with single-border emerald `<input>` highlight only when the camera is hidden), and support immediate `decodeLocked` frame lockout/hold; verify with `Scanner.test.tsx` cases for spatial lock-on, center-reticle fallback, rapid consecutive re-triggering, and camera-on vs. camera-off scanner bar styling.
- [x] 2.2 Replace the raw 1046Hz sine beep in `web/src/components/BarcodeScanner.tsx` with a soft enveloped two-note rising chime reusing a single `AudioContext` (resumed when suspended) plus a guarded `navigator.vibrate?.(20)` tap; verify in `Scanner.test.tsx` that accepted scans schedule the two-note chime and call `navigator.vibrate` safely without throwing when Web Audio or vibration is unavailable.

## 3. Purchase Auto-Pause & Standalone Modal Capture Hold

- [x] 3.1 Update `web/src/components/ScannerDrawer.tsx` to enable unified scan-read feedback across all modes (removing `flashOnScan={mode === "consume"}`), lock out further camera decodes immediately at `Purchase` scan capture while firing `/api/scan/resolve` in parallel, hold the locked-on viewfinder frame for ~220ms before collapsing the camera via `pauseCameraForPurchase()`, and cancel any pending pause while unlocking decoding if scan resolution fails or the user manually toggles the camera; verify with `Scanner.test.tsx` tests covering `Purchase` 220ms hold, immediate duplicate-decode lockout, and failed-resolve recovery.
- [x] 3.2 Update `web/src/components/BarcodeScanModal.tsx` to lock out further decodes immediately on camera capture and hold the locked-on viewfinder frame for ~220ms before closing and returning the captured barcode (while keeping manual/camera-off submission immediate and cleaning up timers on close); verify with `Scanner.test.tsx` modal capture tests.

## 4. End-to-End Verification & Changelog

- [x] 4.1 Run frontend and Go verification checks: `cd web && npm test && npm run build`, and `go test ./...`, `go vet ./...`, and `gopls check` on Go files, confirming all suites and checks pass cleanly.
- [x] 4.2 Add `changelog.d/Changed/scanner-read-micro-interactions.md` following `.agents/rules/changelog.md` summarizing the unified spatial barcode lock-on, scanner bar check confirmation, two-note chime/haptics, and ~220ms Purchase/modal capture hold, and verify formatting with `make release-check`.
