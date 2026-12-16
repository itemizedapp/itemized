# Proposal

## Why

Itemized currently overloads the term **Unit Price** across the UI, API, and database: in `price_history` and `price_hint` it represents normalized cost per measurement unit (such as `$0.80 / 100 g`, `$0.25 / oz`, or `$0.25 / ct`), whereas in shopping cart records (`shopping_cart_items.unit_price_cents`), receipt scanning payloads, and purchase forms (`PurchaseItemForm`) it labels or stores the per-item ("Each") shelf price (`$4.99`). Making the breaking terminology cleanup now while the user base is small aligns the schema, REST API, UI, and documentation cleanly before issue #59 adds price history charts and shrinkflation comparisons.

## What Changes

- Standardize price terminology everywhere around three distinct concepts:
  - **Unit Price**: normalized cost per canonical measurement unit (for example, `$0.80 / 100 g`, `$0.25 / oz`, or `$0.25 / ct`), using `unit_price_cents` + `unit_price_unit` exclusively for this meaning.
  - **Item Price**: per-item (`Each`) price paid for a single inventory unit (for example, `$4.00`).
  - **Total Price**: combined price for a multi-quantity entry (`Quantity > 1`), divided by quantity to store each item's price.
- **BREAKING**: Add SQLite migration `019_rename_item_price_cents.sql` renaming `shopping_cart_items.unit_price_cents` to `item_price_cents` (`items.price_cents` remains unchanged since each `items` row already represents a single physical item).
- **BREAKING**: Rename `unit_price_cents` to `item_price_cents` on Shopping Cart API payloads (`GET /api/shopping`, `POST /api/shopping/cart`, `PATCH /api/shopping/cart/{cartItemId}`).
- **BREAKING**: Rename `unit_price_cents` to `item_price_cents` on Receipt Matching and Apply APIs and LLM extraction schema (`POST /api/shopping/cart/match-receipt`, `POST /api/shopping/cart/apply-receipt`, alongside `total_price_cents`).
- **BREAKING**: Rename `ShoppingCheaperStore.compared_by` enum value `"package_price"` to `"item_price"` (`"unit_price" | "item_price"`) in `GET /api/shopping`.
- Update `PurchaseItemForm` (`Item Price (<CURRENCY>, optional)`, `aria-label="Item price"`), `ItemEditModal` (`Item Price (<CURRENCY>)`, `aria-label="Edit item price"`), validation error messages (`"Enter a valid non-negative item price."`), frontend API types, and `computeUnitPriceMinorUnits` -> `computeItemPriceMinorUnits`.
- Update Go tests, Vitest tests, user docs (`docs/use/shopping-mode.md`), and API docs (`docs/api.md`), and rebuild generated outputs (`make docs-build`, `make build`).

## Capabilities

### New Capabilities
<!-- None -->

### Modified Capabilities
- `store-and-price-tracking`: Rename `shopping_cart_items.unit_price_cents` to `item_price_cents`, rename `compared_by` `"package_price"` to `"item_price"`, and standardize `Item Price` / `Total Price` input labels and validation errors.
- `shopping-mode`: Rename cart `unit_price_cents` to `item_price_cents` across staging and checkout commit, and update `Add to Cart`, `Add Details`, and `Edit` wording to `Item Price` / `Total Price`.
- `receipt-price-scanning`: Rename receipt line and batch-apply `unit_price_cents` fields to `item_price_cents` and align per-item price wording in extraction and review UI specs.
- `web-ui`: Update `ProductDetailPage` `Add Item` and `ItemEditModal` labels and accessible names to use `Item Price` (`Each` / single mode) and `Total Price` (bulk `Total` mode), reserving `Unit Price` for Price History normalized pricing.

## Impact

- **Database**: `internal/db/migrations/019_rename_item_price_cents.sql`, `internal/db/db_test.go`.
- **Backend Go & LLM**: `internal/api/shopping.go`, `internal/api/receipt.go`, `internal/api/store_price.go`, `internal/llm/receipt.go`, and tests (`internal/api/shopping_test.go`, `internal/api/receipt_test.go`, `internal/api/store_price_test.go`, `internal/llm/llm_test.go`).
- **Frontend UI & Tests**: `web/src/api.ts`, `web/src/utils/currency.ts`, `web/src/components/shopping/PurchaseItemForm.tsx`, `web/src/components/products/ItemEditModal.tsx`, `web/src/components/ScannerDrawer.tsx`, `web/src/components/products/AddItemModal.tsx`, `web/src/components/shopping/CartReviewModal.tsx`, `web/src/components/shopping/ReceiptMatchModal.tsx`, and Vitest suites.
- **Integrations**: Checked `integrations/` (Home Assistant integration has no price field references).
- **Documentation & Release**: `docs/use/shopping-mode.md`, `docs/api.md`, `make docs-build`, `make build`, and `changelog.d/Changed/clarify-item-and-unit-price-terminology.md` with an `Upgrade note:`.
