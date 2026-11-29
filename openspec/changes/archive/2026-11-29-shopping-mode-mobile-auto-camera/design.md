# Design

## Context

`Scan / Action` (`ScannerDrawer.tsx`) already auto-starts the live camera on mobile devices by computing `isMobileDevice()` (true when `(max-width: 767px)` or `(pointer: coarse)` matches via `window.matchMedia`) and passing `defaultCameraEnabled={isMobileDevice()}` to `BarcodeScanner`. `BarcodeScanner` initializes `cameraEnabled` from `defaultCameraEnabled` and suppresses `autoFocus` on the text input when `defaultCameraEnabled` is `true` so the mobile soft keyboard does not pop up over the camera viewfinder.

In Shopping Mode (`ShoppingPage.tsx`):
- **Scan / Add Item** (in `shopping` phase, triggered from the mobile bottom dock or desktop header) opens `ShoppingPurchaseModal` with `target={{ kind: "scan_or_search" }}`, which renders `<BarcodeScanner />` without `defaultCameraEnabled`.
- **Scan Location** (in `transferring` phase, triggered from the mobile bottom dock or the bottom transfer action bar) opens `BarcodeScanModal`, which wraps `<BarcodeScanner />` and does not currently accept `defaultCameraEnabled`.

See `proposal.md` for motivation and `specs/shopping-mode/spec.md` for behavioral requirements.

## Goals / Non-Goals

**Goals:**
- Match `Scan / Action`'s exact mobile vs. desktop camera default behavior for Shopping Mode's **Scan / Add Item** and **Scan Location** scanners.
- Match `BarcodeScanModal`'s container layout, header divider, title/subtitle typography, and close button sizing to `ShoppingPurchaseModal` (**Scan & Add to Cart**).
- Share a single `isMobileDevice()` helper across `ScannerDrawer`, `ShoppingPurchaseModal`, and `ShoppingPage` so mobile detection stays consistent.
- Preserve existing non-Shopping-Mode callers of `BarcodeScanModal` (specifically `ProductDetailPage`) without breaking their API or default camera behavior.

**Non-Goals:**
- Changing `BarcodeScanner` camera constraints, decoding, or torch/lens behavior.
- Changing mobile bottom dock layout, button labels, or desktop header controls.
- Changing `ProductDetailPage`'s `BarcodeScanModal` default camera behavior.

## Decisions

### 1. Export `isMobileDevice()` from `BarcodeScanner.tsx`
- **Choice**: Move `isMobileDevice()` from `ScannerDrawer.tsx` to `BarcodeScanner.tsx` as a named export and import it in `ScannerDrawer.tsx`, `ShoppingPurchaseModal.tsx`, and `ShoppingPage.tsx`.
- **Rationale**: `isMobileDevice()` is specifically used to decide `defaultCameraEnabled` for `BarcodeScanner`. Co-locating it with `BarcodeScanner` avoids duplicating the `matchMedia` checks and avoids creating a single-function utility file.
- **Alternative considered**: Duplicating `isMobileDevice()` in `ShoppingPurchaseModal.tsx` and `ShoppingPage.tsx` (rejected to prevent drift from `ScannerDrawer`).

### 2. Add optional `defaultCameraEnabled?: boolean` prop to `BarcodeScanModal`
- **Choice**: Add `defaultCameraEnabled?: boolean` (default `false`) to `BarcodeScanModalProps`, forward it to `<BarcodeScanner defaultCameraEnabled={defaultCameraEnabled} ... />`, and pass `defaultCameraEnabled={isMobileDevice()}` from `ShoppingPage.tsx`.
- **Rationale**: Keeps `BarcodeScanModal` explicit and composable while leaving `ProductDetailPage.tsx`'s existing usage unchanged. Because `BarcodeScanModal` returns `null` when `!open`, `<BarcodeScanner />` mounts fresh on each open and picks up the current `defaultCameraEnabled` value.
- **Alternative considered**: Hardcoding `defaultCameraEnabled={isMobileDevice()}` inside `BarcodeScanModal` (rejected because it would alter `ProductDetailPage` outside the requested scope).

### 3. Pass `defaultCameraEnabled={isMobileDevice()}` in `ShoppingPurchaseModal`
- **Choice**: In `ShoppingPurchaseModal.tsx`, pass `defaultCameraEnabled={isMobileDevice()}` to `<BarcodeScanner />` in the `target.kind === "scan_or_search"` view.
- **Rationale**: `ShoppingPurchaseModal` is conditionally rendered when `purchaseTarget` is non-null, and switches between `scan_or_search` and the purchase form, so `<BarcodeScanner />` mounts fresh whenever the user opens **Scan / Add Item** or navigates back to scan/search.

### 4. Align `BarcodeScanModal` container and header layout with `ShoppingPurchaseModal`
- **Choice**: Update `BarcodeScanModal.tsx` to use the same `ModalBackdrop` (`flex items-end justify-center sm:items-center`, removing mobile `p-4`), outer dialog panel (`flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950 sm:rounded-2xl`), bordered header (`flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800`) with `<h2 className="truncate text-base font-semibold text-slate-900 dark:text-white">`, optional `subtitle?: string` (`text-xs text-slate-500 dark:text-slate-400`), `p-1.5` / `h-5 w-5` close button, and `flex-1 space-y-4 overflow-y-auto p-4` body. Pass `subtitle="Scan a location QR code to move selected items."` from `ShoppingPage.tsx` when `barcodeModalMode === "transfer_location"`.
- **Rationale**: Eliminates the narrower floating-box appearance on mobile and gives Shopping Mode a cohesive scanner sheet experience across both `shopping` and `transferring` phases. Because `subtitle` is optional, `ProductDetailPage.tsx` continues working without changes while gaining the cleaner sheet layout.
- **Alternative considered**: Creating a separate Transfer-only modal component (rejected to avoid duplicating `BarcodeScanModal`).

## Risks / Trade-offs

- [Existing tests running in jsdom without `window.matchMedia` mocked] → `isMobileDevice()` guards `typeof window.matchMedia !== "function"` and returns `false`, so existing desktop-oriented tests remain unaffected while new mobile tests can mock `window.matchMedia` (matching `Scanner.test.tsx`).
- [Non-HTTPS mobile environments] → `BarcodeScanner` already displays an actionable HTTPS guidance error banner while keeping manual/HID input usable when `navigator.mediaDevices.getUserMedia` is unavailable, identical to `Scan / Action`.
