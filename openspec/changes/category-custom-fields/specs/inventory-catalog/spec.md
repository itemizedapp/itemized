# Spec Delta

## MODIFIED Requirements

### Requirement: Authenticated item listing for integrations
The system SHALL provide `GET /api/items` for authenticated clients, returning an `items` array whose entries contain `id`, `product_id`, `product_name`, `name`, `variant_id`, `variant_name`, `location_id`, `location_name`, `status`, `due_on_date`, `opened_on_date`, `consumed_on_date`, `consumed_reason`, `notes`, `custom_fields`, and `created_at`. `custom_fields` SHALL contain resolved effective non-sensitive custom field values (`Product` defaults overlaid by `Variant` overrides plus `Item` values, and `{}` when empty) and SHALL omit all `sensitive` fields. Results SHALL use deterministic next-due ordering and SHALL be `[]` when no items match.

#### Scenario: Default item response supports calendar and notification clients
- **WHEN** an authenticated client requests `GET /api/items` and unconsumed items exist
- **THEN** the system returns HTTP 200 with every matching item's integer `id` and `product_id`, string `product_name` (strictly the product's name) and `status`, nullable string `name`, nullable integer `variant_id`, nullable string `variant_name`, integer-or-null `location_id`, hierarchy-aware string-or-null `location_name`, nullable ISO date strings `due_on_date`, `opened_on_date`, and `consumed_on_date`, nullable `consumed_reason` (`null` while in stock), nullable `notes`, non-sensitive `custom_fields` object (`{}` when empty), and an RFC3339 `created_at` timestamp

#### Scenario: Resolved custom_fields merges product, variant, and item values while omitting sensitive fields
- **WHEN** an item belongs to a product with `calories: 180`, a variant overriding `calories: 220`, an item-scoped non-sensitive field `note_tag: "snack"`, and a sensitive field `pin: "0451"`, and a client requests `GET /api/items`
- **THEN** the item's `custom_fields` object contains `{"calories": 220, "note_tag": "snack"}` and omits `pin`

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
`GET /api/items` SHALL support combinable `status`, `product_id`, `location_id`, `due_after`, `due_before`, `consumed_after`, and `consumed_before` filters. Date bounds SHALL be inclusive `YYYY-MM-DD` calendar dates compared directly with `due_on_date` or `consumed_on_date`, without timezone conversion, and malformed filters SHALL return HTTP 400.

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

#### Scenario: Inclusive consumed-date range excludes unconsumed items
- **WHEN** a client requests `status=consumed&consumed_after=2026-12-01&consumed_before=2026-12-07` (or supplies only one of `consumed_after` or `consumed_before` with `status=all`)
- **THEN** the system includes only items whose `consumed_on_date` falls inclusively within the supplied bound(s), excludes unconsumed items (`consumed_on_date` is `null`), and applies no timezone conversion

#### Scenario: Invalid filters are rejected
- **WHEN** a client supplies an unknown `status`, a non-positive or non-integer product/location ID, a date that is not a valid exact `YYYY-MM-DD` value, `due_after` later than `due_before`, or `consumed_after` later than `consumed_before`
- **THEN** the system rejects the request with HTTP 400 and the standard JSON error response without returning partial results
