# Tasks

## 1. Database Migration and Domain Measurement Logic

- [ ] 1.1 Check the highest migration number in `internal/db/migrations/` (expected `019_rename_item_price_cents.sql`) and add sequential additive migration `internal/db/migrations/020_variable_item_measurements.sql` adding `use_item_measurements INTEGER NOT NULL DEFAULT 0` to `products` and the 8 nullable measurement columns (`volume_value`, `volume_unit`, `weight_value`, `weight_unit`, `length_value`, `length_unit`, `count_value`, `count_unit`) to `items` and `shopping_cart_items`; add schema/migration tests in `internal/db/db_test.go` and verify `go test ./internal/db/...` passes.
- [ ] 1.2 Add `ValidateProductMeasurement(m Measurement, useItemMeasurements bool)` in `internal/domain/domain.go` allowing unit-only product defaults (`value == nil` with valid `unit`) when `useItemMeasurements` is `true` while requiring positive `value > 0` paired with `unit` on standard products, variants, items, and cart items; verify unit tests in `internal/domain/domain_test.go` pass.
- [ ] 1.3 Update `EffectiveMeasurement`, `EffectiveMeasurementValueAndUnit`, and `CalculateUnitPrice` in `internal/domain/price.go` to resolve `item -> variant -> product` and anchor unit-price normalization to a product's unit-only default when in the same dimension; verify unit tests in `internal/domain/domain_test.go` (or `price_test.go`) pass.

## 2. Backend Catalog, Items, Workflows, and Shopping Cart APIs

- [ ] 2.1 Update `Product` serialization and `POST /api/products` / `PATCH /api/products/:id` in `internal/api/catalog.go` to persist `use_item_measurements`, validate unit-only product defaults, and—when toggling `use_item_measurements` from `false` to `true` on an existing fixed-measurement product—atomically preserve the product unit, clear the product value to `NULL`, and backfill the old measurement onto unmeasured items without a variant measurement; verify with Go API tests.
- [ ] 2.2 Update `Item` serialization, `POST /api/items`, `PATCH /api/items/:id`, `POST /api/items/bulk` (`action: "update"`), and `POST /api/workflows/purchase` (`internal/api/items.go`, `internal/api/workflows.go`) to validate, persist, update, clear, and replicate (`quantity > 1`) per-item measurements (plus `new_product.use_item_measurements` inline creation); verify with Go API tests.
- [ ] 2.3 Update `ShoppingCartItem`, `POST /api/shopping/cart`, `PATCH /api/shopping/cart/{cartItemId}`, and `POST /api/shopping/cart/commit` (`internal/api/shopping.go`) to validate, store, edit, clear, and propagate per-item measurements onto created `items` rows on checkout commit; verify with `go test ./internal/api/...`.

## 3. Price History and Shopping Price Hints

- [ ] 3.1 Update `computeProductPriceHistory` and `buildShoppingPriceHints` (`internal/api/store_price.go`) to read item measurement columns, compute unit prices using `item -> variant -> product` (anchored to unit-only product defaults), and include effective measurement `(value, unit)` in the price history grouping key so differently weighted purchases on the same day remain distinct; verify tests in `internal/api/store_price_test.go` pass.

## 4. Receipt Scanning Extraction, Review, and Apply

- [ ] 4.1 Update `llm.ReceiptCartItem`, `llm.ReceiptLineMatch`, `buildReceiptPrompt`, and `ParseReceipt` (`internal/llm/receipt.go`) to pass each cart item's `use_item_measurements` flag, product default unit, and staged measurement, extract optional `measurement_value` and normalized `measurement_unit` on weighed receipt lines without misclassifying decimal weights as `quantity`, and clear invalid/non-positive pairs safely; verify tests in `internal/llm/llm_test.go` pass.
- [ ] 4.2 Update `loadReceiptInput` and `POST /api/shopping/cart/apply-receipt` (`internal/api/receipt.go`) to supply cart item measurement context and atomically persist optional per-item measurement fields alongside `store_id` and `item_price_cents` (validating with `domain.ValidateMeasurement` and leaving omitted measurements unchanged); verify tests in `internal/api/receipt_test.go` pass.

## 5. Frontend Utilities, Types, and Product Measurement Opt-In

- [ ] 5.1 Extend `web/src/utils/currency.ts` (`PriceEntryMode = "each" | "total" | "unit"` and `computeItemPriceMinorUnits` supporting measurement multiplication rounded to nearest minor unit) and update `web/src/api.ts` types for `use_item_measurements` and item/cart/receipt measurement fields; verify `web/src/utils/currency.test.ts` passes.
- [ ] 5.2 Update `web/src/components/MeasurementFields.tsx` to support unit-only mode (`allowUnitOnly` / `Default Unit` picker without requiring a numeric value), and wire the **Variable measurement per item** toggle + default unit selector into `web/src/pages/ProductFormPage.tsx` and inline `Scan -> Purchase` product creation (`web/src/components/ScannerDrawer.tsx`, `web/src/components/shopping/PurchaseItemForm.tsx`); verify with Vitest tests in `ProductFormPage.test.tsx` and `Scanner.test.tsx`.

## 6. Purchase, Cart, Item Edit, and Receipt Match Forms + Display

- [ ] 6.1 Update `web/src/components/shopping/PurchaseItemForm.tsx` (used by `ScannerDrawer`, `AddItemModal`, and `CartReviewModal`) to show per-item measurement fields (pre-filled from product default unit), expose `[ Each | Total | Unit ]` on variable-measurement products (or items with a measurement), default new purchases/cart additions to `Unit` while opening existing saved items in `Each`, preview computed item price (`= $2.87 item (1.44 lb @ $1.99 / lb)`), and block submission if a `Unit` price is entered without a positive measurement value; verify with Vitest tests (`PurchaseItemForm.test.tsx`, `CartReviewModal.test.tsx`, `Scanner.test.tsx`).
- [ ] 6.2 Update `web/src/components/products/ItemEditModal.tsx` to display, edit, bulk-edit (with mixed-value preservation), and clear per-item measurements and support `Unit` price entry alongside `Each`/`Total` (opening existing priced items in `Each`); verify with Vitest tests.
- [ ] 6.3 Update `web/src/components/shopping/ReceiptMatchModal.tsx` to display and edit extracted measurements (defaulting unit from product default on `use_item_measurements` items), support `Unit` price mode on variable-measurement rows, and submit measurement updates to `POST /api/shopping/cart/apply-receipt`; verify tests in `web/src/components/shopping/ReceiptMatchModal.test.tsx` pass.
- [ ] 6.4 Display recorded per-item measurements (e.g., `1.44 lb`) on `web/src/pages/ProductDetailPage.tsx` (`Items in Stock` desktop/mobile and `Consumed History`) and `web/src/pages/ShoppingPage.tsx` (`In Cart` and `Put Away`); verify tests in `ProductDetailPage.test.tsx` and `ShoppingPage.test.tsx` pass.

## 7. Documentation, Full Verification, and Changelog

- [ ] 7.1 Update `docs/api.md` and relevant `docs/use/` user guides to document `use_item_measurements`, unit-only product defaults, per-item/cart measurements, `Unit` price entry, and weighed receipt extraction; verify `make docs-build` succeeds cleanly.
- [ ] 7.2 Run full project verification: `go test ./...`, `go vet ./...`, `gopls check` on Go files, `npm test` (in `web/`), `make docs-build` (without regenerating screenshots), and `make build`, confirming all tests, checks, docs, and binary builds pass cleanly.
- [ ] 7.3 Add changelog fragment `changelog.d/Added/variable-item-measurements.md` following `.agents/rules/changelog.md` (with an indented `Upgrade note:` line describing the automatic additive SQLite migration) and verify `make release-check` passes.

## Workflow follow-up

- After implementation and verification complete, run `/openspec-archive-change` (or `openspec archive variable-item-measurements`) to sync delta specs to `openspec/specs/` and archive the change.
