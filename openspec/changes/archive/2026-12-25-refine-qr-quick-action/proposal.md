# Proposal

## Why

The separate QR Quick Action screens (`QrActionPage` at `/go/i/:id`, `/go/p/:id`, and `/go/l/:id`) duplicate a subset of `ProductDetailPage` and `LocationDetailPage` as a hidden parallel UI that users cannot reach from navigation and that drifts visually and functionally from the main screens. Redirecting `/go/:kind/:id` directly to the real product and location detail pages eliminates ~1,100 lines of duplicate UI while keeping every printed QR label, legacy UUID, and merged product alias working seamlessly.

## What Changes

- **Replace `QrActionPage` screens with a thin QR redirect resolver**: Keep `/go/:kind/:id` (`i`, `p`, `l`) resolving integer IDs, `legacy_uuid` tokens, and merged product aliases via `POST /api/scan/resolve` and immediately redirecting (`replace: true`) to:
  - `/products/:productId?item=:itemId` for an in-stock item (appending `&notice=item_already_consumed` when `consumed_on_date` is set)
  - `/products/:productId` for a product
  - `/locations/:locationId` for a location
  Render a clean flat invalid-link or not-found card with **Back to Inventory** only when `:kind` is invalid or resolution fails.
- **Deep-link item highlight on `ProductDetailPage` (`?item=:itemId`)**: When `/products/:id` includes a numeric `?item=<itemId>` query parameter, scroll to and visually highlight the matching desktop row and mobile card in **Items in Stock**. When `<itemId>` is absent from in-stock items and matches an entry in `recent_consumed`, auto-expand **Consumed History**, highlight that entry beside its **Restore** button, scroll it into view, and display the existing already-consumed toast when `?notice=item_already_consumed` is set. Ignore unknown or non-numeric `item` values cleanly.
- **Direct detail-page navigation from `QuickSearch` QR/UUID scans**: Update `qrPathFromScanResolution` (`web/src/utils/qrNavigation.ts`) so bare UUID scans and `/go/:kind/:id` redirect resolution share one canonical destination URL helper targeting `/products/:id` and `/locations/:id`.
- **Remove obsolete quick-action UI, unused locale keys, and update docs**: Remove the superseded uncommitted `TransferModal` component/tests, prune unused `qr.*` locale keys across all five locale files (retaining `qr.loading`, `qr.invalidLinkTitle`, `qr.invalidLinkDescription`, and `qr.notFound.*`), and update `docs/use/barcode-scanning.md` and `docs/use/search-and-shortcuts.md`.

## Capabilities

### New Capabilities

_(None — all changes update existing capabilities.)_

### Modified Capabilities

- `qr-quick-action`: Replace the separate Item, Product, and Location quick-action UI requirements with direct resolution-and-redirect behavior to `/products/:productId` and `/locations/:locationId`.
- `product-detail-responsive-ui`: Add `?item=:itemId` deep-link highlighting and auto-expanding **Consumed History** when a scanned item was already consumed.
- `label-printing`: Remove `QrActionPage` from the client-side browser PDF auto-reprint scenario (retaining `ProductDetailPage` and `ScannerDrawer`).

## Impact

- **Affected code** (frontend-only; no Go API or SQLite schema changes):
  - Removed (superseded uncommitted files): `web/src/components/TransferModal.tsx`, `web/src/components/TransferModal.test.tsx`
  - Modified: `web/src/pages/QrActionPage.tsx`, `web/src/pages/QrActionPage.test.tsx`, `web/src/pages/ProductDetailPage.tsx`, `web/src/pages/ProductDetailPage.test.tsx`, `web/src/utils/qrNavigation.ts`, `web/src/utils/qrNavigation.test.ts`, `web/src/components/QuickSearch.test.tsx` (if asserting the resolved path), `web/src/locales/{en,de,es,fr,nl}.json`, `docs/use/barcode-scanning.md`, `docs/use/search-and-shortcuts.md`
- **APIs / Dependencies**: Zero backend changes, zero new npm or Go dependencies. Printed QR stickers continue encoding `/go/{i,p,l}/<id>`.
- **Docs**: Update `docs/use/barcode-scanning.md` and `docs/use/search-and-shortcuts.md`; `make docs-build` rebuilds generated docs/in-app help without regenerating screenshots (screenshots are only regenerated during `release-prepare`).
