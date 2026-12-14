# Spec Delta

## MODIFIED Requirements

### Requirement: Periodic database reset and deterministic relative-date seeding
When demo mode is active, the system SHALL reset the database to a clean seeded state on startup and whenever the current UTC time reaches or passes `demo_reset_at`. Reset checks SHALL execute lazily before handling incoming HTTP requests (synchronized so concurrent requests wait cleanly and only one reset runs per boundary) as well as via a background ticker, ensuring reliable resets even under serverless CPU throttling. All seeded item dates SHALL be computed relative to the current UTC date at reset time.

#### Scenario: Lazy reset triggered on first request after interval boundary
- **WHEN** a visitor modifies inventory data in demo mode and a request arrives at or after `demo_reset_at`
- **THEN** the system wipes and re-seeds the database in a single transaction before serving the request, advances `demo_reset_at` to the next interval boundary, and returns fresh seeded data

#### Scenario: Seeded dataset exercises core inventory views
- **WHEN** the demo database is seeded
- **THEN** it contains hierarchical locations (including at least one freezer), hierarchical categories, products with variants and barcodes, a product with custom per-item names enabled (`use_item_names`) and named items across active and consumed states, items across In Stock, Due Soon, Overdue, Opened, and Consumed states (supporting rolling-average due dates), products on the Shopping List via both low-stock thresholds and manual flagging, a sample printer, and demo household users

#### Scenario: Search index stays synchronized after reset
- **WHEN** the demo database resets and re-seeds
- **THEN** full-text trigram search (`GET /api/products?q=...`) immediately returns matching seeded products

#### Scenario: Demo reset preserves Leftovers and named items with updated relative dates
- **WHEN** a visitor modifies or deletes seeded `Leftovers` items in demo mode and a reset runs at a later UTC date
- **THEN** the database restores the `Leftovers` product (`use_item_names = true`) and its sample named items across `Refrigerator`, `Freezer`, and consumed history with dates recomputed relative to the reset UTC date

## ADDED Requirements

### Requirement: Demo mode custom item naming example
When seeding the demo database, the system SHALL seed a `Leftovers` product with `use_item_names = true` (category `Food`, default location `Refrigerator`, `default_due_days = 4`, `default_due_days_on_freeze = 90`, `label_print_mode = "per_item"`) and named items spanning due-soon `Refrigerator`, frozen `Freezer`, and consumed history, while storing `NULL` in `items.name` for unnamed items.

#### Scenario: Seeded Leftovers product and named items span inventory states
- **WHEN** the demo database is seeded
- **THEN** product `Leftovers` exists with `use_item_names = true`, category `Food`, default location `Refrigerator`, `default_due_days = 4`, `default_due_days_on_freeze = 90`, and `label_print_mode = "per_item"`
- **AND** `Leftovers` has an unconsumed due-soon item `"Chicken Tortilla Soup"` in `Refrigerator`, an unconsumed frozen item `"Beef Chili"` in `Freezer`, and a consumed item `"Roasted Vegetable Lasagna"` in consumed history

#### Scenario: Searching by active demo item name returns Leftovers
- **WHEN** a visitor queries `GET /api/products?q=Tortilla+Soup&status=all` in demo mode
- **THEN** the response returns `Leftovers` with its `name` unchanged and `use_item_names: true`
- **AND** querying for the consumed dish (`GET /api/products?q=Lasagna&status=all`) does not match `Leftovers`

#### Scenario: Unnamed seeded items store null names
- **WHEN** the demo database is seeded
- **THEN** every seeded item without a custom item name stores SQL `NULL` (not an empty string) in `items.name`
