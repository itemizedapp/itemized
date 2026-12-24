# Tasks

## 1. Shared `ModalSheet` Primitive

- [x] 1.1 Export `ModalSheet` from `web/src/components/ModalBackdrop.tsx` wrapping `ModalBackdrop` with `flex items-end justify-center sm:items-center sm:p-4`, `rounded-t-2xl sm:rounded-2xl`, `surface` (`"slate-950"` | `"slate-900"`), `maxWidthClassName`, `maxHeight`, `padded`, `testId`, and `panelClassName` props so flex-column sheets apply `pb-[env(safe-area-inset-bottom)] sm:pb-0` and compact padded sheets apply `p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5`; verify with `npx vitest run src/components/ModalBackdrop.test.tsx`.
- [x] 1.2 Add unit tests in `web/src/components/ModalBackdrop.test.tsx` verifying default `ModalSheet` safe-area/rounding/height classes, `padded` sheet classes, `surface="slate-900"`, `maxHeight={false}`, `testId`, and backdrop dismissal; verify `npx vitest run src/components/ModalBackdrop.test.tsx` passes.

## 2. Sticky-Footer Purchase and Scan Modals

- [x] 2.1 Migrate `web/src/components/ScannerDrawer.tsx` to `ModalSheet` (default `max-w-2xl`, `slate-950`) and add assertions in `web/src/components/Scanner.test.tsx` verifying safe-area bottom padding classes are present both when `scanner-modal-footer` is rendered and when omitted (idle state); verify `npx vitest run src/components/Scanner.test.tsx` passes.
- [x] 2.2 Migrate `web/src/components/products/AddItemModal.tsx` to `ModalSheet` (`testId="add-item-modal"`, `max-w-2xl`, `slate-950`) and add safe-area class assertions in `web/src/pages/ProductDetailPage.test.tsx`; verify `npx vitest run src/pages/ProductDetailPage.test.tsx` passes.
- [x] 2.3 Migrate `web/src/components/shopping/CartReviewModal.tsx` to `ModalSheet` (`max-w-2xl`, `slate-950`) and add safe-area class assertions in `web/src/components/shopping/CartReviewModal.test.tsx`; verify `npx vitest run src/components/shopping/CartReviewModal.test.tsx` passes.

## 3. Remaining `ModalBackdrop` Bottom Sheets

- [x] 3.1 Migrate `web/src/components/products/ItemEditModal.tsx` and `web/src/components/products/VariantModal.tsx` to `ModalSheet` (`max-w-xl`, `slate-950`) and assert safe-area bottom classes in `web/src/pages/ProductDetailPage.test.tsx` and `web/src/components/products/VariantModal.test.tsx`; verify both test files pass.
- [x] 3.2 Migrate `web/src/components/shopping/ReceiptMatchModal.tsx` (`max-w-2xl`, `slate-950`) and `web/src/components/shopping/StoreLayoutEditorModal.tsx` (`max-w-xl`, `slate-900`, removing duplicate inner `role="dialog" aria-modal="true"` and aligning to `rounded-t-2xl sm:rounded-2xl` and `max-h-[92dvh]`) to `ModalSheet`; update/add assertions for safe-area classes and single `role="dialog"` in `web/src/components/shopping/ReceiptMatchModal.test.tsx` and `web/src/pages/StoreLayoutsPage.test.tsx`; verify both test files pass.
- [x] 3.3 Migrate `web/src/components/BarcodeScanModal.tsx` (`max-w-2xl`, `slate-950`) and both `ShoppingPage` bottom-sheet modals in `web/src/pages/ShoppingPage.tsx` ("Review items before finishing" with `padded`, `max-w-md`, `panelClassName="space-y-4"` and "Set Location" with `max-w-2xl`) to `ModalSheet`, and assert safe-area bottom classes in `web/src/pages/ShoppingPage.test.tsx`; verify `npx vitest run src/pages/ShoppingPage.test.tsx` passes.
- [x] 3.4 Unify `web/src/components/taxonomy/CategoryModal.tsx` (`max-w-md`, `slate-900`, `maxHeight={false}`), `web/src/components/taxonomy/LocationModal.tsx` (`max-w-md`, `slate-900`, `maxHeight={false}`), and `web/src/components/taxonomy/CategoryCustomFieldsModal.tsx` (`max-w-xl`, `slate-900`) onto `ModalSheet`, and verify safe-area bottom classes in `web/src/pages/TaxonomyPages.test.tsx`; verify `npx vitest run src/pages/TaxonomyPages.test.tsx` passes.

## 4. Contextual Help Drawer

- [x] 4.1 Add `pb-[env(safe-area-inset-bottom)] lg:pb-0` to the `<aside>` element in `web/src/components/ContextualHelpDrawer.tsx` and assert those classes in `web/src/pages/HelpPage.test.tsx` or `web/src/components/Layout.test.tsx`; verify the updated test file passes.

## 5. Verification

- [x] 5.1 Run full frontend tests (`cd web && npm test`), `go test ./...`, `go vet ./...`, `gopls check` on Go files, `make docs-build`, `make docs-check`, and `make build` (rebuilding `web/dist` and the `itemized` binary), confirming all checks succeed with zero errors.

## 6. Changelog Fragment

- [x] 6.1 Add `changelog.d/Fixed/bottom-sheet-safe-area-insets.md` following `.agents/rules/changelog.md` describing the iOS safe-area bottom inset fix across mobile bottom-sheet modals and the contextual help drawer; verify `make release-check` passes.

## Workflow follow-up

- Archive the change after implementation and review are complete (`openspec archive bottom-sheet-safe-area-insets`).
