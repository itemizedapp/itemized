# Tasks

## 1. Clean Up Superseded Edits & Unify QR Destination Helper

- [x] 1.1 Remove superseded uncommitted `web/src/components/TransferModal.tsx` and `web/src/components/TransferModal.test.tsx`, and remove `transferModal.*` plus unused `qr.*` keys across all five locale files (`web/src/locales/en.json`, `de.json`, `es.json`, `fr.json`, and `nl.json`, keeping `qr.loading`, `qr.invalidLinkTitle`, `qr.invalidLinkDescription`, and `qr.notFound.*`); verify key parity with `cd web && npx tsx scripts/i18n/check.ts`.
- [x] 1.2 Update `qrPathFromScanResolution` in `web/src/utils/qrNavigation.ts` to return `/products/:productId?item=:itemId` (appending `&notice=item_already_consumed` when `consumed_on_date` is set), `/products/:productId`, or `/locations/:locationId`, and update `web/src/utils/qrNavigation.test.ts` (and `web/src/components/QuickSearch.test.tsx` if asserting the resolved path); verify with `cd web && npm test -- qrNavigation.test.ts QuickSearch.test.tsx`.

## 2. Replace `QrActionPage` with Redirect Resolver & Add `ProductDetailPage` Item Highlight

- [x] 2.1 Replace `web/src/pages/QrActionPage.tsx` with a thin redirect resolver calling `POST /api/scan/resolve` and rendering `<Navigate to={target} replace />` via `qrPathFromScanResolution` (or a clean flat invalid/not-found card with **Back to Inventory**), and rewrite `web/src/pages/QrActionPage.test.tsx` to cover in-stock item redirect, already-consumed item redirect, product redirect (including merged alias), location redirect, invalid kind, and not-found/error states; verify with `cd web && npm test -- QrActionPage.test.tsx`.
- [x] 2.2 Update `web/src/pages/ProductDetailPage.tsx` to read positive numeric `?item=<itemId>`, highlight the matching in-stock desktop row and mobile card (`data-highlighted="true"` and visible indigo accent), auto-expand **Consumed History** and highlight the matching entry when the item is in `recent_consumed`, and scroll the highlighted element into view safely (`scrollIntoView?.(...)`); add unit tests in `web/src/pages/ProductDetailPage.test.tsx` covering in-stock highlight, consumed auto-expand + highlight + toast, and unknown/invalid `?item=` params; verify with `cd web && npm test -- ProductDetailPage.test.tsx`.

## 3. Docs, Full Verification & Changelog

- [x] 3.1 Update `docs/use/barcode-scanning.md` and `docs/use/search-and-shortcuts.md` to explain that scanning printed itemized QR codes opens the corresponding product (highlighting the scanned item) or location page directly, keeping `audience: user` guides under 1,000 words with leading screenshots, lowercase `itemized` outside sentence starts, and accurate `capabilities:`/`screens:` front matter; verify with `make docs-build && make docs-check`.
- [x] 3.2 Run `cd web && npm test` and `cd web && npx tsx scripts/i18n/check.ts`, plus `go test ./...`, `go vet ./...`, `gopls check` on Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), `make docs-build`, `make docs-check`, and `make build` (without running `make docs-screenshots`), and verify all checks succeed with zero errors.
- [x] 3.3 Update `changelog.d/Changed/refine-qr-quick-action.md` following `.agents/rules/changelog.md` to describe redirecting printed QR links straight to Product and Location pages with scanned-item highlighting, and verify formatting with `make release-check`.

## Workflow follow-up

- Archive the change once implementation and verification pass (`openspec-archive-change`).
