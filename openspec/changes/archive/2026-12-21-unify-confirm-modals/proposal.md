# Proposal

## Why

Confirmation prompts across the web UI currently mix native browser `window.confirm()` dialogs (6 call sites across `ProductDetailPage.tsx`, `ProductsPage.tsx`, and `CategoryCustomFieldsModal.tsx`) with custom modal dialogs (`DeleteConfirmModal.tsx` in `TaxonomyPages.tsx` and a hand-rolled copy in `StoreLayoutsPage.tsx`). Native browser dialogs lack dark mode styling, mobile bottom-sheet ergonomics, async busy states, and inline error feedback, making destructive and bulk actions feel inconsistent and less resilient.

## What Changes

- Promote and generalize `web/src/components/taxonomy/DeleteConfirmModal.tsx` into a shared `web/src/components/ConfirmModal.tsx` supporting `variant?: "destructive" | "primary"` (rose vs indigo), customizable `busyLabel`, `busy`, inline `error` display, `ModalBackdrop` mobile bottom-sheet / desktop centered card layout, and `Escape` dismissal (disabled while `busy`).
- Replace all 6 native `window.confirm()` call sites with `ConfirmModal`:
  1. `web/src/pages/ProductDetailPage.tsx` — single item delete, bulk item delete, and header `Delete Product` (also adding missing `try/catch` and inline error display).
  2. `web/src/pages/ProductsPage.tsx` — bulk product delete (`variant="destructive"`) and bulk `Consume All` (`variant="primary"`, `busyLabel="Consuming..."`).
  3. `web/src/components/taxonomy/CategoryCustomFieldsModal.tsx` — custom field delete rendered as a nested sibling modal above the outer `ModalBackdrop`, with the outer `Escape` listener suppressed while the confirmation is open.
- Migrate `web/src/pages/TaxonomyPages.tsx` (Categories, Locations, Location Detail) from `DeleteConfirmModal` to `ConfirmModal`, delete `web/src/components/taxonomy/DeleteConfirmModal.tsx`, and remove its re-export from `web/src/components/taxonomy/index.ts`.
- Replace the hand-rolled `Delete Store` modal in `web/src/pages/StoreLayoutsPage.tsx` with `ConfirmModal`, adding `Escape` dismissal, mobile bottom-sheet polish, and inline delete error display.
- Update Vitest test suites (`ProductDetailPage.test.tsx`, `ProductsPage.test.tsx`, `TaxonomyPages.test.tsx`, `StoreLayoutsPage.test.tsx`) and add `ConfirmModal.test.tsx` so zero `window.confirm` calls or spies remain.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `web-ui`: Require the shared custom `ConfirmModal` (no native `window.confirm`/`alert`/`prompt`) for destructive and bulk confirmation prompts, including nested-modal behavior in Category Custom Fields and primary-styled confirmation for bulk `Consume All`.
- `product-detail-responsive-ui`: Require `ConfirmModal` (with busy state and inline error handling for single-entity deletes, and existing partial-failure selection retention for bulk deletes) for header `Delete Product`, single-item `Delete Item`, and bulk `Delete Item`.

## Impact

- Frontend-only (`web/src/`); no backend Go code, HTTP APIs, SQLite schema, or dependencies change.
- User-visible behavior changes for confirmation dialogs across Product Detail, Products, Categories/Custom Fields, Locations, and Store Layouts; requires a `changelog.d/Changed/unify-confirm-modals.md` fragment during implementation.
