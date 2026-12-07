# Design

## Context

See [proposal.md](./proposal.md) for motivation and [specs/barcode-scanning/spec.md](./specs/barcode-scanning/spec.md) for the behavioral contract.

Currently:
- `BarcodeScanner` (`web/src/components/BarcodeScanner.tsx`) owns `cameraEnabled` internally via `useState(defaultCameraEnabled)`. Other callers (`CartReviewModal`, `BarcodeScanModal`, Shopping `Set Location`) rely on this uncontrolled behavior.
- `ScannerDrawerContent` (`web/src/components/ScannerDrawer.tsx`) mounts a single persistent `<BarcodeScanner>` shared across all 5 modes (`purchase`, `consume`, `open`, `transfer`, `inventory`) and unmounts completely when `ScannerDrawer` closes (`open === false`).
- `BarcodeScanner` starts and stops the `MediaStream`, native `BarcodeDetector` loop, and ZXing-WASM loop inside `useEffect([active, cameraEnabled, selectedDeviceId])`. Toggling `cameraEnabled` to `false` stops all media tracks and cancels decode loops without unmounting `BarcodeScanner` or altering any UI chrome.

## Goals / Non-Goals

**Goals:**
- Allow `ScannerDrawerContent` to programmatically pause and resume the shared `BarcodeScanner` camera strictly during `Purchase` lookup and data entry.
- Keep `BarcodeScanner` completely backward-compatible (uncontrolled by default) for all existing callers and tests, with zero UI or layout changes.
- Preserve user agency: clicking the `Camera` button or typing in the top entry bar works identically while paused, and the camera never auto-resumes if it was already off before the purchase scan.

**Non-Goals:**
- Changing camera behavior in `Consume`, `Open`, `Transfer`, `Inventory`, `CartReviewModal`, `BarcodeScanModal`, or Shopping `Set Location`.
- Modifying `BarcodeScanner` UI, placeholders, buttons, or modal layout.
- Any backend, API, or database changes.

## Decisions

### 1. Controlled + uncontrolled `cameraEnabled` support on `BarcodeScanner`
- **Decision**: Add optional `cameraEnabled?: boolean` and `onCameraEnabledChange?: (enabled: boolean) => void` props to `BarcodeScannerProps` in `web/src/components/BarcodeScanner.tsx`.
- **Details**:
  - Maintain an internal fallback state `const [uncontrolledCameraEnabled, setUncontrolledCameraEnabled] = useState(defaultCameraEnabled);`.
  - Derive `const cameraEnabled = controlledCameraEnabled ?? uncontrolledCameraEnabled;` and a `toggleCamera` helper that computes `next = !cameraEnabled`, updates `uncontrolledCameraEnabled` only when uncontrolled, and invokes `onCameraEnabledChange?.(next)`.
  - Keep `<BarcodeScanner>` mounted across pause/resume cycles so `devices` and `selectedDeviceId` remain intact in component state.
  - Keep `autoFocus={!defaultCameraEnabled}` tied to `defaultCameraEnabled` (initial mount intent) rather than live `cameraEnabled` so auto-pausing the camera on mobile does not steal focus into the top bar and pop up the on-screen keyboard over the Purchase form.
- **Alternative considered**: Passing a `pauseOnScan` prop or imperative ref handle to `BarcodeScanner`. Rejected because `BarcodeScanner` has no knowledge of `/api/scan/resolve` outcomes, lookup vs. error states, or Purchase form submission completion. Controlled state keeps workflow rules inside `ScannerDrawerContent` where mode and form lifecycle live.

### 2. Ref-tracked pause/resume lifecycle in `ScannerDrawerContent`
- **Decision**: Lift `cameraEnabled` into `ScannerDrawerContent` (`const [cameraEnabled, setCameraEnabled] = useState(() => isMobileDevice())`) and track async/manual transitions with two refs:
  - `cameraEnabledRef`: mirrors `cameraEnabled` on every render so async handlers (`handlePurchaseScan`, `handleScan`) inspect the live camera state after `await` without stale closures.
  - `resumeCameraAfterPurchaseRef`: boolean initialized to `false`, indicating whether the current Purchase flow auto-paused an active camera.
- **Pause/resume helpers**:
  - `pauseCameraForPurchase()`: if `cameraEnabledRef.current` is `true`, set `resumeCameraAfterPurchaseRef.current = true` and `setCameraEnabled(false)`.
  - `restoreCameraAfterPurchase()`: if `resumeCameraAfterPurchaseRef.current` is `true`, set `resumeCameraAfterPurchaseRef.current = false` and `setCameraEnabled(true)`.
  - `handleCameraEnabledChange(next: boolean)`: passes user clicks on the `Camera` button through to `setCameraEnabled(next)`. Note: if the user manually clicks `Camera` to turn the camera back on while filling out a Purchase form, `resumeCameraAfterPurchaseRef.current` can be cleared (`false`) or left harmlessly — clearing `resumeCameraAfterPurchaseRef.current = false` when `next === true` ensures manual re-enabling doesn't leave stale resume state, and if the user manually turns the camera *off* while paused is already off (`next === false`), `resumeCameraAfterPurchaseRef.current` becomes `false` so submitting respects the user's explicit choice to turn the camera off.
- **Trigger points (Purchase mode only)**:
  - **Pause** (`pauseCameraForPurchase()`):
    1. `handlePurchaseScan`: when `res.kind === "barcode"`, `"product"`, or `"item"`; immediately before `await lookupUpcBarcode(...)` for unknown numeric barcodes (`/^\d{6,14}$/`); and when non-numeric search populates `purchaseSearchHits` (`length > 0`) or sets `creatingNew = true`.
    2. `applyPurchaseProduct`: pauses the camera if still active (covers selecting a product from `Matching Products`, `liveSimilarProducts`, or `llmMatchedProduct` if the user had toggled the camera back on).
    3. `handleScan`: after capturing `scanTarget === "primary_barcode"` or `"second_barcode"` when `mode === "purchase"`.
  - **Resume** (`restoreCameraAfterPurchase()`):
    1. `submitPurchase`: immediately alongside `resetSubState()` after a successful `POST /api/shopping/cart` (`Add to Cart`) or `POST /api/workflows/purchase` (`Put Away Immediately`).
    2. Mode switcher button `onClick`: alongside `onModeChange(m.id)` and `resetSubState()`. When switching from idle `Purchase` (where `resumeCameraAfterPurchaseRef.current` is `false` and the camera is already on), `restoreCameraAfterPurchase()` is a no-op so the active `MediaStream` and torch preference remain untouched. When abandoning an auto-paused `Purchase` form, it turns the camera back on.
  - **Non-triggers**:
    - `/api/scan/resolve` errors (`catch` in `handleScan`) do not call `pauseCameraForPurchase()`.
    - Form validation failures or `submitPurchase` API errors do not call `restoreCameraAfterPurchase()`.
    - Switching `Add to Cart` ↔ `Put Away Immediately` inside `Purchase` preserves both form state and current camera state.
    - `Consume`, `Open`, `Transfer`, and `Inventory` handlers never touch `cameraEnabled`.

## Risks / Trade-offs

- **Brief window during `/api/scan/resolve` round-trip** → The camera stays active for the ~50–200ms network call before `handlePurchaseScan` runs. Mitigation: `BarcodeScanner` already enforces a 1500ms per-barcode debounce, and waiting for `/api/scan/resolve` guarantees failed scan calls do not spuriously shut off the camera.
- **Torch state resets when camera stream stops** → Stopping `MediaStream` tracks in `BarcodeScanner`'s cleanup resets `torchOn` to `false`, matching manual camera toggling today. Acceptable trade-off because stopping the stream is the explicit goal to prevent accidental scans and save battery during data entry.
