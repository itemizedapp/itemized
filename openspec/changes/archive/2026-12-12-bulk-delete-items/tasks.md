# Tasks

## 1. ItemsBulkBar Overflow Action

- [x] 1.1 Update `web/src/components/ItemsBulkBar.tsx`: extend `ItemBulkBusyAction` with `"delete"`, add `onDelete: () => void` to `ItemsBulkBarProps`, import `Trash2` from `lucide-react`, and render a divider (`my-1 border-t border-slate-200 dark:border-slate-800`) followed by a destructive rose `Delete Item` button (`Deleting...` when `busyAction === "delete"`) at the bottom of both `items-bulk-more-menu` (desktop `role="menuitem"`) and `items-bulk-mobile-sheet` (mobile sheet), matching `web/src/components/ProductsBulkBar.tsx`; verify TypeScript compilation cleanly in `web/`.
- [x] 1.2 Update `web/src/components/ItemsBulkBar.test.tsx`: pass `onDelete` in `renderBulkBar` and add assertions verifying `Delete Item` renders below a horizontal divider with rose styling in both the desktop `More` popover menu and mobile upward sheet, closes the menu/sheet and invokes `onDelete` on click, and shows `Deleting...` while disabled when `busyAction === "delete"`; verify with `npm test` in `web/`.

## 2. ProductDetailPage Confirmation & Bulk Delete Wiring

- [x] 2.1 Update `web/src/pages/ProductDetailPage.tsx`: implement `handleBulkDelete` using `window.confirm(\`Delete ${count} selected item${count === 1 ? "" : "s"}?\`)`, calling `DELETE /api/items/${itemId}` via `Promise.allSettled`, setting `bulkBusyAction("delete")`, retaining `failedIds` in selection with an error toast (`Failed to delete X of Y item(s).`) on partial failure, clearing selection and showing a status toast (`Deleted 1 item.` / `Deleted N items.`) on full success, and calling `refresh()`; pass `onDelete={() => void handleBulkDelete()}` to `<ItemsBulkBar>`.
- [x] 2.2 Update `web/src/pages/ProductDetailPage.test.tsx`: add tests covering desktop and mobile bulk `Delete Item` flows — confirming the `window.confirm` prompt text for singular and plural selections, verifying cancel issues zero `DELETE` requests and preserves selection, verifying confirm issues `DELETE /api/items/:id` for each selected item, clears selection, refreshes stock, and shows the status toast, and verifying partial failure keeps failed IDs selected and shows the error toast; verify with `npm test` in `web/`.

## 3. Verification & Changelog

- [x] 3.1 Run full frontend and backend verification: `npm test` in `web/`, `go test ./...`, `go vet ./...`, `gopls check` on Go files, and `make build` (rebuilding `web/dist` and the `itemized` binary), confirming zero errors or warnings.
- [x] 3.2 Add a user-facing changelog fragment at `changelog.d/Added/bulk-delete-items.md` following `.agents/rules/changelog.md` and validate formatting with `make release-check`.
