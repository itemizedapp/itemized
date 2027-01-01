# variant-and-barcode-management Specification

## Purpose

Enables creating, editing, and deleting product variants and their associated barcodes directly from `/products/:id`, and aligns barcode + pack quantity inputs onto a single row with scan-to-fill buttons across both `/products/:id` and the Purchase workflow.

## Requirements

### Requirement: Inline variant CRUD on the product detail page
On `/products/:id`, users SHALL be able to create a new variant and edit an existing variant's name (and optional measurement value/unit) via a modal dialog using the standard collapsible measurement selector, and delete a variant from its card without leaving the product page. Opening `Add Variant` SHALL present a 1D-only barcode scanner (`allowQrCodes={false}`) that honors the device-local `Scanner Camera` preference (`Auto`: auto-starts on mobile and stays hidden on desktop; `On`: always auto-starts, including on desktop; `Off`: stays hidden on all devices with the scanner input auto-focused, while leaving the manual `Camera` button usable), auto-pauses after capture when active (mirroring the Purchase workflow), runs duplicate-barcode checks and UPC lookup + AI classification to pre-fill variant name and `MeasurementFields` without overwriting manual edits, supports adding and removing multiple paired barcode + pack quantity rows (with per-row scan-to-fill and `+ Add another barcode`), and saves the variant and its barcodes atomically via `POST /api/products/:id/variants`. When the product has `use_item_measurements = true` and a default measurement unit configured, opening `Add Variant`—or editing an existing variant that currently has no measurement—SHALL pre-fill `Measurement (Optional)` with the product's default measurement type and unit (empty numeric value) and auto-expand the measurement section. This pre-fill SHALL NOT be treated as a manual edit (so UPC/LLM barcode lookup in `Add Variant` can still replace it), leaving the numeric value blank SHALL persist no measurement on the variant (`null` measurement fields), and products with `use_item_measurements = false` SHALL NOT pre-fill `Measurement (Optional)` on new or unmeasured variants.

#### Scenario: Editing an existing variant
- **WHEN** a user clicks Edit on a variant card on `/products/:id`, changes the variant name or measurement in the variant modal, and saves
- **THEN** the system persists the change via `PATCH /api/variants/:id`, closes the modal, and refreshes the variant display

#### Scenario: Creating and deleting a variant
- **WHEN** a user clicks `Add Variant` on `/products/:id`, completes the variant modal (using the standard `Measurement (Optional)` controls), and saves
- **THEN** the system persists it via `POST /api/products/:id/variants`, closes the modal, and displays the new variant card
- **AND** deleting a variant removes it via `DELETE /api/variants/:id`

#### Scenario: Add Variant pre-fills product default unit on variable-measurement products
- **WHEN** a user opens `Add Variant` on `/products/:id` for a product with `use_item_measurements = true` and default measurement unit `Weight / kg`
- **THEN** `Measurement (Optional)` starts expanded with type `weight`, unit `kg`, and an empty numeric value
- **AND** entering a numeric value (such as `2.5`) persists `weight_value: 2.5, weight_unit: "kg"`, while saving with the numeric value left blank persists all variant measurement fields as `null`
- **AND** if a scanned retail barcode returns UPC+LLM measurement data before the user edits `Measurement (Optional)`, the detected measurement replaces the default pre-fill

#### Scenario: Editing an unmeasured variant on a variable-measurement product pre-fills product default unit
- **WHEN** a user edits an existing variant that has no measurement on a product with `use_item_measurements = true` and default measurement unit `Weight / kg`
- **THEN** `Measurement (Optional)` starts expanded with type `weight`, unit `kg`, and an empty numeric value
- **AND** when `variant` already has its own measurement, that existing measurement is preserved instead of being replaced by the product default unit

#### Scenario: Fixed-measurement products do not pre-fill Measurement (Optional) in VariantModal
- **WHEN** a user opens `Add Variant` or edits an unmeasured variant on a product with `use_item_measurements = false` (even when the product has a fixed measurement such as `500 ml`)
- **THEN** `Measurement (Optional)` remains collapsed and empty

#### Scenario: Add Variant modal enables mobile camera scanner and auto-populates from UPC lookup
- **WHEN** a user opens `Add Variant` on `/products/:id` on a mobile device with the device-local `Scanner Camera` preference set to `Auto` and scans or enters an unrecognized retail UPC barcode
- **THEN** the modal's 1D-only barcode scanner starts with the camera enabled on mobile, auto-pauses after capturing the barcode, populates the barcode row, and runs UPC lookup and AI classification to pre-fill the variant name and `Measurement (Optional)` fields (expanding the measurement section when detected) without overwriting fields the user has already edited

#### Scenario: Add Variant modal respects device-local Scanner Camera On on desktop
- **WHEN** a user sets the device-local `Scanner Camera` preference to `On` and opens `Add Variant` on a desktop viewport
- **THEN** the 1D-only barcode scanner starts with the camera enabled by default and can still be toggled off manually

#### Scenario: Add Variant modal respects device-local Scanner Camera Off on mobile
- **WHEN** a user sets the device-local `Scanner Camera` preference to `Off` and opens `Add Variant` on a mobile device
- **THEN** the 1D-only barcode scanner keeps the camera hidden by default, auto-focuses the barcode scanner input, keeps the manual `Camera` toggle usable, and clicking a barcode row's scan button targets that row without force-enabling the camera

#### Scenario: Adding multiple barcodes with custom pack quantities in Add Variant modal
- **WHEN** a user adds a first barcode with pack quantity `1`, clicks `+ Add another barcode` (or scans another barcode), enters a second barcode with pack quantity `12`, and saves the variant
- **THEN** the modal submits both `{ barcode, default_quantity }` entries alongside the variant details to `POST /api/products/:id/variants` and closes on success

#### Scenario: Duplicate barcode scan surfaces conflict warning in Add Variant modal
- **WHEN** a user scans or enters a barcode in `Add Variant` that already belongs to an existing variant
- **THEN** the modal surfaces a clear conflict notice identifying the existing product/variant so the user can adjust or remove the duplicate before saving

### Requirement: Inline barcode management on variants
On each variant card on `/products/:id`, users SHALL be able to add a barcode (specifying the barcode value and its pack quantity on the same row) and remove an existing barcode.

#### Scenario: Adding and deleting a barcode on a variant
- **WHEN** a user enters a barcode and pack quantity on a variant card and clicks Add
- **THEN** the system persists it via `POST /api/variants/:id/barcodes` and displays the barcode badge with a remove button
- **AND** if the barcode already exists (HTTP 409), the UI displays a clear error message

### Requirement: Paired barcode and quantity rows with scan-to-fill button
In both the Purchase workflow's Variant & Barcode Details section and the `/products/:id` Add Barcode form, each barcode input SHALL appear on the same horizontal row as its corresponding pack quantity input, and SHALL include a scan button that captures a barcode scan directly into that input field. When live camera scanning is opened from a variant's Add Barcode scan button on `/products/:id`, the scanner SHALL ignore QR codes and decode only 1D retail barcode formats so QR codes printed next to a product's UPC do not populate the variant barcode input.

#### Scenario: Purchase screen pairs each barcode with its pack quantity
- **WHEN** a user expands Variant & Barcode Details in the Purchase workflow
- **THEN** the variant name appears on its own row, the primary barcode input sits on the same row as the primary pack quantity input (with a scan button), and the optional second barcode input sits on the same row as the second pack quantity input (with a scan button)

#### Scenario: Scanning fills the targeted barcode input
- **WHEN** a user clicks the scan button next to a barcode input (primary barcode, second barcode, or variant add-barcode) and scans a barcode
- **THEN** the scanned value populates that specific barcode input without triggering a new workflow lookup

#### Scenario: Variant barcode scan modal ignores QR codes
- **WHEN** a user opens the scan modal for a variant's barcode input on `/products/:id` and enables the live camera with a QR code and a retail UPC in view
- **THEN** the camera decoder excludes QR code formats so the QR code is ignored and only 1D retail barcodes populate the variant barcode input
