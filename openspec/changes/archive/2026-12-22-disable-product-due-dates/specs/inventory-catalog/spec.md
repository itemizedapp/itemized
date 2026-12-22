# Spec Delta

## MODIFIED Requirements

### Requirement: Products, variants, and retail barcodes
The system SHALL store `Product` records with a category, default location, optional single measurement type (volume, weight, length, or count—using nullable `count_value` and `count_unit` with `"ct"` as the valid unit), `use_item_measurements` (boolean defaulting to `false`), `disable_due_date` (boolean defaulting to `false`), due-date defaults (`default_due_days`, `default_due_days_on_open`, `default_due_days_on_freeze`, `default_due_days_on_thaw`, `use_average_for_due_date`), `label_print_mode` (`none`, `single`, `per_item`), `minimum_value`, and `manually_added_to_shopping_list`. Updating `disable_due_date` SHALL be non-destructive: setting `disable_due_date` to `true` SHALL preserve any stored `default_due_days`, `default_due_days_on_open`, `default_due_days_on_freeze`, `default_due_days_on_thaw`, and `use_average_for_due_date` values on the product (as well as existing `items.due_on_date` values) so re-enabling due dates restores prior settings. Omitting `disable_due_date` on create or update requests SHALL default it to `false` for backwards compatibility. When `use_item_measurements` is `true`, a `Product` MAY store a unit-only default measurement (`unit` set with `value = null`) in addition to a valued measurement or no measurement; when `use_item_measurements` is `false`, a `Product` measurement MUST provide both a positive `value` and a valid `unit`. Toggling `use_item_measurements` from `false` to `true` on an existing product with a fixed product measurement SHALL preserve the product's `unit`, clear its product `value` to `null`, and atomically backfill that prior product measurement onto existing `items` of that product that have neither an item measurement nor a variant measurement. Creating a new product or renaming an existing product to a name that matches another existing product case-insensitively (after trimming whitespace) SHALL be rejected with HTTP 409 Conflict including the conflicting product's `id` and `name`. Editing non-name fields of an existing product without changing its normalized name SHALL be permitted even if a pre-existing legacy duplicate exists in the database. Each `Product` MAY have multiple `Variant` records (with optional measurement overrides, including `count_value` and `count_unit`), and each `Variant` MAY have multiple globally unique `Barcode` records with a `default_quantity`. Purchase workflow (`POST /api/workflows/purchase`) and shopping cart (`POST /api/shopping/cart`, `PATCH /api/shopping/cart/{cartItemId}`) endpoints SHALL also accept optional `variant_count_value` and `variant_count_unit` alongside existing variant measurement fields. Creating a variant via `POST /api/products/:id/variants` SHALL accept an optional `barcodes` array (`[{ barcode, default_quantity }]`) persisted atomically in the same transaction, rejecting blank barcodes with HTTP 422 Unprocessable Entity and duplicate barcodes with HTTP 409 Conflict while rolling back the variant creation. API responses that serialize `Variant` records (including `GET /api/products/:id` and variant creation/update responses) SHALL always include the `barcodes` field as a JSON array (`[]` when the variant has no barcodes) rather than omitting it.

#### Scenario: Enforce unique retail barcode
- **WHEN** a user attempts to associate a retail barcode that already exists on another variant
- **THEN** the system rejects the duplicate with HTTP 409 Conflict

#### Scenario: Enforce at most one measurement type
- **WHEN** a product or variant specifies values or units for more than one of volume, weight, length, or count
- **THEN** the system rejects the request with HTTP 422

#### Scenario: Creating and updating a product or variant with count measurement
- **WHEN** an authenticated client submits `count_value: 12` and `count_unit: "ct"` on `POST /api/products`, `PATCH /api/products/{id}`, `POST /api/products/{id}/variants`, or `PATCH /api/variants/{id}` (or `variant_count_value: 12` and `variant_count_unit: "ct"` on `POST /api/workflows/purchase`, `POST /api/shopping/cart`, or `PATCH /api/shopping/cart/{cartItemId}`)
- **THEN** the system persists `count_value = 12` and `count_unit = "ct"` and returns them on subsequent product and variant responses

#### Scenario: Rejecting invalid count unit or incomplete count measurement
- **WHEN** an authenticated client submits `count_unit: "dozen"` or provides `count_value` without `count_unit` (or provides `count_unit` without `count_value` on a variant, purchase/cart variant, or a product with `use_item_measurements: false`)
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity without mutating records

#### Scenario: Enabling use_item_measurements with a unit-only default on a product
- **WHEN** an authenticated client creates or updates a product with `use_item_measurements: true`, `weight_unit: "lb"`, and `weight_value: null`
- **THEN** the system persists `use_item_measurements = true`, `weight_unit = "lb"`, and `weight_value = null`, returning them on product responses

#### Scenario: Enabling use_item_measurements on an existing fixed-measurement product backfills items
- **WHEN** an existing product has `use_item_measurements: false`, `weight_value: 1`, `weight_unit: "lb"`, one item with no item/variant measurement, and another item with a `2 lb` variant, and a client sends `PATCH /api/products/{id}` with `use_item_measurements: true`
- **THEN** in one transaction the system sets `use_item_measurements = true` and `weight_value = null` while keeping `weight_unit = "lb"` on the product, backfills `weight_value = 1, weight_unit = "lb"` onto the unmeasured item, and leaves the variant-measured item's item measurement unset

#### Scenario: Disabling due dates on a product is non-destructive and defaults false when omitted
- **WHEN** an existing product has `default_due_days: 14`, `default_due_days_on_open: 5`, `default_due_days_on_freeze: 90`, `default_due_days_on_thaw: 3`, and `use_average_for_due_date: false`, and a client sends `PATCH /api/products/{id}` with `disable_due_date: true`
- **THEN** the system persists `disable_due_date = true` while preserving all stored due-day defaults and existing items' `due_on_date` values
- **AND** subsequently sending `PATCH /api/products/{id}` with `disable_due_date: false` restores active due-date tracking using the preserved settings
- **AND** creating a product via `POST /api/products`, `POST /api/workflows/purchase` (`new_product`), or `POST /api/shopping/cart` (`new_product`) without `disable_due_date` persists `disable_due_date = false`

#### Scenario: Reject creating a product with an exact case-insensitive duplicate name
- **WHEN** a product named `"Mustard, Dijon"` exists and a client submits `POST /api/products` or `POST /api/workflows/purchase` (with `new_product`) using `"  mustard, dijon  "`
- **THEN** the system rejects the request with HTTP 409 Conflict, includes the existing product's `id` and `name`, and does not create a duplicate product

#### Scenario: Reject renaming a product to another product's existing name
- **WHEN** products `"Apple, Gala"` (ID 1) and `"Apples, Gala"` (ID 2) exist and a client sends `PATCH /api/products/1` with `name: "apples, gala"`
- **THEN** the system rejects the request with HTTP 409 Conflict and leaves both products unchanged

#### Scenario: Editing metadata on a product without changing its name remains allowed
- **WHEN** a database contains a legacy duplicate product name and a client sends `PATCH /api/products/{id}` changing `default_location_id` while keeping the same normalized `name`
- **THEN** the system persists the metadata update and returns HTTP 200

#### Scenario: Variant with zero barcodes serializes an empty array
- **WHEN** a product has a variant with no associated barcodes and a client requests `GET /api/products/{id}`
- **THEN** the variant object in the JSON response includes `"barcodes": []`

#### Scenario: Creating a variant with multiple barcodes atomically
- **WHEN** a client submits `POST /api/products/:id/variants` with `name: "12-Pack"` and `barcodes: [{"barcode": "049000028904", "default_quantity": 1}, {"barcode": "049000028911", "default_quantity": 12}]`
- **THEN** the system persists the variant and both barcodes in one transaction and returns HTTP 201 with the created `variant` containing both populated `barcodes`

#### Scenario: Duplicate barcode during variant creation rolls back atomically
- **WHEN** a client submits `POST /api/products/:id/variants` with two barcodes where the second barcode already exists on another variant
- **THEN** the system returns HTTP 409 Conflict and rolls back the transaction so neither the variant nor the first barcode is persisted

### Requirement: Individual item lifecycle and due-date rules
The system SHALL track physical units as `Item` records with integer primary keys, optional `legacy_uuid`, `product_id`, optional `variant_id`, `location_id`, optional `store_id` (with derived `store_name`), optional `price_cents` (integer minor units), optional single per-item measurement (`volume_value`/`volume_unit`, `weight_value`/`weight_unit`, `length_value`/`length_unit`, or `count_value`/`count_unit`), purchase/open/due/consumed dates, optional `consumed_reason` (`"used"`, `"spoiled"`, `"missing"`, or `null` when in stock), and `notes`. `Product` and `Location` records SHALL use integer IDs and optional unique `legacy_uuid`. When `use_average_for_due_date` is enabled on a product and `disable_due_date` is `false`, the system SHALL expose its rolling-average `calculated_due_days` from the last `due_date_average_count` purchases. When `disable_due_date` is `true` on a product, the system SHALL return `calculated_due_days: null`, skip automatic due-date calculation on item creation, purchase, open, freezer/thaw transfer, and bulk location update (without triggering due-date-change label reprints), and omit due dates from printed item labels even if a legacy item retains a stored `due_on_date`. Updating an item via `PATCH /api/items/:id` with a `notes` field SHALL trim leading and trailing whitespace and store `null` when the resulting value is empty or explicitly `null`. Updating an item via `PATCH /api/items/:id` SHALL also allow setting or clearing `store_id`, `price_cents`, and item measurement fields (rejecting unknown `store_id`, negative `price_cents`, invalid/incomplete/non-positive item measurements, or multi-type measurements with HTTP 422), and setting or clearing `consumed_reason` (`"used"`, `"spoiled"`, `"missing"`) when `consumed_on_date` is set (automatically clearing `consumed_reason` to `null` whenever `consumed_on_date` is cleared). Bulk updating items via `POST /api/items/bulk` (`action: "update"`) SHALL accept a partial `fields` object (`variant_id`, `location_id`, `store_id`, `price_cents`, item measurement fields, `purchased_on_date`, `opened_on_date`, `due_on_date`, `notes`), updating only keys present in `fields`, validating referenced IDs, non-negative prices, and measurements with HTTP 422 before committing, applying freeze/thaw due-date recalculation (and label reprint collection) when `location_id` changes without an explicit `due_on_date` key in `fields` (unless the product has `disable_due_date = true`), and trimming/clearing `notes`. Opening an item via `POST /api/items/:id/open` SHALL NOT overwrite `opened_on_date` or `due_on_date` (and SHALL NOT trigger label reprints) when the item already has `opened_on_date` set, returning HTTP 200 with `already_opened: true` and the unchanged item; a fresh open SHALL return HTTP 200 with `already_opened: false`. Bulk opening via `POST /api/items/bulk` (`action: "open"`) SHALL skip items that already have `opened_on_date` or `consumed_on_date` set.

#### Scenario: Automatic due-date calculation on purchase
- **WHEN** an item is created without an explicit `due_on_date` and the product has `use_average_for_due_date` enabled and `disable_due_date` is `false`
- **THEN** the system computes `due_on_date` from the average offset of the most recent `N` items (where `N` is the instance `due_date_average_count` setting, defaulting to 3), falling back to `default_due_days`

#### Scenario: Disabled due dates suppress calculation, reprints, and label due dates
- **WHEN** a product has `disable_due_date = true` (even with saved `default_due_days`, `default_due_days_on_open`, `default_due_days_on_freeze`, `default_due_days_on_thaw`, or `use_average_for_due_date = true`)
- **THEN** `GET /api/products/:id` returns `calculated_due_days: null`
- **AND** creating or purchasing an item without an explicit `due_on_date` stores `due_on_date = null`
- **AND** opening the item or transferring it between freezer and non-freezer locations (single, workflow, or bulk update) leaves `due_on_date` unchanged and does not trigger due-date-change label reprints
- **AND** printing a label for an item of that product omits any due date even if the item has a legacy stored `due_on_date`

#### Scenario: Opening an item recalculates due date
- **WHEN** an unopened item is marked opened via `POST /api/items/:id/open` and its product defines `default_due_days_on_open` with `disable_due_date = false`
- **THEN** the system sets `opened_on_date`, updates `due_on_date` based on the open date plus `default_due_days_on_open` when earlier than the existing due date (or when unset), and returns HTTP 200 with `already_opened: false`

#### Scenario: Re-opening an already-opened item preserves dates and reports already_opened
- **WHEN** a client sends `POST /api/items/:id/open` for an item that already has `opened_on_date` set (e.g., `"2026-11-20"`)
- **THEN** the system leaves `opened_on_date` and `due_on_date` unchanged, does not trigger label reprints, and returns HTTP 200 with `already_opened: true` and `item` equal to `previous`

#### Scenario: Bulk open skips already-opened items
- **WHEN** a client sends `POST /api/items/bulk` with `action: "open"` containing one unopened item and one already-opened item
- **THEN** only the unopened item is marked opened (and counted in `processed`), while the already-opened item's `opened_on_date` and `due_on_date` remain unchanged

#### Scenario: Freezing or thawing recalculates due date
- **WHEN** an item is transferred into a location with `is_freezer=true` from a non-freezer location (or vice versa) and its product has `disable_due_date = false`
- **THEN** the system updates `due_on_date` using `default_due_days_on_freeze` or `default_due_days_on_thaw` when configured on the product

#### Scenario: Calculated rolling-average due days exposed on product
- **WHEN** a product has `use_average_for_due_date = true`, `disable_due_date = false`, and recent purchased items with offsets of 10, 12, and 8 days (with `due_date_average_count = 3`)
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

#### Scenario: Creating, updating, and clearing item measurement
- **WHEN** a client sends `POST /api/items` or `POST /api/workflows/purchase` with `weight_value: 1.44, weight_unit: "lb"` (including with `quantity > 1`, applying `1.44 lb` to each created item)
- **THEN** each created `Item` persists `weight_value = 1.44` and `weight_unit = "lb"` and returns them on item and product responses
- **AND** sending `PATCH /api/items/{id}` with `{"weight_value": 1.60, "weight_unit": "lb"}` updates the item's measurement, while sending `{"weight_value": null, "weight_unit": null}` clears it to `null`

#### Scenario: Rejecting invalid or non-positive item measurement
- **WHEN** a client submits `weight_value: 0` or `-1.5`, omits `weight_unit` alongside `weight_value`, or sends multiple measurement types on `POST /api/items`, `PATCH /api/items/{id}`, `POST /api/items/bulk`, or `POST /api/workflows/purchase`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity without mutating records

#### Scenario: Bulk updating selected item fields atomically
- **WHEN** a client sends `POST /api/items/bulk` with `action: "update"`, `item_ids: [1, 2]`, and `fields: {"store_id": 2, "price_cents": 399, "notes": "  Sale  ", "opened_on_date": null}`
- **THEN** both items have `store_id`, `price_cents`, trimmed `notes`, and cleared `opened_on_date` updated in one transaction, omitted keys (`variant_id`, `location_id`, `purchased_on_date`, `due_on_date`, and item measurement fields) remain unchanged on each item, and the response returns HTTP 200 with `processed: 2`

#### Scenario: Bulk update with location change preserves explicit due date or applies freeze/thaw rules
- **WHEN** a client sends `POST /api/items/bulk` with `action: "update"` updating `location_id` into a freezer location without `due_on_date` in `fields` on a product with `disable_due_date = false`
- **THEN** the system recalculates `due_on_date` using freeze/thaw rules and includes any resulting label `pdf_urls` / `print_warnings`
- **AND** when `due_on_date` is also present in `fields`, the explicit `due_on_date` takes precedence over freeze/thaw recalculation

#### Scenario: Bulk update rejects invalid fields atomically
- **WHEN** a client sends `POST /api/items/bulk` with `action: "update"` containing an unknown `store_id`, unknown `location_id`, unknown `variant_id`, negative `price_cents`, invalid item measurement, or empty `fields`
- **THEN** the system returns HTTP 422 Unprocessable Entity and leaves all items unchanged

### Requirement: Authenticated item listing for integrations
The system SHALL provide `GET /api/items` for authenticated clients, returning an `items` array whose entries contain `id`, `product_id`, `product_name`, `name`, `variant_id`, `variant_name`, `location_id`, `location_name`, `status`, `due_on_date`, `opened_on_date`, `consumed_on_date`, `consumed_reason`, `notes`, `custom_fields`, and `created_at`. For items belonging to products with `disable_due_date = true`, `GET /api/items` SHALL return `due_on_date: null` even if a legacy item row retains a stored date, and SHALL sort them after items with effective due dates. `custom_fields` SHALL contain resolved effective non-sensitive custom field values (`Product` defaults overlaid by `Variant` overrides plus `Item` values, and `{}` when empty) and SHALL omit all `sensitive` fields. Results SHALL use deterministic next-due ordering and SHALL be `[]` when no items match.

#### Scenario: Default item response supports calendar and notification clients
- **WHEN** an authenticated client requests `GET /api/items` and unconsumed items exist
- **THEN** the system returns HTTP 200 with every matching item's integer `id` and `product_id`, string `product_name` (strictly the product's name) and `status`, nullable string `name`, nullable integer `variant_id`, nullable string `variant_name`, integer-or-null `location_id`, hierarchy-aware string-or-null `location_name`, nullable ISO date strings `due_on_date`, `opened_on_date`, and `consumed_on_date`, nullable `consumed_reason` (`null` while in stock), nullable `notes`, non-sensitive `custom_fields` object (`{}` when empty), and an RFC3339 `created_at` timestamp

#### Scenario: Disabled-product items emit null due_on_date in integration listing
- **WHEN** a product has `disable_due_date = true` and a legacy item row still stores `due_on_date = "2026-12-01"`, and an authenticated client requests `GET /api/items`
- **THEN** that item is returned with `"due_on_date": null` and sorted after items with active due dates

#### Scenario: Resolved custom_fields merges product, variant, and item values while omitting sensitive fields
- **WHEN** an item belongs to a product with `calories: 180`, a variant overriding `calories: 220`, an item-scoped non-sensitive field `note_tag: "snack"`, and a sensitive field `pin: "0451"`, and a client requests `GET /api/items`
- **THEN** the item's `custom_fields` object contains `{"calories": 220, "note_tag": "snack"}` and omits `pin`

#### Scenario: Items have deterministic next-due ordering
- **WHEN** multiple items match the request
- **THEN** the system orders them by effective `due_on_date` ascending, places items without an effective due date (including disabled-product items) after dated items, and breaks remaining ties by item `id` ascending

#### Scenario: Empty inventory returns an empty array
- **WHEN** an authenticated client requests `GET /api/items` and no items match
- **THEN** the system returns HTTP 200 with `{"items": []}` rather than an error or `null`

#### Scenario: Unauthenticated item request is rejected
- **WHEN** a client requests `GET /api/items` without valid authentication outside demo mode
- **THEN** the system rejects the request with HTTP 401 Unauthorized and the standard JSON error response

### Requirement: Item list filters and date semantics
`GET /api/items` SHALL support combinable `status`, `product_id`, `location_id`, `due_after`, `due_before`, `consumed_after`, and `consumed_before` filters. Date bounds SHALL be inclusive `YYYY-MM-DD` calendar dates compared directly with `due_on_date` or `consumed_on_date`, without timezone conversion, and malformed filters SHALL return HTTP 400. When `due_after` or `due_before` is supplied, items belonging to products with `disable_due_date = true` SHALL be excluded even if a legacy row retains a stored `due_on_date`.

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
- **THEN** the system includes items due from `2026-12-01` through `2026-12-07` inclusively, excludes items with no due date or whose product has `disable_due_date = true`, and performs no client- or server-timezone conversion on either bound

#### Scenario: Single due-date bound also excludes undated items
- **WHEN** a client supplies only `due_after` or only `due_before`
- **THEN** the system applies that inclusive bound and excludes items whose `due_on_date` is `null` or whose product has `disable_due_date = true`

#### Scenario: Inclusive consumed-date range excludes unconsumed items
- **WHEN** a client requests `status=consumed&consumed_after=2026-12-01&consumed_before=2026-12-07` (or supplies only one of `consumed_after` or `consumed_before` with `status=all`)
- **THEN** the system includes only items whose `consumed_on_date` falls inclusively within the supplied bound(s), excludes unconsumed items (`consumed_on_date` is `null`), and applies no timezone conversion

#### Scenario: Invalid filters are rejected
- **WHEN** a client supplies an unknown `status`, a non-positive or non-integer product/location ID, a date that is not a valid exact `YYYY-MM-DD` value, `due_after` later than `due_before`, or `consumed_after` later than `consumed_before`
- **THEN** the system rejects the request with HTTP 400 and the standard JSON error response without returning partial results

### Requirement: Shopping list and stock status filters
The system SHALL compute stock counts from unconsumed items (`consumed_on_date IS NULL`), determine each product's `next_due_on_date` and `next_location_name` from the unconsumed item with the soonest due date (treating unset due dates last and breaking ties by first entered), identify low-stock (`in_stock_count < minimum_value`), overdue, and due-soon products, and include a product on the shopping list when `manually_added_to_shopping_list` is true or it is low stock. When a product has `disable_due_date = true`, the system SHALL expose `next_due_on_date: null`, `due_soon: false`, and `overdue: false` across catalog, resolve, and summary responses and determine `next_location_name` and `next_item_id` using FIFO entry order (`id ASC`).

#### Scenario: Low-stock product appears on shopping list
- **WHEN** a product has `minimum_value = 2` and 1 unconsumed item
- **THEN** the product is included in the shopping list with a low-stock shortage of 1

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
