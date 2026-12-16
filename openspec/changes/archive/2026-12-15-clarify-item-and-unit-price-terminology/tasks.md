# Tasks

## 1. Database Migration

- [x] 1.1 Create `internal/db/migrations/019_rename_item_price_cents.sql` to rename `shopping_cart_items.unit_price_cents` to `item_price_cents`, and add/update a migration test in `internal/db/db_test.go` verifying `item_price_cents` preserves existing values and non-negative `CHECK` validation; verify with `go test ./internal/db/...`.

## 2. Backend Go API and LLM Extractor Updates

- [x] 2.1 Update `internal/api/shopping.go` to read, validate, persist, broadcast, and serialize `item_price_cents` (`ItemPriceCents`) instead of `unit_price_cents` on `shopping_cart_items` and cart payloads (preserving `items.price_cents` on commit), and verify `internal/api/shopping_test.go` passes after updating cart payload assertions.
- [x] 2.2 Update `internal/llm/receipt.go` and `internal/api/receipt.go` to use `item_price_cents` (`ItemPriceCents`) in receipt extraction structs, LLM prompt instructions, and `/api/shopping/cart/apply-receipt`, and verify `go test ./internal/llm/...` and `go test ./internal/api -run TestReceipt` pass after updating `internal/llm/llm_test.go` and `internal/api/receipt_test.go`.
- [x] 2.3 Update `compareShoppingPricePoints` in `internal/api/store_price.go` to emit `"item_price"` instead of `"package_price"`, update `internal/api/store_price_test.go` (and `shopping_test.go` if asserting `compared_by`), and verify `go test ./internal/api/...` passes.

## 3. Frontend API Types, Helpers, Forms, and Tests

- [x] 3.1 Update `web/src/api.ts` (`ShoppingCartItem.item_price_cents`, `ReceiptMatchLine.item_price_cents`, `ReceiptApplyUpdate.item_price_cents`, `ShoppingCheaperStore.compared_by: "unit_price" | "item_price"`) and rename `computeUnitPriceMinorUnits` to `computeItemPriceMinorUnits` in `web/src/utils/currency.ts` (updating `web/src/utils/currency.test.ts`), verifying `cd web && npx vitest run src/utils/currency.test.ts` passes.
- [x] 3.2 Update `web/src/components/shopping/PurchaseItemForm.tsx` (`itemPriceInput` / `onItemPriceInputChange`, `Item Price (<CURRENCY>, optional)` label, `aria-label="Item price"`) and `web/src/components/products/ItemEditModal.tsx` (`Item Price (<CURRENCY>)` label, `aria-label="Edit item price"`, `"Enter a valid non-negative item price."`), keeping `Total Price` in `Total` mode; verify `PurchaseItemForm.test.tsx` and `ProductDetailPage.test.tsx` pass after updating label/error assertions.
- [x] 3.3 Update `web/src/components/ScannerDrawer.tsx`, `web/src/components/products/AddItemModal.tsx`, `web/src/components/shopping/CartReviewModal.tsx`, and `web/src/components/shopping/ReceiptMatchModal.tsx` to use `itemPriceInput` / `item_price_cents`, `computeItemPriceMinorUnits`, and `"Enter a valid non-negative item price."`, and verify `CartReviewModal.test.tsx`, `ReceiptMatchModal.test.tsx`, `Scanner.test.tsx`, and `ShoppingPage.test.tsx` pass after updating assertions.

## 4. Documentation Updates

- [x] 4.1 Update `docs/use/shopping-mode.md` (replacing "unit price" with "item price" on lines 36 and 45) and `docs/api.md` (updating cart/receipt `item_price_cents`, `compared_by: "item_price"`, and clarifying normalized `unit_price_cents` + `unit_price_unit` on `price_history`), and verify with `rg -n "unit_price_cents|package_price|unit price" docs/`.

## 5. Verification and Changelog

- [x] 5.1 Run full verification checks: `cd web && npm test`, `go test ./...`, `go vet ./...`, `gopls check` on Go files, `make docs-build` (rebuilding generated docs, in-app help, and `README.md` without regenerating screenshots), and `make build` (rebuilding `web/dist` and `./itemized`), confirming zero failures or diagnostics.
- [x] 5.2 Add a changelog fragment at `changelog.d/Changed/clarify-item-and-unit-price-terminology.md` following `.agents/rules/changelog.md` with an indented `Upgrade note:` documenting migration `019` (`shopping_cart_items.unit_price_cents` -> `item_price_cents`) and the breaking REST API field renames, and verify with `make release-check`.

## Workflow follow-up

- Archive the change (`openspec-archive-change`) once implementation, verification checks, docs build, and changelog validation are complete.
