# Spec Delta

## MODIFIED Requirements

### Requirement: Products, variants, and retail barcodes
The system SHALL store `Product` records with a category, default location, optional single measurement type (volume, weight, length, or count—using nullable `count_value` and `count_unit` with `"ct"` as the valid unit), due-date defaults (`default_due_days`, `default_due_days_on_open`, `default_due_days_on_freeze`, `default_due_days_on_thaw`, `use_average_for_due_date`), `label_print_mode` (`none`, `single`, `per_item`), `minimum_value`, and `manually_added_to_shopping_list`. Creating a new product or renaming an existing product to a name that matches another existing product case-insensitively (after trimming whitespace) SHALL be rejected with HTTP 409 Conflict including the conflicting product's `id` and `name`. Editing non-name fields of an existing product without changing its normalized name SHALL be permitted even if a pre-existing legacy duplicate exists in the database. Each `Product` MAY have multiple `Variant` records (with optional measurement overrides, including `count_value` and `count_unit`), and each `Variant` MAY have multiple globally unique `Barcode` records with a `default_quantity`. Purchase workflow (`POST /api/workflows/purchase`) and shopping cart (`POST /api/shopping/cart`, `PATCH /api/shopping/cart/{cartItemId}`) endpoints SHALL also accept optional `variant_count_value` and `variant_count_unit` alongside existing variant measurement fields. Creating a variant via `POST /api/products/:id/variants` SHALL accept an optional `barcodes` array (`[{ barcode, default_quantity }]`) persisted atomically in the same transaction, rejecting blank barcodes with HTTP 422 Unprocessable Entity and duplicate barcodes with HTTP 409 Conflict while rolling back the variant creation. API responses that serialize `Variant` records (including `GET /api/products/:id` and variant creation/update responses) SHALL always include the `barcodes` field as a JSON array (`[]` when the variant has no barcodes) rather than omitting it.

#### Scenario: Enforce unique retail barcode
- **WHEN** a user attempts to associate a retail barcode that already exists on another variant
- **THEN** the system rejects the duplicate with HTTP 409 Conflict

#### Scenario: Enforce at most one measurement type
- **WHEN** a product or variant specifies values for more than one of volume, weight, length, or count
- **THEN** the system rejects the request with HTTP 422

#### Scenario: Creating and updating a product or variant with count measurement
- **WHEN** an authenticated client submits `count_value: 12` and `count_unit: "ct"` on `POST /api/products`, `PATCH /api/products/{id}`, `POST /api/products/{id}/variants`, or `PATCH /api/variants/{id}` (or `variant_count_value: 12` and `variant_count_unit: "ct"` on `POST /api/workflows/purchase`, `POST /api/shopping/cart`, or `PATCH /api/shopping/cart/{cartItemId}`)
- **THEN** the system persists `count_value = 12` and `count_unit = "ct"` and returns them on subsequent product and variant responses

#### Scenario: Rejecting invalid count unit or incomplete count measurement
- **WHEN** an authenticated client submits `count_unit: "dozen"` or provides `count_value` without `count_unit` (or vice versa) on product, variant, purchase workflow, or shopping cart payloads
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity without mutating records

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
