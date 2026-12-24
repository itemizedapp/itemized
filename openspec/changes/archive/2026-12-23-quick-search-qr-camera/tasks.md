# Tasks

## 1. Backend Exact Barcode Search

- [x] 1.1 Update `GET /api/products?q=...` in `internal/api/catalog.go` so non-8–14-digit trimmed queries check for an exact match in `barcodes.barcode` before fuzzy text matching (returning matched products sorted by `p.name COLLATE NOCASE ASC` with `matched_variant_names` and `matched_item_names` omitted, and falling through to fuzzy matching when zero rows match). Verify existing and new behavior in `internal/api/` with `go test ./internal/api -run Test`.
- [x] 1.2 Add Go API tests covering exact custom/alphanumeric and short numeric barcode searches on `GET /api/products?status=all&q=...` (confirming matching products return without `matched_variant_names` or `matched_item_names`, and unmatched non-8–14-digit queries still match via fuzzy search). Verify with `go test ./internal/api`.

## 2. Shared QR/UUID Helper & Reusable Camera Viewfinder

- [x] 2.1 Add `web/src/utils/qrNavigation.ts` with `parseItemizedQrTarget`, `isBareUuid`, and `qrPathFromScanResolution` matching `qrPathRegex` and `uuidRegex` in `internal/api/workflows.go`, plus unit tests in `web/src/utils/qrNavigation.test.ts` covering full URLs on arbitrary hostnames, subpath prefixes, legacy UUID tokens, query/hash suffixes, invalid paths, and `ScanResolution` mapping. Verify with `cd web && npx vitest run src/utils/qrNavigation.test.ts`.
- [x] 2.2 Extract the live camera decoding stack (`BarcodeDetector`, self-hosted ZXing-WASM fallback, rear-camera default, torch toggle, lens switcher, reticle/spatial lock-on overlay, audio/haptic feedback, HTTPS-required error guidance, and leading-zero barcode debounce) from `web/src/components/BarcodeScanner.tsx` into a reusable `BarcodeCameraViewfinder` component, keeping `BarcodeScanner` as a thin wrapper with unchanged props, refs, test IDs, and default behavior. Verify with `cd web && npx tsc --noEmit && npx vitest run src/components/Scanner.test.tsx`.

## 3. Quick Search QR Navigation, UUID Resolution, Camera Toggle & Docs

- [x] 3.1 Add localized Quick Search keys for the camera toggle (`aria-label`/tooltip) and QR/UUID direct-open options—and update `quickSearch.emptyPrompt` / `quickSearch.footerScope` to reflect barcodes and QR codes—across all five locale files (`web/src/locales/en.json`, `de.json`, `es.json`, `fr.json`, `nl.json`). Verify JSON validity and key parity with `cd web && npx vitest run`.
- [x] 3.2 Update `web/src/components/QuickSearch.tsx`, `web/src/components/Layout.tsx`, and `web/src/pages/SearchPage.tsx` to support: (a) `onNavigate` routing for direct navigation to `/go/{i,p,l}/{token}` (closing the modal in modal mode and respecting `appBasePath` via React Router); (b) client-side itemized QR URL detection skipping `GET /api/products` and rendering a highlighted top option that navigates on `Enter` or click without auto-redirecting on `onChange`; (c) bare legacy UUID resolution via `POST /api/scan/resolve` on `Enter`, click, or camera scan (with stale-request guarding and `"No products match this search."` on `unknown`); and (d) an always-OFF-by-default camera toggle button using `BarcodeCameraViewfinder` (ignoring `shouldAutoStartCamera()`, preserving the modal's single trailing `X` clear-then-close button, navigating directly after brief lock-on hold on QR scans, stopping camera and populating `query` on barcode scans, and releasing the camera stream and clearing pending hold timers on toggle-off, close, `Escape`, or unmount). Leave `ProductsPage` inline `Filter products...` unchanged. Verify TypeScript compilation with `cd web && npx tsc --noEmit`.
- [x] 3.3 Update and expand unit tests in `web/src/components/QuickSearch.test.tsx`, `web/src/pages/SearchPage.test.tsx`, and `web/src/components/Layout.test.tsx` to cover: (a) itemized QR URL option rendering, skipped `/api/products` fetch, and `Enter`/click navigation (without auto-redirect on input change or `/search?q=` reload); (b) bare legacy UUID resolution on `Enter` and `unknown` fallback; (c) camera starting OFF even when `localStorage` sets `itemized.scannerCameraDefault` to `"on"`, camera QR scan navigating after lock-on hold and closing modal, camera barcode scan stopping the camera and populating `query`, and stream/timer cleanup on close/`Escape`; and (d) modal header keeping both the camera toggle and a single trailing `X` button that clears before dismissing. Verify with `cd web && npx vitest run src/components/QuickSearch.test.tsx src/pages/SearchPage.test.tsx src/components/Layout.test.tsx`.
- [x] 3.4 Update `docs/use/search-and-shortcuts.md` to document scanning itemized QR codes, legacy UUIDs, and barcodes in Quick Search via hardware scanner or the optional camera toggle (keeping the guide under 1,000 words, leading with a screenshot, using lowercase `itemized` outside sentence starts, and preserving `capabilities:`/`screens:` front matter). Verify with `make docs-check`.

## 4. Full Verification

- [x] 4.1 Run full verification: `cd web && npx tsc --noEmit && npx vitest run`, `go test ./...`, `go vet ./...`, `gopls check` on Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), `make docs-build` (without regenerating screenshots), `make docs-check`, and `make build`. Confirm all checks and builds pass cleanly.

## 5. Changelog

- [x] 5.1 Add a user-facing changelog fragment at `changelog.d/Added/quick-search-qr-camera.md` following `.agents/rules/changelog.md` (no `Upgrade note:` needed since there are no schema migrations, env vars, or operator steps), and verify with `make release-check`.

## Workflow follow-up

- After implementation and review pass, archive the change with `/openspec-archive-change` (verifying the changelog fragment and `make release-check`).
