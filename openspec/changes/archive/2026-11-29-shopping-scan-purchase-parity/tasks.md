# Tasks

## 1. Shared UPC Lookup & Classification Helper

- [x] 1.1 Create `web/src/utils/upcLookup.ts` with typed helpers for `POST /api/upc/lookup` (reading `result.title`, `result.description`, `result.measurement`) and `POST /api/upc/classify` (returning `enabled`, `warning`, `classification`, and `matched_product`), update `web/src/components/ScannerDrawer.tsx` to use the shared types/helpers, and verify existing `ScannerDrawer` tests pass (`npm --prefix web test -- ScannerDrawer`).

## 2. Shopping Mode Scan / Add Purchase-Mode Parity

- [x] 2.1 Refactor `web/src/components/shopping/ShoppingPurchaseModal.tsx` so `scan_or_search` renders a persistent `BarcodeScanner` at the top with inline status/error banners, `Matching Products` list, and inline `Confirm & Add` / `Create Product & Add to Cart` form below—while keeping `product` (tap-to-buy) and `edit_cart` as focused forms that close on submit—and verify `scan_or_search` resets sub-state with a confirmation banner and stays open after staging an item via Vitest tests in `web/src/pages/ShoppingPage.test.tsx`.
- [x] 2.2 Implement the full OpenFoodFacts UPC lookup and opt-in LLM classification pipeline in `ShoppingPurchaseModal.tsx` (with `lookupSeqRef` race-condition protection, `userEdited*Ref` guards, `Looking up barcode in OpenFoodFacts...` / `OpenFoodFacts: ...` / `Classifying product...` / `Product classifier warning: ...` banners, auto-matching to `matched_product` with `"Create new product instead"`, inline `"Search existing products to attach this barcode..."` input, and live debounced `"Similar existing products"` suggestions) and verify all lookup/classification/override scenarios pass in Vitest.
- [x] 2.3 Add Purchase-mode new-product and variant/barcode controls to `ShoppingPurchaseModal.tsx` (inline category and default-location creation via `HierarchySelect`, default due days / `"Use rolling average for due date"`, `Product Measurement (Optional)`, and collapsible `Variant & Barcode Details` with variant selector/name, primary & second barcodes with pack quantities and scan-into-field capture, and `Variant Measurement (Optional)`) while preserving Shopping Mode's `Purchased Date`, pre-populated `Due Date`, `Going to freezer` toggle with freeze preview, `Label Mode`, and `Notes`, and verify the `POST /api/shopping/sessions/{id}/cart` payload and freezer/due-date rules in Vitest.

## 3. Verification & Integration Checks

- [x] 3.1 Run the full frontend test suite and production build (`npm --prefix web test` and `npm --prefix web run build`) and verify all tests and TypeScript/Vite checks pass with zero errors.
- [x] 3.2 Run `go test ./...`, `go vet ./...`, and `gopls check` on Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`) and verify all checks pass with zero diagnostics.
