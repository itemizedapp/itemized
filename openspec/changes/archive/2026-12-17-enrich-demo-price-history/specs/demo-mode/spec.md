## MODIFIED Requirements

### Requirement: Periodic database reset and deterministic relative-date seeding
When demo mode is active, the system SHALL reset the database to a clean seeded state on startup and whenever the current UTC time reaches or passes `demo_reset_at`. Reset checks SHALL execute lazily before handling incoming HTTP requests (synchronized so concurrent requests wait cleanly and only one reset runs per boundary) as well as via a background ticker, ensuring reliable resets even under serverless CPU throttling. All seeded item dates SHALL be computed relative to the current UTC date at reset time.

#### Scenario: Lazy reset triggered on first request after interval boundary
- **WHEN** a visitor modifies inventory data in demo mode and a request arrives at or after `demo_reset_at`
- **THEN** the system wipes and re-seeds the database in a single transaction before serving the request, advances `demo_reset_at` to the next interval boundary, and returns fresh seeded data

#### Scenario: Seeded dataset exercises core inventory views
- **WHEN** the demo database is seeded
- **THEN** it contains hierarchical locations (including at least one freezer), hierarchical categories, three sample stores, products with multi-size variants and barcodes, a product with custom per-item names enabled (`use_item_names`) and named items across active and consumed states, items across In Stock, Due Soon, Overdue, Opened, and Consumed states (supporting rolling-average due dates and multi-year price history), products on the Shopping List via both low-stock thresholds and manual flagging, a sample printer, and demo household users

#### Scenario: Search index stays synchronized after reset
- **WHEN** the demo database resets and re-seeds
- **THEN** full-text trigram search (`GET /api/products?q=...`) immediately returns matching seeded products

#### Scenario: Demo reset preserves Leftovers and named items with updated relative dates
- **WHEN** a visitor modifies or deletes seeded `Leftovers` items in demo mode and a reset runs at a later UTC date
- **THEN** the database restores the `Leftovers` product (`use_item_names = true`) and its sample named items across `Refrigerator`, `Freezer`, and consumed history with dates recomputed relative to the reset UTC date

## ADDED Requirements

### Requirement: Realistic multi-store price history and unit-price variant showcase in demo mode
When seeding the demo database, the system SHALL seed three stores (`Neighborhood Market` with aisle layout rules, `Valley Bulk Club`, and `Corner Co-op`), valid canonical measurement units across all measured products and variants, multi-size variants on 13 store-bought products (leaving `Salsa, Fresh` variantless and `Leftovers` unpriced), and consumed historical purchases spanning over one year across all 14 store-bought products while preserving active inventory states.

#### Scenario: Three demo stores and multi-range price history across all store-bought products
- **WHEN** the demo database is seeded and `GET /api/products/{id}/price-history` is queried across `range=all`, `range=1y`, and `range=3m`
- **THEN** three stores (`Neighborhood Market`, `Valley Bulk Club`, and `Corner Co-op`) exist and every store-bought product returns priced purchases spanning more than `365` days with distinct entry sets across `all`, `1y`, and `3m`
- **AND** fast-moving staples return at least `2` priced entries in `3m`, slower-moving pantry and cleaning items (`Oil, Olive, Extra Virgin` and `Soap, Dish`) return `1` priced entry in `3m` with at least `2` in `1y` and `all`, and `Leftovers` remains unpriced

#### Scenario: Multi-size variants and canonical units compute normalized unit prices
- **WHEN** the demo database is seeded
- **THEN** all measured products and variants use valid canonical measurement units (including `"fl_oz"` on `Stock, Chicken`, `Water, Sparkling`, and `Soap, Dish`, and `"ct"` on `Paper Towels`) and all 14 store-bought products compute non-null normalized unit prices with `comparison_basis: "unit_price"`
- **AND** 13 store-bought products include at least two distinct-size variants (including `Spinach, Baby` with `5 oz` and `16 oz` variants, `Pasta, Whole Grain` mixing `16 oz` and `500 g` variants on one comparable axis, and `Yogurt, Greek` transitioning from `32 oz` to `24 oz` to show shrinkflation), while `Salsa, Fresh` has zero variants and resolves unit prices from its `16 oz` product measurement

#### Scenario: Shopping list items trigger cross-store deal hints in demo mode
- **WHEN** a visitor loads the Shopping List for `Neighborhood Market` in demo mode
- **THEN** `Coffee, Whole Bean`, `Paper Towels`, and `Water, Sparkling` each include a `cheaper_store` hint pointing to `Valley Bulk Club` with at least `10%` normalized unit-price savings

#### Scenario: Historical purchases preserve active inventory counts and rolling-average due dates
- **WHEN** the demo database is seeded
- **THEN** all historical price-history entries are seeded with `consumed_on_date` set, active counts for Overdue, Due Soon, Opened, Low Stock, and Shopping List states remain intact, and `Milk, Whole`'s three most recent consumed items preserve realistic purchase-to-due intervals for rolling-average due dates
