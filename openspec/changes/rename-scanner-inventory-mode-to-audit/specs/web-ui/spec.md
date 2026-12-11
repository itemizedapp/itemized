# Spec Delta

## MODIFIED Requirements

### Requirement: Categories and locations management views
The web application SHALL provide views to create, edit, nest, and delete `Category` and `Location` trees, including renaming categories and locations, changing or clearing their parent via the hierarchical drill-down selector (excluding the edited node and its descendants from valid parent choices), toggling `is_freezer` on locations, and—when at least one printer is configured—triggering a location QR label print from the Locations list or Location detail view. On `/locations` and `/locations/:id`, the UI SHALL also surface location audit freshness without nagging about undated items:
- Locations with `last_audited_at` set SHALL display when they were last audited (`Audited today` or `Audited Xd ago`); locations with `last_audited_at = null` SHALL display `Never audited` only when `item_count > 0` (omitting `Never audited` on empty container locations).
- When `audit_interval_days > 0`, locations with `item_count > 0` whose `last_audited_at` is `null` or older than `audit_interval_days` SHALL display a subtle overdue-audit badge, and `/locations` SHALL show a compact top callout summarizing how many populated locations are due for an audit. When `audit_interval_days === 0` or zero populated locations are overdue, overdue badges and the top callout SHALL be hidden.
- Populated locations (`item_count > 0`, or on `/locations/:id`) SHALL provide a direct **Audit** action that opens the Scanner in `Audit` mode pre-selected to that location.
- Inventory status tabs (`In Stock`, `Due Soon`, `Overdue`, `All`) SHALL remain unchanged without adding undated/"ghost item" filters or alerts.

#### Scenario: Printing a location label from the UI
- **WHEN** `printers_enabled` is `true` and a user clicks Print Label on a Location detail view (or the print icon on a location row)
- **THEN** the application triggers a `location` label print and displays confirmation or any printer warning

#### Scenario: Omitting location print buttons when no printers are configured
- **WHEN** `printers_enabled` is `false` and a user views `/locations` or `/locations/:id`
- **THEN** the per-location `Print location label` icon buttons on `/locations` and the `Print Location Label` header button on `/locations/:id` are not rendered

#### Scenario: Displaying audit freshness and overdue badges only on populated locations
- **WHEN** `audit_interval_days` is `90`, parent location `Kitchen` has `item_count = 0` and `last_audited_at = null`, child `Pantry` has `item_count = 8` and `last_audited_at` 105 days ago, and child `Fridge` has `item_count = 4` and `last_audited_at` 5 days ago
- **THEN** `Kitchen` shows neither `Never audited` nor an overdue badge, `Pantry` shows `Audited 105d ago` with an overdue badge, `Fridge` shows `Audited 5d ago` without an overdue badge, and `/locations` displays a top callout noting 1 location is due for audit

#### Scenario: Disabling audit reminders hides overdue badges and callout
- **WHEN** `audit_interval_days` is `0`
- **THEN** `/locations` and `/locations/:id` hide overdue-audit badges and the top overdue callout while still showing `Audited Xd ago` for previously audited locations

#### Scenario: Launching Audit mode directly from a location
- **WHEN** a user clicks **Audit** on `Pantry` from `/locations` or `/locations/:id`
- **THEN** the Scanner opens in `Audit` mode with `Pantry` pre-selected as the audit location

#### Scenario: Editing a category inline on the Categories page
- **WHEN** a user clicks Edit on a category row on `/categories`, updates its name and/or changes its parent (including selecting `Top-level` to clear the parent), and saves
- **THEN** the application sends `PATCH /api/categories/{id}` with the updated `name` and `parent_id`, exits edit mode, and refreshes the category list, sidebar tree, and product views with the updated name and hierarchy

#### Scenario: Editing a location inline on the Locations page
- **WHEN** a user clicks Edit on a location row on `/locations`, updates its name, changes or clears its parent, and/or toggles the `Freezer` checkbox, and saves
- **THEN** the application sends `PATCH /api/locations/{id}` with the updated `name`, `parent_id`, and `is_freezer`, exits edit mode, and refreshes the location list, sidebar tree, and product views (showing or hiding the freezer indicator accordingly)

#### Scenario: Editing a location from the Location detail view
- **WHEN** a user clicks Edit on `/locations/:id`, updates the location's name, parent, or `Freezer` flag, and saves
- **THEN** the application sends `PATCH /api/locations/{id}` and updates the Location detail header (`hierarchy_name` and freezer status) as well as cached location and product queries

#### Scenario: Preventing circular parent selection in the edit parent picker
- **WHEN** a user edits a category or location that has children or grandchildren and opens its parent selector
- **THEN** the edited node itself and all of its descendants are excluded from the selectable parent options (both in drill-down browsing and cross-hierarchy search)

#### Scenario: Canceling an edit or displaying an API validation error
- **WHEN** a user clicks Cancel while editing a category or location
- **THEN** edit mode closes without sending a request and the row remains unchanged
- **AND** if saving fails with an API error, the edit form remains open and displays the error message inline
