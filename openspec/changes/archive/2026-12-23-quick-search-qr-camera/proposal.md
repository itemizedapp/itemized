# Proposal

## Why

GitHub issue #95 (`feat(ui) scan itemized-QR-code to quick search`) reports that scanning an itemized label QR code into Quick Search returns no items, whereas the `Scan` modal resolves it cleanly. Users should be able to scan itemized QR codes, legacy UUIDs, and retail/custom barcodes into Quick Search using either a hardware HID scanner or an optional camera toggle (off by default), landing straight on the label's quick-action page for QR codes and picking from matching product results for barcodes.

## What Changes

- **Itemized QR URL handling in Quick Search (`QuickSearchModal` and `/search`)**:
  - Detect `/go/{i,p,l}/{token}` URLs on any hostname or subpath prefix client-side.
  - Skip calling `GET /api/products` for QR URL queries so no `"No products match this search."` flash appears.
  - Display a highlighted, keyboard-selectable top option (`Open item quick action`, `Open product quick action`, or `Open location quick action` with the extracted `/go/{i,p,l}/{token}` path). Pressing `Enter` (including trailing `Enter` from HID scanners) or clicking the option navigates straight to `/go/{i,p,l}/{token}` (`QrActionPage`) and closes Quick Search in modal mode.
  - Do not auto-redirect on input change so manual typing/pasting is not hijacked mid-edit and navigating back from `/go/...` to `/search?q=...` does not trigger a redirect loop.
- **Bare legacy UUID resolution in Quick Search**:
  - When a bare UUID is submitted via camera scan or `Enter`, resolve it via `POST /api/scan/resolve`; if it resolves to an `item`, `product`, or `location`, navigate straight to `/go/i/{id}`, `/go/p/{id}`, or `/go/l/{id}` (closing Quick Search in modal mode). Otherwise show `"No products match this search."`.
- **Optional live camera scanning in Quick Search (off by default)**:
  - Add a compact camera toggle button in the Quick Search header (always OFF by default on both desktop and mobile, ignoring `Scan`'s device-local `Scanner Camera` auto-start preference).
  - Preserve the Quick Search modal header's single trailing `X` button behavior (clear when non-empty, close when empty) alongside the camera toggle.
  - Reuse the live decoding engine from `BarcodeScanner` (native `BarcodeDetector` + self-hosted ZXing-WASM fallback, rear-camera default, torch toggle, lens switcher, reticle/lock-on overlay, audio/haptic feedback, HTTPS error guidance, and leading-zero barcode debounce) via a shared viewfinder component.
  - When the camera scans an itemized QR URL, briefly hold for lock-on feedback, stop the camera, close the modal (if open), and navigate straight to `/go/{i,p,l}/{token}`.
  - When the camera scans a retail or custom barcode, stop the camera and populate the search input with the scanned value so Quick Search displays the matching product(s) for selection (or `"No products match this search."` with the scanned barcode visible).
  - Stop and release the camera stream cleanly on toggle off, modal close, `Escape`, or unmount.
- **Exact custom barcode matching in `GET /api/products`**:
  - Extend `GET /api/products?q=...` to also check exact trimmed matches in `barcodes.barcode` in addition to existing 8–14 digit leading-zero-normalized retail barcode matching, so non-8–14-digit or alphanumeric barcodes (e.g., Code128, Code39, 6–7 digit codes) return matching products consistently with `POST /api/scan/resolve` (omitting `matched_variant_names` and `matched_item_names`).
- **Scope boundary**: Keep all new QR/camera behavior scoped strictly to Quick Search (`QuickSearchModal` and `/search`). The inline `Filter products...` box on Inventory list views remains a plain list filter.
- **Localization & docs**: Add localized keys across all five locales (`en`, `de`, `es`, `fr`, `nl`) and update `docs/use/search-and-shortcuts.md` to document QR and barcode scanning in Quick Search.

## Capabilities

### New Capabilities

_(None)_

### Modified Capabilities

- `web-ui`: Update `Products list, sorting, and quick search` to cover itemized QR URL detection and direct navigation to `/go/{i,p,l}/{token}`, bare legacy UUID resolution on `Enter`/camera scan, retail/custom barcode camera scan populating search results, and an always-off-by-default camera toggle sharing the live barcode/QR viewfinder while preserving the single trailing `X` modal header behavior.
- `inventory-catalog`: Add exact `barcodes.barcode` matching on `GET /api/products?q=...` alongside existing 8–14 digit leading-zero retail barcode matching, omitting `matched_variant_names` and `matched_item_names` for barcode matches.

## Impact

- **Frontend**: `web/src/utils/qrNavigation.ts` (new helper), `web/src/components/BarcodeScanner.tsx`, `web/src/components/QuickSearch.tsx`, `web/src/components/Layout.tsx`, `web/src/pages/SearchPage.tsx`, `web/src/locales/{en,de,es,fr,nl}.json`, and corresponding Vitest unit tests (`QuickSearch.test.tsx`, `SearchPage.test.tsx`, `Layout.test.tsx`).
- **Backend**: `internal/api/catalog.go` and Go API tests (no schema migrations, no new endpoints).
- **Documentation & changelog**: `docs/use/search-and-shortcuts.md` and `changelog.d/Added/quick-search-qr-camera.md`.
- **Unchanged**: Inline `Filter products...` on `ProductsPage`, `ScannerDrawer` / `BarcodeScanModal` / `ShoppingPage` scanning defaults, and existing `POST /api/scan/resolve` contract.
