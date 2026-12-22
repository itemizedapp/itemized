# Tasks

## 1. Shared ConfirmModal Component

- [x] 1.1 Add an optional `zIndexClassName?: string` prop (default `"z-50"`) to `web/src/components/ModalBackdrop.tsx` so nested dialogs can stack above parent backdrops without Tailwind class conflicts, and verify existing modal usages compile without prop changes.
- [x] 1.2 Create `web/src/components/ConfirmModal.tsx` promoting and generalizing `DeleteConfirmModal` with props `title`, `description`, `confirmLabel`, `busyLabel`, `cancelLabel` (default `"Cancel"`), `variant` (`"destructive" | "primary"`, default `"destructive"`), `busy`, `error`, `zIndexClassName`, `onCancel`, and `onConfirm`, mobile bottom-sheet / `sm:` centered card styling, inline `role="alert"` error banner, and `Escape`/backdrop/button guards when `busy` is `true`.
- [x] 1.3 Add unit tests in `web/src/components/ConfirmModal.test.tsx` covering destructive vs. primary button styling, default and custom `busyLabel`, inline `role="alert"` error display, `Escape`/backdrop/cancel dismissal when idle, and blocked dismissal while `busy`, and verify `cd web && npx vitest run src/components/ConfirmModal.test.tsx` passes.

## 2. Migrate Taxonomy Pages

- [x] 2.1 Update `web/src/pages/TaxonomyPages.tsx` (`CategoriesPage`, `LocationsPage`, and `LocationDetailPage`) to render `ConfirmModal` instead of `DeleteConfirmModal`, delete `web/src/components/taxonomy/DeleteConfirmModal.tsx`, and remove its export from `web/src/components/taxonomy/index.ts`.
- [x] 2.2 Verify `cd web && npx vitest run src/pages/TaxonomyPages.test.tsx` passes with zero remaining imports of `DeleteConfirmModal` across `web/src/`.

## 3. Migrate Store Layouts Page

- [x] 3.1 Replace the hand-rolled `Delete Store` modal in `web/src/pages/StoreLayoutsPage.tsx` with `ConfirmModal`, adding `deleteError` state so failed `DELETE /api/store-layouts/:id` calls stay open showing an inline `role="alert"` error instead of setting `pageError`.
- [x] 3.2 Update/extend `web/src/pages/StoreLayoutsPage.test.tsx` to cover `Escape` cancellation and inline delete error display, and verify `cd web && npx vitest run src/pages/StoreLayoutsPage.test.tsx` passes.

## 4. Migrate Category Custom Fields Modal (Nested)

- [x] 4.1 Update `web/src/components/taxonomy/CategoryCustomFieldsModal.tsx` to replace `window.confirm()` with a sibling `ConfirmModal` rendered after the outer `ModalBackdrop` inside a React Fragment with `zIndexClassName="z-[60]"`, add `deleteTarget`, `deleting`, and `deleteError` state for inline error display, and guard the outer `Escape` listener when `deleteTarget !== null`.
- [x] 4.2 Add tests in `web/src/pages/TaxonomyPages.test.tsx` verifying that deleting a custom field opens `ConfirmModal`, pressing `Escape` or clicking Cancel closes only `ConfirmModal` while leaving `CategoryCustomFieldsModal` open, a failed delete displays an inline error in `ConfirmModal`, and confirming deletes the field; verify `cd web && npx vitest run src/pages/TaxonomyPages.test.tsx` passes.

## 5. Migrate Products Page

- [x] 5.1 Update `web/src/pages/ProductsPage.tsx` to replace both `window.confirm()` calls (`handleBulkDelete` and `handleBulkConsumeAll`) with a shared `bulkConfirm` state driving `ConfirmModal` (`variant="destructive"` for bulk delete, `variant="primary"` with `busyLabel="Consuming..."` for bulk `Consume All`), preserving busy display during `Promise.allSettled` and closing after settlement to retain existing partial-failure selection retention and Undo/error feedback.
- [x] 5.2 Update `web/src/pages/ProductsPage.test.tsx` to remove all `window.confirm` spies and interact with the `ConfirmModal` dialog (`role="dialog"`) for bulk delete cancellation/confirmation and bulk `Consume All` cancellation/confirmation/partial failure, and verify `cd web && npx vitest run src/pages/ProductsPage.test.tsx` passes.

## 6. Migrate Product Detail Page

- [x] 6.1 Update `web/src/pages/ProductDetailPage.tsx` to replace all 3 `window.confirm()` calls (`handleSingleDelete`, `handleBulkDelete`, and header `Delete Product`) with discriminated `confirmState` driving `ConfirmModal` with `confirmBusy` and `confirmError`, adding missing `try/catch` and inline error display on header `Delete Product` and single-item delete while preserving partial-failure selection retention on bulk delete.
- [x] 6.2 Update `web/src/pages/ProductDetailPage.test.tsx` to remove all `window.confirm` spies and test cancellation/confirmation/inline error handling via `ConfirmModal` for header `Delete Product`, single item delete, and bulk item delete (including partial failure), and verify `cd web && npx vitest run src/pages/ProductDetailPage.test.tsx` passes.

## 7. Verification & Audit

- [x] 7.1 Run `rg -n "(window\.)?(confirm|alert|prompt)\(" web/src/` and verify zero matches remain in production or test files.
- [x] 7.2 Run the full frontend test suite (`cd web && npm test -- --run`), Go checks (`go test ./...`, `go vet ./...`, and `gopls check` on Go files resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), `make docs-build` (without regenerating screenshots), and `make build`, confirming all succeed cleanly.

## 8. Changelog

- [x] 8.1 Create `changelog.d/Changed/unify-confirm-modals.md` following `.agents/rules/changelog.md` with a concise user-facing bullet summarizing the unified custom confirmation modal across inventory, product detail, taxonomy, custom fields, and store layouts, and verify `make release-check` passes.

## Workflow follow-up

- After implementation and review pass, run `/openspec-archive-change unify-confirm-modals` to sync the delta specs into `openspec/specs/`.
