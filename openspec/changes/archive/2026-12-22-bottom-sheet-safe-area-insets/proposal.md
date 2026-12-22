# Proposal

## Why

`web/index.html` sets `viewport-fit=cover`, so on iOS (especially standalone PWA mode) mobile bottom-sheet modals extend flush to the physical bottom edge of the display. The newly added sticky confirmation footers (`ScannerDrawer`, `AddItemModal`, `CartReviewModal`) and 8 other mobile bottom-sheet surfaces lack `env(safe-area-inset-bottom)` padding, causing primary buttons (such as `Confirm & Add (1)`) to collide with the iOS home indicator. Because every modal currently duplicates its own sheet container classes inside `ModalBackdrop`, 5 surfaces remembered safe-area padding while 11 missed it.

## What Changes

- Introduce a shared `ModalSheet` primitive exported alongside `ModalBackdrop` in `web/src/components/ModalBackdrop.tsx` providing consistent responsive bottom-sheet-to-centered-dialog layout (`flex items-end justify-center sm:items-center sm:p-4`, `rounded-t-2xl sm:rounded-2xl`, `pb-[env(safe-area-inset-bottom)] sm:pb-0` for flex-column sheets and `p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5` for compact padded sheets).
- Adopt `ModalSheet` across all 10 `ModalBackdrop`-based bottom sheets currently missing bottom safe-area inset clearance (`ScannerDrawer`, `AddItemModal`, `CartReviewModal`, `ItemEditModal`, `VariantModal`, `ReceiptMatchModal`, `StoreLayoutEditorModal`, `BarcodeScanModal`, plus `ShoppingPage`'s "Review items before finishing" and "Set Location" modals) and unify the 3 existing taxonomy bottom sheets (`CategoryModal`, `LocationModal`, `CategoryCustomFieldsModal`) onto `ModalSheet` so there is a single source of truth.
- Fix `StoreLayoutEditorModal`'s mobile corner rounding (`rounded-t-2xl sm:rounded-2xl`), dynamic viewport height (`max-h-[92dvh]`), and remove its duplicate inner `role="dialog" aria-modal="true"` attribute (already provided by `ModalBackdrop`).
- Add `pb-[env(safe-area-inset-bottom)] lg:pb-0` directly to `ContextualHelpDrawer` (`<aside>` docking to the bottom on `< lg` viewports and becoming a right-hand sidebar on `lg+`).
- Add and update frontend unit tests asserting bottom safe-area inset classes on `ModalSheet`, the updated modals, and `ContextualHelpDrawer`.

## Capabilities

### New Capabilities
<!-- None; this extends the existing web-ui capability. -->

### Modified Capabilities
- `web-ui`: Add a requirement ensuring mobile bottom-sheet modals (via shared `ModalSheet`) and `ContextualHelpDrawer` respect `env(safe-area-inset-bottom)` on narrow viewports and reset cleanly at desktop breakpoints.

## Impact

- Frontend-only changes under `web/src/components/` (`ModalBackdrop.tsx`, `ScannerDrawer.tsx`, `BarcodeScanModal.tsx`, `ContextualHelpDrawer.tsx`, `products/AddItemModal.tsx`, `products/ItemEditModal.tsx`, `products/VariantModal.tsx`, `shopping/CartReviewModal.tsx`, `shopping/ReceiptMatchModal.tsx`, `shopping/StoreLayoutEditorModal.tsx`, `taxonomy/CategoryModal.tsx`, `taxonomy/LocationModal.tsx`, `taxonomy/CategoryCustomFieldsModal.tsx`), `web/src/pages/ShoppingPage.tsx`, and corresponding Vitest tests.
- No backend, API, database, environment variable, or user documentation changes.
- `ConfirmModal` and `ActionMenu` already handle `env(safe-area-inset-bottom)` and remain unchanged.
