# Tasks

## 1. Device-local scanner camera preference

- [x] 1.1 Create `web/src/utils/scannerPreferences.ts` exporting `SCANNER_CAMERA_DEFAULT_STORAGE_KEY` (`"itemized.scannerCameraDefault"`), `ScannerCameraDefault` (`"auto" | "on" | "off"`), `isMobileDevice()`, `readScannerCameraDefault()`, `writeScannerCameraDefault()`, and `shouldAutoStartCamera()`, and re-export `isMobileDevice` from `web/src/components/BarcodeScanner.tsx` so existing imports remain compatible. Verify safe fallback to `"auto"` when storage is empty, invalid, or unavailable.
- [x] 1.2 Replace direct `isMobileDevice()` auto-start checks with `shouldAutoStartCamera()` in `web/src/components/ScannerDrawer.tsx`, `web/src/pages/ShoppingPage.tsx` (`Put Away → Set Location`), and `web/src/components/products/VariantModal.tsx` (camera init, `defaultCameraEnabled`, `autoFocus`, and per-row scan button target handler), keeping the manual `Camera` button usable on all devices.
- [x] 1.3 Add the device-local **Scanner Camera** (`Auto | On | Off`, 3-column `radiogroup` labeled as *This device only*) to `web/src/components/settings/AccountPreferencesPanel.tsx` below **Quick Actions**, persisting `"auto" | "on" | "off"` directly to `localStorage` without calling `/api/auth/account` and working identically in local auth, Demo Mode, and Home Assistant mode.
- [x] 1.4 Add Vitest coverage in `web/src/pages/SettingsPage.test.tsx`, `web/src/components/products/VariantModal.test.tsx`, and `web/src/pages/ShoppingPage.test.tsx` verifying `Scanner Camera` (`Auto | On | Off`) persistence/fallback, Demo Mode and Home Assistant mode editability, no `/api/auth/account` call, desktop auto-start when set to `On`, and mobile camera suppression with input focus and working manual `Camera` toggle when set to `Off`.

## 2. Hardware scanner focus lifecycle

- [x] 2.1 Update `web/src/components/BarcodeScanner.tsx` to use `React.forwardRef` and expose `BarcodeScannerHandle` (`{ focusInput: () => void }`) targeting the barcode/search `<input>`, keeping `autoFocus={!defaultCameraEnabled}` on initial mount.
- [x] 2.2 In `web/src/components/ScannerDrawer.tsx`, hold a ref to `BarcodeScanner` and add `focusScannerInputIfCameraOff()` (guarded by `!cameraEnabledRef.current && !resumeCameraAfterPurchaseRef.current`, scheduled via `requestAnimationFrame` and cleaned up on unmount), invoking it after `submitPurchase` (`immediate` and `cart`), `applyCandidateItems`, `addCandidatesToTransfer`, `executeTransfer`, `applyInventoryAudit`, and mode tab switches while leaving `use_item_names` Quick Add chip `Item Name` focus intact.
- [x] 2.3 Add Vitest tests in `web/src/components/Scanner.test.tsx` verifying that setting `Scanner Camera` to `On` auto-starts the camera on desktop, that setting `Scanner Camera` to `Off` keeps mobile camera off and focuses the input on open, that focus returns after workflow submits and mode switches while camera is off, and that `use_item_names` Quick Add chips still keep focus on `Item Name`.

## 3. Sticky modal action footers

- [x] 3.1 Extend `web/src/components/shopping/PurchaseItemForm.tsx` with optional `formId?: string` and `hideSubmit?: boolean` (default `false` so standalone callers and `PurchaseItemForm.test.tsx` remain unchanged), rendering `id={formId}` on `<form>` and omitting the bottom action block when `hideSubmit` is `true`.
- [x] 3.2 Add pinned non-scrolling footers (`shrink-0 border-t ...` below the `flex-1 overflow-y-auto` body) in `web/src/components/ScannerDrawer.tsx` (`data-testid="scanner-modal-footer"`, omitted in idle `Purchase`, `Consume`, `Open`, and pre-review `Audit` states so compact idle height is preserved), `web/src/components/products/AddItemModal.tsx` (`data-testid="add-item-modal-footer"`), and `web/src/components/shopping/CartReviewModal.tsx` (`data-testid="cart-review-modal-footer"` for both single-item and queue modes). Confirm `<button type="submit" form="...">` triggers `onSubmit` cleanly in Vitest/jsdom (adding a `formRef.requestSubmit()` fallback if jsdom requires it).
- [x] 3.3 Update and add Vitest tests in `web/src/components/Scanner.test.tsx`, `web/src/components/shopping/CartReviewModal.test.tsx`, and `web/src/components/shopping/PurchaseItemForm.test.tsx` (plus `AddItemModal` coverage in `web/src/pages/ProductDetailPage.test.tsx`) verifying pinned footer placement outside the scrollable body, idle `Scan` footer omission, and successful submission via the pinned footer buttons.

## 4. Documentation

- [x] 4.1 Update `docs/use/barcode-scanning.md`, `docs/configure/settings.md`, and `docs/configure/accounts-and-sso.md` to document the device-local **Scanner Camera** preference (`Auto` | `On` | `Off`), automatic input focus/return for USB/Bluetooth HID scanners, and sticky confirmation footers.

## 5. Verification and changelog

- [x] 5.1 Run `npm --prefix web test`, `go test ./...`, `go vet ./...`, `gopls check` on Go files, `make docs-build` (without regenerating screenshots), and `make build`, fixing any reported failures or diagnostics.
- [x] 5.2 Add changelog fragment `changelog.d/Added/hardware-scanner-workflow.md` following `.agents/rules/changelog.md` describing the device-local **Scanner Camera** setting, HID input focus return, and pinned modal action footers.
