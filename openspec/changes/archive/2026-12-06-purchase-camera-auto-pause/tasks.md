# Tasks

## 1. Scanner Camera Control

- [x] 1.1 Add optional controlled `cameraEnabled?: boolean` and `onCameraEnabledChange?: (enabled: boolean) => void` props to `BarcodeScanner` in `web/src/components/BarcodeScanner.tsx` while keeping uncontrolled `defaultCameraEnabled` behavior and existing UI unchanged; verify via unit tests in `web/src/components/Scanner.test.tsx` covering controlled toggling, uncontrolled fallback, and unchanged `autoFocus={!defaultCameraEnabled}` behavior.

## 2. Purchase Auto-Pause & Resume

- [x] 2.1 Lift `cameraEnabled` state (`useState(() => isMobileDevice())`), `cameraEnabledRef`, and `resumeCameraAfterPurchaseRef` into `ScannerDrawerContent` in `web/src/components/ScannerDrawer.tsx`, wiring controlled props to `<BarcodeScanner>` and implementing `pauseCameraForPurchase`, `restoreCameraAfterPurchase`, and `handleCameraEnabledChange`; verify `Camera` button clicks still toggle the viewfinder and manual disabling clears auto-resume.
- [x] 2.2 Invoke `pauseCameraForPurchase()` strictly in `Purchase` mode when a valid scan enters lookup or data entry (`handlePurchaseScan` for known barcode/product/item, unknown numeric barcode prior to `lookupUpcBarcode`, non-numeric search with matches or unmatched create-new, `applyPurchaseProduct`, and Purchase `scanTarget` primary/second barcode capture) without pausing on `/api/scan/resolve` errors or in `Consume`, `Open`, `Transfer`, or `Inventory`; verify with `ScannerDrawer` tests in `web/src/components/Scanner.test.tsx`.
- [x] 2.3 Invoke `restoreCameraAfterPurchase()` after successful Purchase submission (`Add to Cart` and `Put Away Immediately`) alongside `resetSubState()` and when switching away from an auto-paused Purchase form via the mode switcher (keeping camera off on validation/submit failures or when camera was off prior to the scan, and avoiding stream restarts when switching from idle Purchase); verify with `ScannerDrawer` tests in `web/src/components/Scanner.test.tsx`.
- [x] 2.4 Update the **Purchase** workflow description in `docs/use/barcode-scanning.md` to note that the camera automatically pauses during lookup/data entry and resumes after submission, and verify with `make docs-check`.

## 3. Verification & Changelog

- [x] 3.1 Run frontend verification (`cd web && npm test` and `cd web && npm run build`) and confirm all tests and TypeScript/Vite checks pass.
- [x] 3.2 Run Go verification (`go test ./...`, `go vet ./...`, and `gopls check` on Go files resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), plus `make release-check` and `make docs-check`, confirming zero errors or diagnostics.
- [x] 3.3 Add `changelog.d/Changed/purchase-camera-auto-pause.md` following `.agents/rules/changelog.md` with a concise 1–2 sentence user-facing bullet and verify with `make release-check`.

## Workflow follow-up

- Archive the `purchase-camera-auto-pause` change after implementation, tests, documentation check, and changelog validation are complete.
