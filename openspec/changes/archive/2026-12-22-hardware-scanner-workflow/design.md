# Design

## Context

See `proposal.md` for motivation and issue #77 context. In the current frontend:

- `isMobileDevice()` is defined in `web/src/components/BarcodeScanner.tsx` and called directly by `ScannerDrawer.tsx`, `VariantModal.tsx` (camera init, `defaultCameraEnabled`, `autoFocus`, and per-row scan target click), and `ShoppingPage.tsx` (`Put Away → Set Location`).
- `BarcodeScanner.tsx` sets `autoFocus={!defaultCameraEnabled}` on mount only, with no imperative handle for callers to return focus to the input after submitting a workflow or switching modes.
- `ScannerDrawer.tsx`, `AddItemModal.tsx`, and `CartReviewModal.tsx` all share the `flex max-h-[92dvh] flex-col` modal shell and render `PurchaseItemForm` inside the `flex-1 overflow-y-auto` body, so primary submit buttons sit inside the scrolling region.

## Goals / Non-Goals

**Goals:**
- Provide a single device-local `localStorage` preference (`Auto` | `On` | `Off`) shared across every auto-starting scanner surface without pulling `zxing-wasm` into the Settings bundle.
- Keep bulk HID keyboard-wedge scanning seamless: focus on open when camera is off, and automatically return focus to the scanner input after submitting a workflow or switching modes while the camera is off.
- Pin primary workflow actions into a non-scrolling modal footer across `Scan`, `AddItemModal`, and `CartReviewModal` while keeping idle `Scan` compact.

**Non-Goals:**
- Syncing the camera preference to the user's server account (a primary tablet/desktop may use a hardware scanner while a phone uses its camera).
- Remembering the last ad-hoc toggle of the in-modal `Camera` button (temporarily toggling the camera on/off should not silently alter the device's default).
- Any backend, API, database, or environment variable changes.

## Decisions

### 1. Shared device-local scanner preference module
Create `web/src/utils/scannerPreferences.ts` exporting:
- `SCANNER_CAMERA_DEFAULT_STORAGE_KEY = "itemized.scannerCameraDefault"`
- `ScannerCameraDefault = "auto" | "on" | "off"`
- `isMobileDevice(): boolean` (moved from `BarcodeScanner.tsx`, which re-exports it for backwards compatibility)
- `readScannerCameraDefault(): ScannerCameraDefault` (wrapped in `try/catch`, accepts `"auto" | "on" | "off"`, returns `"auto"` if missing/invalid/unavailable)
- `writeScannerCameraDefault(pref: ScannerCameraDefault): void` (wrapped in `try/catch`)
- `shouldAutoStartCamera(): boolean` (`const pref = readScannerCameraDefault(); return pref === "on" ? true : pref === "off" ? false : isMobileDevice();`)

*Why a separate module:* Importing a constant/helper directly into `AccountPreferencesPanel.tsx` avoids pulling `BarcodeScanner.tsx` and its `zxing-wasm` dependency into the Settings code path.

*Call sites updated from `isMobileDevice()` to `shouldAutoStartCamera()`:*
- `ScannerDrawer.tsx` (`cameraEnabled` state initializer and `defaultCameraEnabled` prop)
- `ShoppingPage.tsx` (`Put Away → Set Location` `defaultCameraEnabled` prop)
- `VariantModal.tsx` (`cameraEnabled` state initializer, `defaultCameraEnabled` prop, `autoFocus` on the variant name input when `!shouldAutoStartCamera()`, and per-row scan button click at line ~567 so targeting a row auto-enables the camera according to `shouldAutoStartCamera()`—always enabling for `On`, mobile-only for `Auto`, never forcing for `Off`—while still allowing the manual `Camera` toggle)

### 2. Settings UI in `AccountPreferencesPanel.tsx`
Add a **Scanner Camera** row below **Quick Actions** in the preferences `<section>` with a `border-t border-slate-200 pt-4 dark:border-slate-800` divider:
- Clear copy noting `"This device only"` and Bluetooth/USB hardware barcode scanners while explaining `Auto` (on for mobile, off for desktop), `On` (always on), and `Off` (always off), and stating the manual `Camera` button stays available.
- `role="radiogroup" aria-label="Scanner camera"` 3-column segmented control (`inline-grid grid-cols-3`, matching `Appearance`) with `Auto`, `On`, and `Off`.
- Reads initial value via `readScannerCameraDefault()`, writes via `writeScannerCameraDefault()`, and calls `onFlash(...)`. Never hits `/api/auth/account`, so it works identically in local auth, Home Assistant mode, and Demo Mode.

### 3. Imperative focus handle and post-action focus return
Convert `BarcodeScanner` to `React.forwardRef<BarcodeScannerHandle, BarcodeScannerProps>` with:
- `export interface BarcodeScannerHandle { focusInput: () => void }`
- Internal `inputRef = useRef<HTMLInputElement | null>(null)` wired to the barcode/search `<input>`.
- `useImperativeHandle` exposing `focusInput: () => inputRef.current?.focus()`.

Initial open focus continues to use `autoFocus={!defaultCameraEnabled}`, which automatically covers desktop with `Auto` and all devices with `Off`—and naturally skips input auto-focus when `On` starts the camera on desktop—because `defaultCameraEnabled` is `shouldAutoStartCamera()`.

In `ScannerDrawer.tsx`, hold `scannerRef = useRef<BarcodeScannerHandle | null>(null)` and add:
```ts
const focusScannerInputIfCameraOff = () => {
  if (cameraEnabledRef.current || resumeCameraAfterPurchaseRef.current) return;
  window.requestAnimationFrame(() => {
    scannerRef.current?.focusInput();
  });
};
```
Call `focusScannerInputIfCameraOff()` after:
- `submitPurchase` succeeds (both `immediate` and `cart`)
- `applyCandidateItems` succeeds (`consume` / `open`)
- `addCandidatesToTransfer` and `executeTransfer` succeed (`transfer`)
- `applyInventoryAudit` succeeds (`inventory`)
- Switching mode tabs in the header (`onModeChange`) when the camera is off and not auto-resuming

*Guard:* Do NOT call `focusScannerInputIfCameraOff()` when opening a form (such as selecting a product or tapping a Quick Add chip), so `use_item_names` Quick Add chips continue focusing `itemNameInputRef.current?.focus()` undisturbed.

### 4. Sticky modal action footer across shared purchase modals
Extend `PurchaseItemFormProps` with:
- `formId?: string` — passed to `<form id={formId} ...>`
- `hideSubmit?: boolean` (default `false`) — when `true`, omits the bottom `{footer ? footer : <button type="submit">...}` block so callers can render the action in a pinned modal footer. Standalone consumers and `PurchaseItemForm.test.tsx` keep the default inline submit button unchanged.

Render a pinned footer `<div data-testid="...-modal-footer" className="shrink-0 border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-950">` as a direct flex child below the `flex-1 overflow-y-auto` body:
- `ScannerDrawer.tsx` (`data-testid="scanner-modal-footer"`):
  - `mode === "purchase" && (purchaseProduct || creatingNew)`: emerald `<button type="submit" form={SCANNER_PURCHASE_FORM_ID} ...>` (`Confirm & Add (N)` / `Add to Cart (N)`).
  - `(mode === "consume" || mode === "open") && candidateItems.length > 0`: amber `Apply {mode} (N)`.
  - `mode === "transfer"`: if `candidateItems.length > 0`, indigo `Add to Transfer List (N)`; otherwise indigo `Complete Transfer (N)` (disabled when `transferItems.length === 0 || !transferDest`, matching current presence).
  - `mode === "inventory" && invSummary`: emerald `Apply Reconciliation`.
  - All other states (idle `Purchase`, `Consume`, `Open`, pre-review `Audit`): omit the footer entirely so compact idle height is unchanged.
- `AddItemModal.tsx` (`data-testid="add-item-modal-footer"`): indigo `<button type="submit" form={ADD_ITEM_FORM_ID} ...>` (`Add Item` / `Add N Items` / `Adding...`).
- `CartReviewModal.tsx` (`data-testid="cart-review-modal-footer"`): single-item `<button type="submit" form={CART_REVIEW_FORM_ID} ...>` or queue-mode `Skip` + `Save & Next` row matching existing button styling.

## Risks / Trade-offs

- **jsdom `<button type="submit" form="...">` handling** → Older jsdom versions can fail to associate external submit buttons with React's `onSubmit`. During implementation, verify in Vitest across `Scanner.test.tsx`, `AddItemModal`, and `CartReviewModal`; if jsdom does not fire `onSubmit`, attach a `formRef` / `requestSubmit()` handler cleanly while preserving native `type="submit"` and `form={id}` semantics.
- **`VariantModal` per-row scan button forcing camera open** → Line ~567 previously ran `if (isMobileDevice()) setCameraEnabled(true);`. Changing this to `if (shouldAutoStartCamera()) setCameraEnabled(true);` prevents hardware-scanner users from unexpectedly activating the camera when tapping the target-row button, while the top `Camera` button still enables it on demand.
- **Mobile keyboard popping up when input auto-focuses** → This is intentional and only happens when the user explicitly sets `Scanner Camera = Off` (or on desktop with `Auto`); users on touch devices without a hardware scanner stay on `Auto` (the default), preserving current behavior.
- **Focus race on `requestAnimationFrame` vs component unmount** → Guard with optional chaining (`scannerRef.current?.focusInput()`), and cancel any queued frame on unmount if needed so closed modals do not trigger errors in tests or strict mode.
