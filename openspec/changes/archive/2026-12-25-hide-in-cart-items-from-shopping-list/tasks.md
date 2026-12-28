# Tasks

## 1. Backend (`internal/api/shopping.go` & tests)

- [x] 1.1 Update `loadShoppingState` in `internal/api/shopping.go` to compute `needed`, `inCart`, and `captured := inCart >= needed` before building `dismissedList` and `groupMap`, skipping captured items so fulfilled items (and their now-empty category sections) are omitted from `groups` and `dismissed_items` while `counts.to_buy` matches the exact item count in `groups`. Keep partial-quantity items (`0 < inCart < needed`) in `groups` and keep `ShoppingListItemView.Captured` unchanged in the JSON struct for API compatibility. Verify by compiling and running existing shopping API tests (`go test ./internal/api -run TestShopping`).
- [x] 1.2 Add/update Go tests in `internal/api/shopping_test.go` verifying: (a) staging full needed quantity removes the item and its empty category group from `GET /api/shopping` `groups` while `counts.to_buy` decrements and `/api/shopping-list` stays unaffected; (b) partial staging keeps the item in `groups` with `in_cart_quantity` and `captured: false`; (c) removing or decrementing the cart entry below `needed_quantity` restores the item to `groups`; (d) a dismissed item that becomes captured is omitted from `dismissed_items` until un-captured. Verify `go test ./internal/api -run TestShopping` passes.

## 2. Frontend & i18n (`web/src/pages/ShoppingPage.tsx`, locales, tests)

- [x] 2.1 Update `web/src/pages/ShoppingPage.tsx` to defensively filter out any captured items and empty groups on the `List` tab (`visibleGroups`), simplify `List` card rendering by removing the obsolete crossed-off (`line-through`, muted emerald, demoted secondary `Add to Cart`) branches, and render the cart-aware empty state when `visibleGroups.length === 0 && inCartCount > 0` (`Scan Item to Cart` leftmost, `View In Cart` switching to `"cart"`, and `+ Add to List`). Verify TypeScript compilation (`npm --prefix web run build` or `npx --prefix web tsc --noEmit`).
- [x] 2.2 Add `shopping.list.emptyAllInCart` and `shopping.list.viewInCart` translations to `web/src/locales/en.json`, `de.json`, `es.json`, `fr.json`, and `nl.json` matching `web/src/locales/glossary.md`, and verify JSON validity and key parity across locales.
- [x] 2.3 Update existing tests and add new Vitest coverage in `web/src/pages/ShoppingPage.test.tsx` verifying that fulfilling an item via `Quick +N` or `Add to Cart` removes it (and an empty category heading) from `List`, partially-staged items remain visible with `X in cart` and `Quick +N`, removing/decrementing in `In Cart` brings the item back to `List`, and clearing the last `List` item while `In Cart` is non-empty shows the cart-aware empty state with `Scan Item to Cart` leftmost and a working `View In Cart` button. Verify `npm --prefix web test -- ShoppingPage.test.tsx` passes.

## 3. Documentation

- [x] 3.1 Update `docs/use/shopping-mode.md` and `docs/use/shopping-list.md` to explain that items leave the **List** tab once their needed quantity is staged in **In Cart** (reappearing if removed or reduced in **In Cart**), keeping both `audience: user` guides under 1,000 words with leading screenshots, lowercase `itemized` outside sentence starts, and accurate `capabilities:`/`screens:` front matter. Verify with `make docs-check`.

## 4. Verification and changelog

- [x] 4.1 Run `npm --prefix web test`, `go test ./...`, `go vet ./...`, `gopls check` on Go files, `make docs-build` (without regenerating screenshots), `make docs-check`, and `make build` (rebuilding `web/dist` and the `./itemized` binary), fixing all reported diagnostics or failures.
- [x] 4.2 Add changelog fragment `changelog.d/Changed/hide-in-cart-items-from-shopping-list.md` following `.agents/rules/changelog.md` describing that fulfilled items now leave the Shopping **List** tab once in **In Cart** (with a cart-aware empty state and **View In Cart** shortcut).
