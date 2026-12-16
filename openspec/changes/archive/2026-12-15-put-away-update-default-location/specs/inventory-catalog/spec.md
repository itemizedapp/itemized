# Spec Delta

## MODIFIED Requirements

### Requirement: Put-away dates, locations, notes, and labels
Put-away SHALL default location to the product default, purchase date to pending then today UTC, due date to the normal product calculation from effective purchase date, and label mode to the product mode. Empty due date means omitted. `POST /api/shopping-list/{id}/put-away` SHALL accept an optional boolean `set_as_default_location` (default `false`); when `true` and an explicit valid `location_id` differing from the product's current `default_location_id` is supplied, it SHALL update `products.default_location_id` to that `location_id` in the same database transaction as creating the item(s) and updating shopping cart/list state. It SHALL honor valid overrides, print after commit through the normal batch path, and return items, print warnings, PDF URLs, and remaining pending quantity.

#### Scenario: Put-away uses recorded purchase and product defaults
- **WHEN** quantity, location, due date, and label mode are omitted and pending state contains a purchase date
- **THEN** created items use the product's default location, pending purchase date, normally calculated due date, supplied notes if any, and product label mode

#### Scenario: Explicit put-away choices are respected
- **WHEN** a client supplies quantity, location, purchase date, due date, notes, and `none`, `single`, or `per_item` label mode
- **THEN** all created items use those choices and the response contains the created items plus the same batch-print warnings and PDF URL behavior as normal item creation

#### Scenario: Invalid put-away choices leave state unchanged
- **WHEN** quantity exceeds pending or is non-positive, a date or label mode is invalid, or the selected location cannot be used
- **THEN** the server returns HTTP 422 without creating items, printing labels, clearing the manual flag, or changing pending quantity

#### Scenario: Put-away with set_as_default_location updates product default location atomically
- **WHEN** a client sends `POST /api/shopping-list/{id}/put-away` with an explicit valid `location_id` and `set_as_default_location: true`
- **THEN** the created item(s) are stored at `location_id` and `products.default_location_id` is updated to `location_id` in the same transaction
- **AND** when `set_as_default_location` is omitted or `false`, `products.default_location_id` remains unchanged

## ADDED Requirements

### Requirement: Opt-in default storage location update on direct purchase and item creation
`POST /api/workflows/purchase` (when purchasing an existing product) and `POST /api/items` SHALL accept an optional boolean `set_as_default_location` (default `false`). When `set_as_default_location` is `true` and an explicit valid `location_id` differing from the product's current `default_location_id` is provided, the server SHALL update `products.default_location_id` to that `location_id` in the same database transaction as inserting the created `items` row(s) and clearing shopping-list/cart state, and `POST /api/workflows/purchase` SHALL return the updated `product`. When `set_as_default_location` is `false` or omitted, or when `location_id` is omitted or invalid, `products.default_location_id` SHALL remain unchanged.

#### Scenario: Direct purchase or item creation with set_as_default_location updates product default atomically
- **WHEN** an authenticated client sends `POST /api/workflows/purchase` (with `product_id`) or `POST /api/items` with an explicit valid `location_id` different from the product's `default_location_id` and `set_as_default_location: true`
- **THEN** the created item(s) use `location_id` and `products.default_location_id` is updated to `location_id` in the same transaction, with `POST /api/workflows/purchase` returning `product.default_location_id = location_id`

#### Scenario: Direct purchase or item creation without opt-in or with invalid location leaves default unchanged
- **WHEN** a client omits `set_as_default_location` or sends `set_as_default_location: false` (or sends an invalid `location_id` causing HTTP 422) on `POST /api/workflows/purchase` or `POST /api/items`
- **THEN** `products.default_location_id` remains unchanged
