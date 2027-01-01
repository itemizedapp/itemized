# inventory-catalog Specification

## Purpose

Defines the shared single-household inventory catalog, including hierarchical categories and locations, products, variants, retail barcodes, individual tracked items, due-date rules, shopping list calculation, and fuzzy product search.

## Requirements

### Requirement: Shared single-household inventory scope
All authenticated household users SHALL share a single inventory namespace without multi-collection scoping.

#### Scenario: Multiple users view and mutate the same inventory
- **WHEN** user A creates a product or item and user B queries the inventory
- **THEN** user B sees the exact same product and item

### Requirement: Hierarchical categories and locations
The system SHALL support nested `Category` and `Location` trees via optional `parent_id`, `is_freezer`, optional `last_audited_at`, and direct in-stock `item_count` on `Location` responses. Updating a `Category` or `Location` SHALL support renaming, changing/clearing `parent_id`, and toggling `is_freezer`, while rejecting blank names and parent cycles with HTTP 422.

#### Scenario: Location hierarchy display and freezer flag
- **WHEN** a location has a parent location and `is_freezer` set to true
- **THEN** the system preserves the hierarchy path and exposes `is_freezer` for transfer due-date calculations

#### Scenario: Location responses include last_audited_at and item_count
- **WHEN** a client requests `GET /api/locations` or `GET /api/locations/{id}`
- **THEN** each `Location` object includes `last_audited_at` (`null` if never audited, or RFC3339 UTC timestamp of its most recent completed audit) and `item_count` (count of unconsumed items directly in that location)

#### Scenario: Updating a category name and parent
- **WHEN** a client sends `PATCH /api/categories/{id}` with a new non-empty `name` and a valid `parent_id` (or `null` for top-level)
- **THEN** the system persists the updated `name` and `parent_id` and returns HTTP 200 with the updated category including its recomputed `hierarchy_name`

#### Scenario: Updating a location name, parent, and freezer flag
- **WHEN** a client sends `PATCH /api/locations/{id}` with a new non-empty `name`, a valid `parent_id` (or `null` for top-level), and an updated `is_freezer` boolean
- **THEN** the system persists all three fields and returns HTTP 200 with the updated location including its recomputed `hierarchy_name` and `is_freezer` value

#### Scenario: Rejecting blank name on category or location update
- **WHEN** a client sends `PATCH /api/categories/{id}` or `PATCH /api/locations/{id}` with an empty or whitespace-only `name`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity and leaves the stored record unchanged

#### Scenario: Rejecting self-parenting or descendant cycle on update
- **WHEN** `Kitchen` contains child `Fridge` which contains grandchild `Top Shelf`, and a client sends `PATCH /api/locations/{kitchen_id}` with `parent_id` set to `kitchen_id`, `fridge_id`, or `top_shelf_id` (or performs the equivalent cycle update on categories)
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity and leaves the hierarchy unchanged

### Requirement: Products, variants, and retail barcodes
The system SHALL store `Product` records with a category, default location, optional single measurement type (volume, weight, length, or count—using nullable `count_value` and `count_unit` with `"ct"` as the valid unit), `use_item_measurements` (boolean defaulting to `false`), `disable_due_date` (boolean defaulting to `false`), due-date defaults (`default_due_days`, `default_due_days_on_open`, `default_due_days_on_freeze`, `default_due_days_on_thaw`, `use_average_for_due_date`), `label_print_mode` (`none`, `single`, `per_item`), `minimum_value`, and `manually_added_to_shopping_list`. Updating `disable_due_date` SHALL be non-destructive: setting `disable_due_date` to `true` SHALL preserve any stored `default_due_days`, `default_due_days_on_open`, `default_due_days_on_freeze`, `default_due_days_on_thaw`, and `use_average_for_due_date` values on the product (as well as existing `items.due_on_date` values) so re-enabling due dates restores prior settings. Omitting `disable_due_date` on create or update requests SHALL default it to `false` for backwards compatibility. When `use_item_measurements` is `true`, a `Product` MAY store a unit-only default measurement (`unit` set with `value = null`) in addition to a valued measurement or no measurement; when `use_item_measurements` is `false`, a `Product` measurement MUST provide both a positive `value` and a valid `unit`. Toggling `use_item_measurements` from `false` to `true` on an existing product with a fixed product measurement SHALL atomically backfill that prior product measurement onto existing `items` of that product that have neither an item measurement nor a variant measurement, and SHALL preserve the product's prior `unit` with `value = null` unless the update request explicitly specifies a new unit-only default measurement (in which case the request's explicitly chosen unit SHALL be preserved with `value = null`). Creating a new product or renaming an existing product to a name that matches another existing product case-insensitively (after trimming whitespace) SHALL be rejected with HTTP 409 Conflict including the conflicting product's `id` and `name`. Editing non-name fields of an existing product without changing its normalized name SHALL be permitted even if a pre-existing legacy duplicate exists in the database. Each `Product` MAY have multiple `Variant` records (with optional measurement overrides, including `count_value` and `count_unit`), and each `Variant` MAY have multiple globally unique `Barcode` records with a `default_quantity`. Purchase workflow (`POST /api/workflows/purchase`) and shopping cart (`POST /api/shopping/cart`, `PATCH /api/shopping/cart/{cartItemId}`) endpoints SHALL also accept optional `variant_count_value` and `variant_count_unit` alongside existing variant measurement fields. Creating a variant via `POST /api/products/:id/variants` SHALL accept an optional `barcodes` array (`[{ barcode, default_quantity }]`) persisted atomically in the same transaction, rejecting blank barcodes with HTTP 422 Unprocessable Entity and duplicate barcodes with HTTP 409 Conflict while rolling back the variant creation. API responses that serialize `Variant` records (including `GET /api/products/:id` and variant creation/update responses) SHALL always include the `barcodes` field as a JSON array (`[]` when the variant has no barcodes) rather than omitting it.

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

#### Scenario: Enabling use_item_measurements while changing to a new unit-only default preserves the new unit
- **WHEN** an existing product has `use_item_measurements: false`, `weight_value: 500`, `weight_unit: "g"`, and one unmeasured item, and a client sends `PATCH /api/products/{id}` with `use_item_measurements: true`, `weight_value: null`, and `weight_unit: "kg"`
- **THEN** in one transaction the system persists `use_item_measurements = true`, `weight_value = null`, and `weight_unit = "kg"` on the product (preserving the explicitly chosen `"kg"` unit rather than overwriting it with `"g"`) while still backfilling the prior `500 g` measurement onto the unmeasured item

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

### Requirement: Item consumption disposition and product consumed history
The system SHALL track an optional `consumed_reason` (`"used"`, `"spoiled"`, or `"missing"`, `null` while in stock) on `Item` records, defaulting standard consume actions to `"used"`, clearing `consumed_reason` when `consumed_on_date` is cleared, and mapping legacy `NULL` consumed rows to `"used"`. `GET /api/products/:id` SHALL include up to 20 `recent_consumed` items ordered by `consumed_on_date DESC, id DESC`.

#### Scenario: Default consumption records used reason
- **WHEN** an authenticated client sends `POST /api/items/:id/consume`, `POST /api/products/:id/consume-next`, or `POST /api/products/:id/consume-all` with no body or `{ "reason": "used" }`
- **THEN** the system sets `consumed_on_date` and `consumed_reason = "used"` and returns HTTP 200 with `"consumed_reason": "used"` on each consumed item

#### Scenario: Marking an item spoiled via consume endpoints
- **WHEN** an authenticated client sends `POST /api/items/:id/consume`, `POST /api/products/:id/consume-next`, `POST /api/products/:id/consume-all`, or `POST /api/items/bulk` (`action: "consume"`) with `{ "reason": "spoiled" }`
- **THEN** the system sets `consumed_on_date` and `consumed_reason = "spoiled"` on each consumed item and returns HTTP 200

#### Scenario: Invalid consume reason is rejected
- **WHEN** an authenticated client submits `reason: "donated"` (or another unsupported value) to `POST /api/items/:id/consume`, `POST /api/products/:id/consume-next`, `POST /api/products/:id/consume-all`, or `POST /api/items/bulk` (`action: "consume"`)
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity and leaves item state unchanged

#### Scenario: Un-consuming an item clears consumed_reason
- **WHEN** an item has `consumed_on_date = "2026-12-10"` and `consumed_reason = "spoiled"` and a client sends `PATCH /api/items/:id` with `{"consumed_on_date": null}`
- **THEN** the system clears both `consumed_on_date` and `consumed_reason` to `null` and returns the item to active stock

#### Scenario: Product detail includes bounded recent consumed history
- **WHEN** a product has 25 consumed items (including items marked `"used"`, `"spoiled"`, and `"missing"`) and a client requests `GET /api/products/:id`
- **THEN** the response includes `recent_consumed` containing the 20 most recently consumed items ordered by `consumed_on_date DESC, id DESC` with their `consumed_reason` and metadata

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

### Requirement: Product list sorting
`GET /api/products` SHALL support sorting results via the `sort` query parameter across all six inventory table columns: `name` (default), `category`, `location`, `stock`, `due_date`, and `shopping_list`. Unknown or omitted `sort` values SHALL preserve the default order (case-insensitive `name` ascending, or fuzzy search relevance when `q` is non-empty).

#### Scenario: Sorting products by category
- **WHEN** a client requests `GET /api/products?sort=category`
- **THEN** products are ordered by `category_name` ascending (case-insensitive), with empty category names placed last and ties broken by `name` ascending (case-insensitive)

#### Scenario: Sorting products by location
- **WHEN** a client requests `GET /api/products?sort=location`
- **THEN** products are ordered by `next_location_name` ascending (case-insensitive), with products lacking a `next_location_name` placed last and ties broken by `name` ascending (case-insensitive)

#### Scenario: Sorting products by stock count
- **WHEN** a client requests `GET /api/products?sort=stock`
- **THEN** products are ordered by `in_stock_count` descending with ties broken by `name` ascending (case-insensitive)

#### Scenario: Sorting products by next due date
- **WHEN** a client requests `GET /api/products?sort=due_date`
- **THEN** products are ordered by `next_due_on_date` ascending (soonest due first), with products lacking a due date placed last and ties broken by `name` ascending (case-insensitive)

#### Scenario: Sorting products by shopping list status
- **WHEN** a client requests `GET /api/products?sort=shopping_list`
- **THEN** products with `on_shopping_list = true` appear before products with `on_shopping_list = false`, with shopping-list products ordered by `low_stock_amount` descending (higher shortage first, manually added with no shortage after) and remaining ties broken by `name` ascending (case-insensitive)

### Requirement: Fuzzy product search
The system SHALL support case-insensitive fuzzy and multi-word search on `GET /api/products?q=...`. Text queries SHALL strip punctuation, match via trigram similarity (`>= 0.3`), per-word typo similarity (`>= 0.4` for 3+ char tokens), or all-keyword substrings in any order, return empty if punctuation-only, and sort by tier (exact → prefix → whole-word → substring → fuzzy), similarity desc, then name asc (unless an explicit non-name `sort` of `category`, `location`, `stock`, `due_date`, or `shopping_list` is requested). Numeric 8–14 digit queries SHALL check barcodes first (including leading-zero-normalized UPC/EAN equivalents). For any non-empty query outside the 8–14 digit numeric path, the system SHALL also check for an exact trimmed match in `barcodes.barcode` before fuzzy text matching so non-8–14-digit or alphanumeric custom barcodes (such as Code128, Code39, or 6–7 digit codes) return their associated product(s) consistently with `POST /api/scan/resolve`, omitting `matched_variant_names` and `matched_item_names` when matched by barcode.

#### Scenario: Partial substring product search
- **WHEN** a user searches for a partial product name (e.g., `"cash"` for `"Nuts, Cashews, Whole"`)
- **THEN** the system returns matching products including `"Nuts, Cashews, Whole"`

#### Scenario: Reordered words and omitted punctuation
- **WHEN** a product named `"Chicken, Popcorn, Fried"` exists and a user searches for `"Fried Chicken Popcorn"`
- **THEN** the system returns `"Chicken, Popcorn, Fried"`

#### Scenario: Query with extra descriptive words
- **WHEN** a product named `"Chicken, Popcorn, Fried"` exists and a user searches for `"Chicken, Popcorn, Fried, Original"`
- **THEN** the system returns `"Chicken, Popcorn, Fried"` via trigram similarity

#### Scenario: Multi-word order-independent keyword match
- **WHEN** a product named `"Nuts, Cashews, Whole"` exists and a user searches for `"whole nuts"`
- **THEN** the system returns `"Nuts, Cashews, Whole"`

#### Scenario: Typo tolerance via trigram similarity
- **WHEN** products `"Cashews"` and `"Chicken, Popcorn, Fried"` exist and a user searches for `"Cashewz"` or `"chiken"`
- **THEN** `"Cashewz"` returns `"Cashews"` and `"chiken"` returns `"Chicken, Popcorn, Fried"`

#### Scenario: Tiered relevance ordering
- **WHEN** products `"Milk"`, `"Milk, Whole"`, `"Almond Milk, Unsweetened"`, and `"Buttermilk"` exist and a user searches for `"Milk"`
- **THEN** results are ordered `"Milk"` (exact), `"Milk, Whole"` (prefix), `"Almond Milk, Unsweetened"` (whole word), `"Buttermilk"` (substring)

#### Scenario: Punctuation-only query returns no results
- **WHEN** a user searches for `",,,---"`
- **THEN** the system returns an empty product list

#### Scenario: Barcode query matches associated product
- **WHEN** a product has a variant with barcode `"012345678905"` and a user searches `GET /api/products?q=0012345678905` (13-digit EAN-13 with leading zero) or `q=012345678905`
- **THEN** the system returns that product

#### Scenario: Exact custom non-8-to-14-digit barcode matches associated product
- **WHEN** a product has a variant with a custom barcode such as `"SKU-ABC-123"` or `"123456"` and a user requests `GET /api/products?status=all&q=SKU-ABC-123` or `GET /api/products?status=all&q=123456`
- **THEN** the system returns that product with `matched_variant_names` and `matched_item_names` omitted
- **AND** when no `barcodes.barcode` matches the trimmed query exactly, the system proceeds with normal fuzzy product, variant, and active item name search

### Requirement: Instance settings
The system SHALL persist instance-wide configuration in `Setting` records, including `base_url`, `due_date_average_count`, `currency_code` (default `"USD"`), `audit_interval_days` (default `90`, `0..3650`), optional LLM settings, and optional OIDC settings. Updating settings (`PATCH /api/settings`) SHALL be restricted to administrators, and `audit_interval_days` SHALL be exposed in `GET /api/settings` and `GET /api/auth/status`.

#### Scenario: Updating due-date average count
- **WHEN** an administrator updates `due_date_average_count` in settings
- **THEN** subsequent average due-date calculations use the updated value

#### Scenario: Updating currency code in instance settings
- **WHEN** an administrator updates `currency_code` in `PATCH /api/settings` to `"CAD"`
- **THEN** `GET /api/settings` and `GET /api/auth/status` return `"currency_code": "CAD"`

#### Scenario: Non-admin attempts to update instance settings
- **WHEN** an authenticated `member` sends `PATCH /api/settings`
- **THEN** the system rejects the request with HTTP 403 Forbidden and leaves stored settings unchanged

#### Scenario: Default and configurable audit_interval_days setting
- **WHEN** `audit_interval_days` has not been configured
- **THEN** `GET /api/settings` and `GET /api/auth/status` return `"audit_interval_days": 90`
- **AND** when an administrator sends `PATCH /api/settings` with `{"audit_interval_days": 30}` (or `0` to disable), the system persists and returns the updated value, while rejecting negative or out-of-range values with HTTP 422

### Requirement: Bounded batch item creation
Item creation, purchase workflow, and inventory-apply endpoints SHALL enforce a maximum `quantity` of 500 items per request to prevent accidental or abusive database and print-job exhaustion.

#### Scenario: Excessive item quantity rejected
- **WHEN** a client submits `quantity > 500` to `POST /api/items`, `POST /api/workflows/purchase`, or `POST /api/workflows/inventory/apply`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity without creating items or triggering print jobs

### Requirement: Product merging and merge aliases
The system SHALL provide `POST /api/products/merge` accepting a `target_product_id` and a non-empty list of distinct `source_product_ids` (all referring to existing products, none equal to `target_product_id`). In a single atomic transaction, the system SHALL move all `Variant` records (along with their associated `Barcode` records) and all `Item` records (both unconsumed and consumed) from the source products to the target product, preserve the target product's own metadata, repoint any existing merge aliases whose target is one of the source products to the new `target_product_id`, record a merge alias for each source product's integer ID and optional `legacy_uuid` pointing to `target_product_id`, and delete the source products. Newly created products SHALL NOT reuse an integer ID that is recorded as a merged source product ID.

#### Scenario: Merging two or more products into a destination product
- **WHEN** a client sends `POST /api/products/merge` with `target_product_id` set to Product A and `source_product_ids` containing Product B and Product C
- **THEN** all variants (and their retail barcodes) and all items (unconsumed and consumed) from Product B and Product C are reassigned to Product A, Product B and Product C are deleted, merge aliases are stored mapping Product B's and Product C's integer IDs and optional `legacy_uuid` values to Product A, and the endpoint returns HTTP 200 with the updated destination product

#### Scenario: Chained merge repoints prior merge aliases
- **WHEN** Product A is merged into Product B, and later Product B is merged into Product C
- **THEN** Product A's existing merge alias is repointed directly to Product C alongside Product B's new merge alias, so both Product A's and Product B's IDs and legacy UUIDs resolve to Product C

#### Scenario: Newly created product does not reuse a merged product ID
- **WHEN** the highest-ID product in the catalog (e.g., ID `50`) is merged into another product and deleted, and a user subsequently creates a new product
- **THEN** the newly created product receives an integer ID greater than `50` so that the merged alias for ID `50` remains unambiguous

#### Scenario: Rejecting invalid merge requests atomically
- **WHEN** a client sends `POST /api/products/merge` with empty `source_product_ids`, with `target_product_id` included in `source_product_ids`, or with a non-existent target or source product ID
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity (for invalid input) or HTTP 404 Not Found (for missing products) and leaves all products, variants, items, and merge aliases unchanged

### Requirement: Atomic bulk product rename and merge reclassification
`POST /api/products/reclassify/apply` SHALL accept a non-empty list of `{ "product_id", "new_name" }` entries and apply them in one atomic transaction grouped by case-insensitive trimmed `new_name`. Each group SHALL merge into an unselected existing product with that name if one exists; otherwise it SHALL pick a deterministic survivor (most in-stock items, then most variants, then lowest ID), rename it, and merge the rest using `POST /api/products/merge` semantics.

#### Scenario: Bulk renaming non-colliding products atomically
- **WHEN** a client sends `POST /api/products/reclassify/apply` with two products whose trimmed target names are distinct and do not match any other existing product
- **THEN** both products are renamed to their target names in a single transaction and the endpoint returns HTTP 200 with rename/merge counts

#### Scenario: Colliding target names within the batch merge into deterministic survivor
- **WHEN** Product A (ID 10, 3 in-stock items) and Product B (ID 5, 1 in-stock item) are both submitted to `POST /api/products/reclassify/apply` with `new_name: "Apples, Gala"` and no other product has that name
- **THEN** Product A is chosen as the survivor (higher in-stock item count), renamed to `"Apples, Gala"`, Product B's variants, barcodes, and items are reassigned to Product A, a merge alias is recorded from Product B to Product A, and Product B is deleted

#### Scenario: Target name matching an unselected existing product merges into that existing product
- **WHEN** unselected Product X (`"Chicken, Breast"`) already exists and a client submits Product Y (`"Meat, Chicken, Breast"`) to `POST /api/products/reclassify/apply` with `new_name: "Chicken, Breast"`
- **THEN** Product Y is merged into Product X (repointing variants, barcodes, items, and merge aliases) and Product Y is deleted while Product X's metadata is preserved

#### Scenario: Invalid bulk reclassify apply request rolls back atomically
- **WHEN** a client sends `POST /api/products/reclassify/apply` containing a blank `new_name` or a non-existent `product_id`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity or HTTP 404 Not Found and leaves all products, variants, items, and merge aliases unchanged

### Requirement: Idempotent starter taxonomy seeding
The system SHALL provide `POST /api/onboarding/starter-taxonomy` for authenticated users to atomically seed curated grocery-store categories (`Groceries`, `Household`) and universal household locations (`Kitchen`, `Garage`, `Bathroom`, `Laundry` with freezer flags). It SHALL accept optional `categories` and `locations` booleans (defaulting to `true`), skip existing case-insensitive trimmed names under the same parent, seed locations before categories when both are requested, attach curated default locations only to newly created starter categories whose target starter location exists (never overwriting `default_location_id` on existing categories), and return HTTP 200 with created counts.

#### Scenario: Loading full starter taxonomy on a fresh instance
- **WHEN** an authenticated user sends `POST /api/onboarding/starter-taxonomy` with an empty body `{}` on an instance with zero categories and zero locations
- **THEN** the system inserts the curated `Kitchen`, `Garage`, `Bathroom`, and `Laundry` location trees (with `Kitchen > Freezer` and `Garage > Chest Freezer` marked `is_freezer = true`) and the `Groceries` and `Household` category trees in a single transaction, setting curated `default_location_id` values on newly created starter categories whose target locations exist (e.g., `Groceries` to `Kitchen > Pantry`, `Dairy & Eggs` and `Produce` to `Kitchen > Refrigerator`, `Frozen Foods` to `Kitchen > Freezer`, `Beauty & Personal Care` and `Medical Supplies` to `Bathroom > Cabinet`, `Cleaning Supplies` to `Laundry`)
- **AND** returns HTTP 200 with `categories_created > 0` and `locations_created > 0`

#### Scenario: Re-running starter taxonomy is idempotent
- **WHEN** an authenticated user sends `POST /api/onboarding/starter-taxonomy` after starter taxonomy (or a subset of matching category/location names) already exists
- **THEN** existing categories and locations matching by case-insensitive trimmed name under the same parent are preserved without creating duplicates
- **AND** only missing starter nodes are inserted, returning HTTP 200 with accurate created counts (including `0` when all starter nodes already exist)

#### Scenario: Re-running starter taxonomy preserves customized category defaults
- **WHEN** an existing starter category has a customized or cleared `default_location_id` and a user re-runs `POST /api/onboarding/starter-taxonomy`
- **THEN** the existing category's `default_location_id` is left unchanged

#### Scenario: Loading only categories or only locations
- **WHEN** an authenticated user sends `POST /api/onboarding/starter-taxonomy` with `{ "categories": true, "locations": false }` (or vice versa)
- **THEN** the system seeds only the requested taxonomy type and leaves the other table untouched
- **AND** when seeding only categories while matching starter locations already exist, newly created starter categories still receive their curated `default_location_id`

#### Scenario: Unauthenticated request is rejected
- **WHEN** an unauthenticated client sends `POST /api/onboarding/starter-taxonomy`
- **THEN** the system rejects the request with HTTP 401 Unauthorized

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

### Requirement: Household-shared pending shopping-list purchases
The system SHALL store household-shared cart/pending purchases in the unified `shopping_cart_items` table (`product_id`, optional `variant_id`, positive `quantity`, optional `purchased_on_date`, optional `due_on_date`, `going_to_freezer`, `notes`, `label_print_mode`, `details_confirmed`, nullable `added_by_user_id`, timestamps). Multiple rows MAY exist per product; `/api/shopping-list` SHALL sum `pending_quantity` across a product's rows. Check-off via `/api/shopping-list` sets `details_confirmed = 0` without creating inventory items.

#### Scenario: Checked-off purchase is shared pending state only
- **WHEN** one household user or integration checks off a product via `PUT /api/shopping-list/{id}` and another household user reads `/api/shopping-list` or `/shopping`
- **THEN** both users see the same pending/in-cart quantity (`details_confirmed = false`) and checked state, while no inventory items or guessed due dates have been created

#### Scenario: Multiple cart rows for a product aggregate into pending_quantity
- **WHEN** a product has two `shopping_cart_items` rows with quantities `1` and `2`
- **THEN** `GET /api/shopping-list` reports `pending_quantity: 3` and `checked: true` for that product

#### Scenario: Pending state follows product and user lifecycles
- **WHEN** a product with `shopping_cart_items` rows is deleted, or its adding user is deleted
- **THEN** the cart rows are deleted with the product, or retained with a null `added_by_user_id` when only the user is deleted

### Requirement: Derived shopping-list item state
Every `ShoppingListItem` SHALL embed its product and expose reason, needed and pending quantities, pending purchase date, checked state, and optional `depletion_forecast`. For effective shortage `s` (equal to `projected_shortage` when partial-stock auto-replenish applies, otherwise physical low-stock shortage) and base need `b=max(s,shopping_list_quantity ?? (manual?1:0))`, it SHALL derive `needed=max(0,b-pending)`, `checked=pending>0`, and `on_shopping_list=manual||shopping_list_quantity!=null||s>0||pending>0`, including on the embedded product. Reason priority SHALL be `manual`, `low_stock` (when physical shortage > 0), `depleting` (when `projected_shortage` > physical shortage), `pending`, then `null`.

#### Scenario: Manual, low-stock, and combined reasons
- **WHEN** items are built for a manual-only product, a low-stock-only product, and a product that is both manual and low stock
- **THEN** their reasons are respectively `manual`, `low_stock`, and `manual`, and needed quantity subtracts pending quantity from `max(low_stock_shortage, 1 when manual otherwise 0)` without becoming negative

#### Scenario: Depleting-only product carries reason depleting and forecast metadata
- **WHEN** a tracked product is neither manual nor physically low stock nor pending, but has `projected_shortage = 1` from an item forecasted to deplete in 5 days
- **THEN** its `ShoppingListItem` has `reason: "depleting"`, `needed_quantity: 1`, `on_shopping_list: true`, and populated `depletion_forecast`

#### Scenario: Pending-only product is checked and on the list
- **WHEN** a product is neither manual nor low stock nor depleting but has pending quantity 2
- **THEN** its item has `pending_quantity: 2`, `needed_quantity: 0`, `checked: true`, `reason: "pending"`, and `on_shopping_list: true`

#### Scenario: Single-item response can be off the list
- **WHEN** a mutation returns a product with no manual flag, low-stock shortage, depleting shortage, or pending quantity
- **THEN** both the item and embedded product have `on_shopping_list: false`, `checked: false`, and `reason: null` rather than inheriting a pre-mutation value

### Requirement: Pending-aware shopping-list listing
`GET /api/shopping-list` SHALL return an `items` array containing products that are manual, low stock, depleting (`projected_shortage > 0`), or pending. It SHALL sort unchecked items before checked items, then by case-insensitive name and product ID, and SHALL return `[]` rather than null. Every listed item SHALL have `on_shopping_list: true`.

#### Scenario: List includes every membership source and excludes unrelated products
- **WHEN** the catalog contains manual, low-stock, depleting, pending-only, and unrelated products
- **THEN** the response includes the first four with complete derived fields and current product stock/category/location data, excludes the unrelated product, and uses deterministic unchecked/name/ID ordering

#### Scenario: Empty shopping list has a stable shape
- **WHEN** no product is manual, low stock, depleting, or pending
- **THEN** the endpoint returns HTTP 200 with `{"items":[]}`

### Requirement: Idempotent shopping-list check-off
`PUT /api/shopping-list/{id}` SHALL require boolean `checked`. For `true` without existing cart rows, it SHALL insert a `details_confirmed = 0` row using supplied quantity (or `max(base_need, 1)`), supplied purchase date (or today UTC), and product defaults. With existing row(s), it SHALL update only supplied fields without incrementing on retries and no-op when neither is supplied. Quantity SHALL be 1–500 and dates `YYYY-MM-DD`. Successful mutations SHALL broadcast on `/api/shopping/events`.

#### Scenario: Low-stock check-off defaults to full needed quantity
- **WHEN** a non-manual product has minimum 5, stock 2, no cart rows, and receives `{"checked":true}`
- **THEN** the server records a `details_confirmed = 0` cart row with quantity 3 and today's UTC purchase date without creating inventory

#### Scenario: Repeated Home Assistant retries do not inflate pending quantity
- **WHEN** the same check-off request is retried after cart state exists, with or without an explicit quantity or purchase date
- **THEN** only supplied fields are updated to the requested values, quantity is never incremented by the retry, and an empty update leaves existing row(s) unchanged

#### Scenario: Explicit partial purchase quantity and date
- **WHEN** a client checks off with `{"checked":true,"quantity":2,"purchased_on_date":"2026-11-30"}`
- **THEN** the response reports pending quantity 2 and that purchase date, regardless of a larger full needed quantity

#### Scenario: Invalid check-off input is rejected
- **WHEN** the product does not exist, `checked` is absent or non-boolean, quantity is outside 1–500 or non-integral, or the purchase date is malformed
- **THEN** the server returns respectively HTTP 404 or 422 and does not create or modify cart state

### Requirement: Shopping-list uncheck preserves derived membership
A `PUT /api/shopping-list/{id}` request with `checked:false` SHALL delete all `shopping_cart_items` rows for that product without clearing the manual flag, broadcast on `/api/shopping/events`, and return the refreshed item. Unchecking SHALL be idempotent and recompute on-list state from the remaining manual and low-stock conditions.

#### Scenario: Pending-only item leaves the list on uncheck
- **WHEN** a cart-only product is unchecked
- **THEN** its cart rows are removed and the returned item has `on_shopping_list:false`, `checked:false`, zero pending quantity, and null reason

#### Scenario: Manual or low-stock item remains listed on uncheck
- **WHEN** a manual or low-stock product with cart rows is unchecked
- **THEN** only cart state is removed, and the response remains on the list with the applicable manual or low-stock reason

### Requirement: Idempotent shopping-list add and find-or-create
`POST /api/shopping-list` SHALL accept exactly one of `product_id` or trimmed `name`. Existing IDs and case-insensitive exact name matches SHALL be pinned manually and return HTTP 200 with `created:false`. A new name SHALL require valid category and default location IDs, create a per-item-label manual product with optional minimum, and return HTTP 201 with `created:true`.

#### Scenario: Adding by product ID is idempotent
- **WHEN** a client adds an existing product by ID more than once
- **THEN** every call returns HTTP 200 with the same refreshed item and `created:false`, the manual flag remains true, and no duplicate product or pending row is created

#### Scenario: Add-by-name pins an existing product case-insensitively
- **WHEN** `Oat Milk` exists and a client posts the trimmed name `oat milk`
- **THEN** the existing product is pinned and returned with HTTP 200 and `created:false`, without requiring category or location fields or creating a duplicate

#### Scenario: Add-by-name creates with caller-supplied taxonomy
- **WHEN** no exact name match exists and the client supplies a new name, valid category and default location IDs, and optional minimum value
- **THEN** one manually pinned product is created atomically with `label_print_mode:"per_item"`, and the endpoint returns HTTP 201 with `created:true` and an on-list item

#### Scenario: Creation requirements and request mode are validated
- **WHEN** a new name lacks a positive/existing category or default location, the name is blank, both request modes are supplied, neither is supplied, or a product ID does not exist
- **THEN** the server returns HTTP 422 for invalid input or 404 for the missing product and creates nothing

### Requirement: Idempotent shopping-list removal
`DELETE /api/shopping-list/{id}` SHALL atomically delete all `shopping_cart_items` rows for that product and clear the manual flag, broadcast on `/api/shopping/events`, and return HTTP 200 with `ok:true` even when neither existed. It SHALL return `still_on_list` recomputed afterward and `reason:"low_stock"`, `"depleting"`, or `null`; an unknown product SHALL return 404.

#### Scenario: Removing manual-only or pending-only membership
- **WHEN** a product with no low-stock or depleting shortage is removed, whether its membership was manual, in cart, or both
- **THEN** manual and cart state are cleared and the response has `still_on_list:false` and `reason:null`

#### Scenario: Low stock survives removal
- **WHEN** a manually pinned low-stock product is removed
- **THEN** its manual flag and cart rows are cleared but the response has `still_on_list:true` and `reason:"low_stock"`

#### Scenario: Depleting trigger survives removal
- **WHEN** a manually pinned product with `projected_shortage > 0` and physical shortage `0` is removed
- **THEN** its manual flag and cart rows are cleared but the response has `still_on_list:true` and `reason:"depleting"`

#### Scenario: Removal retries and unknown products
- **WHEN** removal is repeated for an existing product, or requested for an unknown product ID
- **THEN** the retry returns the same successful derived result without error, while the unknown ID returns HTTP 404

### Requirement: Non-idempotent pending purchase put-away
`POST /api/shopping-list/{id}/put-away` SHALL require positive total `shopping_cart_items` quantity for that product or return HTTP 409 with `{"error":"no pending quantity to put away"}`. Quantity SHALL default to total cart units and be within 1–total. One transaction SHALL create those real items, decrement/delete the product's cart rows (`details_confirmed ASC, id ASC`), clear the manual flag, and broadcast on `/api/shopping/events`.

#### Scenario: Full put-away creates inventory once
- **WHEN** a product has cart quantity 2 and a client puts away the default quantity
- **THEN** exactly 2 real items are created, its cart rows are deleted, the manual flag is cleared, and the response reports zero remaining pending quantity

#### Scenario: Repeated put-away cannot duplicate inventory
- **WHEN** a client retries put-away after cart rows were fully consumed, or calls it for a product with no cart rows
- **THEN** the server returns HTTP 409 with the specified error and creates no additional items

#### Scenario: Partial put-away leaves a precise remainder
- **WHEN** total cart quantity is 2 and the client puts away quantity 1
- **THEN** one item is created, remaining cart quantity is 1, the manual flag is cleared, and `remaining_pending_quantity` is 1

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

### Requirement: Shopping-list API uses existing household authentication
All five `/api/shopping-list` endpoints SHALL use the existing session-cookie and Personal API Token authentication path and SHALL NOT require an administrator role or a separate credential. Requests without valid authentication SHALL return HTTP 401.

#### Scenario: Unauthenticated shopping-list operations are rejected
- **WHEN** an unauthenticated client calls list, check, add, remove, or put-away
- **THEN** every endpoint returns HTTP 401 without changing products, pending state, items, or labels

#### Scenario: Household members can use shopping-list operations
- **WHEN** an authenticated non-admin household member uses a valid shopping-list operation
- **THEN** the request is authorized under the same household-shared inventory semantics as other product and item operations

### Requirement: Summary remains independent of todo check-off state
`GET /api/summary` SHALL retain its existing product-level response, counts, array membership, and ordering without exposing pending or checked fields. Integrations needing todo completion state SHALL use `/api/shopping-list`; adding pending state SHALL NOT redefine the existing summary contract.

#### Scenario: Existing blueprint summary remains stable
- **WHEN** a product acquires, changes, or loses pending state without a manual-flag or stock change
- **THEN** existing summary fields and behavior remain unchanged, while the shopping-list resource reflects the new checked and pending values

### Requirement: Product name resolution for integrations
The system SHALL provide authenticated, read-only `GET /api/resolve?q=...` to resolve a spoken or typed product name into ranked current-product candidates without mutating inventory. Matching SHALL reuse the existing normalized search tiers: exact, prefix, whole word, substring, and fuzzy. The response SHALL include `query`, `exact_match`, `ambiguous`, and a `candidates` array that is always `[]` when empty.

#### Scenario: Exact product name ranks above weaker matches
- **WHEN** products named `Milk`, `Milk Chocolate`, `Almond Milk`, and `Buttermilk` exist and a client requests `GET /api/resolve?q=milk`
- **THEN** the candidates are ranked `Milk` (exact), `Milk Chocolate` (prefix), `Almond Milk` (whole word), and `Buttermilk` (substring), in that order

#### Scenario: Fuzzy matches are returned with a fuzzy match type
- **WHEN** a product named `Cashews` exists and a client requests `GET /api/resolve?q=cashewz`
- **THEN** the product is returned with `match_type` equal to `"fuzzy"`

#### Scenario: A no-match query returns an empty candidate array
- **WHEN** a client requests `GET /api/resolve?q=zzzzzzzz`
- **THEN** the system returns HTTP 200 with `candidates` equal to `[]`, `exact_match` equal to `false`, and `ambiguous` equal to `false`

### Requirement: Product name resolution candidate fields
Each candidate SHALL include `product_id`, `name`, `match_type`, `in_stock_count`, `next_item_id`, `next_due_on_date`, `on_shopping_list`, `manually_added_to_shopping_list`, `low_stock`, `low_stock_amount`, `minimum_value`, `category_id`, `category_name`, `default_location_id`, and `default_location_name`. `category_id` and `default_location_id` SHALL be non-null integers; `category_name` and `default_location_name` SHALL be non-null strings and SHALL always be present, including when empty.

#### Scenario: An out-of-stock product is still returned
- **WHEN** a matching product has no unconsumed items
- **THEN** the candidate is returned with `in_stock_count` equal to `0` and `next_item_id` equal to `null`

#### Scenario: A resolve request does not mutate inventory
- **WHEN** a client requests `GET /api/resolve` for a product on the shopping list with in-stock items
- **THEN** item consumption, stock counts, shopping-list flags, and label printing remain unchanged

### Requirement: Product name resolution ranking and ambiguity
Candidates SHALL be ordered by tier descending, then trigram similarity descending, then case-insensitive name ascending, then product ID ascending. `exact_match` SHALL be true when the top candidate is an exact match. `ambiguous` SHALL be true when the top two candidates share the top match tier, computed before applying `limit`.

#### Scenario: Two products with the same exact name are both returned and ambiguous
- **WHEN** two products share the same exact name and a client requests `GET /api/resolve` for that name
- **THEN** both candidates are returned, `exact_match` is `true`, and `ambiguous` is `true`

#### Scenario: Ambiguity is computed before the limit
- **WHEN** two equally ranked prefix candidates exist and a client requests `GET /api/resolve?q=...&limit=1`
- **THEN** one candidate is returned and `ambiguous` is `true`

### Requirement: Product name resolution next item and limit
`next_item_id` SHALL use the same soonest-due unconsumed item rule as `GET /api/summary`: due date ascending, undated last, lowest item ID on ties. `limit` SHALL default to 10 and accept values from 1 through 50.

#### Scenario: Next item matches summary and consume-next
- **WHEN** a product has multiple unconsumed items, including undated items and due-date ties
- **THEN** the candidate's `next_item_id` and `next_due_on_date` match the values returned by `GET /api/summary` and the item selected by consume-next

#### Scenario: Numeric barcode input is not resolved
- **WHEN** a client requests `GET /api/resolve?q=012345678905`
- **THEN** the input is treated as a product name, no barcode lookup is performed, and `candidates` is `[]` when no product name matches

#### Scenario: Limit defaults and bounds are applied
- **WHEN** a client omits `limit` or supplies a value from 1 through 50
- **THEN** the system returns at most 10 candidates by default or at most the requested number, up to 50

### Requirement: Product name resolution query validation
Missing, blank, whitespace-only, or normalized-empty `q` SHALL return HTTP 400. Invalid `limit` SHALL return HTTP 400. These query-parameter errors SHALL follow the same 400 convention as `GET /api/items`. No matches SHALL return HTTP 200 with `candidates: []`. Unauthenticated requests SHALL return HTTP 401.

#### Scenario: Missing or blank query is rejected
- **WHEN** a client requests `GET /api/resolve`, `GET /api/resolve?q=%20%20`, or `GET /api/resolve?q=,,,`
- **THEN** the system returns HTTP 400 with an `error` field

#### Scenario: Invalid limit is rejected
- **WHEN** a client requests `GET /api/resolve?q=milk` with `limit` equal to `0`, a negative number, a non-integer, or `51`
- **THEN** the system returns HTTP 400 with an `error` field

#### Scenario: Unauthenticated resolution is rejected
- **WHEN** a client requests `GET /api/resolve` without valid authentication outside demo mode
- **THEN** the system returns HTTP 401 Unauthorized

### Requirement: Optional store and price on direct purchase and item creation
`POST /api/items` and `POST /api/workflows/purchase` SHALL accept optional `store_id` and `price_cents` fields, validate that any provided `store_id` exists and any `price_cents` is non-negative (returning HTTP 422 otherwise), and store them on every item created by the request.

#### Scenario: Direct purchase records store and unit price
- **WHEN** a user submits `POST /api/workflows/purchase` with `quantity: 2`, `store_id: 1`, and `price_cents: 350`
- **THEN** both created `Item` records persist `store_id = 1` and `price_cents = 350` and include `store_name` in API responses

#### Scenario: Unknown store_id rejected on item creation
- **WHEN** a client sends `POST /api/items` with a non-existent `store_id`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity and creates no items

### Requirement: Product detail includes cross-lifecycle price history
`GET /api/products/{id}` SHALL include a `price_history` payload summarizing recent purchases for that product across both unconsumed and consumed items whenever `price_cents` or `store_id` is present, including `last_purchase`, `lowest_price`, and grouped `entries` with normalized unit-price fields when a measurement is present.

#### Scenario: Product detail returns price history summary and entries
- **WHEN** a client requests `GET /api/products/{id}` for a product with priced purchases
- **THEN** the response includes `price_history` containing `last_purchase`, `lowest_price`, and `entries`, even if previously purchased items have been consumed

### Requirement: Opt-in item naming on products and items
Each `Product` SHALL store `use_item_names` (default `false`), and each `Item` SHALL store an optional nullable `name` (trimmed on write, empty stored as `null`). `POST /api/items`, `PATCH /api/items/:id`, `POST /api/items/bulk` (`action: "update"`), and `POST /api/workflows/purchase` SHALL accept an optional `name` without ever requiring it, and SHALL keep `product_name` strictly equal to the product's name.

#### Scenario: Enabling use_item_names on a product and creating named items
- **WHEN** an authenticated client creates or updates a product with `use_item_names: true` and creates items via `POST /api/items` or `POST /api/workflows/purchase` with `name: "  Chicken Tortilla Soup  "`
- **THEN** the items persist `"Chicken Tortilla Soup"` as `name`, return `"name": "Chicken Tortilla Soup"` alongside unchanged `product_name`, and leave normal catalog products unaffected

#### Scenario: Omitting item name on a use_item_names product is allowed
- **WHEN** a product has `use_item_names: true` and a client creates or updates an item with `name` omitted, `null`, or whitespace-only
- **THEN** the system persists `name: null` and succeeds with HTTP 200/201 without validation errors

#### Scenario: Clearing an existing item name via update
- **WHEN** an item has `name = "Beef Chili"` and a client sends `PATCH /api/items/:id` (or `POST /api/items/bulk` `action: "update"`) with `{"name": ""}` or `{"name": null}`
- **THEN** the system clears `name` to `null` and returns the updated item

### Requirement: Product search matches active named items
`GET /api/products?q=...` SHALL match non-barcode text queries against unconsumed in-stock items' `name` values in addition to product names (both standalone and cross-field with the product name for multi-word queries when at least one keyword matches the product name and at least one matches the active item name), returning the parent product without mutating its `name` while ignoring consumed items' `name` values. For non-barcode text queries with matching active item names on a returned product, that `Product` SHALL include `matched_item_names` with distinct matched trimmed item names deduplicated case-insensitively and ordered by match relevance; otherwise it SHALL be omitted.

#### Scenario: Searching by active item name returns its parent product
- **WHEN** product `"Leftovers"` has an unconsumed item named `"Chicken Tortilla Soup"` and a user requests `GET /api/products?q=tortilla`
- **THEN** the response includes `"Leftovers"` with its `name` unchanged and `matched_item_names` equal to `["Chicken Tortilla Soup"]`

#### Scenario: Multi-word cross-field product and active item search
- **WHEN** product `"Leftovers"` has an unconsumed item named `"Chicken Tortilla Soup"` and a user requests `GET /api/products?q=leftovers+soup`
- **THEN** the response includes `"Leftovers"` with `matched_item_names` equal to `["Chicken Tortilla Soup"]`
- **AND** when a user requests `GET /api/products?q=leftovers`, `matched_item_names` is omitted

#### Scenario: Multiple and duplicate active item name matches are deduplicated and relevance-ordered
- **WHEN** `"Leftovers"` has two unconsumed items named `"Chicken Tortilla Soup"` and one unconsumed item named `"Tortilla Espanola"` and a user requests `GET /api/products?q=tortilla`
- **THEN** `"Leftovers"` includes `matched_item_names` with `"Chicken Tortilla Soup"` listed only once alongside `"Tortilla Espanola"` ordered by match tier descending, trigram similarity descending, and case-insensitive name ascending

#### Scenario: Consumed named items do not match active product search
- **WHEN** `"Leftovers"` has only consumed items named `"Beef Chili"` and no unconsumed items matching `"chili"`
- **THEN** `GET /api/products?q=chili` does not match `"Leftovers"`
- **AND** when `GET /api/products` is called with an empty `q` or a query matching only the product name (or barcode), `matched_item_names` is omitted

### Requirement: Product search matches variant names
`GET /api/products?q=...` SHALL match non-barcode text queries against all defined `variants.name` values (regardless of stock status), both standalone and cross-field with the product name for multi-word queries when at least one keyword matches each. Matching products SHALL keep `name` unchanged and return distinct trimmed matches in `matched_variant_names` (case-insensitively deduplicated, relevance-ordered), omitting it otherwise.

#### Scenario: Searching by standalone variant name returns its parent product
- **WHEN** product `"Pasta"` has a variant `"Spaghetti 16 oz Box"` (even if that variant has zero unconsumed items) and a user requests `GET /api/products?status=all&q=spaghetti`
- **THEN** the response includes `"Pasta"` with its `name` unchanged and `matched_variant_names` equal to `["Spaghetti 16 oz Box"]`

#### Scenario: Product-level status filters continue to apply
- **WHEN** product `"Pasta"` has zero unconsumed items overall and a variant `"Spaghetti 16 oz Box"`
- **THEN** `GET /api/products?status=in_stock&q=spaghetti` omits `"Pasta"` while `GET /api/products?status=all&q=spaghetti` includes it

#### Scenario: Multi-word cross-field product and variant search
- **WHEN** product `"Sparkling Water"` has variants `"Lime 12-Pack"` and `"Grapefruit 16 fl_oz Can"` and a user requests `GET /api/products?status=all&q=lime+water`
- **THEN** the response includes `"Sparkling Water"` with `matched_variant_names` equal to `["Lime 12-Pack"]`
- **AND** when a user requests `GET /api/products?status=all&q=water` (matching only the product name), `matched_variant_names` is omitted

#### Scenario: Multiple and duplicate variant name matches are deduplicated and relevance-ordered
- **WHEN** `"Pasta"` has two variants named `"Spaghetti 16 oz Box"` and `"spaghetti 16 oz box"` plus a variant `"Organic Spaghetti 12 oz"` and a user requests `GET /api/products?status=all&q=spaghetti`
- **THEN** `"Pasta"` includes `matched_variant_names` with the duplicate collapsed case-insensitively and all matches ordered by match tier descending, trigram similarity descending, and case-insensitive name ascending

#### Scenario: Empty, product-only, and barcode queries omit matched_variant_names
- **WHEN** `GET /api/products` is called with an empty `q`, a query matching only the product name, or a numeric barcode query
- **THEN** `matched_variant_names` is omitted from the JSON response

### Requirement: Opt-in default storage location update on direct purchase and item creation
`POST /api/workflows/purchase` (when purchasing an existing product) and `POST /api/items` SHALL accept an optional boolean `set_as_default_location` (default `false`). When `set_as_default_location` is `true` and an explicit valid `location_id` differing from the product's current `default_location_id` is provided, the server SHALL update `products.default_location_id` to that `location_id` in the same database transaction as inserting the created `items` row(s) and clearing shopping-list/cart state, and `POST /api/workflows/purchase` SHALL return the updated `product`. When `set_as_default_location` is `false` or omitted, or when `location_id` is omitted or invalid, `products.default_location_id` SHALL remain unchanged.

#### Scenario: Direct purchase or item creation with set_as_default_location updates product default atomically
- **WHEN** an authenticated client sends `POST /api/workflows/purchase` (with `product_id`) or `POST /api/items` with an explicit valid `location_id` different from the product's `default_location_id` and `set_as_default_location: true`
- **THEN** the created item(s) use `location_id` and `products.default_location_id` is updated to `location_id` in the same transaction, with `POST /api/workflows/purchase` returning `product.default_location_id = location_id`

#### Scenario: Direct purchase or item creation without opt-in or with invalid location leaves default unchanged
- **WHEN** a client omits `set_as_default_location` or sends `set_as_default_location: false` (or sends an invalid `location_id` causing HTTP 422) on `POST /api/workflows/purchase` or `POST /api/items`
- **THEN** `products.default_location_id` remains unchanged

### Requirement: Category default locations and inheritance
Categories SHALL support an optional `default_location_id` referencing `locations(id)` with `ON DELETE SET NULL`. An unset (`null`) `default_location_id` SHALL inherit from the nearest ancestor category with a non-null `default_location_id` (two-state inheritance with no explicit "block inheritance" state). Updating a category's `default_location_id` SHALL affect only future product-creation suggestions and fallbacks and SHALL NOT retroactively modify existing products.

`POST /api/categories` SHALL accept an optional nullable `default_location_id`, rejecting unknown or non-positive location IDs with HTTP 422 Unprocessable Entity. `PATCH /api/categories/{id}` SHALL treat `default_location_id` as presence-aware: omitting the key SHALL preserve the stored value, explicit `null` SHALL clear it, and a non-null ID SHALL be validated against `locations` (returning HTTP 422 on unknown or non-positive IDs). Category responses (`GET /api/categories`, `GET /api/categories/{id}`, `POST /api/categories`, and `PATCH /api/categories/{id}`) SHALL include:
- `default_location_id` (`integer | null`, direct setting)
- `default_location_name` (`string`, omitted when unset; full location `hierarchy_name` when directly set)
- `effective_default_location_id` (`integer | null`, resolved from self or nearest ancestor)
- `effective_default_location_name` (`string`, omitted when unresolved; full location `hierarchy_name` when resolved)
- `default_location_inherited` (`boolean`, `true` when resolved from an ancestor rather than directly set)
- `default_location_source_category_id` (`integer`, omitted unless inherited; ID of the ancestor providing the effective default)
- `default_location_source_category_name` (`string`, omitted unless inherited; short `name` of the ancestor providing the effective default)

#### Scenario: Creating a category with a direct default location
- **WHEN** an authenticated user sends `POST /api/categories` with `name: "Dairy & Eggs"` and `default_location_id` pointing to `Kitchen > Refrigerator`
- **THEN** the system persists `default_location_id` and returns HTTP 201 with `default_location_id`, `default_location_name: "Kitchen > Refrigerator"`, `effective_default_location_id`, `effective_default_location_name: "Kitchen > Refrigerator"`, and `default_location_inherited: false`

#### Scenario: Child category inherits nearest ancestor default location
- **WHEN** `Groceries` has `default_location_id` set to `Kitchen > Pantry`, child `Dairy & Eggs` has `default_location_id` set to `Kitchen > Refrigerator`, and grandchild `Cheese` has `default_location_id: null`
- **THEN** `GET /api/categories` returns `Cheese` with `default_location_id: null`, `effective_default_location_id` matching `Kitchen > Refrigerator`, `effective_default_location_name: "Kitchen > Refrigerator"`, `default_location_inherited: true`, `default_location_source_category_id` matching `Dairy & Eggs`, and `default_location_source_category_name: "Dairy & Eggs"`

#### Scenario: Omitting default_location_id on PATCH preserves it while null clears it
- **WHEN** a category has a direct `default_location_id` and a client sends `PATCH /api/categories/{id}` with `{"name": "Renamed", "parent_id": null}` (omitting `default_location_id`)
- **THEN** the stored `default_location_id` is preserved unchanged
- **AND** when the client subsequently sends `PATCH /api/categories/{id}` with `{"name": "Renamed", "parent_id": null, "default_location_id": null}`, the direct `default_location_id` is cleared and inheritance from any ancestor resumes

#### Scenario: Rejecting unknown default_location_id on category create or update
- **WHEN** a client sends `POST /api/categories` or `PATCH /api/categories/{id}` with a non-existent or non-positive `default_location_id`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity without modifying categories

#### Scenario: Deleting a location clears category default references without blocking deletion
- **WHEN** a location is referenced only by a category's `default_location_id` (and by no products) and a client sends `DELETE /api/locations/{id}`
- **THEN** the location is deleted with HTTP 200 and the category's `default_location_id` becomes `null` (falling back to any ancestor default location or none)

#### Scenario: Changing a category default location does not modify existing products
- **WHEN** product `Milk` already has `default_location_id` set to `Garage > Fridge` and a user changes `Dairy & Eggs`'s `default_location_id` to `Kitchen > Refrigerator`
- **THEN** `Milk`'s stored `default_location_id` remains `Garage > Fridge`

### Requirement: Category default location fallback on product creation
Product creation endpoints (`POST /api/products`, `POST /api/workflows/purchase` with `new_product`, `POST /api/shopping/cart` with `new_product`, and `POST /api/shopping-list` creating a product by `name`) SHALL keep `products.default_location_id` non-null and SHALL fall back to the specified category's `effective_default_location_id` when `default_location_id` is omitted or `0`/`null`. An explicitly provided `default_location_id` SHALL always take precedence (and unknown or non-positive values other than omitted/`0`/`null` SHALL be rejected with HTTP 422). When neither the request nor the category's ancestry provides a location, the system SHALL reject the request with HTTP 422 Unprocessable Entity.

#### Scenario: Creating a product without default_location_id inherits from category ancestry
- **WHEN** `Groceries` has `default_location_id` set to `Kitchen > Pantry`, child `Baking` has `default_location_id: null`, and a client sends `POST /api/products` with `name: "Flour"`, `category_id` for `Baking`, and omits `default_location_id`
- **THEN** the system resolves `default_location_id` to `Kitchen > Pantry`, persists the product with `default_location_id` pointing to `Kitchen > Pantry`, and returns HTTP 201

#### Scenario: Explicit default_location_id overrides category default
- **WHEN** `Dairy & Eggs` has `default_location_id` set to `Kitchen > Refrigerator` and a client sends `POST /api/products` with `category_id` for `Dairy & Eggs` and `default_location_id` pointing to `Garage > Fridge`
- **THEN** the product is saved with `default_location_id` pointing to `Garage > Fridge`

#### Scenario: Omitting default_location_id when category ancestry has no default fails with 422
- **WHEN** a category and all of its ancestors have `default_location_id: null` and a client sends `POST /api/products`, `POST /api/workflows/purchase` (`new_product`), `POST /api/shopping/cart` (`new_product`), or `POST /api/shopping-list` (`name`) without `default_location_id`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity without creating a product

#### Scenario: Fallback applies across purchase, cart, and shopping-list product creation
- **WHEN** `Frozen Foods` has `effective_default_location_id` set to `Kitchen > Freezer` and a client creates a new product via `POST /api/workflows/purchase` (`new_product`), `POST /api/shopping/cart` (`new_product`), or `POST /api/shopping-list` (`name`) omitting `default_location_id`
- **THEN** the newly created product persists `default_location_id` pointing to `Kitchen > Freezer`

### Requirement: Opt-in partial stock tracking and gated replenish lead time on products
The system SHALL store `track_partial_stock` (boolean defaulting to `false`) and optional `replenish_lead_days` (nullable positive integer) on `Product` records. Omitting either field on create or update requests SHALL default `track_partial_stock` to `false` and `replenish_lead_days` to `null`. When `replenish_lead_days` is non-null on `POST /api/products`, `PATCH /api/products/{id}`, or `new_product` payloads on `POST /api/workflows/purchase` and `POST /api/shopping/cart`, the system SHALL require `track_partial_stock = true`, `minimum_value != null && minimum_value >= 1`, and `replenish_lead_days >= 1`, rejecting violations with HTTP 422 Unprocessable Entity without mutating records.

#### Scenario: New and existing products default to partial stock tracking disabled
- **WHEN** a product is created without specifying `track_partial_stock` or `replenish_lead_days` (or exists prior to migration)
- **THEN** product responses return `track_partial_stock: false` and `replenish_lead_days: null`

#### Scenario: Enabling partial stock tracking with valid minimum and lead days succeeds
- **WHEN** an authenticated client creates or updates a product with `track_partial_stock: true`, `minimum_value: 1`, and `replenish_lead_days: 7`
- **THEN** the system persists all three values and returns them on subsequent product responses

#### Scenario: Rejecting replenish_lead_days when prerequisites are missing or invalid
- **WHEN** an authenticated client submits `replenish_lead_days: 7` with `track_partial_stock: false`, or with `minimum_value: null` or `minimum_value: 0`, or submits `replenish_lead_days: 0` or `-3`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity without modifying the database

#### Scenario: Clearing minimum_value or disabling track_partial_stock requires clearing replenish_lead_days
- **WHEN** an existing product has `track_partial_stock: true`, `minimum_value: 1`, and `replenish_lead_days: 7`, and a client sends `PATCH /api/products/{id}` setting `minimum_value: null` (or `0`, or `track_partial_stock: false`) while leaving `replenish_lead_days: 7`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity until `replenish_lead_days` is also cleared to `null`

### Requirement: Item remaining percentage tracking with auto-open and lossless undo
The system SHALL store nullable `remaining_percent` (integer `1..100`) and nullable `remaining_updated_at` (`YYYY-MM-DD`) on `Item` records. API requests (`PATCH /api/items/{id}`) setting `remaining_percent` outside `1..100` (including `0`) or passing a malformed `remaining_updated_at` SHALL be rejected with HTTP 422 Unprocessable Entity. Setting `remaining_percent` to a valid integer `1..100`:
- SHALL set `remaining_updated_at` to today's date (`YYYY-MM-DD`) when `remaining_updated_at` is omitted from the request, or store the supplied valid `remaining_updated_at` when explicitly provided (supporting Undo restoration).
- SHALL automatically set `opened_on_date` to today's date when the item is currently unopened (and apply open due-date recalculation when `disable_due_date` is `false`, including any due-date-change label reprint warnings/PDF URLs).
- SHALL broadcast updates on both inventory and `/api/shopping/events` streams.
Setting `remaining_percent` to `null` SHALL clear `remaining_updated_at` to `null` and broadcast inventory and shopping updates. Consuming an item SHALL preserve its stored `remaining_percent` and `remaining_updated_at` (ignored while consumed) so restoring the item recovers its prior partial level losslessly.

#### Scenario: Updating remaining percentage on an opened item re-anchors to today
- **WHEN** an opened item receives `PATCH /api/items/{id}` with `{"remaining_percent": 50}`
- **THEN** the server persists `remaining_percent = 50` and `remaining_updated_at = today` (`YYYY-MM-DD`), recomputes its depletion forecast, broadcasts inventory and shopping SSE events, and returns HTTP 200 with the updated item

#### Scenario: Setting remaining percentage on an unopened item auto-opens it today
- **WHEN** an unopened item receives `PATCH /api/items/{id}` with `{"remaining_percent": 75}`
- **THEN** the server sets `opened_on_date = today`, applies `default_due_days_on_open` when `disable_due_date` is `false`, persists `remaining_percent = 75` and `remaining_updated_at = today`, broadcasts inventory and shopping SSE events, and returns HTTP 200

#### Scenario: Rejecting 0 or out-of-range remaining percentage
- **WHEN** a client sends `PATCH /api/items/{id}` with `{"remaining_percent": 0}`, `{"remaining_percent": -5}`, or `{"remaining_percent": 101}`
- **THEN** the server rejects the request with HTTP 422 Unprocessable Entity without mutating the item

#### Scenario: Clearing remaining percentage clears its anchor date
- **WHEN** a client sends `PATCH /api/items/{id}` with `{"remaining_percent": null}`
- **THEN** the server clears both `remaining_percent` and `remaining_updated_at` to `null` and broadcasts inventory and shopping SSE events

#### Scenario: Consuming and restoring preserves remaining percentage
- **WHEN** a tracked opened item with `remaining_percent = 40` and `remaining_updated_at = "2026-12-20"` is consumed and later restored (`consumed_on_date: null`)
- **THEN** the stored `remaining_percent` and `remaining_updated_at` remain intact and resume forecasting upon restore

### Requirement: Historical consumption baseline and Option A depletion forecasting
For products with `track_partial_stock = true`, the system SHALL compute a `depletion_forecast` (`estimated_remaining_percent`, `estimated_depletion_date`, `days_until_depletion`) on each opened unconsumed item and expose the soonest-depleting opened item's `depletion_forecast` on `Product` responses (returning `null` when `track_partial_stock` is `false` or when no opened item has a forecast). `Product` responses SHALL also include nullable `effective_stock_count` (a floating-point count equal to `unopened_count + sum(estimated_remaining_percent / 100)` across opened in-stock items, rounded to 2 decimal places; `null` when `track_partial_stock` is `false` or `in_stock_count` is `0`) while keeping integer `in_stock_count` unchanged.

The product's historical baseline consumption rate SHALL be derived from past consumed items of that product where `consumed_reason = 'used'` and both `opened_on_date` and `consumed_on_date` are set with `consumed_on_date >= opened_on_date` (clamping same-day duration to `1` day, and excluding `spoiled` and `missing` items), including history recorded before `track_partial_stock` was enabled:
- When the opened item has a positive effective measurement (`item -> variant -> product`) in dimension `D` and at least one eligible historical `used` item also has a positive effective measurement in dimension `D`, the system SHALL normalize matching historical items to canonical base units per day (`g`, `ml`, `m`, `ct`), take the median across recent eligible items (up to 10), and scale to the opened item's base-unit size as `baseline_pct_per_day`.
- Otherwise, the system SHALL fall back to the median `100 / max(days, 1)` (`%/day`) across eligible historical `used` items (up to 10).

For an opened tracked item anchored at `(anchor_date, anchor_percent)`—using `(remaining_updated_at, remaining_percent)` when `remaining_percent` is set (defaulting `anchor_date` to `opened_on_date` if null) or `(opened_on_date, 100)` when unset:
- When `remaining_percent` is set, `< 100`, and `elapsed_days = days(opened_on_date -> anchor_date) >= 1`, the observed rate SHALL be `(100 - remaining_percent) / elapsed_days`.
- When both baseline and observed rates exist, the blended rate SHALL be `w * observed + (1 - w) * baseline` with `w = (100 - remaining_percent) / 100`.
- When only observed rate exists (cold start on a product with no eligible consumed history), the rate SHALL be `observed`.
- When only baseline rate exists (no `%` update yet, same-day update, or `remaining_percent == 100`), the rate SHALL be `baseline`.
- When a positive `rate` exists, `estimated_remaining_percent` SHALL be `clamp(round(anchor_percent - rate * max(days(anchor_date -> today), 0)), 0, 100)`, `estimated_depletion_date` SHALL be `anchor_date + round(anchor_percent / rate)` days, and `days_until_depletion` SHALL be `days(today -> estimated_depletion_date)`.
- When no positive rate exists, `estimated_depletion_date` and `days_until_depletion` SHALL be `null` (with `estimated_remaining_percent` equal to `remaining_percent` or `100`).

#### Scenario: Tracked product exposes fractional effective_stock_count alongside integer in_stock_count
- **WHEN** a tracked product has `1` unopened item and `1` opened item with `estimated_remaining_percent: 50`
- **THEN** `in_stock_count` remains `2` while `effective_stock_count` is `1.5`
- **AND** an untracked product (or a tracked product with `in_stock_count: 0`) returns `effective_stock_count: null`

#### Scenario: Hands-free forecasting uses existing open-to-consume history
- **WHEN** a product with `track_partial_stock = true` has a past `used` 5 lb item consumed in 35 days (`1 lb/week`) and an opened 5 lb item opened 10 days ago with `remaining_percent = null`
- **THEN** the opened item's `depletion_forecast` reports approximately `71%` remaining and `estimated_depletion_date` 25 days from today without requiring any manual `%` update

#### Scenario: Cross-size measurement normalization excludes spoiled and missing items
- **WHEN** a product has a past `used` 2 lb item finished in 14 days (`2/14 lb/day`), a `spoiled` 5 lb item discarded in 2 days, a `missing` 5 lb item, and a currently opened 5 lb item opened 7 days ago
- **THEN** the baseline ignores the `spoiled` and `missing` items, normalizes the 2 lb `used` item to `lb/day` (`g/day`), and forecasts the 5 lb item to last 35 days total (`28` days left, `~80%` remaining)

#### Scenario: Option A blended recalibration weights observed usage by fraction consumed
- **WHEN** a product has a baseline rate of `35` days per unit (`~2.857%/day`), and an item opened 10 days ago is updated to `remaining_percent = 50` (`observed = 5.0%/day`, weight `w = 0.50`)
- **THEN** the blended rate equals `0.50 * 5.0 + 0.50 * 2.857...`, re-anchoring `50%` at today and shifting `estimated_depletion_date` closer accordingly

#### Scenario: Cold-start forecast works on the first unit once remaining percentage is updated
- **WHEN** a tracked product has zero prior consumed items, and its first item was opened 10 days ago and updated today to `remaining_percent = 50`
- **THEN** the observed rate of `5.0%/day` yields `estimated_remaining_percent: 50`, `days_until_depletion: 10`, and `estimated_depletion_date` 10 days from today

#### Scenario: Untracked products omit depletion forecasts
- **WHEN** a product has `track_partial_stock = false`
- **THEN** product and item responses return `depletion_forecast: null`

### Requirement: Backup-aware projected-stock auto-replenishment parity
When a product has `track_partial_stock = true`, `replenish_lead_days != null`, and `minimum_value != null && minimum_value >= 1`, the system SHALL compute `projected_stock` at `horizon = today + replenish_lead_days` as the count of unopened in-stock items plus opened in-stock items whose `estimated_depletion_date` is `null` or strictly after `horizon`. `projected_shortage` SHALL be `max(0, minimum_value - projected_stock)`. Physical `low_stock` and `low_stock_amount` SHALL continue to reflect `in_stock_count < minimum_value`, while shopping-list membership (`on_shopping_list`), effective replenishment floor (`min_needed_quantity`), and `needed_quantity` SHALL use `projected_shortage` consistently across `GET /api/products`, `GET /api/shopping`, `GET /api/shopping-list`, `GET /api/summary`, and daily shopping-list digests. Raising `remaining_percent` so `estimated_depletion_date > horizon` SHALL reversibly drop the product off the shopping list when it is neither manually pinned, quantity-overridden, nor physically below `minimum_value`.

#### Scenario: Last opened unit depleting within lead time triggers replenishment
- **WHEN** a tracked product has `minimum_value = 1`, `replenish_lead_days = 7`, `in_stock_count = 1`, and its single opened item is forecasted to deplete in `5` days
- **THEN** `projected_stock` is `0` (`< 1`), `projected_shortage` is `1`, `low_stock` remains `false`, `on_shopping_list` is `true`, and shopping-list endpoints include the product with `reason: "depleting"` and `needed_quantity: 1`

#### Scenario: Unopened backup satisfies minimum_value of 1 but not 2
- **WHEN** a tracked product has `replenish_lead_days = 7`, `1` opened item forecasted to deplete in `5` days, and `1` unopened backup (`in_stock_count = 2`)
- **THEN** with `minimum_value = 1`, `projected_stock` is `1` (`>= 1`) and the product is not auto-added (`on_shopping_list: false`)
- **AND** with `minimum_value = 2`, `projected_stock` is `1` (`< 2`) and the product is auto-added with `reason: "depleting"` and `needed_quantity: 1`

#### Scenario: Updating remaining percentage upward reversibly clears shopping list membership
- **WHEN** a non-manual tracked product (`minimum_value = 1`, `replenish_lead_days = 7`, `in_stock_count = 1`) is on the shopping list with `reason: "depleting"` and the user updates its `remaining_percent` so `estimated_depletion_date` moves to `12` days from today
- **THEN** `projected_stock` becomes `1`, `projected_shortage` becomes `0`, and `on_shopping_list` becomes `false` across catalog, shopping, shopping-list, summary, and digest views

### Requirement: Bulk product metadata updates
The system SHALL provide `POST /api/products/bulk` accepting `action: "update"`, a non-empty `product_ids` array, and a non-empty `fields` JSON object to update core organization and rule settings across multiple products in a single atomic SQLite transaction, returning HTTP 200 with `{"processed": N}` (where `N` is the number of deduplicated existing products updated) and broadcasting inventory and shopping SSE updates once when `processed > 0`.

Supported keys in `fields` SHALL be: `category_id`, `default_location_id`, `disable_due_date`, `use_average_for_due_date`, `default_due_days`, `default_due_days_on_open`, `default_due_days_on_freeze`, `default_due_days_on_thaw`, `minimum_value`, `track_partial_stock`, `replenish_lead_days`, and `label_print_mode`. Omitted keys SHALL remain unchanged on each product. Unknown keys (including `name`, measurement fields, `use_item_names`, `use_item_measurements`, and `custom_fields`), unsupported `action` values, empty `product_ids`, empty or non-object `fields`, invalid value types, missing or unknown `category_id` or `default_location_id`, invalid `label_print_mode`, non-positive due-day or `replenish_lead_days` values, or negative `minimum_value` values SHALL be rejected atomically with HTTP 422 Unprocessable Entity without mutating any product.

Setting `disable_due_date: true` SHALL be non-destructive, preserving untouched stored `default_due_days`, `default_due_days_on_open`, `default_due_days_on_freeze`, `default_due_days_on_thaw`, `use_average_for_due_date`, and existing `items.due_on_date` values.

When `replenish_lead_days` is explicitly provided as a non-null positive integer, every updated product's effective post-patch state MUST have `track_partial_stock = true` and `minimum_value >= 1`; otherwise the entire request SHALL fail with HTTP 422 Unprocessable Entity without mutating any product. When `replenish_lead_days` is omitted (or `null`) and a product's effective post-patch state has `track_partial_stock = false` or `minimum_value` unset/`< 1`, the system SHALL automatically clear `replenish_lead_days` to `null` for that product.

Mirroring `POST /api/items/bulk`, `POST /api/products/bulk` (`action: "update"`) SHALL skip required category custom-field enforcement while preserving all existing stored product, variant, and item custom field values across category moves.

#### Scenario: Atomically updating selected product fields while preserving omitted keys
- **WHEN** an authenticated client sends `POST /api/products/bulk` with `action: "update"`, `product_ids: [1, 2, 1]`, and `fields: {"category_id": 5, "label_print_mode": "single"}`
- **THEN** products `1` and `2` are updated once each in a single transaction with `category_id = 5` and `label_print_mode = "single"`, omitted fields (`default_location_id`, due-date rules, replenishment fields) remain unchanged on each product, inventory and shopping SSE events are broadcast once, and HTTP 200 returns `{"processed": 2}`

#### Scenario: Disabling due dates in bulk is non-destructive
- **WHEN** products with saved `default_due_days`, lifecycle day defaults, and `use_average_for_due_date = true` are updated via `POST /api/products/bulk` with `fields: {"disable_due_date": true}`
- **THEN** each product persists `disable_due_date = true` while retaining its stored due-day defaults, `use_average_for_due_date`, and existing items' `due_on_date` values

#### Scenario: Auto-clearing replenish_lead_days when prerequisites are removed
- **WHEN** product A has `track_partial_stock = true`, `minimum_value = 2`, and `replenish_lead_days = 7`, and a client sends `POST /api/products/bulk` (`action: "update"`) with `fields: {"track_partial_stock": false}` (or `fields: {"minimum_value": null}` or `fields: {"minimum_value": 0}`) without specifying `replenish_lead_days`
- **THEN** the update succeeds with HTTP 200 and clears product A's `replenish_lead_days` to `null`

#### Scenario: Rejecting explicit replenish_lead_days when a selected product lacks prerequisites
- **WHEN** a client sends `POST /api/products/bulk` (`action: "update"`) for products `[1, 2]` with `fields: {"replenish_lead_days": 5}` where product `1` has `track_partial_stock = true, minimum_value = 2` and product `2` has `track_partial_stock = false` (or `minimum_value = null`)
- **THEN** the request fails with HTTP 422 Unprocessable Entity and neither product is modified

#### Scenario: Recategorizing into a category with required custom fields succeeds and preserves stored values
- **WHEN** a target category defines a `required: true` product-scoped custom field and selected products lack a value for that field (while retaining stored custom field values from their prior category)
- **THEN** `POST /api/products/bulk` (`action: "update"`) with `fields: {"category_id": target_category_id}` succeeds with HTTP 200, updates `category_id`, and preserves all existing stored product, variant, and item custom field values

#### Scenario: Atomic HTTP 422 rejection on invalid keys, references, or numeric bounds
- **WHEN** a client sends `POST /api/products/bulk` (`action: "update"`) containing an unsupported key (such as `name`, `weight_value`, or `custom_fields`), an unknown `category_id` or `default_location_id`, an invalid `label_print_mode`, a non-positive due-day or `replenish_lead_days` value, a negative `minimum_value`, an empty `fields` object, or an empty `product_ids` array
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity and leaves all products unchanged

### Requirement: Atomic and concurrency-safe item lifecycle mutations
The system SHALL execute read-modify-write item lifecycle mutations (`consume`, `consume-next`, `open`, `open-next`, `transfer`, `PATCH /api/items/{id}`, and mutating `POST /api/items/bulk` actions) inside single SQLite transactions with conditional state guards and `RowsAffected` checks, keeping printing and event side effects strictly post-commit.

#### Scenario: Concurrent consume-next requests consume distinct items
- **WHEN** a product has two unconsumed items and two clients send `POST /api/products/{id}/consume-next` concurrently
- **THEN** both requests return HTTP `200`, each response identifies a distinct item ID, and zero unconsumed items remain for that product

#### Scenario: Concurrent consume-next on last in-stock item returns one 200 and one 409
- **WHEN** a product has exactly one unconsumed item and two clients send `POST /api/products/{id}/consume-next` concurrently
- **THEN** exactly one request returns HTTP `200` and the other returns HTTP `409 Conflict`

#### Scenario: Concurrent open-next requests open distinct items or return 409 when exhausted
- **WHEN** a product has one unopened in-stock item and two clients send `POST /api/products/{id}/open-next` concurrently
- **THEN** exactly one request returns HTTP `200` (with label reprint handling at most once) and the other returns HTTP `409 Conflict`
- **AND** when two unopened items exist, both return HTTP `200` for distinct item IDs

#### Scenario: Concurrent consume or open on the same item reports one fresh transition
- **WHEN** two clients concurrently send `POST /api/items/{id}/consume` (or `POST /api/items/{id}/open`) for the same eligible item
- **THEN** both return HTTP `200`, exactly one reports `already_consumed: false` (or `already_opened: false`), and the other reports `true` without overwriting the first transition

#### Scenario: Bulk item actions execute atomically and count only affected rows
- **WHEN** a client sends `POST /api/items/bulk` with `action: "consume"` containing one unconsumed item, one already-consumed item, and one non-existent item ID
- **THEN** the action runs in one transaction, updates only the unconsumed item, returns `processed: 1`, and performs label printing and event broadcasts only after commit

#### Scenario: Concurrent transfer and item PATCH serialize read-modify-write without lost updates
- **WHEN** two clients concurrently send `POST /api/items/{id}/transfer` and `PATCH /api/items/{id}` (updating `notes`) for the same item
- **THEN** both requests return HTTP `200` and the committed item retains both the updated `location_id` and the updated `notes`

### Requirement: Transactional purchase due-date calculation and audit reconciliation
The system SHALL compute automatic `due_on_date` values inside the purchase workflow transaction prior to inserting items, and SHALL load locations, items, and products inside the `POST /api/workflows/inventory/apply` transaction before calculating transfer or creation due dates.

#### Scenario: Purchase workflow commits automatic due_on_date inside the initial transaction
- **WHEN** a client sends `POST /api/workflows/purchase` without an explicit `due_on_date` for a product with `default_due_days` (or rolling average) enabled and `disable_due_date = false`
- **THEN** the inserted items receive their computed `due_on_date` inside the same transaction as item creation with no post-commit due-date backfill `UPDATE`

#### Scenario: Inventory audit apply computes transfer due dates inside its transaction
- **WHEN** a client sends `POST /api/workflows/inventory/apply` with `transfer_item_ids` and `create_items`
- **THEN** location lookups, freeze/thaw due-date calculations, and automatic creation due dates execute inside the same transaction as the item updates, and label reprints run only after commit
