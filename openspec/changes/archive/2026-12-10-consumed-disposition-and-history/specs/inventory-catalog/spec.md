# Spec Delta

## ADDED Requirements

### Requirement: Item consumption disposition and product consumed history
The system SHALL track an optional `consumed_reason` (`"used"`, `"spoiled"`, or `"missing"`, `null` while in stock) on `Item` records, defaulting standard consume actions to `"used"`, clearing `consumed_reason` when `consumed_on_date` is cleared, and mapping legacy `NULL` consumed rows to `"used"`. `GET /api/products/:id` SHALL include up to 20 `recent_consumed` items ordered by `consumed_on_date DESC, id DESC`.

#### Scenario: Default consumption records used reason
- **WHEN** an authenticated client sends `POST /api/items/:id/consume` or `POST /api/products/:id/consume-next` with no body or `{ "reason": "used" }`
- **THEN** the system sets `consumed_on_date` and `consumed_reason = "used"` and returns HTTP 200 with `"consumed_reason": "used"`

#### Scenario: Marking an item spoiled via consume endpoints
- **WHEN** an authenticated client sends `POST /api/items/:id/consume`, `POST /api/products/:id/consume-next`, or `POST /api/items/bulk` (`action: "consume"`) with `{ "reason": "spoiled" }`
- **THEN** the system sets `consumed_on_date` and `consumed_reason = "spoiled"` on each consumed item and returns HTTP 200

#### Scenario: Invalid consume reason is rejected
- **WHEN** an authenticated client submits `reason: "donated"` (or another unsupported value) to `POST /api/items/:id/consume`, `POST /api/products/:id/consume-next`, or `POST /api/items/bulk` (`action: "consume"`)
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity and leaves item state unchanged

#### Scenario: Un-consuming an item clears consumed_reason
- **WHEN** an item has `consumed_on_date = "2026-12-10"` and `consumed_reason = "spoiled"` and a client sends `PATCH /api/items/:id` with `{"consumed_on_date": null}`
- **THEN** the system clears both `consumed_on_date` and `consumed_reason` to `null` and returns the item to active stock

#### Scenario: Product detail includes bounded recent consumed history
- **WHEN** a product has 25 consumed items (including items marked `"used"`, `"spoiled"`, and `"missing"`) and a client requests `GET /api/products/:id`
- **THEN** the response includes `recent_consumed` containing the 20 most recently consumed items ordered by `consumed_on_date DESC, id DESC` with their `consumed_reason` and metadata

## MODIFIED Requirements

### Requirement: Individual item lifecycle and due-date rules
The system SHALL track physical units as `Item` records with integer primary keys, optional `legacy_uuid`, `product_id`, optional `variant_id`, `location_id`, optional `store_id` (with derived `store_name`), optional `price_cents` (integer minor units), purchase/open/due/consumed dates, optional `consumed_reason` (`"used"`, `"spoiled"`, `"missing"`, or `null` when in stock), and `notes`. `Product` and `Location` records SHALL use integer IDs and optional unique `legacy_uuid`. When `use_average_for_due_date` is enabled on a product, the system SHALL expose its rolling-average `calculated_due_days` from the last `due_date_average_count` purchases. Updating an item via `PATCH /api/items/:id` with a `notes` field SHALL trim leading and trailing whitespace and store `null` when the resulting value is empty or explicitly `null`. Updating an item via `PATCH /api/items/:id` SHALL also allow setting or clearing `store_id` and `price_cents` (rejecting unknown `store_id` or negative `price_cents` with HTTP 422), and setting or clearing `consumed_reason` (`"used"`, `"spoiled"`, `"missing"`) when `consumed_on_date` is set (automatically clearing `consumed_reason` to `null` whenever `consumed_on_date` is cleared). Bulk updating items via `POST /api/items/bulk` (`action: "update"`) SHALL accept a partial `fields` object (`variant_id`, `location_id`, `store_id`, `price_cents`, `purchased_on_date`, `opened_on_date`, `due_on_date`, `notes`), updating only keys present in `fields`, validating referenced IDs and non-negative prices with HTTP 422 before committing, applying freeze/thaw due-date recalculation (and label reprint collection) when `location_id` changes without an explicit `due_on_date` key in `fields`, and trimming/clearing `notes`. Opening an item via `POST /api/items/:id/open` SHALL NOT overwrite `opened_on_date` or `due_on_date` (and SHALL NOT trigger label reprints) when the item already has `opened_on_date` set, returning HTTP 200 with `already_opened: true` and the unchanged item; a fresh open SHALL return HTTP 200 with `already_opened: false`. Bulk opening via `POST /api/items/bulk` (`action: "open"`) SHALL skip items that already have `opened_on_date` or `consumed_on_date` set.

#### Scenario: Automatic due-date calculation on purchase
- **WHEN** an item is created without an explicit `due_on_date` and the product has `use_average_for_due_date` enabled
- **THEN** the system computes `due_on_date` from the average offset of the most recent `N` items (where `N` is the instance `due_date_average_count` setting, defaulting to 3), falling back to `default_due_days`

#### Scenario: Opening an item recalculates due date
- **WHEN** an unopened item is marked opened via `POST /api/items/:id/open` and its product defines `default_due_days_on_open`
- **THEN** the system sets `opened_on_date`, updates `due_on_date` based on the open date plus `default_due_days_on_open` when earlier than the existing due date (or when unset), and returns HTTP 200 with `already_opened: false`

#### Scenario: Re-opening an already-opened item preserves dates and reports already_opened
- **WHEN** a client sends `POST /api/items/:id/open` for an item that already has `opened_on_date` set (e.g., `"2026-11-20"`)
- **THEN** the system leaves `opened_on_date` and `due_on_date` unchanged, does not trigger label reprints, and returns HTTP 200 with `already_opened: true` and `item` equal to `previous`

#### Scenario: Bulk open skips already-opened items
- **WHEN** a client sends `POST /api/items/bulk` with `action: "open"` containing one unopened item and one already-opened item
- **THEN** only the unopened item is marked opened (and counted in `processed`), while the already-opened item's `opened_on_date` and `due_on_date` remain unchanged

#### Scenario: Freezing or thawing recalculates due date
- **WHEN** an item is transferred into a location with `is_freezer=true` from a non-freezer location (or vice versa)
- **THEN** the system updates `due_on_date` using `default_due_days_on_freeze` or `default_due_days_on_thaw` when configured on the product

#### Scenario: Calculated rolling-average due days exposed on product
- **WHEN** a product has `use_average_for_due_date = true` and recent purchased items with offsets of 10, 12, and 8 days (with `due_date_average_count = 3`)
- **THEN** `GET /api/products/:id` returns `calculated_due_days = 10`

#### Scenario: Updating and clearing item notes
- **WHEN** a client sends `PATCH /api/items/{id}` with `{"notes": "  Opened for soup  "}`
- **THEN** the system persists `"Opened for soup"` and returns HTTP 200 with the updated item
- **AND** when a client subsequently sends `PATCH /api/items/{id}` with `{"notes": "   "}` or `{"notes": null}`
- **THEN** the system clears `notes` to `null` and returns HTTP 200

#### Scenario: Updating and clearing item store and price
- **WHEN** a client sends `PATCH /api/items/{id}` with `{"store_id": 2, "price_cents": 499}`
- **THEN** the system persists `store_id = 2` and `price_cents = 499` and returns HTTP 200 with `store_id`, `store_name`, and `price_cents`
- **AND** sending `{"store_id": null, "price_cents": null}` clears both fields to `null`

#### Scenario: Bulk updating selected item fields atomically
- **WHEN** a client sends `POST /api/items/bulk` with `action: "update"`, `item_ids: [1, 2]`, and `fields: {"store_id": 2, "price_cents": 399, "notes": "  Sale  ", "opened_on_date": null}`
- **THEN** both items have `store_id`, `price_cents`, trimmed `notes`, and cleared `opened_on_date` updated in one transaction, omitted keys (`variant_id`, `location_id`, `purchased_on_date`, `due_on_date`) remain unchanged on each item, and the response returns HTTP 200 with `processed: 2`

#### Scenario: Bulk update with location change preserves explicit due date or applies freeze/thaw rules
- **WHEN** a client sends `POST /api/items/bulk` with `action: "update"` updating `location_id` into a freezer location without `due_on_date` in `fields`
- **THEN** the system recalculates `due_on_date` using freeze/thaw rules and includes any resulting label `pdf_urls` / `print_warnings`
- **AND** when `due_on_date` is also present in `fields`, the explicit `due_on_date` takes precedence over freeze/thaw recalculation

#### Scenario: Bulk update rejects invalid fields atomically
- **WHEN** a client sends `POST /api/items/bulk` with `action: "update"` containing an unknown `store_id`, unknown `location_id`, unknown `variant_id`, negative `price_cents`, or empty `fields`
- **THEN** the system returns HTTP 422 Unprocessable Entity and leaves all items unchanged

### Requirement: Authenticated item listing for integrations
The system SHALL provide `GET /api/items` for authenticated clients, returning an `items` array whose entries contain `id`, `product_id`, `product_name`, `location_id`, `location_name`, `status`, `due_on_date`, `opened_on_date`, `consumed_on_date`, `consumed_reason`, and `created_at`. Results SHALL use deterministic next-due ordering and SHALL be `[]` when no items match.

#### Scenario: Default item response supports calendar and notification clients
- **WHEN** an authenticated client requests `GET /api/items` and unconsumed items exist
- **THEN** the system returns HTTP 200 with every matching item's integer `id` and `product_id`, string `product_name` and `status`, integer-or-null `location_id`, hierarchy-aware string-or-null `location_name`, nullable ISO date strings `due_on_date`, `opened_on_date`, and `consumed_on_date`, nullable `consumed_reason` (`null` while in stock), and an RFC3339 `created_at` timestamp

#### Scenario: Items have deterministic next-due ordering
- **WHEN** multiple items match the request
- **THEN** the system orders them by `due_on_date` ascending, places items without a due date after dated items, and breaks remaining ties by item `id` ascending

#### Scenario: Empty inventory returns an empty array
- **WHEN** an authenticated client requests `GET /api/items` and no items match
- **THEN** the system returns HTTP 200 with `{"items": []}` rather than an error or `null`

#### Scenario: Unauthenticated item request is rejected
- **WHEN** a client requests `GET /api/items` without valid authentication outside demo mode
- **THEN** the system rejects the request with HTTP 401 Unauthorized and the standard JSON error response
