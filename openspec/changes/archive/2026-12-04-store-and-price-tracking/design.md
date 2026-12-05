# Design

## Context

`itemized` currently stores store aisle configurations in `store_layouts` (`store_layouts` + `store_layout_categories`), household-shared pending purchases in `shopping_cart_items` (unified in migration `010_unify_shopping.sql`), and individual physical inventory units in `items` (`001_initial.sql`). Products and variants already carry canonical single-dimension measurements (`volume`, `weight`, `length`) validated in `internal/domain/domain.go`.

See `proposal.md` for motivation and the delta `specs/` files for externally observable requirements.

## Goals / Non-Goals

**Goals:**
- Introduce optional store and unit-price tracking across the cart staging -> commit -> inventory -> product detail lifecycle without slowing down barcode scanning or quick-add workflows.
- Reuse `store_layouts` as the underlying table for Stores so existing aisle rules and `/api/store-layouts` integrations remain intact.
- Compute accurate normalized unit prices across variants/products with different measurement units, and preserve price history after items are consumed or a store is deleted.
- Keep money representation exact using integer minor units (`price_cents`, `unit_price_cents`) paired with a household `currency_code` setting.

**Non-Goals:**
- Receipt image OCR/LLM parsing (deferred to follow-on change `receipt-price-scanning`).
- Food-waste disposition (`consumed_reason`) and waste dollar totals (deferred).
- Household grocery budgets, receipt trip totals, sales tax splitting, or charting libraries.

## Decisions

### 1. Keep `store_layouts` table and `/api/store-layouts` endpoints while renaming UI to "Stores"
- **Decision**: Retain the `store_layouts` SQLite table name, `store_layout_categories` foreign keys, and `/api/store-layouts` REST routes as canonical, while renaming all user-facing labels ("Store Layouts" -> "Stores", "Edit Store Layout" -> "Edit Store", etc.) and allowing a store to be created with just a name (empty `categories` rules).
- **Rationale**: Zero table-rename migration risk for existing SQLite databases and zero breaking changes for existing API consumers or Home Assistant setups. `StoreLayoutEditorModal` can also be invoked with a quick-create flow (or simplified name-only submit) from purchase/cart forms.
- **Alternative considered**: Renaming the SQLite table to `stores` and duplicating routes at `/api/stores`. Rejected as unnecessary churn for identical data.

### 2. Integer minor units (`price_cents` / `unit_price_cents`) + single household `currency_code`
- **Decision**: Store prices as nullable `INTEGER` columns (`unit_price_cents` on `shopping_cart_items`, `price_cents` on `items`) with `CHECK (... IS NULL OR ... >= 0)` and a single `currency_code` setting in `settings` (default `"USD"`). Validate `currency_code` in `internal/domain` against a curated ISO-4217 map carrying each currency's minor-unit exponent (`2` for `USD`/`EUR`/`GBP`/`CAD`/`AUD`/`CHF`/`NZD`/`SEK`/`NOK`/`DKK`/`MXN`/`BRL`/`INR`/`SGD`/`HKD`, `0` for `JPY`/`KRW`). Expose `currency_code` in both `GET /api/settings` (admin) and `GET /api/auth/status` (all authenticated users and demo mode).
- **Rationale**: Avoids IEEE-754 floating-point rounding bugs and avoids per-item currency mixing. Putting `currency_code` on `/api/auth/status` lets non-admin household members format and enter prices properly without opening `/api/settings` to non-admins.
- **Alternative considered**: Storing `REAL` dollars or per-item currency codes. Rejected due to float drift and cross-currency comparison complexity.

### 3. Per-unit pricing on both cart and items + batch grouping in price history
- **Decision**: `unit_price_cents` on `shopping_cart_items` and `price_cents` on `items` always represent the **price for 1 unit** (1 package/row). During `POST /api/shopping/cart/commit` (and `POST /api/items` / `POST /api/workflows/purchase` when `quantity > 1`), each created `items` row receives that unit's `store_id` and `price_cents`. When building `GET /api/products/{id}` `price_history`, query all `items` for `product_id` (including `consumed_on_date IS NOT NULL`) where `price_cents IS NOT NULL OR store_id IS NOT NULL`, and collapse contiguous/matching rows sharing `(effective_purchase_date, variant_id, store_id, price_cents)` into a single history entry with `quantity`.
- **Rationale**: Because `itemized` creates 1 row per physical item in `items`, storing per-unit `price_cents` ensures partial consumption or future per-item waste tracking stays exact without splitting totals. Grouping identical batch purchases in `price_history.entries` prevents 6 identical rows from cluttering the Product Detail page when a user buys a 6-pack or 6 cans at once.
- **Alternative considered**: Adding a separate `price_history` ledger table decoupled from `items`. Rejected because editing or deleting a mistaken item purchase would fall out of sync with a separate table.

### 4. Normalized unit-price conversion table in `internal/domain`
- **Decision**: Add a pure Go helper in `internal/domain` that inspects the item's `variant` measurement first (falling back to the `product` measurement if the variant has none) and converts `price_cents` into a canonical unit rate:
  - Weight: imperial (`oz`, `lb`) -> `$/oz` (display unit `"oz"`); metric (`mg`, `g`, `kg`) -> `$/100g` (display unit `"100g"`); ton units -> `$/kg` or `$/lb`.
  - Volume: US customary (`fl_oz`, `cup`, `pt`, `qt`, `gal`, `tsp`, `tbsp`) -> `$/fl_oz` (display unit `"fl_oz"`); metric (`ml`, `l`) -> `$/100ml` (display unit `"100ml"`).
  - Length: imperial (`in`, `ft`, `yd`, `mi`) -> `$/ft` (display unit `"ft"`); metric (`mm`, `cm`, `m`, `km`) -> `$/m` (display unit `"m"`).
  Store computed `unit_price_cents` (rounded `float64` or minor units) and `unit_price_unit` on `PriceHistoryEntry` and summary items (`last_purchase`, `lowest_price`). Lowest-price selection compares `price_cents` across priced entries (and surfaces unit price alongside it).
- **Rationale**: Reuses existing `domain.Measurement` without requiring new columns, handles mixed US/metric variants within a dimension cleanly, and is trivial to unit test in `internal/domain/domain_test.go`.

### 5. Active Store auto-defaulting on `/shopping`
- **Decision**: When the user has a saved Store selected in the `/shopping` store bar (not `All Stores`), `Quick +N`, `Add to Cart`, and `Scan to Cart` opened from `/shopping` pass that `store_id` by default (still overridable in the modal). When `All Stores` is selected, `store_id` defaults to `null`.
- **Rationale**: Zero extra taps when shopping at a specific store, while preserving multi-store cart flexibility since `store_id` lives on each `shopping_cart_items` row rather than globally on the cart.

### 6. Demo mode data & store deletion safety
- **Decision**: Migration `011_store_and_price_tracking.sql` uses `REFERENCES store_layouts(id) ON DELETE SET NULL` on both `shopping_cart_items.store_id` and `items.store_id`. Update `internal/demo` seeding to populate a couple of realistic stores and sample priced items so Demo Mode showcases price history out of the box.
- **Rationale**: Deleting a store never cascades away historical prices, and Demo Mode stays self-documenting.

### 7. Price input arithmetic and Each / Total entry mode
- **Decision**: Reuse `evaluateMathExpression` from `web/src/components/NumberInput.tsx` inside `parsePriceInputToMinorUnits` when the trimmed input contains arithmetic operators/parentheses (`+`, `-`, `*`, `/`, `×`, `÷`, `(`, `)`), while preserving strict decimal-length validation (`fracPart.length <= minorUnits`) on plain decimal literals. On blur or `Enter`, valid arithmetic expressions resolve to the formatted currency string while invalid or incomplete drafts are left untouched so the user can finish editing or see submit-time validation errors.
- **Decision**: Add an `Each` | `Total` (`PriceEntryMode`) segmented toggle on multi-quantity purchase/cart forms (`PurchaseItemForm.tsx`, wired through `CartReviewModal.tsx` and `ScannerDrawer.tsx`), defaulting to `Each`. Toggling between `Each` and `Total` preserves the user's raw draft text without mutating it; when `Total` is active, submission computes `Math.round(parsedMinorUnits / Math.max(1, quantity))` and displays a live `= <formatted> each (÷ N)` preview whenever `quantity > 1`. Single-item inline price editing in `ProductDetailPage.tsx` edits one physical unit per row, so it keeps single-item semantics and gains arithmetic evaluation only.
- **Rationale**: Keeps the backend API contract (`unit_price_cents` / `price_cents` as per-unit integer minor units) untouched, prevents destructive floating-point rewrite while toggling `Each`/`Total`, and guarantees non-negative, finite integer rounding.

## Risks / Trade-offs

- **SQLite migration on existing `items` / `shopping_cart_items` tables** -> Use simple `ALTER TABLE ... ADD COLUMN` statements with nullable defaults and `ON DELETE SET NULL` FKs (supported by SQLite 3.x when `PRAGMA foreign_keys = ON`), plus partial index `idx_items_product_price_history` to keep `GET /api/products/{id}` fast.
- **Unit-price rounding for sub-cent rates (e.g., `$0.004 / oz` or JPY)** -> Return `unit_price_cents` as `float64` minor units (e.g., `24.5` cents = `$0.25/oz` or `$0.245/oz` formatted with 2–3 decimals when needed) rather than truncating to integer minor units, avoiding misleading `0` unit prices on bulk staples.
- **Multi-driver `INSERT INTO items` calls** -> There are three production `INSERT INTO items` sites (`shopping.go`, `items.go`, `workflows.go`). Centralizing or updating all three consistently (with validation helper for `store_id` and `price_cents`) prevents missed fields.

## Migration Plan

1. Add `internal/db/migrations/011_store_and_price_tracking.sql`:
   - `ALTER TABLE shopping_cart_items ADD COLUMN store_id INTEGER REFERENCES store_layouts(id) ON DELETE SET NULL;`
   - `ALTER TABLE shopping_cart_items ADD COLUMN unit_price_cents INTEGER CHECK (unit_price_cents IS NULL OR unit_price_cents >= 0);`
   - `ALTER TABLE items ADD COLUMN store_id INTEGER REFERENCES store_layouts(id) ON DELETE SET NULL;`
   - `ALTER TABLE items ADD COLUMN price_cents INTEGER CHECK (price_cents IS NULL OR price_cents >= 0);`
   - `CREATE INDEX idx_items_store_id ON items (store_id);`
   - `CREATE INDEX idx_items_product_price_history ON items (product_id, purchased_on_date DESC, id DESC) WHERE price_cents IS NOT NULL OR store_id IS NOT NULL;`
2. Migration runs automatically on server startup via `db.Migrate`, requires no downtime or manual backfill (`NULL` means unset), and existing data remains untouched.
