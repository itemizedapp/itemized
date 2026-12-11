# Tasks

## 1. Backend Price-Hint Computation & API

- [ ] 1.1 Implement batched per-product `price_hint` computation (last purchase, store-scoped preference with fallback, lowest price, and `>= 10%` cross-store recent comparison using normalized unit prices or comparable package prices) in `internal/api/store_price.go` / `internal/api/shopping.go` and attach `price_hint` to `ShoppingListItemView` and `ShoppingCartItemView` in `GET /api/shopping`, verifying with Go tests in `internal/api/shopping_test.go` and `internal/api/store_price_test.go` (covering unit-price vs package-price comparisons, outdated-sale filtering, incomparable measurements, and no-store behavior).
- [ ] 1.2 Document `price_hint` fields on `GET /api/shopping` in `docs/api.md` and verify API doc contract tests pass.

## 2. Shopping List & Cart UI Hints

- [ ] 2.1 Add `ShoppingPriceHint` types in `web/src/api.ts` and render `List` card price context (`~$X.XX` when store-matched, `~$X.XX · Store` on fallback/unfiltered, and quiet `"Cheaper at <Store>"` nudge when `cheaper_store` is present, with no trip or cart totals) in `web/src/pages/ShoppingPage.tsx`.
- [ ] 2.2 Pass `price_hint` to `web/src/components/shopping/PurchaseItemForm.tsx` for **Add to Cart** and **Edit Cart Item** to render the muted `Last` / `Lowest` historical price reference beneath the price field, verifying `List` and modal rendering in `web/src/pages/ShoppingPage.test.tsx`.
- [ ] 2.3 Update `docs/use/shopping-mode.md` and `docs/use/shopping-list.md`, and run `make docs-build` to verify docs checks pass.

## 3. Verification & Changelog

- [ ] 3.1 Run `go test ./...`, `go vet ./...`, `gopls check` on modified/all Go files, and `make check`, confirming all Go, frontend, API doc contract, and documentation checks pass with zero errors.
- [ ] 3.2 Add a changelog fragment at `changelog.d/Added/shopping-price-hints.md` following `.agents/rules/changelog.md` and verify with `make release-check`.
