# Design

## Context

`itemized` currently stores measurements (`volume`, `weight`, `length`, `count`) exclusively on `products` and `variants` (`internal/domain/domain.go`), and `domain.ValidateMeasurement` requires both a numeric value and a unit. Unit-price normalization (`internal/domain/price.go`) resolves `EffectiveMeasurement(variant, product)` and anchors conversions to the product's default unit. Purchase, cart, item-edit, and receipt review forms currently support `Each` and `Total` price entry modes (`web/src/utils/currency.ts`), storing integer minor units (`items.price_cents`, `shopping_cart_items.item_price_cents`). See `proposal.md` for motivation.

## Goals / Non-Goals

**Goals:**
- Support explicit per-item measurement opt-in (`use_item_measurements`) on products with optional unit-only defaults, configurable on Product create/edit and inline `Scan -> Purchase` product creation.
- Store optional per-item measurements on `shopping_cart_items` and `items`, propagating from cart to inventory on checkout commit and from receipt matching into cart items.
- Resolve effective measurement as `item -> variant -> product` and anchor unit-price calculations to a product's unit-only default when present in the same dimension.
- Support `Unit` price entry mode alongside `Each` and `Total`, keeping `price_cents` / `item_price_cents` as the single persisted price source of truth.
- Extend multimodal receipt parsing, review UI, and atomic `apply-receipt` to extract and persist weighed/measured line items without misclassifying decimal measurements as `quantity`.

**Non-Goals:**
- Storing a separate persisted `unit_price_cents` column alongside `price_cents`.
- Tracking partial measurement consumption (e.g., consuming `0.5 lb` out of a `1.44 lb` item) or splitting weights mid-lifecycle.
- Adding new measurement fields to printable label templates (`internal/printer/templates/item.json`).

## Decisions

### 1. Product opt-in (`use_item_measurements`) and unit-only defaults
- **Decision**: Add `use_item_measurements INTEGER NOT NULL DEFAULT 0` to `products` (mirroring `use_item_names`). Relax product-level measurement validation via a dedicated helper (`ValidateProductMeasurement(m, useItemMeasurements)`) so that when `use_item_measurements` is `true`, a product may specify `unit` without `value` (`value = nil`), while still rejecting multiple dimensions, unknown units, non-positive values, or a `value` without a `unit`. Variants, items, and cart items continue to require both a positive `value > 0` and valid `unit`.
- **Rationale**: Mirroring `use_item_names` keeps standard packaged-product workflows uncluttered while making variable-weight opt-in explicit and discoverable—including in inline `Scan -> Purchase` product creation where produce/bulk items are commonly added.
- **Alternative considered**: Implicit opt-in via unit-only `weight_value = NULL, weight_unit = 'lb'`. Rejected because leaving a numeric value blank to mean "sold by weight" is non-obvious and precludes enabling per-item entry on products without a pre-set default unit.
- **Transition backfill**: When `PATCH /api/products/{id}` toggles `use_item_measurements` from `false` to `true` on an existing product that currently has a fixed valued measurement (e.g. `1 lb`), the handler atomically in the same transaction:
  1. Preserves the product's `*_unit` and clears its `*_value` to `NULL`.
  2. Backfills that prior product measurement onto any existing `items` of that product that currently have no item measurement and whose variant (if any) has no measurement.
  This preserves historical unit-price data when converting an existing product to variable measurements.

### 2. Additive SQLite schema for `items` and `shopping_cart_items`
- **Decision**: Add `use_item_measurements` on `products` and the 8 standard nullable measurement columns (`volume_value REAL`, `volume_unit TEXT`, `weight_value REAL`, `weight_unit TEXT`, `length_value REAL`, `length_unit TEXT`, `count_value REAL`, `count_unit TEXT`) to both `items` and `shopping_cart_items` in the next sequential migration (`020_variable_item_measurements.sql`). Note: `019_rename_item_price_cents.sql` already exists; if another in-flight change (such as `category-custom-fields`) adds a migration first, adjust the numeric prefix sequentially before applying.
- **Rationale**: Reusing the exact 8-column `domain.Measurement` representation across `products`, `variants`, `shopping_cart_items`, and `items` avoids polymorphic key/value JSON parsing in SQL queries and integrates directly with `domain.ValidateMeasurement`.

### 3. `item -> variant -> product` resolution & unit-only anchor
- **Decision**: Extend `domain.EffectiveMeasurement` / `domain.EffectiveMeasurementValueAndUnit` to accept `(itemMeas, variantMeas, productMeas)` and resolve the first positive measurement (`item` > `variant` > `product`). In `domain.CalculateUnitPrice`, inspect the product's unit (`productUnit`, even when `productValue == nil`) so a unit-only product default (e.g., `lb`) still anchors unit-price normalization for same-dimension items (e.g., normalizing a `680 g` item to `lb`).
- **Rationale**: Keeps existing variant and product behavior 100% intact when item measurements are unset, while letting variable-weight items inherit the product's preferred comparison axis.
- **Price History grouping**: Extend `computeProductPriceHistory` (`internal/api/store_price.go`) to select item measurement columns and include `(effectiveMeasVal, effectiveMeasUnit)` in `groupKey` so two differently weighed purchases on the same date (`1.44 lb` vs `1.10 lb`) stay separate entries, while identical multi-quantity items (`quantity = 3`, each `1.5 lb`) still collapse cleanly.

### 4. `Unit` price mode and `price_cents` single source of truth
- **Decision**: Keep `price_cents` (`item_price_cents` on cart items) as the only persisted price column. When the user enters a price in `Unit` mode, compute `price_cents = Math.round(unitPriceMinor * measurementValue)` on the frontend using the entered measurement value and unit (e.g., `1.44 lb * $1.99/lb = 287` cents).
  - With `quantity > 1`, the entered measurement is **per item**, so each created `Item` row receives that measurement and `price_cents`.
  - Default price mode to **`Unit`** for new purchases/cart additions on `use_item_measurements` products; open existing saved items/cart entries with a saved price in **`Each`** mode on edit so saved cents do not drift on reopen (allowing switching to `Unit` to recalculate).
  - Expose **`Unit`** in the `[ Each | Total | Unit ]` control only when `use_item_measurements` is enabled on the product or the edited item already has a measurement; label it `Unit Price (<CURRENCY> / <unit>)` using the entered measurement unit; block submission if a `Unit` price is entered without a positive measurement value.
- **Rationale**: Avoids dual-source-of-truth drift between stored register price and stored unit price, and ensures `Total` / `Each` / price history / shopping hints require zero special-casing.

### 5. Receipt scanning extraction and atomic apply
- **Decision**:
  - Extend `llm.ReceiptCartItem` with `use_item_measurements`, `default_measurement_unit`, and staged item measurement so the multimodal prompt can match weighed lines accurately.
  - Extend `llm.ReceiptLineMatch` with optional `measurement_value *float64` and `measurement_unit *string`. Instruct the model to extract printed weights/volumes/lengths/counts (e.g., `1.44 LB @ 1.99/LB 2.87` -> `measurement_value: 1.44, measurement_unit: "lb", quantity: null, total_price_cents: 287`) and never place decimal measurements in `quantity`.
  - Normalize common receipt unit abbreviations (e.g., `lb`/`lbs`/`#` -> `lb`, `oz` -> `oz`, `kg` -> `kg`, `g` -> `g`, `fl oz` -> `fl_oz`) and discard invalid or non-positive pairs to `null` in `ParseReceipt`.
  - In `ReceiptMatchModal`, show editable per-item measurement inputs (pre-filled from the receipt line or defaulted to the product's default unit for `use_item_measurements` rows) and support `Unit` price mode alongside `Each` and `Total`.
  - Extend `POST /api/shopping/cart/apply-receipt` updates with optional measurement fields (`volume/weight/length/count` value+unit) validated with `domain.ValidateMeasurement` and persisted atomically alongside `store_id` and `item_price_cents` (leaving existing cart measurements unchanged when measurement keys are omitted).

## Risks / Trade-offs

- **Rounding on very small measurements** → Entering `0.15 lb @ $1.99/lb` rounds to `30` cents (`$0.30`), so deriving back `30 / 0.15` displays `$2.00 / lb` instead of `$1.99 / lb`. Mitigation: `$0.30` is the actual register price paid; opening existing saved items in `Each` mode prevents accidental re-rounding on unrelated edits.
- **LLM OCR confusion between decimal weight and discrete quantity** → Models may initially put `1.44` into `quantity`. Mitigation: Explicit prompt rules and examples distinguishing discrete `quantity` from `measurement_value` + `measurement_unit`, backed by unit tests in `internal/llm/llm_test.go`.
- **Sequential migration number collision** → Both `category-custom-fields` (currently in-progress, drafted with `019`) and `019_rename_item_price_cents.sql` (already on disk) touch migrations. Mitigation: Target `020_variable_item_measurements.sql` and verify the highest migration number in `internal/db/migrations/` right before creating the file during implementation.

## Migration Plan

1. Add `internal/db/migrations/020_variable_item_measurements.sql` (additive `ALTER TABLE` statements on `products`, `items`, and `shopping_cart_items`—safe for existing SQLite databases with automatic startup migration).
2. Add schema/migration tests in `internal/db/db_test.go` verifying defaults (`use_item_measurements = 0`, `NULL` item/cart measurements) and idempotent migration on existing data.
3. No destructive down-migration needed; existing rows remain valid with `NULL` item measurements.
