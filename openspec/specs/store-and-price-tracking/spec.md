# store-and-price-tracking Specification

## Purpose

Enables households to configure a shared currency, manage Stores as first-class entities (with optional aisle layouts), record optional purchase store and unit price on cart items and inventory units, compare normalized unit prices across package sizes, and view persistent per-product price history.

## Requirements

### Requirement: Household currency configuration
The system SHALL persist a household-wide `currency_code` setting (defaulting to `"USD"`) for supported ISO-4217 currencies (including `PLN`, `CZK`, `CNY`, `TWD`, and `TRY` as 2-decimal currencies). Administrators SHALL be able to view and update `currency_code` via `/api/settings` (rejecting unsupported codes with HTTP 422), and all authenticated users (including demo mode) SHALL receive `currency_code` in `GET /api/auth/status`.

#### Scenario: Default currency is USD
- **WHEN** an instance has not configured `currency_code`
- **THEN** `GET /api/settings` and `GET /api/auth/status` return `"currency_code": "USD"`

#### Scenario: Administrator updates household currency
- **WHEN** an authenticated administrator sends `PATCH /api/settings` with `{"currency_code": "eur"}`
- **THEN** the system normalizes and persists `"EUR"` and returns it on subsequent `GET /api/settings` and `GET /api/auth/status` responses for all household members

#### Scenario: Expanded locale currencies are accepted as two-decimal currencies
- **WHEN** an authenticated administrator saves `PLN`, `CZK`, `CNY`, `TWD`, or `TRY` via `PATCH /api/settings`
- **THEN** the server persists the uppercase ISO-4217 code with 2 minor-unit decimal places and the web UI formats and parses prices accordingly

#### Scenario: Invalid currency code is rejected
- **WHEN** an administrator sends `PATCH /api/settings` with `{"currency_code": "INVALID"}`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity and leaves the stored `currency_code` unchanged

### Requirement: First-class Stores with optional aisle layouts and safe deletion
The system SHALL manage household **Stores** via the existing store records and `/api/store-layouts` endpoints, allowing users to create or update a store with only a unique non-empty name (without requiring category ordering or exclusions). Store names SHALL remain case-insensitively unique. Deleting a store SHALL set `store_id` to `null` (`ON DELETE SET NULL`) on any referencing `shopping_cart_items` and `items` rows so recorded price history is preserved.

#### Scenario: Creating a store with name only
- **WHEN** an authenticated user creates a store named `"Costco"` with no category layout rules
- **THEN** the system persists the store, returns HTTP 201, and makes `"Costco"` available in `/shopping`, purchase forms, and item editors

#### Scenario: Deleting a store preserves item price history
- **WHEN** an item was purchased at `"Costco"` for `1299` minor units (`$12.99`) and `"Costco"` is subsequently deleted
- **THEN** the item retains `price_cents = 1299` with `store_id = null` and remains included in the product's price history

### Requirement: Integer minor-unit price storage and validation
The system SHALL store prices as nullable non-negative integers in currency minor units (`item_price_cents` on `shopping_cart_items` and `price_cents` on `items`). Negative values or invalid non-integer inputs SHALL be rejected with HTTP 422 Unprocessable Entity. Explicit `null` SHALL clear an existing store or price field.

#### Scenario: Negative price is rejected
- **WHEN** a client submits `item_price_cents: -100` to `POST /api/shopping/cart` or `price_cents: -50` to `POST /api/items`, `PATCH /api/items/{id}`, or `POST /api/workflows/purchase`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity without mutating state

#### Scenario: Clearing store and price on an existing item
- **WHEN** a client sends `PATCH /api/items/{id}` with `{"store_id": null, "price_cents": null}`
- **THEN** the system clears both `store_id` and `price_cents` to `null` and returns HTTP 200 with the updated item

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

### Requirement: Cross-store recent price comparison rules
Cross-store shopping deal hints SHALL compare each store's most recent priced `Item` purchase and emit `cheaper_store` only when savings are at least `10%`. Comparisons SHALL use normalized unit prices (`"unit_price"`) when both latest purchases share a measurement dimension (converting across any units of the same dimension), raw `price_cents` (`"item_price"`) when neither has measurements, and SHALL skip partial or cross-dimension pairs.

#### Scenario: Comparing different package sizes via normalized unit price
- **WHEN** Store A's latest purchase is a `16 oz` variant at `$4.00` (`$0.25 / oz`) and Store B's latest purchase is a `32 oz` variant at `$6.40` (`$0.20 / oz`, `20%` cheaper per `oz`)
- **THEN** the comparison evaluates `"unit_price"` and identifies Store B as `20%` cheaper even though its item price (`$6.40`) is higher

#### Scenario: Comparing imperial and metric variants of the same dimension across stores
- **WHEN** Store A's latest purchase is a `16 oz` variant at `$4.50` (`~$0.992 / 100 g`) and Store B's latest purchase is a `500 g` variant at `$4.00` (`$0.80 / 100 g`, `~19.4%` cheaper per `100 g`)
- **THEN** the comparison evaluates `"unit_price"` by converting within the weight dimension and identifies Store B as cheaper

#### Scenario: Comparing different count pack sizes across stores via per-count unit price
- **WHEN** Store A's latest purchase is a `12 ct` variant at `$3.60` (`$0.30 / ct`) and Store B's latest purchase is an `18 ct` variant at `$4.50` (`$0.25 / ct`, `16.7%` cheaper per `ct`)
- **THEN** the comparison evaluates `"unit_price"` with `unit_price_unit: "ct"` and identifies Store B as cheaper even though its item price (`$4.50`) is higher

#### Scenario: Outdated historical sale does not trigger a false cheaper-store hint
- **WHEN** Store B had an older purchase at `$2.00` in January, a newer purchase at `$5.00` in November, and Store A's latest purchase is `$4.80` in December
- **THEN** Store B's latest price (`$5.00`) is compared against Store A (`$4.80`), so no cheaper-store nudge is emitted

#### Scenario: Incomparable measurements skip cross-store comparison
- **WHEN** Store A's latest purchase uses a variant with weight (`16 oz`) or count (`12 ct`) and Store B's latest purchase uses a variant with no measurement or a different dimension (such as `fl_oz` or `oz` vs `ct`)
- **THEN** the system skips cross-store comparison and omits `cheaper_store` instead of producing an inaccurate comparison

### Requirement: Range-scoped product price history and analytics endpoint
`GET /api/products/{id}/price-history` SHALL accept an optional `range` query parameter (`3m`, `1y`, or `all`, defaulting to `all`, rejecting invalid values with HTTP 422 and unknown products with HTTP 404) and SHALL return all matching grouped price history entries within that range without the 50-entry cap, along with `comparison_basis`, `comparison_unit`, `unit_trend_status`, `last_purchase`, `lowest_price`, `trend`, `deal`, and per-store summaries. When `comparison_basis` is `"unit_price"`, `comparison_unit` SHALL match the product's default measurement mapped unit (when set in the same dimension as the latest purchase) or otherwise the latest purchase's mapped unit.

#### Scenario: Lifting the 50-entry cap and filtering by date range
- **WHEN** a product has 75 distinct priced purchase dates spanning 18 months, including 20 within the last 3 months and 45 within the last 1 year
- **THEN** `GET /api/products/{id}/price-history?range=all` returns all 75 entries, `range=1y` returns the 45 entries within 1 year, and `range=3m` returns the 20 entries within 3 months with summaries scoped to each window

#### Scenario: Rejecting invalid range parameter or unknown product
- **WHEN** a client requests `GET /api/products/{id}/price-history?range=6m` or targets a non-existent product ID
- **THEN** the endpoint returns HTTP 422 Unprocessable Entity for invalid `range` and HTTP 404 Not Found for an unknown product

#### Scenario: Computing shrinkflation unit-price trend across comparable purchases
- **WHEN** a product has prior `500 g` purchases averaging `$0.80 / 100 g` (such as `$4.15` at `"Trader Joe's"`, `$4.00` at `"Aldi"`, `$3.85` at `"Trader Joe's"`) and a latest `400 g` purchase at `"Aldi"` for `$3.80` (`$0.95 / 100 g`)
- **THEN** the response reports `comparison_basis: "unit_price"`, `comparison_unit: "100g"`, `unit_trend_status: "available"`, `trend` showing `+18.8%` (`"up"`, prior avg `$0.80 / 100 g` vs latest `$0.95 / 100 g`), `lowest_price` pointing to `$3.85` (`$0.77 / 100 g`) at `"Trader Joe's"`, and `deal: null`

#### Scenario: Falling back to item price when latest or prior measurements are incomparable
- **WHEN** a product has a `500 g` purchase at `"Trader Joe's"` (`$4.15`), an unmeasured purchase at `"Trader Joe's"` (`$3.85`), and a latest unmeasured purchase at `"Aldi"` (`$3.80`)
- **THEN** the response reports `comparison_basis: "item_price"`, `unit_trend_status: "partial_or_incomparable"`, `trend` showing `-5.0%` (`"down"`, prior avg `$4.00` vs latest `$3.80`), `lowest_price` at `$3.80` (`"Aldi"`), and `deal: "lowest"`

#### Scenario: Ignoring isolated unmeasured prior entries when comparable unit history exists
- **WHEN** a product has a `500 g` purchase (`$4.00`), an older or middle unmeasured purchase (`$3.90`), and a latest `400 g` purchase (`$3.80`)
- **THEN** the endpoint evaluates `comparison_basis: "unit_price"` using only the same-dimension comparable entries (`500 g` and `400 g`), ignoring the unmeasured entry in unit-price trend and lowest-unit calculations

#### Scenario: Distinguishing unmeasured products from partial-measurement products
- **WHEN** a product has priced purchases and none have measurements
- **THEN** the response reports `comparison_basis: "item_price"` and `unit_trend_status: "no_measurements"`

#### Scenario: Converting same-dimension imperial and metric entries to latest canonical unit
- **WHEN** a product with no default measurement has a `16 oz` purchase at `$4.00` and a latest `500 g` purchase at `$4.00`
- **THEN** `comparison_basis` is `"unit_price"`, `comparison_unit` is `"100g"`, and the `16 oz` entry includes `comparable_unit_price_cents` converted to `100g` for unified trend, lowest-price, and chart plotting

#### Scenario: Anchoring mixed-system entries to the product default unit
- **WHEN** a product has a `16 oz` default measurement, an earlier `16 oz` purchase at `$4.00`, and a latest `500 g` purchase at `$4.00`
- **THEN** `comparison_basis` is `"unit_price"`, `comparison_unit` is `"oz"`, and both entries report `comparable_unit_price_unit: "oz"` for unified trend, lowest-price, and chart plotting

#### Scenario: Falling back to the latest purchase's unit when no product default is set
- **WHEN** a product has no default measurement, an older `16 oz` purchase at `$4.00`, and a latest `3 lb` purchase at `$17.99`
- **THEN** `comparison_basis` is `"unit_price"`, `comparison_unit` is `"lb"`, and the `16 oz` entry includes `comparable_unit_price_cents` converted to `"lb"` (`$4.00 / lb`) for unified trend, lowest-price, and chart plotting

#### Scenario: Per-store comparison summaries reflect latest and lowest prices per store
- **WHEN** a product has purchases at both `"Trader Joe's"` and `"Aldi"` within the selected range
- **THEN** `store_summaries` includes one summary per store with its `latest` entry, `lowest` entry (aligned to `comparison_basis`), and `last_purchased_date`, ordered by lowest comparable price first

#### Scenario: Emitting deal badge only with sufficient comparable history
- **WHEN** the latest comparable entry equals the minimum comparable price across at least 2 comparable entries, or is within 5% above that minimum
- **THEN** `deal` is `"lowest"` or `"near_lowest"` respectively; when fewer than 2 comparable entries exist or the latest entry exceeds 5% above minimum, `deal` is `null`

#### Scenario: Single priced purchase remaining in filtered range omits trend and deal
- **WHEN** a product has 4 priced purchases in `All` (only 1 within the last 3 months) and a client requests `GET /api/products/{id}/price-history?range=3m`
- **THEN** the response returns the single entry with `last_purchase` and `lowest_price` populated (preserving its unit price if measured), `trend: null`, `deal: null`, `unit_trend_status: "insufficient_history"`, and `total_priced_entries: 4`
