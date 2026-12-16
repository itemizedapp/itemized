# store-and-price-tracking Specification

## Purpose

Enables households to configure a shared currency, manage Stores as first-class entities (with optional aisle layouts), record optional purchase store and unit price on cart items and inventory units, compare normalized unit prices across package sizes, and view persistent per-product price history.

## Requirements

### Requirement: Household currency configuration
The system SHALL persist a household-wide `currency_code` setting (defaulting to `"USD"`) for supported ISO-4217 currencies. Administrators SHALL be able to view and update `currency_code` via `/api/settings` (rejecting unsupported codes with HTTP 422), and all authenticated users (including demo mode) SHALL receive `currency_code` in `GET /api/auth/status`.

#### Scenario: Default currency is USD
- **WHEN** an instance has not configured `currency_code`
- **THEN** `GET /api/settings` and `GET /api/auth/status` return `"currency_code": "USD"`

#### Scenario: Administrator updates household currency
- **WHEN** an authenticated administrator sends `PATCH /api/settings` with `{"currency_code": "eur"}`
- **THEN** the system normalizes and persists `"EUR"` and returns it on subsequent `GET /api/settings` and `GET /api/auth/status` responses for all household members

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
When a priced purchase has a measurement (using the item's variant measurement first, falling back to the product measurement), the system SHALL compute a normalized unit price in canonical comparison units per dimension (e.g., `oz`, `100g`, `fl_oz`, `100ml`, `ft`, `m`, or `ct`) so different package sizes of the same product can be compared directly.

#### Scenario: Comparing different package sizes in weight units
- **WHEN** a product's 16 `oz` variant was bought for `$4.00` (`400` minor units) and a 2 `lb` (`32 oz`) variant was bought for `$6.40` (`640` minor units)
- **THEN** the computed unit prices normalize to `$0.25 / oz` and `$0.20 / oz` respectively

#### Scenario: Comparing different pack sizes in count units
- **WHEN** a product's `12 ct` variant was bought for `$3.60` (`360` minor units) and an `18 ct` variant was bought for `$4.50` (`450` minor units)
- **THEN** the computed unit prices normalize to `$0.30 / ct` and `$0.25 / ct` (`unit_price_unit: "ct"`) respectively

#### Scenario: Missing or zero measurement omits unit price
- **WHEN** neither the item's variant nor its product defines a positive measurement
- **THEN** the price history entry exposes `unit_price_cents: null` and `unit_price_unit: null` without error

### Requirement: Persistent per-product price history across active and consumed items
`GET /api/products/{id}` SHALL include `price_history` computed across all `items` for that product—including consumed items—where `price_cents IS NOT NULL OR store_id IS NOT NULL`. It SHALL return `last_purchase`, `lowest_price`, and grouped recent `entries` ordered most recent first, collapsing identical-date/variant/store/price batches with a `quantity` count.

#### Scenario: Consuming all items preserves product price history
- **WHEN** a product's only purchased items (`$4.99` at `"Trader Joe's"`) are marked consumed
- **THEN** `GET /api/products/{id}` (even with default `include_consumed=false`) still returns `"Trader Joe's"` and `499` in `price_history`

#### Scenario: Multi-unit batch purchase collapses into a single history entry
- **WHEN** a user commits or purchases `quantity = 4` of the same variant on `"2026-12-04"` at `"Aldi"` for `199` minor units each
- **THEN** `price_history.entries` represents that purchase as a single grouped entry with `quantity: 4` and `price_cents: 199`

#### Scenario: Lowest price identifies cheapest priced purchase even when older
- **WHEN** a product was purchased for `$3.99` at `"Aldi"` on `"2026-11-01"` and `$4.99` at `"Whole Foods"` on `"2026-12-01"`
- **THEN** `price_history.last_purchase` reports `$4.99` at `"Whole Foods"` and `price_history.lowest_price` reports `$3.99` at `"Aldi"`

### Requirement: Price input math expressions and per-item vs. total entry
Frontend price inputs SHALL evaluate non-negative arithmetic expressions (`+`, `-`, `*`, `/`, `×`, `÷`, and parentheses) into integer minor units while continuing to reject negative values, division by zero, malformed expressions, and plain decimal inputs exceeding the currency's minor-unit precision. Purchase, cart, and item edit forms SHALL label per-item (`Each`) entry as **`Item Price`** and multi-quantity (`Total`) entry as **`Total Price`**, reserving **`Unit Price`** strictly for normalized per-measurement prices (`oz`, `100g`, `fl_oz`, `100ml`, `ft`, `m`, `ct`). Multi-quantity purchase and cart forms SHALL provide an `Each` | `Total` entry mode defaulting to `Each`, dividing entered total prices by `quantity` (rounded to the nearest minor unit) to produce per-item `item_price_cents` / `price_cents`.

#### Scenario: Evaluating arithmetic expressions in price input
- **WHEN** a user enters `"9.99 / 3"` or `"2.50 + 1.49"` in a USD `Item Price` or `Total Price` field and commits or blurs the input
- **THEN** the field resolves to `"3.33"` (`333` minor units) or `"3.99"` (`399` minor units), respectively

#### Scenario: Rejecting invalid or negative arithmetic in price input
- **WHEN** a user enters `"10 / 0"`, `"2 - 5"`, or `"1.234"` (USD) into a price field and submits
- **THEN** parsing returns `"invalid"` and form submission blocks with `"Enter a valid non-negative item price."` in `Each` mode or `"Enter a valid non-negative total price."` in `Total` mode rather than saving a negative or corrupted amount

#### Scenario: Entering total pack price and dividing by quantity
- **WHEN** a user sets `quantity = 3`, selects `Total` mode, enters `"9.99"` (or `"10.00"`), and submits
- **THEN** the UI previews the derived per-item price (`"= $3.33 each (÷ 3)"`) and persists `333` minor units as the per-item `item_price_cents` / `price_cents`

#### Scenario: Displaying Item Price and Total Price labels across entry modes
- **WHEN** a user opens a purchase, cart, or item edit form in `Each` mode (or single-item edit)
- **THEN** the price field displays `Item Price` (never `Unit Price`) with accessible name `"Item price"` (or `"Edit item price"` when editing existing items), and switching to `Total` mode updates the label to `Total Price` with accessible name `"Total price"` (or `"Edit total price"`)

### Requirement: Cross-store recent price comparison rules
Cross-store shopping deal hints SHALL compare each store's **most recent** priced `Item` purchase and emit `cheaper_store` only when savings are at least `10%`. Comparisons SHALL use normalized unit prices (`"unit_price"`) when both latest purchases share a canonical unit (including `ct`), raw `price_cents` (`"item_price"`) when neither has measurements, and SHALL be skipped when measurements are incomparable.

#### Scenario: Comparing different package sizes via normalized unit price
- **WHEN** Store A's latest purchase is a `16 oz` variant at `$4.00` (`$0.25 / oz`) and Store B's latest purchase is a `32 oz` variant at `$6.40` (`$0.20 / oz`, `20%` cheaper per `oz`)
- **THEN** the comparison evaluates `"unit_price"` and identifies Store B as `20%` cheaper even though its item price (`$6.40`) is higher

#### Scenario: Comparing different count pack sizes across stores via per-count unit price
- **WHEN** Store A's latest purchase is a `12 ct` variant at `$3.60` (`$0.30 / ct`) and Store B's latest purchase is an `18 ct` variant at `$4.50` (`$0.25 / ct`, `16.7%` cheaper per `ct`)
- **THEN** the comparison evaluates `"unit_price"` with `unit_price_unit: "ct"` and identifies Store B as cheaper even though its item price (`$4.50`) is higher

#### Scenario: Outdated historical sale does not trigger a false cheaper-store hint
- **WHEN** Store B had an older purchase at `$2.00` in January, a newer purchase at `$5.00` in November, and Store A's latest purchase is `$4.80` in December
- **THEN** Store B's latest price (`$5.00`) is compared against Store A (`$4.80`), so no cheaper-store nudge is emitted

#### Scenario: Incomparable measurements skip cross-store comparison
- **WHEN** Store A's latest purchase uses a variant with weight (`16 oz`) or count (`12 ct`) and Store B's latest purchase uses a variant with no measurement or a different dimension (such as `fl_oz` or `oz` vs `ct`)
- **THEN** the system skips cross-store comparison and omits `cheaper_store` instead of producing an inaccurate comparison

