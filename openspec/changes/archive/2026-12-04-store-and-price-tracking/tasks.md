# Tasks

## 1. Database & Domain Foundations

- [x] 1.1 Add `internal/db/migrations/011_store_and_price_tracking.sql` adding `store_id` (`REFERENCES store_layouts(id) ON DELETE SET NULL`) and `unit_price_cents` (`CHECK (unit_price_cents IS NULL OR unit_price_cents >= 0)`) to `shopping_cart_items`, `store_id` and `price_cents` to `items`, and `idx_items_store_id` / `idx_items_product_price_history` indexes; verify in `internal/db/db_test.go` that migrations apply cleanly, negative prices fail constraints, and deleting a store preserves `items.price_cents` with `store_id = NULL`.
- [x] 1.2 Add currency minor-unit registry/validation (`currency_code`, default `"USD"`) and normalized unit-price conversion helpers across volume, weight, and length measurements in `internal/domain`; verify with unit tests in `internal/domain/domain_test.go` covering valid/invalid currency codes, variant-over-product measurement precedence, mixed-unit comparisons (e.g., `16 oz` vs `2 lb`), and missing measurements.

## 2. Backend Settings, Stores & Shopping API

- [x] 2.1 Expose `currency_code` on `GET /api/settings`, `PATCH /api/settings` (admin-only, HTTP 422 on invalid codes), and `GET /api/auth/status` (including Demo Mode); verify with API tests in `internal/api` covering defaults, normalization, non-admin rejection, and invalid-code rejection.
- [x] 2.2 Update `/api/shopping` cart handlers (`POST /api/shopping/cart`, `PATCH /api/shopping/cart/{cartItemId}`, `GET /api/shopping`, and `POST /api/shopping/cart/commit`) to validate and persist optional `store_id` and `unit_price_cents`, include `store_id`, `store_name`, and `unit_price_cents` in cart responses, and propagate `store_id` and `price_cents` onto every physical `items` row created on commit; verify in `internal/api/shopping_test.go` (including negative price rejection, unknown store rejection, and multi-unit commit propagation).
- [x] 2.3 Update `internal/demo` seeding to include sample Stores and sample priced items across active/consumed items so Demo Mode demonstrates price history, and verify demo initialization/reset tests pass.

## 3. Backend Items, Workflows & Product Price History API

- [x] 3.1 Extend `Item` queries and JSON responses plus `POST /api/items`, `PATCH /api/items/{id}`, and `POST /api/workflows/purchase` to accept, validate (HTTP 422 on unknown `store_id` or negative `price_cents`), clear (`null`), and return `store_id`, `store_name`, and `price_cents`; verify with backend API tests covering creation, partial patch, clearing, and invalid inputs.
- [x] 3.2 Add cross-lifecycle `price_history` calculation (`last_purchase`, `lowest_price`, and grouped `entries` with normalized unit prices across both active and consumed items) to `GET /api/products/{id}` in `internal/api/catalog.go`; verify with API tests covering consumed-item retention, multi-unit batch grouping, deleted-store preservation, and lowest-vs-last tracking.

## 4. Frontend Helpers, Settings & Stores UI

- [x] 4.1 Add currency formatting and decimal-string-to-minor-units input helpers in `web/src/utils/` (using `currency_code` from auth status/settings and `Intl.NumberFormat`), update `web/src/api.ts` types, and add `Currency` selection to `GeneralSettingsPanel.tsx`; verify with Vitest unit tests covering zero-decimal (`JPY`) and two-decimal (`USD`) formatting/parsing and Settings UI tests.
- [x] 4.2 Rename user-facing "Store Layouts" labels to **Stores** across `StoreLayoutsPage.tsx`, `StoreLayoutEditorModal.tsx`, `ShoppingPage.tsx`, `App.tsx`, and `Layout.tsx`, ensure stores can be created with a name only (aisle layout optional), and add an inline store quick-create flow usable from store selectors; verify in `StoreLayoutsPage.test.tsx` and `ShoppingPage.test.tsx`.
- [x] 4.3 Extend `web/src/utils/currency.ts` with math-aware `parsePriceInputToMinorUnits` (reusing `evaluateMathExpression` from `NumberInput.tsx` while preserving strict decimal-length validation on plain decimals), `PriceEntryMode` (`"each" | "total"`), `computeUnitPriceMinorUnits`, and `resolvePriceDraftOnBlur`; verify with `currency.test.ts`.

## 5. Frontend Shopping, Purchase & Product Detail UI

- [x] 5.1 Wire active store auto-defaulting on `Quick +N` and `Add to Cart` from `/shopping`, add optional Store selector (with quick-create) and Unit Price input to `PurchaseItemForm.tsx`, `CartReviewModal.tsx`, and `ScannerDrawer.tsx`, and render store/price badges on `In Cart` cards; verify with `PurchaseItemForm.test.tsx`, `CartReviewModal.test.tsx`, `Scanner.test.tsx`, and `ShoppingPage.test.tsx`.
- [x] 5.2 Add the compact **Price History** section (`Last Price`, `Lowest Price`, normalized unit price, and grouped purchase rows) and store/price display + inline editing on `Items in Stock` (both mobile cards and desktop table) in `ProductDetailPage.tsx`; verify in `ProductDetailPage.test.tsx` covering populated history, empty state, and inline store/price edits.
- [x] 5.3 Update user and configuration guides under `docs/` for Stores terminology, currency configuration, purchase/cart store & price entry, and product price history, then run `make docs-build` and `make docs-check` so generated docs (`README.md` and help pages) stay in sync.
- [x] 5.4 Add **`Each` | `Total`** price mode toggle (default `Each`, live `= $X.XX each (÷ N)` preview) and blur/`Enter` math evaluation to `PurchaseItemForm.tsx`, wire into `CartReviewModal.tsx` and `ScannerDrawer.tsx` so `Total` divides by `quantity`, add blur/`Enter` math resolution to inline price editing in `ProductDetailPage.tsx`, verify with component/page tests (`PurchaseItemForm.test.tsx`, `CartReviewModal.test.tsx`, `Scanner.test.tsx`, `ProductDetailPage.test.tsx`), and update `docs/use/shopping-mode.md` & `docs/use/inventory-and-expiration.md` (+ `make docs-build && make docs-check`).

## 6. Verification & Changelog

- [x] 6.1 Run full verification across backend and frontend: `go test ./...`, `go vet ./...`, and `gopls check` on Go files, plus `npm test` and `npm run build` in `web/` (and `make docs-check`), confirming zero failures or diagnostics.
- [x] 6.2 Add changelog fragment `changelog.d/Added/store-and-price-tracking.md` following `.agents/rules/changelog.md` with an indented `Upgrade note:` describing migration `011_store_and_price_tracking.sql` and the new `currency_code` Instance Configuration setting, and verify with `make release-check`.
