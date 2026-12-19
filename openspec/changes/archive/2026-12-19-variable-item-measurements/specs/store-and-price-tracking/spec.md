## MODIFIED Requirements

### Requirement: Normalized unit-price calculation from measurements
When a priced purchase has a positive measurement (item first, falling back to variant, then falling back to product), the system SHALL normalize the unit price into the product's default measurement mapped unit (including a unit-only product default where `value = null` and `unit` is set) when the product defines a same-dimension measurement, or otherwise into the entry's mapped unit. Tiny units (`mg`/`g` → `100g`, `ml` → `100ml`, `tsp`/`tbsp` → `fl_oz`, `mm`/`cm` → `m`, `in` → `ft`) SHALL scale while human-scale units stay as-is. The system SHALL convert between any same-dimension units and reject cross-dimension or missing-measurement conversions.

#### Scenario: Comparing different package sizes in weight units
- **WHEN** a product with default `16 oz` has a `16 oz` variant bought for `$4.00` (`400` minor units) and a `2 lb` (`32 oz`) variant bought for `$6.40` (`640` minor units)
- **THEN** the computed unit prices normalize to `$0.25 / oz` and `$0.20 / oz` respectively

#### Scenario: Normalizing to a human-scale product default unit
- **WHEN** a product has a default measurement of `1 lb` and variants `1 lb` bought for `$7.49` (`749` minor units) and `3 lb` bought for `$17.99` (`1799` minor units)
- **THEN** the computed unit prices normalize to `$7.49 / lb` (`unit_price_unit: "lb"`) and `~$6.00 / lb` (`unit_price_unit: "lb"`) respectively

#### Scenario: Resolving unit price from per-item measurement and unit-only product default
- **WHEN** a product has `use_item_measurements = true` with a unit-only default of `lb` (`weight_value: null, weight_unit: "lb"`) and an item has `weight_value = 1.44, weight_unit = "lb"` and `price_cents = 287` (and another item has `weight_value = 680, weight_unit = "g"` and `price_cents = 299`)
- **THEN** effective measurement resolves `item -> variant -> product`, yielding `~$1.99 / lb` (`unit_price_unit: "lb"`) for the `1.44 lb` item and anchoring the `680 g` item to `"lb"` (`unit_price_unit: "lb"`)

#### Scenario: Item measurement overrides variant and product measurements
- **WHEN** an item has `weight_value = 1.25, weight_unit = "lb"` on a variant with `weight_value = 1, weight_unit = "lb"`
- **THEN** unit-price calculation uses the item's `1.25 lb` measurement rather than the variant's `1 lb`

#### Scenario: Normalizing smaller variants to a larger product default unit
- **WHEN** a product has a default measurement of `1 gal` and a `64 fl_oz` variant bought for `$2.50` (`250` minor units)
- **THEN** the computed unit price normalizes to `$5.00 / gal` (`unit_price_unit: "gal"`)

#### Scenario: Scaling tiny measurement units to readable denominators
- **WHEN** a product, variant, or item measurement uses tiny units such as `500 g` at `$4.00`, `750 ml` at `$12.00`, `50 cm` at `$5.00`, `24 in` at `$4.00`, or `6 tsp` (`1 fl_oz`) at `$2.00`
- **THEN** the computed unit prices scale to `$0.80 / 100 g` (`"100g"`), `$1.60 / 100 ml` (`"100ml"`), `$10.00 / m` (`"m"`), `$2.00 / ft` (`"ft"`), and `$2.00 / fl oz` (`"fl_oz"`) respectively

#### Scenario: Anchoring cross-system variants to the product default unit
- **WHEN** a product has a default measurement of `16 oz` and a `500 g` (`~17.637 oz`) variant is bought for `$4.00` (`400` minor units)
- **THEN** the computed unit price normalizes to the product's default unit (`~$0.2268 / oz`, `unit_price_unit: "oz"`) rather than `"100g"`

#### Scenario: Falling back to the entry's mapped unit when no product default is set
- **WHEN** a product has no default measurement and a `2 lb` variant is bought for `$6.40` (`640` minor units) while a `16 oz` variant is bought for `$4.00` (`400` minor units)
- **THEN** the `2 lb` entry normalizes to `$3.20 / lb` (`unit_price_unit: "lb"`) and the `16 oz` entry normalizes to `$0.25 / oz` (`unit_price_unit: "oz"`)

#### Scenario: Comparing different pack sizes in count units
- **WHEN** a product's `12 ct` variant was bought for `$3.60` (`360` minor units) and an `18 ct` variant was bought for `$4.50` (`450` minor units)
- **THEN** the computed unit prices normalize to `$0.30 / ct` and `$0.25 / ct` (`unit_price_unit: "ct"`) respectively

#### Scenario: Converting unit prices across imperial and metric units of the same dimension
- **WHEN** a product with no default measurement has a `16 oz` (`453.59237 g`) purchase at `$4.00` (`$0.25 / oz`) and a `500 g` purchase at `$4.00` (`$0.80 / 100 g`), or when converting `$0.25 / oz` to `"lb"`
- **THEN** converting the `16 oz` unit price to `100g` yields `~$0.8818 / 100g` and converting to `"lb"` yields `$4.00 / lb` (and likewise between any same-dimension volume or length units) so all entries compare on the same axis

#### Scenario: Cross-dimension conversions remain incomparable
- **WHEN** one purchase has a weight unit (`oz`, `lb`, or `100g`) and another has a volume (`fl_oz`, `gal`, or `100ml`), length (`ft` or `m`), or count (`ct`) unit
- **THEN** conversion is rejected as incomparable without falling back to an assumed density or ratio

#### Scenario: Missing or zero measurement omits unit price
- **WHEN** neither the item, its variant, nor its product defines a positive measurement (including a unit-only product default with no item or variant value)
- **THEN** the price history entry exposes `unit_price_cents: null` and `unit_price_unit: null` without error

### Requirement: Persistent per-product price history across active and consumed items
`GET /api/products/{id}` SHALL include `price_history` computed across all `items` for that product (including consumed items) where `price_cents IS NOT NULL OR store_id IS NOT NULL`. It SHALL return `last_purchase`, `lowest_price` (aligned to the Unified Comparison Basis: lowest comparable unit price when available, else lowest `price_cents`), and up to 50 grouped `entries` ordered newest first (grouped by purchase date, store, variant, price, and effective measurement value/unit) with `quantity` and effective measurement metadata.

#### Scenario: Consuming all items preserves product price history
- **WHEN** a product's only purchased items (`$4.99` at `"Trader Joe's"`) are marked consumed
- **THEN** `GET /api/products/{id}` (even with default `include_consumed=false`) still returns `"Trader Joe's"` and `499` in `price_history`

#### Scenario: Multi-unit batch purchase collapses into a single history entry
- **WHEN** a user commits or purchases `quantity = 4` of the same variant (or same item measurement) on `"2026-12-04"` at `"Aldi"` for `199` minor units each
- **THEN** `price_history.entries` represents that purchase as a single grouped entry with `quantity: 4` and `price_cents: 199`

#### Scenario: Differently measured items on the same date remain separate history entries
- **WHEN** a user purchases two `"Tomatoes, Roma"` items at `"Trader Joe's"` on `"2026-12-17"`, one `1.44 lb` for `$2.87` and another `1.10 lb` for `$2.87`
- **THEN** `price_history.entries` keeps them as two separate entries (`1.44 lb` and `1.10 lb`) rather than merging them into one `quantity: 2` entry

#### Scenario: Lowest price identifies cheapest priced purchase even when older
- **WHEN** a product was purchased for `$3.99` at `"Aldi"` on `"2026-11-01"` and `$4.99` at `"Whole Foods"` on `"2026-12-01"`
- **THEN** `price_history.last_purchase` reports `$4.99` at `"Whole Foods"` and `price_history.lowest_price` reports `$3.99` at `"Aldi"`

#### Scenario: Lowest price prefers lower unit price over lower shrinkflated item price
- **WHEN** a product was purchased for `$4.00` (`500 g`, `$0.80 / 100 g`) on `"2026-01-12"` and `$3.80` (`400 g`, `$0.95 / 100 g`) on `"2026-03-15"`
- **THEN** `price_history.last_purchase` reports `$3.80` (`400 g`) and `price_history.lowest_price` reports `$4.00` (`$0.80 / 100 g`)

### Requirement: Price input math expressions and per-item vs. total entry
Frontend price inputs SHALL evaluate non-negative arithmetic expressions (`+`, `-`, `*`, `/`, `×`, `÷`, and parentheses) into integer minor units while continuing to reject negative values, division by zero, malformed expressions, and plain decimal inputs exceeding the currency's minor-unit precision. Purchase, cart, and item edit forms SHALL label per-item (`Each`) entry as **`Item Price`** and multi-quantity (`Total`) entry as **`Total Price`**, reserving **`Unit Price`** strictly for normalized per-measurement prices (such as per `lb`, `oz`, `g`, `kg`, `gal`, `fl_oz`, `ml`, `l`, `ft`, `m`, `ct`). Multi-quantity purchase and cart forms SHALL provide an `Each` | `Total` entry mode defaulting to `Each` (and adding `Unit` when the product uses per-item measurements or the edited item carries a measurement, defaulting new variable-measurement purchases/cart additions to `Unit` while opening existing priced items/cart entries in `Each`), dividing entered `Total` prices by `quantity` (rounded to the nearest minor unit) or multiplying entered `Unit` prices by the item's entered measurement value (rounded to the nearest minor unit) to produce per-item `item_price_cents` / `price_cents`.

#### Scenario: Evaluating arithmetic expressions in price input
- **WHEN** a user enters `"9.99 / 3"` or `"2.50 + 1.49"` in a USD `Item Price` or `Total Price` field and commits or blurs the input
- **THEN** the field resolves to `"3.33"` (`333` minor units) or `"3.99"` (`399` minor units), respectively

#### Scenario: Rejecting invalid or negative arithmetic in price input
- **WHEN** a user enters `"10 / 0"`, `"2 - 5"`, or `"1.234"` (USD) into a price field and submits
- **THEN** parsing returns `"invalid"` and form submission blocks with `"Enter a valid non-negative item price."`, `"Enter a valid non-negative total price."`, or `"Enter a valid non-negative unit price."` rather than saving a negative or corrupted amount

#### Scenario: Entering total pack price and dividing by quantity
- **WHEN** a user sets `quantity = 3`, selects `Total` mode, enters `"9.99"` (or `"10.00"`), and submits
- **THEN** the UI previews the derived per-item price (`"= $3.33 each (÷ 3)"`) and persists `333` minor units as the per-item `item_price_cents` / `price_cents`

#### Scenario: Entering unit price on a variable-measurement purchase multiplies by measurement
- **WHEN** a user selects a `use_item_measurements = true` product (`Tomatoes, Roma`, default unit `lb`), enters measurement `1.44 lb`, enters `"1.99"` in `Unit` mode (labeled `Unit Price (USD / lb)`), and submits
- **THEN** the UI previews `"= $2.87 item (1.44 lb @ $1.99 / lb)"` (or per-item equivalent when `quantity > 1`) and persists `price_cents = 287` alongside `weight_value = 1.44, weight_unit = "lb"`

#### Scenario: Entering a Unit price without a positive measurement blocks submission
- **WHEN** a user selects `Unit` mode, enters `"1.99"`, leaves the item measurement value empty (or `<= 0`), and submits
- **THEN** the form blocks submission with an inline validation error requiring a positive measurement for `Unit` price entry

#### Scenario: Editing an existing priced variable-measurement item opens in Each mode without rounding drift
- **WHEN** an existing item has `weight_value = 0.15, weight_unit = "lb"` and `price_cents = 30` and a user opens it in `ItemEditModal` or `CartReviewModal`
- **THEN** the form opens in `Each` mode showing `"0.30"` so saving unrelated fields preserves `30` cents, while `Unit` remains selectable to recalculate from a per-unit rate

#### Scenario: Displaying Item Price and Total Price labels across entry modes
- **WHEN** a user opens a purchase, cart, or item edit form in `Each` mode (or single-item edit)
- **THEN** the price field displays `Item Price` (never `Unit Price`) with accessible name `"Item price"` (or `"Edit item price"` when editing existing items), switching to `Total` mode updates the label to `Total Price` with accessible name `"Total price"` (or `"Edit total price"`), and switching to `Unit` mode updates the label to `Unit Price (<CURRENCY> / <unit>)` with accessible name `"Unit price"` (or `"Edit unit price"`)
