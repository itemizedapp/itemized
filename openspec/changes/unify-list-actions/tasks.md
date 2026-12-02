# Tasks

## 1. Layout & Mobile Dock Foundation

- [x] 1.1 Update `web/src/components/Layout.tsx` so custom `mobileDock` content renders inside a flexible single-track container (`grid-cols-1`) rather than a hardcoded `grid-cols-2`, and wrap `web/src/pages/ShoppingPage.tsx`'s two dock buttons in `<div className="grid h-full w-full grid-cols-2">...</div>` so Shopping Mode's bottom dock layout remains unchanged; verify with `npm --prefix web test -- Layout.test.tsx ShoppingPage.test.tsx` (updating or adding assertions for custom dock rendering and Shopping Mode dock layout).

## 2. Unified Selection, Cards, and Inline Quick Actions

- [x] 2.1 Unify selection state in `web/src/pages/ProductsPage.tsx` around a shared `visibleItems` projection covering both inventory lists and `/?status=shopping_list`, adding the select-all header checkbox and selection row highlight to the Shopping List desktop table and clearing selection on `queryStr` changes; verify in `web/src/pages/ProductsPage.test.tsx` that checking boxes on Shopping List selects rows without mutating or calling `PUT /api/shopping-list/{id}`.
- [x] 2.2 Unify mobile cards across all list views in `web/src/pages/ProductsPage.tsx` with a top-right selection checkbox, stock count badge in the metadata row, and card-level click navigation that ignores `a`, `button`, `input`, and `label` targets; verify with `ProductsPage.test.tsx` assertions covering mobile card selection and card navigation across both inventory lists and Shopping List.
- [x] 2.3 Align inline quick actions in `web/src/pages/ProductsPage.tsx`: keep `Consume` (when `in_stock_count > 0`) on inventory lists, replace Shopping List's inline `Remove` action with inline `Mark Bought` (`PUT /api/shopping-list/{id}` with `{"checked": true}`), and hide inline action buttons and the trailing desktop `Actions` column across all list views when `quick_actions_enabled` is `false`; update `web/src/pages/ProductsPage.test.tsx` and `docs/use/shopping-list.md` + `docs/use/inventory-and-expiration.md`, then verify `npm --prefix web test -- ProductsPage.test.tsx`.

## 3. Responsive Bulk Action Bar & Overflow Menu/Sheet

- [x] 3.1 Create `web/src/components/ProductsBulkBar.tsx` implementing the desktop sticky floating bar (`hidden lg:flex`) with clear selection, selected count, primary contextual workflow action(s), and upward `More` popover, alongside the mobile/tablet (`< lg`) bottom dock takeover via `useMobileDock()` (`[x N]`, single primary CTA with automatic fallback to `Mark Bought` on inventory lists when 0 selected products are in stock, and `More` upward sheet with `Select all` / `Deselect all`, outside-click, and `Escape` dismissal); verify component behavior and dock restoration in `ProductsPage.test.tsx`.
- [x] 3.2 Wire batch `Mark Bought` (`PUT /api/shopping-list/{id}` with toast + `View` link to `/?status=shopping_list` when run outside Shopping List), batch `Consume` (`POST /api/products/{id}/consume-next` with multi-item Undo toast backed by `PATCH /api/items/{id}`), batch `Add to Shopping List` (`POST /api/shopping-list`), and batch `Remove from List` (`DELETE /api/shopping-list/{id}` keeping low-stock items and surfacing a mixed-selection notice) alongside `Merge`, `Reclassify`, and separated destructive `Delete Product` in `web/src/pages/ProductsPage.tsx`; update `docs/use/variants-and-barcodes.md` and `docs/configure/upc-and-ai.md`, and verify all bulk workflows and partial-failure handling in `web/src/pages/ProductsPage.test.tsx`.

## 4. Account Settings Copy & Help Assets

- [x] 4.1 Update the `Quick Actions` description in `web/src/components/settings/AccountPreferencesPanel.tsx` and settings docs (`docs/configure/settings.md`, `docs/configure/accounts-and-sso.md`) to reflect one-tap list actions (`Consume` on inventory lists and `Mark Bought` on the Shopping List) and regenerate `web/src/generated/help/index.ts` via `npm --prefix web run help:build`; verify with `npm --prefix web test -- SettingsPage.test.tsx docs-check.test.ts`.

## 5. Verification & Changelog

- [x] 5.1 Run full frontend and backend verification checks: `npm --prefix web test`, `npm --prefix web run build`, `go test ./...`, `go vet ./...`, and `gopls check` on Go files, confirming all tests, builds, and static checks pass with zero errors.
- [x] 5.2 Add changelog fragment `changelog.d/Changed/unify-list-actions.md` following `.agents/rules/changelog.md` and verify formatting with `make release-check`.
