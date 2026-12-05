# Proposal

## Why

Itemized already lets households organize shopping by store aisle layouts and track package sizes on products and variants, but it does not record which store an item was bought from or what it cost. Adding lightweight store and price tracking gives households a clear price history per product (and normalized unit prices across package sizes) without turning the app into a complex budgeting tool, while laying the data foundation for future receipt scanning and food-waste insights.

## What Changes

- **First-class Stores (evolved from Store Layouts)**: Rename user-facing "Store Layouts" labels to **Stores**, allow creating a store by name alone (keeping aisle ordering and category exclusions optional), and support quick inline store creation when purchasing or staging cart items while preserving existing `/api/store-layouts` endpoints and `store_layouts` storage.
- **Household currency setting**: Add a configurable `currency_code` (defaulting to `USD`) to Instance Configuration (`Settings -> General`), exposed to administrators on `GET /api/settings` and to all authenticated users on `GET /api/auth/status` so prices format consistently across the household.
- **Optional store & unit price tracking**:
  - Add optional `store_id` and `unit_price_cents` (integer minor units) to `shopping_cart_items` and `store_id` and `price_cents` to `items` (with `ON DELETE SET NULL` when a store is deleted so historical prices are preserved).
  - Auto-default `store_id` from the selected `/shopping` store bar on `Quick +N` and `Add to Cart`, and allow setting or editing store and unit price in `Add to Cart`, `CartReviewModal` (`Add Details`), direct `Scan / Action` purchase, and item creation/editing (`POST /api/items`, `PATCH /api/items/{id}`, `POST /api/workflows/purchase`).
  - Support simple arithmetic expressions (e.g., `9.99 / 3`, `2.50 + 1.49`) in price fields, plus an **`Each` | `Total`** entry toggle on purchase and cart forms so entering a pack/total price (e.g., `9.99` for `quantity = 3`) computes and previews the per-unit price (`3.33`) before saving.
  - Propagate `store_id` and `unit_price_cents` onto every physical `items` row created during `POST /api/shopping/cart/commit`.
- **Product Price History & normalized unit pricing**:
  - Expose per-product price history on `GET /api/products/{id}` across both in-stock and consumed items (so consuming groceries does not erase price history), computing **Last price**, **Lowest price**, and normalized unit price (e.g., per `oz`, `100g`, `fl oz`, `100ml`) from variant or product measurements.
  - Render a compact **Price History** section on `/products/:id` plus store/price display and editing on `Items in Stock` (mobile cards and desktop table).
- **Non-goals (deferred)**: Receipt photo OCR/LLM scanning, food-waste dollar reporting, and trip budgeting/tax splits are intentionally excluded from this change.

## Capabilities

### New Capabilities
- `store-and-price-tracking`: Household currency configuration, first-class Stores creation and deletion preservation, optional store and minor-unit price tracking across cart and item lifecycles, normalized unit-price comparison, and persistent per-product price history across active and consumed items.

### Modified Capabilities
- `shopping-mode`: Rename user-facing Store Layouts to Stores, auto-default active store on `Quick +N` and `Add to Cart`, support optional store and unit price in cart staging/enrichment, and propagate them onto committed inventory items.
- `inventory-catalog`: Add optional `store_id`, `store_name`, and `price_cents` to `Item` records and purchase/item/product endpoints, and add `currency_code` to instance settings.
- `product-detail-responsive-ui`: Display compact Price History (last price, lowest price, unit price, and recent purchase rows) and item store/price metadata and editing in `Items in Stock` on `/products/:id`.

## Impact

- **Database**: New SQLite migration `internal/db/migrations/011_store_and_price_tracking.sql` altering `shopping_cart_items` and `items` and adding price-history indexes.
- **Backend (`internal/`)**: `internal/domain` (currency minor-unit metadata & unit-price normalization), `internal/api` (settings, auth status, shopping cart/commit, items, purchase workflow, product detail price history), and `internal/demo` (sample store and price seed data).
- **Frontend (`web/src/`)**: Currency formatting/parsing helpers (with math expression evaluation and `Each`/`Total` division), `GeneralSettingsPanel`, `StoreLayoutsPage` / `StoreLayoutEditorModal` / `ShoppingPage` / `App` (Stores terminology & quick-create), `PurchaseItemForm` / `CartReviewModal` / `ScannerDrawer`, and `ProductDetailPage`.
- **Documentation**: Updated user/configure guides under `docs/` and regenerated `README.md` via `make docs-build`.
