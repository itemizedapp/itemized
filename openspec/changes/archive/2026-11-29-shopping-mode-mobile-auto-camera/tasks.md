# Tasks

## 1. Share Mobile Device Detection and Forward Camera Default

- [x] 1.1 Export `isMobileDevice()` from `web/src/components/BarcodeScanner.tsx` and update `web/src/components/ScannerDrawer.tsx` to import it; verify existing scanner tests pass via `npm --prefix web test -- --run src/components/Scanner.test.tsx`.
- [x] 1.2 Add an optional `defaultCameraEnabled?: boolean` prop (defaulting to `false`) to `web/src/components/BarcodeScanModal.tsx` and forward it to `BarcodeScanner`; verify TypeScript compiles cleanly via `npm --prefix web run build`.

## 2. Auto-Start Camera in Shopping Mode on Mobile

- [x] 2.1 Update `web/src/components/shopping/ShoppingPurchaseModal.tsx` to pass `defaultCameraEnabled={isMobileDevice()}` to `BarcodeScanner` in the `scan_or_search` view, and add tests in `web/src/pages/ShoppingPage.test.tsx` verifying **Scan / Add Item** enables the live camera by default on mobile (`max-width: 767px` / `pointer: coarse`) and keeps it hidden by default on desktop.
- [x] 2.2 Update `web/src/pages/ShoppingPage.tsx` to pass `defaultCameraEnabled={isMobileDevice()}` to `BarcodeScanModal`, and add tests in `web/src/pages/ShoppingPage.test.tsx` verifying **Scan Location** in Transfer Mode enables the live camera by default on mobile and keeps it hidden by default on desktop; verify all Shopping Mode tests pass via `npm --prefix web test -- --run src/pages/ShoppingPage.test.tsx`.
- [x] 2.3 Update `web/src/components/BarcodeScanModal.tsx` to match `ShoppingPurchaseModal`'s full-width mobile bottom-sheet layout (`max-w-2xl`, `rounded-t-2xl sm:rounded-2xl`, no mobile outer backdrop padding), bordered header with `text-base font-semibold` title, optional `subtitle` prop, `h-5 w-5` close button, and `p-4` body; pass the Transfer Mode subtitle from `web/src/pages/ShoppingPage.tsx` and verify the rendered header/subtitle and layout classes in `web/src/pages/ShoppingPage.test.tsx` (`npm --prefix web test -- --run src/pages/ShoppingPage.test.tsx`).

## 3. Verification

- [x] 3.1 Run the full frontend test suite and production build (`npm --prefix web test -- --run` and `npm --prefix web run build`) and verify all tests and build checks pass.
- [x] 3.2 Run `go test ./...`, `go vet ./...`, and `gopls check` on Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`) and verify zero failures or diagnostics.
