# Spec Delta

## ADDED Requirements

### Requirement: Per-location stock breakdown on products
`GET /api/products` and `GET /api/products/{id}` SHALL include a non-null `location_counts` array of `{ "location_id", "location_name", "count" }` entries grouped by `location_id` for unconsumed items (using full `hierarchy_name` and omitting items with `location_id IS NULL`). The next-due item's location (or FIFO when `disable_due_date` is `true` or due dates are unset) SHALL appear first, followed by remaining locations sorted by `count` descending then `location_name` ascending.

#### Scenario: Multi-location stock breakdown ordering
- **WHEN** a product has 7 unconsumed items in `HWR` (soonest due `2026-12-05`) and 1 unconsumed item in `Guest Room` (due `2026-12-20`)
- **THEN** `GET /api/products` and `GET /api/products/{id}` return `location_counts` as `[{"location_id": <HWR>, "location_name": "HWR", "count": 7}, {"location_id": <Guest Room>, "location_name": "Guest Room", "count": 1}]`

#### Scenario: Soonest-due location appears first even when it has fewer units
- **WHEN** a product has 1 unconsumed item in `Guest Room` due `2026-12-05` and 7 unconsumed items in `HWR` due `2026-12-20`
- **THEN** `location_counts[0]` is `Guest Room` (`count: 1`), matching `next_location_name`, and `location_counts[1]` is `HWR` (`count: 7`)

#### Scenario: Equal-count secondary locations sort alphabetically by name
- **WHEN** a product has its soonest-due item in `Pantry` (count 1), plus 2 items in `Garage` and 2 items in `Cellar`
- **THEN** `location_counts` is ordered `Pantry` (1), `Cellar` (2), `Garage` (2)

#### Scenario: Out-of-stock product returns empty location_counts array
- **WHEN** a product has zero unconsumed items
- **THEN** `GET /api/products?status=all` and `GET /api/products/{id}` return `location_counts: []`

### Requirement: Location-scoped product list aggregation and filtering
When `GET /api/products` receives `location_id`, the system SHALL expand it to that location and all descendants (`allowedLocs`), scope stock, unopened, due-date, next-location, `location_counts`, and `effective_stock_count` fields to unconsumed items in `allowedLocs`, and keep `on_shopping_list`, `low_stock`, and `low_stock_amount` household-wide. `in_stock`, `due_soon`, and `overdue` SHALL require scoped matches; `all` and `shopping_list` SHALL also match `default_location_id` in `allowedLocs`.

#### Scenario: Filtering by location scopes stock count, next location, and due date
- **WHEN** `Thai Basil` (default location `HWR`) has 7 unconsumed items in `HWR` (soonest due `2026-12-05`) and 1 unconsumed item in `Guest Room` (due `2026-12-20`), and a client requests `GET /api/products?status=in_stock&location_id=<Guest Room>`
- **THEN** `Thai Basil` is returned with `in_stock_count: 1`, `next_location_name: "Guest Room"`, `next_due_on_date: "2026-12-20"`, and `location_counts: [{"location_id": <Guest Room>, "location_name": "Guest Room", "count": 1}]`

#### Scenario: Filtering by parent location includes descendant sub-locations
- **WHEN** `Kitchen` contains child `Fridge` and `Pantry`, and a product has 2 items in `Fridge`, 1 item in `Pantry`, and 3 items in `Garage`
- **THEN** `GET /api/products?status=in_stock&location_id=<Kitchen>` returns `in_stock_count: 3` and `location_counts` containing only `Kitchen > Fridge` (2) and `Kitchen > Pantry` (1)

#### Scenario: Default-location-only product is excluded from in_stock, due_soon, and overdue
- **WHEN** a product has `default_location_id: <Guest Room>`, 2 overdue items in `HWR`, and 0 items in `Guest Room`
- **THEN** `GET /api/products?location_id=<Guest Room>` omits the product from `status=in_stock`, `status=due_soon`, and `status=overdue`, and `status_counts` does not count it under those three tabs

#### Scenario: Default-location-only product appears in all and shopping_list with zero scoped stock
- **WHEN** a product has `default_location_id: <Guest Room>`, `minimum_value: 3`, `in_stock_count: 1` globally (stored in `HWR`), and 0 items in `Guest Room`
- **THEN** `GET /api/products?status=all&location_id=<Guest Room>` and `GET /api/products?status=shopping_list&location_id=<Guest Room>` include the product with `in_stock_count: 0`, `unopened_count: 0`, `location_counts: []`, `next_location_name: ""`, `on_shopping_list: true`, `low_stock: true`, and `low_stock_amount: 2`

#### Scenario: Location-scoped sorting uses scoped stock, location, and due date
- **WHEN** a client requests `GET /api/products?status=in_stock&location_id=<Guest Room>&sort=stock` (or `sort=location`, `sort=due_date`)
- **THEN** products are ordered by their location-scoped `in_stock_count`, `next_location_name`, or `next_due_on_date` rather than global values

#### Scenario: Partial-stock effective_stock_count is scoped to the filtered location
- **WHEN** a tracked product (`track_partial_stock = true`) has 1 opened item at 50% remaining in `HWR` and 1 unopened item in `Guest Room`
- **THEN** `GET /api/products?status=in_stock&location_id=<Guest Room>` returns `in_stock_count: 1`, `unopened_count: 1`, and `effective_stock_count: 1`

## MODIFIED Requirements

### Requirement: Shopping list and stock status filters
The system SHALL compute stock counts from unconsumed items (`consumed_on_date IS NULL`), determine each product's `next_due_on_date` and `next_location_name` from the unconsumed item with the soonest due date (treating unset due dates last and breaking ties by first entered), populate `location_counts` grouped by unconsumed item location (soonest-due location first), identify low-stock (`in_stock_count < minimum_value`), overdue, and due-soon products, and include a product on the shopping list when `manually_added_to_shopping_list` is true, `shopping_list_quantity` is non-null, it is physically low stock, or it has a positive projected-stock shortage from partial-stock depletion forecasting (`projected_shortage > 0`). When a product has `disable_due_date = true`, the system SHALL expose `next_due_on_date: null`, `due_soon: false`, and `overdue: false` across catalog, resolve, and summary responses and determine `next_location_name` and `next_item_id` using FIFO entry order (`id ASC`). When `GET /api/products` includes a `location_id` filter, per-product stock, unopened count, next-due metadata, due-soon/overdue flags, `location_counts`, and `effective_stock_count` SHALL be scoped to unconsumed items within that location and its descendants while `on_shopping_list`, `low_stock`, and `low_stock_amount` remain household-wide.

#### Scenario: Low-stock product appears on shopping list
- **WHEN** a product has `minimum_value = 2` and 1 unconsumed item
- **THEN** the product is included in the shopping list with a low-stock shortage of 1

#### Scenario: Depleting tracked product appears under status=shopping_list without flipping physical low_stock
- **WHEN** a tracked product has `minimum_value = 1`, `replenish_lead_days = 7`, `in_stock_count = 1`, and its opened item is forecasted to deplete in 5 days
- **THEN** `GET /api/products?status=shopping_list` and `GET /api/summary` include the product in the shopping list while `low_stock` remains `false`

#### Scenario: Next location reflects soonest-due unconsumed item
- **WHEN** a product's default location is `"Pantry"` and it has two unconsumed items: item A in `"Garage"` due `2026-12-20` and item B in `"Fridge"` due `2026-12-05`
- **THEN** the product's `next_location_name` is `"Fridge"`

#### Scenario: Tie-breaking when due dates are equal or unset
- **WHEN** a product has two unconsumed items with no due date (or the same due date), with item 1 entered first in `"Kitchen"` and item 2 entered later in `"Garage"`
- **THEN** the product's `next_location_name` is `"Kitchen"` (the first item entered)

#### Scenario: Disabled due dates suppress next due, due-soon, and overdue status
- **WHEN** a product has `disable_due_date = true` and an unconsumed legacy item with `due_on_date` in the past
- **THEN** catalog, resolve, and summary responses return `next_due_on_date: null`, `due_soon: false`, and `overdue: false` for that product
- **AND** filtering products by `overdue` or `due_soon` excludes that product

#### Scenario: Unfiltered stock stays global while reporting per-location breakdown
- **WHEN** a product has 7 unconsumed items in `"HWR"` and 1 unconsumed item in `"Guest Room"` and a client requests `GET /api/products` without `location_id`
- **THEN** `in_stock_count` is `8` and `location_counts` lists both locations with their counts (`7` and `1`)

### Requirement: Quick consume next-due item for a product
The system SHALL provide `POST /api/products/{id}/consume-next` to consume the soonest-due unconsumed item for the specified product (using the existing FEFO order: soonest `due_on_date`, unset due dates last, ties broken by oldest `id`). The optional JSON request body SHALL accept `reason` (`"used"` by default or `"spoiled"`) and an optional `location_id`; when `location_id` is non-null, the endpoint SHALL validate it as a positive integer referencing an existing location (returning HTTP 422 otherwise) and restrict selection to unconsumed items located in that location or any of its descendants. The endpoint SHALL return HTTP 200 with `{ "item", "previous" }` for undo support, HTTP 404 when the product does not exist, and HTTP 409 when no matching unconsumed items exist in stock (or in the requested location subtree).

#### Scenario: Consuming the soonest-due item of a product
- **WHEN** a product has unconsumed item A (due `2026-12-20`) and item B (due `2026-12-05`), and an authenticated user sends `POST /api/products/{id}/consume-next`
- **THEN** the system sets `consumed_on_date` on item B (leaving item A unconsumed) and returns HTTP 200 with the updated `item` and its unconsumed `previous` state

#### Scenario: Tie-breaking when due dates are unset or equal
- **WHEN** a product has two unconsumed items with unset due dates (item 1 created before item 2) and a client sends `POST /api/products/{id}/consume-next`
- **THEN** the system consumes item 1 (the earliest-entered item) and returns HTTP 200

#### Scenario: Consuming when product has no in-stock items
- **WHEN** a client sends `POST /api/products/{id}/consume-next` for an existing product with zero unconsumed items
- **THEN** the system responds with HTTP 409 Conflict without modifying any records

#### Scenario: Consuming a non-existent product
- **WHEN** a client sends `POST /api/products/{id}/consume-next` for a product ID that does not exist
- **THEN** the system responds with HTTP 404 Not Found

#### Scenario: Consuming next item scoped to a location and its descendants
- **WHEN** a product has item A in `HWR` due `2026-12-05` and item B in `Guest Room > Shelf` due `2026-12-20`, and an authenticated client sends `POST /api/products/{id}/consume-next` with `{ "location_id": <Guest Room> }`
- **THEN** the system consumes item B (leaving item A unconsumed) and returns HTTP 200 with `item` set to item B

#### Scenario: Consuming next item with empty or invalid location_id
- **WHEN** a product has in-stock items only in `HWR` and a client sends `POST /api/products/{id}/consume-next` with `{ "location_id": <Guest Room> }`
- **THEN** the system responds with HTTP 409 Conflict without modifying any items
- **AND** when a client sends a non-positive or non-existent `location_id`, the system responds with HTTP 422 Unprocessable Entity without modifying any items

### Requirement: Product unopened stock count
`GET /api/products` and `GET /api/products/{id}` SHALL include `unopened_count` on each product object, representing the integer count of items for that product where `consumed_on_date IS NULL` and `opened_on_date` is `NULL` or empty (`0` when no unopened in-stock items exist). `unopened_count` SHALL be computed from the same unconsumed-items aggregation used for `in_stock_count` (and SHALL therefore be scoped to the selected location subtree when `GET /api/products` receives `location_id`).

#### Scenario: Mixed opened, unopened, and consumed items
- **WHEN** a product has 2 unopened in-stock items, 1 opened in-stock item, and 1 consumed unopened item
- **THEN** `GET /api/products` and `GET /api/products/{id}` return `in_stock_count: 3` and `unopened_count: 2` for that product

#### Scenario: All in-stock items are already opened
- **WHEN** a product has 2 in-stock items and both have `opened_on_date` set
- **THEN** `GET /api/products` and `GET /api/products/{id}` return `in_stock_count: 2` and `unopened_count: 0`

#### Scenario: Product is out of stock
- **WHEN** a product has zero unconsumed items
- **THEN** `GET /api/products` and `GET /api/products/{id}` return `in_stock_count: 0` and `unopened_count: 0`

#### Scenario: Location-filtered unopened count ignores items in other locations
- **WHEN** a product has 1 unopened item in `HWR` and 1 already-opened item in `Guest Room`
- **THEN** `GET /api/products?location_id=<Guest Room>` returns `in_stock_count: 1` and `unopened_count: 0`

### Requirement: Quick open next-due unopened item for a product
The system SHALL provide `POST /api/products/{id}/open-next` to open the soonest-due unopened, unconsumed item (`consumed_on_date IS NULL` and `opened_on_date IS NULL OR opened_on_date = ''`) for the specified product using the existing FEFO order (soonest `due_on_date` ascending, unset due dates or items of products with `disable_due_date = true` last, ties broken by lowest `id`). An optional JSON request body MAY include `location_id`; when non-null, the endpoint SHALL validate it as a positive integer referencing an existing location (returning HTTP 422 otherwise) and restrict selection to unopened unconsumed items located in that location or any of its descendants. It SHALL set `opened_on_date` to today's UTC date (`YYYY-MM-DD`), recalculate `due_on_date` using `default_due_days_on_open` when earlier than the existing due date (or when unset) unless `disable_due_date` is `true`, trigger due-date-change label reprints and collect `print_warnings` and `pdf_urls`, publish an inventory change event, and return HTTP 200 with `{ "item", "previous", "print_warnings", "pdf_urls" }`. The endpoint SHALL return HTTP 400 for an invalid product ID, HTTP 401 when unauthenticated outside demo mode, HTTP 404 when the product does not exist, and HTTP 409 when no matching unopened in-stock items exist (whether out of stock, all opened, or none in the requested location subtree).

#### Scenario: Opening the soonest-due unopened item skips already-opened items
- **WHEN** a product has opened item A (due `2026-12-01`), unopened item B (due `2026-12-20`), and unopened item C (due `2026-12-05`), and an authenticated client sends `POST /api/products/{id}/open-next`
- **THEN** the system leaves item A and item B unchanged, sets `opened_on_date` on item C, and returns HTTP 200 with the updated `item` (item C) and its unopened `previous` state

#### Scenario: Tie-breaking with unset due dates or disable_due_date enabled
- **WHEN** a product has two unopened unconsumed items with unset due dates (or `disable_due_date = true`, with item 1 created before item 2) and an authenticated client sends `POST /api/products/{id}/open-next`
- **THEN** the system opens item 1 (the lowest `id`), leaves `due_on_date` unchanged when `disable_due_date = true`, does not trigger due-date-change label reprints, and returns HTTP 200

#### Scenario: Recalculating due date on open returns previous state and label reprint info
- **WHEN** an authenticated client sends `POST /api/products/{id}/open-next` for a product with `default_due_days_on_open: 7` and `disable_due_date = false` whose soonest-due unopened item has a later `due_on_date`
- **THEN** the system sets `opened_on_date` to today's UTC date, updates `due_on_date` to today plus 7 days, triggers label reprint handling when applicable, and returns HTTP 200 with `previous.opened_on_date: null`, the original `previous.due_on_date`, `print_warnings`, and `pdf_urls`

#### Scenario: Opening when default_due_days_on_open is unset
- **WHEN** an authenticated client sends `POST /api/products/{id}/open-next` for a product without `default_due_days_on_open` configured
- **THEN** the system sets `opened_on_date` to today's UTC date, preserves the item's existing `due_on_date`, and returns HTTP 200

#### Scenario: Opening when all in-stock items are already opened or stock is zero
- **WHEN** an authenticated client sends `POST /api/products/{id}/open-next` for an existing product where all in-stock items already have `opened_on_date` set (or where `in_stock_count === 0`)
- **THEN** the system responds with HTTP 409 Conflict without modifying any records

#### Scenario: Missing product or unauthenticated request
- **WHEN** an authenticated client sends `POST /api/products/{id}/open-next` for a non-existent product ID
- **THEN** the system responds with HTTP 404 Not Found
- **AND** when an unauthenticated client sends `POST /api/products/{id}/open-next` outside demo mode, the system responds with HTTP 401 Unauthorized

#### Scenario: Opening next unopened item scoped to a location subtree
- **WHEN** a product has unopened item A in `HWR` due `2026-12-05` and unopened item B in `Guest Room` due `2026-12-20`, and an authenticated client sends `POST /api/products/{id}/open-next` with `{ "location_id": <Guest Room> }`
- **THEN** the system opens item B, leaves item A unopened, and returns HTTP 200 with `item` set to item B

#### Scenario: Opening next item with empty or invalid location_id
- **WHEN** a product has unopened items only in `HWR` and an authenticated client sends `POST /api/products/{id}/open-next` with `{ "location_id": <Guest Room> }`
- **THEN** the system responds with HTTP 409 Conflict without modifying any items
- **AND** when a client sends a non-positive or non-existent `location_id`, the system responds with HTTP 422 Unprocessable Entity without modifying any items

### Requirement: Consume all unconsumed items for a product
The system SHALL provide `POST /api/products/{id}/consume-all` to atomically mark every matching unconsumed (`consumed_on_date IS NULL`) item for the specified product as consumed with today's UTC date (`YYYY-MM-DD`) and `consumed_reason` (`"used"` by default, or `"spoiled"` when specified in the optional JSON request body), leaving already-consumed items untouched. When the optional JSON request body includes a non-null `location_id`, the endpoint SHALL validate it as a positive integer referencing an existing location (returning HTTP 422 otherwise) and restrict selection and updates to unconsumed items located in that location or any of its descendants. The endpoint SHALL verify product existence, resolve location hierarchy names, capture the FEFO-ordered unconsumed item snapshot, execute the update, and derive `consumed_count` from the update's affected row count all within a single transaction before committing, with zero database queries performed after commit. Any failure prior to commit SHALL roll back the transaction cleanly and return HTTP 500 without modifying any items. Once the transaction commits, the endpoint SHALL publish a single inventory change event and return HTTP 200 with `{ "items", "consumed_count" }` where `items` contains all newly consumed items in deterministic FEFO order (soonest `due_on_date` ascending, unset due dates last, ties broken by lowest `id`), unaffected by subsequent database unavailability, context cancellation, or concurrent item modifications or deletions. The endpoint SHALL return HTTP 400 for an invalid product ID, HTTP 401 when unauthenticated outside demo mode, HTTP 404 when the product does not exist, HTTP 409 when no matching unconsumed items exist in stock (or in the requested location subtree), and HTTP 422 when `reason` or `location_id` is unsupported (leaving all item records unchanged).

#### Scenario: Consuming all unconsumed items while leaving already-consumed items untouched
- **WHEN** a product has 3 unconsumed items (including items with due dates and unset due dates) and 1 previously consumed item with `consumed_on_date = "2026-12-01"` and `consumed_reason = "spoiled"`, and an authenticated user sends `POST /api/products/{id}/consume-all`
- **THEN** the system marks only the 3 unconsumed items as consumed with today's UTC date and `consumed_reason = "used"`, returns HTTP 200 with `consumed_count: 3` and the 3 updated items in FEFO order, and leaves the previously consumed item's `consumed_on_date` and `consumed_reason` unchanged

#### Scenario: Consuming all items accepts spoiled reason and rejects unsupported reasons
- **WHEN** an authenticated client sends `POST /api/products/{id}/consume-all` with `{"reason": "spoiled"}`
- **THEN** the system marks all unconsumed items for that product as consumed with `consumed_reason = "spoiled"` and returns HTTP 200
- **AND** when an authenticated client sends `{"reason": "missing"}` or `{"reason": "donated"}`, the system responds with HTTP 422 Unprocessable Entity and leaves all items unchanged

#### Scenario: Consuming all when product has no unconsumed items
- **WHEN** an authenticated client sends `POST /api/products/{id}/consume-all` for an existing product with zero unconsumed items
- **THEN** the system responds with HTTP 409 Conflict without modifying any records

#### Scenario: Consuming all for missing product or unauthenticated client
- **WHEN** an authenticated client sends `POST /api/products/{id}/consume-all` for a product ID that does not exist
- **THEN** the system responds with HTTP 404 Not Found
- **AND** when an unauthenticated client sends `POST /api/products/{id}/consume-all` outside demo mode, the system responds with HTTP 401 Unauthorized

#### Scenario: Pre-commit failure rolls back without consuming items
- **WHEN** a database error occurs before transaction commit while processing `POST /api/products/{id}/consume-all`
- **THEN** the system responds with HTTP 500 Internal Server Error, rolls back the transaction so all unconsumed items remain in stock unchanged, and allows a subsequent retry to succeed with HTTP 200

#### Scenario: Post-commit database unavailability still returns HTTP 200 with undo set
- **WHEN** the database becomes unavailable or the request context is canceled immediately after the `POST /api/products/{id}/consume-all` transaction commits
- **THEN** the system still responds with HTTP 200 containing `consumed_count` and the complete FEFO-ordered `items` undo snapshot captured inside the transaction rather than returning HTTP 500

#### Scenario: Concurrent post-commit item deletion or modification does not alter response snapshot or count
- **WHEN** a concurrent request deletes a newly consumed item or modifies its `consumed_reason` immediately after the `POST /api/products/{id}/consume-all` transaction commits
- **THEN** the response still reports `consumed_count` equal to the number of rows updated by this request and returns the exact in-transaction `items` snapshot (all newly consumed item IDs in FEFO order with the `consumed_reason` written by this request)

#### Scenario: Consuming all items scoped to a location subtree leaves other locations untouched
- **WHEN** a product has 7 unconsumed items in `HWR` and 1 unconsumed item in `Guest Room`, and an authenticated client sends `POST /api/products/{id}/consume-all` with `{ "location_id": <Guest Room> }`
- **THEN** only the 1 `Guest Room` item is marked consumed, the 7 `HWR` items remain in stock, and the endpoint returns HTTP 200 with `consumed_count: 1` and the 1 consumed item

#### Scenario: Consuming all items with invalid or empty location_id
- **WHEN** a client sends `POST /api/products/{id}/consume-all` with a non-positive or non-existent `location_id`
- **THEN** the system responds with HTTP 422 Unprocessable Entity without modifying any items
- **AND** when the product has zero unconsumed items in a valid requested location subtree, the system responds with HTTP 409 Conflict without modifying any items
