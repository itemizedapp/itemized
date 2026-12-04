# Tasks

## 1. Shopping List & Cart Card Actions

- [x] 1.1 Update `+ New Store` in `web/src/pages/ShoppingPage.tsx` to replace `border-dashed` and muted slate text with the solid secondary button styling matching `Edit Store` (`border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800`), and verify TypeScript compilation passes with `npm --prefix web run build`.
- [x] 1.2 Update `List` item cards and quick-add handler in `web/src/pages/ShoppingPage.tsx`: compute `remainingNeeded = Math.max(1, (item.needed_quantity || 1) - item.in_cart_quantity)`, replace `handleOneTapAddToCart` with `handleQuickAddToCart(item, remainingNeeded)` calling `POST /api/shopping/cart` with `{ product_id: item.product_id, quantity: remainingNeeded, details_confirmed: false }`, render outlined `Quick +${remainingNeeded}` on the left (only when `!isCaptured`) and solid-indigo `Add to Cart` opening `CartReviewModal` (`kind: "add_from_list"`) on the right (demoted to outlined secondary styling when `isCaptured`), and verify with `npm --prefix web run build`.
- [x] 1.3 Update `In Cart` -> `Needs Details` cards in `web/src/pages/ShoppingPage.tsx` to collapse the duplicate `Scan` and `Review` buttons into a single solid-indigo `Add Details` button (`setReviewTarget({ kind: "single", cartItem: item })`), and verify with `npm --prefix web run build`.
- [x] 1.4 Update `web/src/components/shopping/CartReviewModal.tsx` so `add_from_list` initializes `quantity` to `Math.max(1, (activeListItem.needed_quantity || 1) - activeListItem.in_cart_quantity)` and remove any unused `focusScan` references if no longer needed, verifying with `npm --prefix web test -- --run src/components/shopping/CartReviewModal.test.tsx`.

## 2. Frontend Tests

- [x] 2.1 Update and add unit tests in `web/src/pages/ShoppingPage.test.tsx` and `web/src/components/shopping/CartReviewModal.test.tsx` verifying: (a) `+ New Store` uses solid secondary border styling without `border-dashed`; (b) uncaptured `List` cards show outlined `Quick +N` on the left (staging `N = max(1, needed_quantity - in_cart_quantity)` via `POST /api/shopping/cart` with `details_confirmed: false` without clobbering existing cart entries) and solid-indigo `Add to Cart` on the right opening `CartReviewModal` with remaining quantity pre-filled; (c) captured `List` cards omit `Quick +N` and render `Add to Cart` with secondary outlined styling; (d) `Needs Details` cards render a single `Add Details` button (no `Scan` or `Review` buttons). Verify all targeted tests pass via `npm --prefix web test -- --run src/pages/ShoppingPage.test.tsx src/components/shopping/CartReviewModal.test.tsx`.

## 3. User Documentation

- [x] 3.1 Update `docs/use/shopping-mode.md` and `docs/use/shopping-list.md` to document `Add to Cart` (upfront details modal into `Ready`), `Quick +N` (1-tap default staging of remaining quantity), and the single `Add Details` action on `Needs Details` cards; rebuild help assets with `make docs-build` and verify with `make docs-check`.

## 4. Full Verification

- [x] 4.1 Run the full frontend test suite and production build (`npm --prefix web test` and `npm --prefix web run build`) and confirm all tests and type/bundle checks pass.
- [x] 4.2 Run `go test ./...`, `go vet ./...`, and `gopls check` on Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`) and confirm zero errors or diagnostics.

## 5. Changelog

- [x] 5.1 Add a changelog fragment at `changelog.d/Changed/shopping-cart-action-clarity.md` following `.agents/rules/changelog.md` summarizing the clearer `List` card actions (`Quick +N` and upfront `Add to Cart`), single `Add Details` button on `Needs Details`, and solid `+ New Store` button styling, and validate formatting with `make release-check`.
