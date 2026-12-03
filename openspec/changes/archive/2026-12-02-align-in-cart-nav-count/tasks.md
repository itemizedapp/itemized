# Tasks

## 1. Backend cart entry count

- [x] 1.1 Update `buildShoppingState` in `internal/api/shopping.go` so `Counts.InCart` equals `len(cartItems)` (removing `inCartUnits`), while keeping `inCartByProduct[ci.ProductID] += ci.Quantity` unit-based for `InCartQuantity` and `Captured`; verify `go test ./internal/api -run TestShopping` passes after updating the count test assertions.
- [x] 1.2 Update `internal/api/shopping_test.go` assertions (where 1 confirmed entry + 1 unreviewed `quantity = 2` entry, and later 2 confirmed entries totaling 3 units, are tested) to assert `Counts.InCart == 2` while `InCartQuantity` / `CartItems[...].Quantity` remains unit-based (`3`); verify `go test ./internal/api -run TestShopping` passes.

## 2. Frontend mobile bottom dock & sidebar count alignment

- [x] 2.1 Update `web/src/pages/ShoppingPage.tsx` to derive `const inCartCount = cartItems.length` and use `inCartCount` in the `List` tab mobile bottom dock (`In Cart (${inCartCount})` label and `inCartCount > 0` emerald highlight), the `cart` tab `Finish & Print` / `Finish Shopping` disabled check (`inCartCount === 0`), and the dock `useEffect` dependency array; verify existing `ShoppingPage.test.tsx` cases remain green (updating any mock fixture whose `counts.in_cart` did not match `cart_items.length`).
- [x] 2.2 Add tests in `web/src/pages/ShoppingPage.test.tsx` covering multi-unit cart entries (both a single confirmed entry with `quantity = 2` and mixed `Needs Details` + `Ready` entries with quantities > 1) verifying the `List` tab mobile bottom dock `In Cart (N)` count matches the top `In Cart` header badge(s) rather than sum of quantities while `List` cards still show unit progress (`2 in cart`), and verify `web/src/components/Layout.test.tsx` passes with entry-based `counts.in_cart`.

## 3. Verification

- [x] 3.1 Run frontend tests and checks (`npm --prefix web test -- --run src/pages/ShoppingPage.test.tsx src/components/Layout.test.tsx` and `npm --prefix web run build` / typecheck) and verify all tests and build checks pass.
- [x] 3.2 Run `go test ./...`, `go vet ./...`, and `gopls check` on modified/all Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`) and confirm zero errors or diagnostics.

## 4. Changelog

- [x] 4.1 Add a changelog fragment at `changelog.d/Fixed/align-in-cart-nav-count.md` following `.agents/rules/changelog.md` describing the aligned `In Cart` bottom dock and sidebar entry counts, and verify with `make release-check` (if available) or format check.
