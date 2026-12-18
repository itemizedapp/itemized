# Proposal

## Why

Products sold by weight, volume, length, or bulk count—such as Roma tomatoes bought at `1.44 lb` for `$1.99/lb`—do not fit fixed-size variants, yet `itemized` currently only stores measurements on products and variants (requiring a fixed numeric value alongside a unit) and only supports `Each` or `Total` price entry. Enabling per-item measurements (with a product default unit) and a `Unit` price entry mode lets households accurately record variable purchases, compute register prices and normalized price history, and extract weighed receipt lines automatically.

## What Changes

- **Product opt-in and unit-only default (`use_item_measurements`)**:
  - Add a `use_item_measurements` boolean on `products` (default `false`), configurable on `/products/new`, `/products/:id/edit`, and inline product creation inside `Scan -> Purchase`.
  - Allow products with `use_item_measurements = true` to specify a unit-only default (`type` + `unit`, with `value = NULL`), while preserving support for variants and resolving effective measurement as `item -> variant -> product`.
  - When toggling `use_item_measurements` from `false` to `true` on an existing product that has a fixed product measurement (e.g., `1 lb`), preserve the unit on the product, clear its fixed value to `NULL`, and atomically backfill that prior measurement onto existing items of that product that lack an item or variant measurement.
- **Per-item measurement persistence**:
  - Add the 8 nullable measurement columns (`volume_value/unit`, `weight_value/unit`, `length_value/unit`, `count_value/unit`) to `items` and `shopping_cart_items` via the next sequential additive SQLite migration (`020_variable_item_measurements.sql`), preserving `price_cents` / `item_price_cents` as the single source of truth for stored prices.
  - Validate per-item and per-cart-item measurements when provided (positive `value > 0` paired with a valid matching `unit` in at most one dimension).
- **Per-item measurement entry and `Unit` price mode**:
  - Show a per-item measurement input (unit pre-filled from the product's default unit) in Purchase (`Scan -> Purchase`, `AddItemModal`), Shopping (`Add to Cart`, `CartReviewModal`), and `ItemEditModal` when `use_item_measurements` is enabled (or when editing an item that already carries a measurement).
  - Add a `Unit` option alongside `Each` and `Total` (`[ Each | Total | Unit ]`) on variable-measurement products (or items with a measurement), labeled with the active entered unit (e.g., `Unit Price (USD / lb)`), computing `price_cents = round(unitPriceMinor * measurementValue)` with `quantity > 1` applying the measurement per item.
  - Default price mode to `Unit` for new purchases/cart additions on variable-measurement products, open existing saved priced items in `Each` mode on edit to avoid rounding drift, and block submission when a `Unit` price is entered without a positive measurement value.
- **Receipt scanning for weighed/measured lines**:
  - Pass each cart item's `use_item_measurements` flag, default unit, and staged measurement into receipt parsing, and extract optional `measurement_value` and `measurement_unit` on `ReceiptLineMatch` so weighed lines (e.g., `1.44 LB @ 1.99/LB 2.87`) populate measurement (`1.44 lb`) and `total_price_cents` (`287`) with `quantity: null` instead of misclassifying `1.44` as `quantity`.
  - Allow viewing/editing extracted measurements and using `Unit` price mode in `ReceiptMatchModal`, and persist reviewed measurements atomically alongside `store_id` and `item_price_cents` in `POST /api/shopping/cart/apply-receipt`.
- **Price history, shopping hints, and UI display**:
  - Update `EffectiveMeasurement` / `CalculateUnitPrice` to resolve `item -> variant -> product` and anchor normalization to a product's unit-only default when in the same dimension.
  - Update price history grouping (`computeProductPriceHistory`) and `buildShoppingPriceHints` to incorporate item measurements so differently weighed purchases on the same day remain distinct and comparable.
  - Display per-item measurement badges (e.g., `1.44 lb`) across `ProductDetailPage` (`Items in Stock` and `Consumed History`) and `ShoppingPage` (`In Cart` and `Put Away`).

## Capabilities

### New Capabilities

### Modified Capabilities
- `inventory-catalog`: Add `use_item_measurements` and unit-only default measurement support on `Product` (with transition backfill on opt-in), and add optional per-item measurement storage, validation, and API support on `Item` records.
- `store-and-price-tracking`: Resolve unit prices via `item -> variant -> product` (including unit-only product defaults), incorporate item measurements in price history grouping and shopping hints, and add `Unit` price entry mode computing `price_cents` from entered measurement and unit rate.
- `shopping-mode`: Support per-item measurements and `Unit` price entry on `shopping_cart_items` (including `Add to Cart`, `CartReviewModal`, commit to `items`, and `In Cart` / `Put Away` measurement display).
- `receipt-price-scanning`: Extract, validate, review, and atomically apply optional per-item measurements (plus `Unit` price entry) for weighed/measured receipt lines without conflating decimal weights with `quantity`.
- `product-detail-responsive-ui`: Support per-item measurement entry, `Unit` price mode, and measurement display/editing across `AddItemModal`, `ItemEditModal`, `Items in Stock`, and `Consumed History` on `/products/:id`.
- `web-ui`: Add the `use_item_measurements` toggle and unit-only default unit selector on `/products/new`, `/products/:id/edit`, and inline `Scan -> Purchase` product creation, plus per-item measurement and `Unit` price entry in `PurchaseItemForm`.

## Impact

- **Database**: Additive migration `internal/db/migrations/020_variable_item_measurements.sql` (sequential after `019_rename_item_price_cents.sql`, adjusting if another migration lands first) and schema/migration tests in `internal/db/db_test.go`.
- **Backend**: `internal/domain/domain.go`, `internal/domain/price.go`, `internal/api/catalog.go`, `internal/api/items.go`, `internal/api/workflows.go`, `internal/api/shopping.go`, `internal/api/store_price.go`, `internal/api/receipt.go`, `internal/llm/receipt.go`, plus unit and API integration tests.
- **Frontend**: `web/src/api.ts`, `web/src/utils/currency.ts`, `web/src/components/MeasurementFields.tsx`, `web/src/components/ScannerDrawer.tsx`, `web/src/components/shopping/PurchaseItemForm.tsx`, `web/src/components/shopping/CartReviewModal.tsx`, `web/src/components/shopping/ReceiptMatchModal.tsx`, `web/src/components/products/AddItemModal.tsx`, `web/src/components/products/ItemEditModal.tsx`, `web/src/pages/ProductFormPage.tsx`, `web/src/pages/ProductDetailPage.tsx`, `web/src/pages/ShoppingPage.tsx`, and accompanying Vitest specs.
- **Docs**: `docs/api.md` and relevant `docs/use/` guides (`make docs-build`).
