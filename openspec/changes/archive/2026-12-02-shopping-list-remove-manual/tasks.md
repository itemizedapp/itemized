# Tasks

## 1. Shopping List Card Actions & Tests

- [x] 1.1 Update `web/src/pages/ShoppingPage.tsx` to add `removingProductId` state and `handleRemoveFromList(item)` calling `DELETE /api/shopping-list/${item.product_id}` (`ShoppingListDeleteResponse`), showing `Removed ${item.name} from shopping list.` (or `${item.name} stayed on the list because stock is below its minimum.` if `res.still_on_list`), invalidating `["shopping"]`, `["shopping-list"]`, and `invalidateInventoryQueries(qc)`, and surfacing errors via `setPageError`. Verify TypeScript compilation (`npm --prefix web run build`) passes cleanly.
- [x] 1.2 Update the `List` tab card top-right header in `web/src/pages/ShoppingPage.tsx` to render an icon-only `Hide for now` (`EyeOff`) button and, when `item.manually_added_to_shopping_list && !(item.minimum_value != null && item.in_stock_count < item.minimum_value)`, an adjacent icon-only `Remove from list` (`Trash2`) button side by side using the same `rounded-lg p-1 text-slate-400 ...` and `h-4 w-4` styling as the `In Cart` card delete buttons, and add `title="Remove from cart"` to both `In Cart` delete buttons (`Needs Details` and `Ready`). Verify visually and via DOM assertions that `Hide for now` has no visible text span and `Remove from list` matches `In Cart` delete icon classes.
- [x] 1.3 Add unit tests in `web/src/pages/ShoppingPage.test.tsx` verifying: (a) a manually added non-low-stock item renders both `Hide <name> for now` (icon-only, no visible text) and `Remove <name> from list` side by side with matching `p-1` / `h-4 w-4` styling, and clicking remove calls `DELETE /api/shopping-list/{id}` and shows a status notice; (b) a manually added item that is already staged in `In Cart` still shows `Remove <name> from list` and clears cleanly; (c) a low-stock-only item and a manually added item below `minimum_value` omit `Remove <name> from list` while keeping `Hide <name> for now`; (d) a concurrent `still_on_list: true` response displays the low-stock fallback notice. Verify with `npm --prefix web test -- --run src/pages/ShoppingPage.test.tsx`.

## 2. User Documentation

- [x] 2.1 Update `docs/use/shopping-mode.md` and `docs/use/shopping-list.md` to document removing manually added items directly via the trash icon next to the hide icon on `List` cards (alongside `Remove from List` in Inventory bulk actions), and rebuild generated help assets with `make docs-build` and verify with `make docs-check`.

## 3. Full Verification

- [x] 3.1 Run the full frontend test suite and production build (`npm --prefix web test` and `npm --prefix web run build`) and confirm all tests and type/bundle checks pass.
- [x] 3.2 Run `go test ./...`, `go vet ./...`, and `gopls check` on Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`) and confirm zero errors or diagnostics.

## 4. Changelog

- [x] 4.1 Add a changelog fragment at `changelog.d/Added/shopping-list-remove-manual.md` following `.agents/rules/changelog.md` describing the inline remove action on manually added Shopping List cards, and validate formatting with `make release-check`.
