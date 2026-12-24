# Spec Delta

## ADDED Requirements

### Requirement: Category default location configuration and product-creation prefill
The web application SHALL allow users to assign, inherit, or clear an optional default location on each category in the Category create/edit modal, display direct default locations subtly on `/categories`, and automatically pre-fill locations from the selected category's `effective_default_location_id` across new-product creation flows without overwriting manual user selections.

On `/categories`:
- Rows for categories with a *direct* `default_location_id` set SHALL display a subtle label showing that category's direct `default_location_name`. Rows that only inherit a default location (or have none) SHALL NOT repeat the inherited location label.
- The Category modal (`CategoryModal`) SHALL include an optional `Default Location` hierarchical selector (`allowEmpty`) whose empty option dynamically reflects live inheritance from the currently selected `Parent` (e.g., `Inherit from Groceries (Kitchen > Pantry)` when an ancestor has an effective default location, or `None` when none applies).
- Changing `Default Location` to the empty option SHALL persist `default_location_id: null` (inheriting from parent or leaving unset). In create mode, `Save & Add Another` SHALL retain the selected `Parent` and reset `Default Location` to empty (inherit) so subsequent siblings inherit cleanly unless overridden.

Across new-product creation flows:
- **`/products/new` (`ProductFormPage`, new product only)**: Initializing or changing `Category` SHALL auto-select the category's `effective_default_location_id` while the user has not manually chosen a location. Editing an existing product (`/products/:id/edit`) SHALL preserve the product's stored `default_location_id` and SHALL NOT overwrite it when changing category.
- **Scanner Purchase workflow (`ScannerDrawer`, when creating a new product in either immediate or cart mode)**: Selecting a category manually OR receiving an LLM-classified `category_id` SHALL auto-fill `newProdLocId`, `purchaseLocId`, and `goingToFreezer` (matching the location's `is_freezer` flag) when the category has an `effective_default_location_id` and the user has not manually chosen a location during that scan session.
- **Shopping List quick-add (`ShoppingPage`, Create & Add to List)**: Selecting a category with an `effective_default_location_id` SHALL auto-fill `newProdLocId` unless the user has manually selected a location for that draft.

#### Scenario: Category modal shows live inherited empty label as parent changes
- **WHEN** a user opens `New Category` (or edits a category) where `Groceries` has default location `Kitchen > Pantry` and selects `Groceries` as `Parent`
- **THEN** the `Default Location` selector's empty option displays `Inherit from Groceries (Kitchen > Pantry)`
- **AND** switching `Parent` to a top-level category with no effective default updates the empty option to `None`

#### Scenario: Categories list displays subtle location label only for direct defaults
- **WHEN** `Groceries` sets direct default `Kitchen > Pantry` and child `Baking Essentials` leaves `default_location_id: null` (inheriting `Kitchen > Pantry`)
- **THEN** `/categories` shows the subtle `Kitchen > Pantry` indicator on the `Groceries` row and omits it on the `Baking Essentials` row

#### Scenario: New product form auto-fills location from category until user manually overrides
- **WHEN** a user opens `/products/new`, selects `Dairy & Eggs` (effective default `Kitchen > Refrigerator`), then switches to `Frozen Foods` (effective default `Kitchen > Freezer`)
- **THEN** `Default Location` updates to `Kitchen > Refrigerator` and then to `Kitchen > Freezer`
- **AND** if the user manually selects `Garage > Chest Freezer` and then changes category to `Produce`, `Default Location` remains `Garage > Chest Freezer`

#### Scenario: Editing an existing product does not overwrite its location on category change
- **WHEN** a user opens `/products/:id/edit` for a product stored in `Garage > Storage` and changes its category to `Dairy & Eggs` (effective default `Kitchen > Refrigerator`)
- **THEN** `Default Location` remains `Garage > Storage`

#### Scenario: Scanner Purchase auto-fills location and freezer toggle after LLM classification
- **WHEN** a user scans an unknown barcode in Purchase mode and LLM classification assigns `Frozen Foods` (whose effective default is `Kitchen > Freezer` with `is_freezer: true`) before the user manually chooses a location
- **THEN** the purchase location, new product default location, and `Going to freezer` toggle are automatically populated from `Kitchen > Freezer`
- **AND** if the user manually picks a different location before a late LLM response arrives, the user's chosen location is preserved

#### Scenario: Shopping List quick-add pre-fills default location from category
- **WHEN** a user opens the quick-add bar on `/shopping`, enters a new product name, and picks `Produce` (effective default `Kitchen > Refrigerator`) without manually editing the location
- **THEN** the quick-add `Default location` field is automatically set to `Kitchen > Refrigerator` and `Create & Add to List` becomes enabled
