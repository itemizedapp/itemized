# Tasks

## 1. Backend Atomic Custom Field Reorder Endpoint

- [x] 1.1 Register `PUT /api/categories/{id}/fields/reorder` wrapped with `interactiveOnly(...)` in `internal/api/server.go` and implement `handleReorderCategoryFields` in `internal/api/custom_fields.go` (404 for unknown category, 422 for missing/duplicate/inherited/unknown `field_ids`, single SQLite transaction updating `sort_order` to `0..n-1` and `updated_at`, returning HTTP 200 with resolved `{"fields": [...]}`); verify the package builds with `go test ./internal/api -run TestCategoryFields`.
- [x] 1.2 Add tests in `internal/api/custom_fields_test.go` covering multi-position atomic reordering, inherited-field ordering preservation, 404 on unknown category, 422 on missing/duplicate/inherited/unknown `field_ids`, and 403 rejection for `itm_...` Personal API Tokens in both local and Home Assistant modes; verify with `go test ./internal/api -run TestCategory`.
- [x] 1.3 Document `PUT /api/categories/{id}/fields/reorder` in `docs/api.md` and confirm the documented request/response shape matches `handleReorderCategoryFields`.

## 2. Shared Zero-Dependency Pointer Sortable Hook

- [x] 2.1 Implement `web/src/hooks/usePointerSortable.ts` (and minimal reusable `DragHandle` styling helper if appropriate) using Pointer Events only (`touch-action: none` handle, `setPointerCapture` guarded for Safari, ~4px vertical activation threshold, midpoint-based insertion index calculation, dimmed source row + indigo drop-target indicator state, `requestAnimationFrame` nearest-scroll-ancestor edge auto-scrolling, and clean abort on `Escape` / `pointercancel` / unmount); verify TypeScript compilation via `cd web && npx tsc --noEmit`.
- [x] 2.2 Add unit tests in `web/src/hooks/usePointerSortable.test.ts` mocking `getBoundingClientRect` and dispatching `PointerEvent`/`KeyboardEvent`s to verify drag threshold, forward and backward multi-position reordering, insertion index updates, `Escape`/`pointercancel` abort, disabled state, and edge auto-scroll; verify with `cd web && npx vitest run src/hooks/usePointerSortable.test.ts`.

## 3. Store Layout Editor Drag-and-Drop

- [x] 3.1 Integrate `usePointerSortable` into `web/src/components/shopping/StoreLayoutEditorModal.tsx` with a left-side `GripVertical` drag handle (`aria-label="Drag to reorder <hierarchyName>"`), dimmed active row, indigo insertion indicator line, and modal body edge auto-scrolling while keeping existing Up/Down buttons and `Shown`/`Excluded` toggles unchanged; verify with `cd web && npx tsc --noEmit`.
- [x] 3.2 Add/update tests in `web/src/pages/StoreLayoutsPage.test.tsx` verifying drag-and-drop category reordering persists the new `sort_order` sequence on **Save Store**, `Escape`/`pointercancel` leaves row order unchanged, and existing Up/Down buttons still work; verify with `cd web && npx vitest run src/pages/StoreLayoutsPage.test.tsx`.

## 4. Category Custom Fields Drag-and-Drop & Optimistic Reorder

- [x] 4.1 Add `reorderCategoryFields(categoryId, fieldIds)` to `web/src/api.ts` calling `PUT /api/categories/{id}/fields/reorder` and update `web/src/components/taxonomy/CategoryCustomFieldsModal.tsx` to integrate `usePointerSortable` on **Direct Fields** only (keeping inherited fields read-only and non-draggable, disabling drag handles while `editingFieldId !== null`), routing both drag drops and Up/Down clicks through an optimistic cache update that commits the server response or rolls back with an inline `role="alert"` error and refetch on failure; verify with `cd web && npx tsc --noEmit`.
- [x] 4.2 Add/update tests in `web/src/pages/TaxonomyPages.test.tsx` covering drag-and-drop multi-position reordering sending `PUT /api/categories/{id}/fields/reorder`, optimistic rollback + inline alert on API error, disabled handles during inline edit, non-draggable inherited fields, and preserved Up/Down buttons; verify with `cd web && npx vitest run src/pages/TaxonomyPages.test.tsx`.
- [x] 4.3 Update `docs/use/locations-and-categories.md` to mention drag-and-drop reordering alongside arrow buttons for category custom fields and verify the wording matches the implemented UI.

## 5. Label Designer Cell Element Drag-and-Drop

- [x] 5.1 Replace pairwise swapping in `web/src/components/settings/LabelPrintingPanel.tsx` with a slot-preserving `reorderCellFields(fromPosInCell, toPosInCell)` helper covering only `sameCellIndices` (enabled fields in `selectedCell`), and wire `usePointerSortable` drag handles onto both the stacked mobile card layout (`@[680px]:hidden`) and the wide 6-column desktop `<table>` (`hidden @[680px]:block`) while keeping QR Code un-draggable, inline controls interactive, and existing Up/Down buttons functional with zero horizontal overflow; verify with `cd web && npx tsc --noEmit`.
- [x] 5.2 Add/update tests in `web/src/pages/SettingsPage.test.tsx` verifying drag-and-drop reordering in both the mobile card list and desktop table reorders only enabled fields in the selected cell (leaving other cells and disabled fields untouched), leaves QR Code non-draggable, and preserves Up/Down button reordering; verify with `cd web && npx vitest run src/pages/SettingsPage.test.tsx`.
- [x] 5.3 Update `docs/configure/label-printing.md` to mention drag-and-drop reordering of fields in the Label Designer and verify the wording matches the implemented UI.

## 6. Integration Verification & Changelog

- [x] 6.1 Run the full verification suite: `cd web && npm test`, `go test ./...`, `go vet ./...`, `gopls check` on Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), `make docs-build` (without regenerating screenshots), and `make build` (rebuilding `web/dist` and the `itemized` binary), fixing any failures or diagnostics.
- [x] 6.2 Add a changelog fragment at `changelog.d/Added/drag-and-drop-sorting.md` following `.agents/rules/changelog.md` summarizing drag-and-drop sorting across Store Layouts, Category Custom Fields, and the Label Designer (plus the new atomic custom-field reorder endpoint), and validate fragment formatting with `make release-check`.
