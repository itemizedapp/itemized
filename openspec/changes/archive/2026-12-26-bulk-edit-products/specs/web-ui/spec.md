# Spec Delta

## ADDED Requirements

### Requirement: Bulk product editing from the Products bulk action bar
When one or more products are selected on an inventory list view, the Products bulk action bar SHALL display **`Edit`** (pencil icon) at the top of the **`Catalog`** group inside the **`More`** overflow menu (desktop) and upward sheet (mobile/tablet), immediately above `Merge` and `Reclassify`, without altering the two primary action slots.

Activating **`Edit`** for either a single selected product (`N = 1`) or multiple selected products (`N > 1`) SHALL open a modal dialog (`ProductBulkEditModal`) on the Products list without navigating to `/products/:id/edit`. The modal SHALL support editing:
- `Category` and `Default Location` (with inline create support; changing `Category` SHALL NOT silently overwrite `Default Location`)
- `Due Date Tracking` policy (`Mixed — unchanged` when selected products disagree, `Rolling average`, `Fixed days` with a positive days input, `Manual only`, or `Don't track due dates`) and collapsible `Lifecycle rules` (`On open`, `On freeze`, `On thaw`, hidden when due dates are disabled)
- `Stock & Replenishment`: `Track partial stock` (`Mixed — unchanged` when disagreeing, `Enabled`, `Disabled`), `Minimum stock`, and `Replenish lead days` (enabled only when the effective selection state guarantees `track_partial_stock` enabled and `minimum_value >= 1`)
- `Label Print Mode` (shown only when printers are enabled)

The modal SHALL detect consensus across selected products, showing the shared value when all selected products agree and `"Varies"` when they disagree. When editing multiple products (`N > 1`), each editable field SHALL render an iTunes-style layout with the label aligned above the control and an apply-checkbox directly to the left of the value control (with apply-checkboxes hidden when `N = 1`):
- All apply-checkboxes SHALL start unchecked.
- Editing or setting a field SHALL automatically check its apply-checkbox.
- Unchecking an apply-checkbox SHALL exclude that field from the `POST /api/products/bulk` payload and restore its displayed value to the initial shared value or `"Varies"`.
- Checking a nullable field while blank (or emptying it while checked) SHALL submit `null` to clear that field across all selected products and display a `"Will clear"` hint (omitting redundant per-field `Clear` links in bulk mode).
- Manually checking a non-nullable field still showing `"Varies"` SHALL prompt for a concrete value on Save with an inline error.

Submitting with no checked/modified fields SHALL close the modal without making an API request. Saving SHALL close the modal, clear the selection, refresh inventory and shopping queries, and show a confirmation status toast; API errors SHALL display inside the modal without clearing selection or discarding edits; changing list filters, status, or search query SHALL close the modal.

#### Scenario: Edit appears at the top of Catalog inside More for one or more selected products
- **WHEN** a user selects 1 product (or multiple products) on an inventory list view and opens `More` on either the desktop floating bulk bar or the mobile upward action sheet
- **THEN** `Edit` appears at the top of the `Catalog` group (above `Merge` when `>= 2` are selected and `Reclassify` when LLM is enabled) while the two primary action slots remain unchanged

#### Scenario: Single product selection opens the bulk edit modal in place without apply-checkboxes
- **WHEN** a user selects exactly 1 product and activates `Edit` in `More`
- **THEN** the `Edit Product` modal opens on the Products list pre-populated with that product's category, default location, due-date settings, stock/replenishment settings, and label print mode (when printers are enabled), without apply-checkboxes and without navigating to `/products/:id/edit`

#### Scenario: Multi-product selection uses checkboxes beside values, Varies, auto-check, and uncheck restore
- **WHEN** a user selects two products with different categories, identical default locations, and different `minimum_value` settings, and opens `Edit`
- **THEN** all apply-checkboxes appear directly to the left of each value control (with labels aligned above the controls) and start unchecked, `Category` and `Minimum Stock` show `"Varies"`, and `Default Location` shows the shared location
- **AND** changing `Default Location` automatically checks its apply-checkbox; editing `Category` and then unchecking its apply-checkbox restores `"Varies"` and excludes `category_id` from the request
- **AND** checking `Minimum Stock` while blank displays `"Will clear"` and submits `minimum_value: null`
- **AND** submitting sends `POST /api/products/bulk` with `action: "update"`, both `product_ids`, and `fields: {"default_location_id": <newId>, "minimum_value": null}` only (while submitting with no checked fields closes the modal without calling the API)

#### Scenario: Coupled due-date policy and replenishment controls behave safely
- **WHEN** a user opens `Edit` on selected products
- **THEN** changing `Category` does not overwrite `Default Location`, inline creation is available for both `Category` and `Default Location`, selecting `Don't track due dates` hides the `Lifecycle rules` section, `Replenish lead days` is disabled unless the effective selection state guarantees `track_partial_stock = true` and `minimum_value >= 1`, and `Label Print Mode` is hidden when printers are disabled

#### Scenario: Save feedback, error handling, and filter-change dismissal
- **WHEN** a bulk product edit succeeds
- **THEN** the modal closes, the selection is cleared, inventory and shopping queries are refreshed, and a confirmation toast is displayed
- **AND** when `POST /api/products/bulk` returns an error, the error message renders inside the modal while keeping the user's edits and selection intact
- **AND** changing active list filters, status, or search closes the modal

### Requirement: Consistent checkbox-based bulk editing in ItemEditModal
When editing multiple items (`N > 1`) via `ItemEditModal` on `/products/:id`, the modal SHALL reuse the same shared iTunes-style checkbox-to-the-left-of-value layout and `"Varies"` indicator as `ProductBulkEditModal` (with apply-checkboxes hidden when editing a single item `N = 1`). All apply-checkboxes SHALL start unchecked; shared values SHALL display directly while differing values display `"Varies"`; editing any field SHALL automatically check its apply-checkbox; unchecking an apply-checkbox SHALL exclude that field from `POST /api/items/bulk` (`action: "update"`) and restore its initial shared value or `"Varies"`; checking a nullable field while blank (or emptying it while checked) SHALL submit `null` to clear it across all selected items with a `"Will clear"` hint (omitting redundant bulk `Clear` links while retaining single-item `Clear` controls); and manually checking a non-nullable field still showing `"Varies"` SHALL validate with an inline error on Save.

#### Scenario: Multi-item ItemEditModal displays Varies with checkboxes beside values
- **WHEN** a user selects two or more items with differing stores and identical locations and opens `Edit` on `/products/:id`
- **THEN** each editable field displays an unchecked apply-checkbox directly to the left of its value control (with the label aligned above the control), `Store` shows `"Varies"`, and `Location` shows the shared location
- **AND** editing a field automatically checks its box, and unchecking it restores its initial value or `"Varies"` and omits that field from `POST /api/items/bulk`

#### Scenario: Checking a blank nullable field clears it across selected items
- **WHEN** a user selects multiple items in `ItemEditModal`, checks the apply-checkbox beside an empty nullable field (such as `Notes` or `Store`), and saves
- **THEN** the modal shows `"Will clear"` for that field and submits `null` for that key inside `fields` to `POST /api/items/bulk` (`action: "update"`)

#### Scenario: Single-item ItemEditModal hides apply-checkboxes and retains Clear controls
- **WHEN** a user opens `ItemEditModal` for a single item (`N = 1`)
- **THEN** no apply-checkboxes are rendered beside value controls and single-item `Clear` controls remain available
