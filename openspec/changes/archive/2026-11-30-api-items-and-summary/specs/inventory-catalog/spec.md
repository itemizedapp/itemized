# Spec Delta

## ADDED Requirements

### Requirement: Authenticated item listing for integrations
The system SHALL provide `GET /api/items` for authenticated clients, returning an `items` array whose entries contain `id`, `product_id`, `product_name`, `location_id`, `location_name`, `status`, `due_on_date`, `opened_on_date`, and `created_at`. Results SHALL use deterministic next-due ordering and SHALL be `[]` when no items match.

#### Scenario: Default item response supports calendar and notification clients
- **WHEN** an authenticated client requests `GET /api/items` and unconsumed items exist
- **THEN** the system returns HTTP 200 with every matching item's integer `id` and `product_id`, string `product_name` and `status`, integer-or-null `location_id`, hierarchy-aware string-or-null `location_name`, nullable ISO date strings `due_on_date` and `opened_on_date`, and an RFC3339 `created_at` timestamp

#### Scenario: Items have deterministic next-due ordering
- **WHEN** multiple items match the request
- **THEN** the system orders them by `due_on_date` ascending, places items without a due date after dated items, and breaks remaining ties by item `id` ascending

#### Scenario: Empty inventory returns an empty array
- **WHEN** an authenticated client requests `GET /api/items` and no items match
- **THEN** the system returns HTTP 200 with `{"items": []}` rather than an error or `null`

#### Scenario: Unauthenticated item request is rejected
- **WHEN** a client requests `GET /api/items` without valid authentication outside demo mode
- **THEN** the system rejects the request with HTTP 401 Unauthorized and the standard JSON error response

### Requirement: Item list filters and date semantics
`GET /api/items` SHALL support combinable `status`, `product_id`, `location_id`, `due_after`, and `due_before` filters. Date bounds SHALL be inclusive `YYYY-MM-DD` calendar dates compared directly with `due_on_date`, without timezone conversion, and malformed filters SHALL return HTTP 400.

#### Scenario: Default and in-stock lifecycle filters
- **WHEN** a client omits `status` or requests `status=in_stock`
- **THEN** the system returns only unconsumed items, including opened items, with `status` equal to `"in_stock"`

#### Scenario: Consumed and all lifecycle filters
- **WHEN** a client requests `status=consumed` or `status=all`
- **THEN** the system returns only consumed items or items of either consumption state respectively, with each entry's `status` set to `"consumed"` or `"in_stock"` as applicable

#### Scenario: Product and location filters compose
- **WHEN** a client supplies valid positive integer `product_id` and `location_id` filters together with any other supported filters
- **THEN** the system returns only items satisfying all supplied filters, returning `{"items": []}` when existing or unknown IDs have no matches

#### Scenario: Inclusive due-date range has no timezone shift
- **WHEN** a client requests `due_after=2026-12-01&due_before=2026-12-07`
- **THEN** the system includes items due from `2026-12-01` through `2026-12-07` inclusively, excludes items with no due date, and performs no client- or server-timezone conversion on either bound

#### Scenario: Single due-date bound also excludes undated items
- **WHEN** a client supplies only `due_after` or only `due_before`
- **THEN** the system applies that inclusive bound and excludes items whose `due_on_date` is `null`

#### Scenario: Invalid filters are rejected
- **WHEN** a client supplies an unknown `status`, a non-positive or non-integer product/location ID, a date that is not a valid exact `YYYY-MM-DD` value, or `due_after` later than `due_before`
- **THEN** the system rejects the request with HTTP 400 and the standard JSON error response without returning partial results

## MODIFIED Requirements

### Requirement: Sensor-friendly inventory summary endpoint
The system SHALL provide `GET /api/summary` for authenticated clients returning compact counts (`in_stock_products`, `in_stock_items`, `all_products`, `due_soon`, `overdue`, `shopping_list`, `low_stock`) alongside lightweight arrays (`due_soon_products`, `overdue_products`, `shopping_list_products`) so integrations such as Home Assistant and iOS Shortcuts can populate multiple sensors from a single request.

#### Scenario: Fetching inventory summary with Bearer token
- **WHEN** an authenticated client (cookie or Personal API Token) requests `GET /api/summary`
- **THEN** the system returns HTTP 200 with `counts` (`in_stock_products`, `in_stock_items`, `all_products`, `due_soon`, `overdue`, `shopping_list`, `low_stock`) and arrays `due_soon_products`, `overdue_products`, and `shopping_list_products` containing each product's `id`, `name`, `in_stock_count`, `next_due_on_date`, `next_location_name`, `low_stock_amount`, `manually_added_to_shopping_list`, and additive `next_item_id` (an integer item ID or JSON `null`)

#### Scenario: Next item ID identifies the same next-due unit as the summary
- **WHEN** a summarized product has multiple unconsumed items with different due dates, equal due dates, or unset due dates
- **THEN** its `next_item_id` identifies the soonest-due unconsumed item, treating unset due dates last and breaking ties by lowest item ID, consistent with `next_due_on_date` and `next_location_name`

#### Scenario: Summary product without stock has a null next item ID
- **WHEN** a product appears in `shopping_list_products` but has no unconsumed items
- **THEN** its `next_item_id` is JSON `null`, while all existing summary fields retain their previous values and JSON types

#### Scenario: Summary enhancement is backward-compatible
- **WHEN** an existing client requests `GET /api/summary` after this enhancement
- **THEN** all pre-existing top-level keys, count values, array membership and ordering, `SummaryProduct` keys, and corresponding value types remain unchanged, with `next_item_id` as the only added key

#### Scenario: Unauthenticated summary request is rejected
- **WHEN** an unauthenticated client requests `GET /api/summary`
- **THEN** the system rejects the request with HTTP 401 Unauthorized
