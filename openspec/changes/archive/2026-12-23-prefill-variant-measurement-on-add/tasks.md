# Tasks

## 1. Backend Scan Resolution

- [x] 1.1 Update `handleScanResolve` in `internal/api/workflows.go` (`kind: "barcode"`) to select `v.volume_value`, `v.volume_unit`, `v.weight_value`, `v.weight_unit`, `v.length_value`, `v.length_unit`, `v.count_value`, and `v.count_unit` from `variants v` and include an additive `variant` object (`id`, `product_id`, `name`, plus the 8 nullable measurement fields) alongside existing top-level `variant_id` and `variant_name`; add/update Go tests in `internal/api/api_test.go` verifying the returned `variant` measurement fields and backwards-compatible top-level keys, and verify `go test ./internal/api -run Test.*Scan` (or the relevant test name) passes.

## 2. Frontend API Types and Shared Helpers

- [x] 2.1 Update the `kind: "barcode"` branch of `ScanResolution` in `web/src/api.ts` to include optional `variant?: HasMeasurement & { id: number; name: string; product_id?: number }`, and add `hasPositiveMeasurement` and `resolveItemMeasurementDraft` pure helpers in `web/src/components/MeasurementFields.tsx`; verify TypeScript compilation via `cd web && npx tsc --noEmit`.

## 3. AddItemModal Pre-Fill

- [x] 3.1 Update `web/src/components/products/AddItemModal.tsx` to track `userEditedItemMeasRef`, pre-fill/revert `itemMeasurement` from selected existing variants via `resolveItemMeasurementDraft` when `product.use_item_measurements` is `true` and untouched, and sync inline `variantMeasurement` when `variantId == null`; add unit tests in `web/src/pages/ProductDetailPage.test.tsx` covering measured variant pre-fill (plus `Unit` price mode submit), switching/reverting to unmeasured/default, manual-edit preservation, inline variant measurement pre-fill, and `use_item_measurements = false` remaining hidden/empty. Verify `cd web && npx vitest run src/pages/ProductDetailPage.test.tsx` passes.

## 4. ScannerDrawer Pre-Fill

- [x] 4.1 Update `web/src/components/ScannerDrawer.tsx` to accept optional `variantMeasurement` in `applyPurchaseProduct`, pass `res.variant` measurement on `kind: "barcode"` scans and `llmMeas` on unknown-barcode LLM matches for existing `use_item_measurements = true` products, add an async fallback `useEffect` on `purchaseProductVariants` when `variantId != null` and `!userEditedItemMeasRef.current && !hasPositiveMeasurement(itemMeasurement)`, and apply the same pre-fill/revert logic in `onVariantIdChange` and `onVariantMeasurementChange` (including `creatingNew && newProdUseItemMeasurements`); add unit tests in `web/src/components/Scanner.test.tsx` covering barcode scan pre-fill (with and without `res.variant`), variant switching/clearing, manual-edit preservation, LLM match pre-fill, and `use_item_measurements = false` remaining hidden/empty. Verify `cd web && npx vitest run src/components/Scanner.test.tsx` passes.

## 5. CartReviewModal Pre-Fill

- [x] 5.1 Update `web/src/components/shopping/CartReviewModal.tsx` to mark `userEditedItemMeasRef.current = true` when opening a cart entry that already has a positive staged measurement, wait for `variants` to load before finalizing initial `itemMeasurement` when `variantId != null` and no measurement is staged, pre-fill `itemMeasurement` from `res.variant` (or loaded `variants`) on barcode scans and from `llmMeas` on unknown-barcode UPC+LLM classification when `useVariable && !userEditedItemMeasRef.current`, and apply the same pre-fill/revert logic in `onVariantIdChange` and `onVariantMeasurementChange`; add unit tests in `web/src/components/shopping/CartReviewModal.test.tsx` covering measured variant select/scan, preserving an already-staged cart measurement, pre-filling an existing cart entry with a measured `variant_id` and no staged measurement, reverting to default unit, and leaving `use_item_measurements = false` unaffected. Verify `cd web && npx vitest run src/components/shopping/CartReviewModal.test.tsx` passes.

## 6. Verification & Changelog

- [x] 6.1 Run full verification: `go test ./...`, `go vet ./...`, `gopls check` on modified Go files, `cd web && npm test`, `make docs-build`, `make docs-check`, and `make build` (confirming no screenshots are regenerated and all checks pass with zero errors).
- [x] 6.2 Add a changelog fragment at `changelog.d/Fixed/prefill-variant-measurement-on-add.md` following `.agents/rules/changelog.md` describing that selecting or scanning a measured variant on variable-measurement products now pre-fills the item measurement across `Add Item`, `Scan`, and `Shopping`. Verify `make release-check` passes.

## Workflow follow-up

- Archive the change with `/openspec-archive-change` once implementation and verification are complete.
