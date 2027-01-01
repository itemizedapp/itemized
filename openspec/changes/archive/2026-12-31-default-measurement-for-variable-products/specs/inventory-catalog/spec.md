# Spec Delta

## MODIFIED Requirements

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
