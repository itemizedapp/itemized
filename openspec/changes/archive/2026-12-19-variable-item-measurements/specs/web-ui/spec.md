## MODIFIED Requirements

### Requirement: Collapsible optional measurement editor on product form
The Product create and edit form (and inline product creation in `Scan -> Purchase`) SHALL provide a **Variable measurement per item** (`use_item_measurements`) toggle alongside a tucked-away, expandable `Measurement (Optional)` section allowing users to set, adjust, or clear a product's unit type (`volume`, `weight`, `length`, or `count`) and unit (including `ct` for `count`) without cluttering the default form layout. When `use_item_measurements` is enabled, the product measurement editor SHALL act as an optional **Default Unit** picker (`type` + `unit`) without requiring a numeric value, and in `Scan -> Purchase` inline product creation SHALL immediately reveal the per-item measurement input and `Unit` price mode in the same form.

#### Scenario: Editing a product's measurement
- **WHEN** a user opens the Product create or edit form with `use_item_measurements` unchecked, expands `Measurement (Optional)`, enters a measurement value and unit, and saves
- **THEN** the measurement is persisted on the product via the products API and displayed when the product is viewed or re-edited

#### Scenario: Enabling variable measurement per item with a default unit on Product form
- **WHEN** a user opens `/products/new` or `/products/:id/edit`, enables **Variable measurement per item**, selects `Weight` and `lb` (without a fixed value), and saves
- **THEN** the UI sends `use_item_measurements: true`, `weight_unit: "lb"`, and `weight_value: null` to `POST /api/products` or `PATCH /api/products/:id`

#### Scenario: Creating a variable-measurement product inline in Scan -> Purchase
- **WHEN** a user creates a new product inside `Scan -> Purchase`, enables **Variable measurement per item**, picks default unit `Weight / lb`, enters `1.44` for the item measurement and `1.99` in `Unit` price mode, and submits
- **THEN** the form creates the product with `use_item_measurements: true` and `weight_unit: "lb"` and records the purchased/cart item with `weight_value: 1.44, weight_unit: "lb"` and `price_cents = 287` in a single submission

#### Scenario: Selecting Count measurement auto-selects ct and persists across forms
- **WHEN** a user expands `Measurement (Optional)` on a product, variant, or purchase form and selects `Count`
- **THEN** the unit selector defaults to `ct`, entering a numeric value (such as `12`) renders the `12 ct` summary badge and submits `count_value: 12` and `count_unit: "ct"` (or `variant_count_value` / `variant_count_unit` in purchase/cart payloads)

#### Scenario: Clearing a product's measurement
- **WHEN** a user edits a product that has an existing measurement, sets the measurement type to `None` (or clears the value when `use_item_measurements` is disabled), and saves
- **THEN** the product's measurement fields are cleared on save
