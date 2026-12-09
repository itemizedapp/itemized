## MODIFIED Requirements

### Requirement: Inline variant CRUD on the product detail page
On `/products/:id`, users SHALL be able to create a new variant and edit an existing variant's name (and optional measurement value/unit) via a modal dialog using the standard collapsible measurement selector, and delete a variant from its card without leaving the product page. Opening `Add Variant` SHALL present a 1D-only barcode scanner (`allowQrCodes={false}`) with the camera enabled by default on mobile devices and auto-paused after capture (mirroring the Purchase workflow), run duplicate-barcode checks and UPC lookup + AI classification to pre-fill variant name and `MeasurementFields` without overwriting manual edits, support adding and removing multiple paired barcode + pack quantity rows (with per-row scan-to-fill and `+ Add another barcode`), and save the variant and its barcodes atomically via `POST /api/products/:id/variants`.

#### Scenario: Editing an existing variant
- **WHEN** a user clicks Edit on a variant card on `/products/:id`, changes the variant name or measurement in the variant modal, and saves
- **THEN** the system persists the change via `PATCH /api/variants/:id`, closes the modal, and refreshes the variant display

#### Scenario: Creating and deleting a variant
- **WHEN** a user clicks `Add Variant` on `/products/:id`, completes the variant modal (using the standard `Measurement (Optional)` controls), and saves
- **THEN** the system persists it via `POST /api/products/:id/variants`, closes the modal, and displays the new variant card
- **AND** deleting a variant removes it via `DELETE /api/variants/:id`

#### Scenario: Add Variant modal enables mobile camera scanner and auto-populates from UPC lookup
- **WHEN** a user opens `Add Variant` on `/products/:id` on a mobile device and scans or enters an unrecognized retail UPC barcode
- **THEN** the modal's 1D-only barcode scanner starts with the camera enabled on mobile, auto-pauses after capturing the barcode, populates the barcode row, and runs UPC lookup and AI classification to pre-fill the variant name and `Measurement (Optional)` fields (expanding the measurement section when detected) without overwriting fields the user has already edited

#### Scenario: Adding multiple barcodes with custom pack quantities in Add Variant modal
- **WHEN** a user adds a first barcode with pack quantity `1`, clicks `+ Add another barcode` (or scans another barcode), enters a second barcode with pack quantity `12`, and saves the variant
- **THEN** the modal submits both `{ barcode, default_quantity }` entries alongside the variant details to `POST /api/products/:id/variants` and closes on success

#### Scenario: Duplicate barcode scan surfaces conflict warning in Add Variant modal
- **WHEN** a user scans or enters a barcode in `Add Variant` that already belongs to an existing variant
- **THEN** the modal surfaces a clear conflict notice identifying the existing product/variant so the user can adjust or remove the duplicate before saving
