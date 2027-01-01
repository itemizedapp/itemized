# Spec Delta

## MODIFIED Requirements

### Requirement: Product detail view and bulk item management
The Product detail view SHALL display product metadata (default measurement when set, or a `Default Unit` tile showing the unit-only default when `product.use_item_measurements` is `true` and value is `null`, `~X` rolling-average due days or fixed `default_due_days` omitted when `product.disable_due_date` is `true`, and human-readable `Label Mode` when a printer is configured), a header showing the wrapping product name and wrapping category subtitle (omitting location from the header), header actions (`Add to List` / `On List`, neutral secondary `Edit`, and a `[...]` `ActionMenu` with `Print Label` when a printer is configured and divider-separated rose `Delete Product`), variants and barcodes (with collapsible inline Add Barcode forms behind `+ Add barcode` and variant `Edit`/`Delete` inside each card's `ActionMenu`), a primary solid-indigo **`Add Item`** button in the `Items in Stock` header, and a list of `Item` records (5-column desktop table—or 4 data columns omitting `Due` when `product.disable_due_date` is `true`—and compact mobile cards; Variant then Location, omitting `#id`) with a quiet neutral inline **`Consume`** button and a grouped `[...]` `ActionMenu` (`Open` when unopened, `Edit`, `Mark Spoiled` | `Print Label` when a printer is configured | destructive rose `Delete Item`). Clicking **`Add Item`** SHALL open a product-scoped purchase modal reusing the shared purchase form (without a top barcode scanner strip, pre-mapped to the current product with variant selection readily accessible, hiding `Due Date` when `product.disable_due_date` is `true`, and labeling price entry as `Item Price` / `Total Price`) that submits via `POST /api/workflows/purchase` and closes immediately on save. Inside `Add Item`, when the product has `use_item_measurements = true` and the user has not manually edited `Item Measurement`, selecting an existing variant with a positive measurement (or entering a positive measurement for a new inline variant) SHALL pre-fill `Item Measurement` with that measurement, switching to an unmeasured variant or clearing variant selection SHALL revert `Item Measurement` to the product's default unit, manual edits to `Item Measurement` SHALL be preserved across subsequent variant changes, and the resulting `Item Measurement` SHALL remain editable and be persisted on submit. Inline `Variant Measurement` in `Add Item` SHALL also be pre-filled with the product's default type and unit (empty numeric value) when `use_item_measurements = true`, and an untouched unit-only draft without a positive numeric value SHALL NOT falsely trigger inline variant creation or required variant custom-field validation. When `use_item_measurements = false`, selecting a measured variant SHALL NOT populate `Item Measurement` or reveal per-item measurement inputs. Selecting one or more items SHALL display a sticky floating bottom bulk bar on desktop (`>= 896px`) and replace the mobile bottom navigation dock (`< 896px`) with **`Clear (N)`**, primary **`Consume`** (`amber`), primary **`Edit`** (`indigo`), and **`More`** (`Select all` / `Deselect all` above a hairline divider in both the desktop `More` popover and mobile `More` sheet, `Mark Spoiled`, `Open` when any selected item is unopened, `Reprint Labels` when a printer is configured, followed by a horizontal divider and destructive rose **`Delete Item`**). Clicking **`Edit`** on one item (via its `ActionMenu`) or on a multi-item selection (via the bulk bar) SHALL open a unified item edit modal supporting item fields (`Variant`, `Location`, `Purchased Date`, `Opened Date`, `Due Date` omitted when `product.disable_due_date` is `true`, `Store`, `Item Price` in single/each mode and `Total Price` in bulk `Total` mode, and `Notes`), leaving untouched fields unchanged when editing multiple items and closing on `Escape` without navigating away from the page, while reserving `Unit Price` strictly for normalized measurement pricing in Price History.

#### Scenario: Adding items via the product-scoped Add Item modal
- **WHEN** a user clicks `Add Item` on `/products/:id`
- **THEN** a modal dialog opens containing the shared purchase form pre-mapped to the current product (without a top barcode scanner strip, with its existing variant selector accessible when variants exist, default location, auto-calculated due date when `disable_due_date` is `false`, and `Item Price` / `Total Price` entry)
- **AND** submitting the form sends `POST /api/workflows/purchase`, handles any returned label PDFs or print warnings, refreshes the product detail view, and closes the modal immediately

#### Scenario: Selecting a measured variant in Add Item pre-fills Item Measurement
- **WHEN** a user opens `Add Item` on `/products/:id` for a product with `use_item_measurements = true` (default unit `ml`) and selects a variant with measurement `750 ml`
- **THEN** `Item Measurement` is immediately pre-filled with `volume`, `750`, and `ml`
- **AND** entering a price in `Unit` mode calculates and allows submission immediately without re-typing `750`
- **AND** the user can tweak the pre-filled measurement before saving, and the resulting measurement is sent to `POST /api/workflows/purchase`

#### Scenario: Switching variants updates or reverts Item Measurement unless manually edited
- **WHEN** a user opens `Add Item` for a product with `use_item_measurements = true` (default unit `ml`), selects Variant A (`750 ml`), then switches to Variant B (`1 l`), and then switches to an unmeasured variant or clears selection back to default
- **THEN** `Item Measurement` updates from `750 ml` to `1 l` and then reverts to `ml` with an empty numeric value
- **AND** if the user manually edits `Item Measurement` first (for example, changing `750` to `725`) and then switches variants, the manual edit (`725 ml`) is preserved

#### Scenario: Entering inline Variant Measurement pre-fills Item Measurement
- **WHEN** a user opens `Add Item` for a product with `use_item_measurements = true`, leaves the existing variant selector cleared, expands `Variant & Barcode Details`, and enters `500 ml` as the new variant's measurement without having manually edited `Item Measurement`
- **THEN** `Item Measurement` is pre-filled with `500 ml`

#### Scenario: Inline Variant Measurement in Add Item pre-fills default unit without falsely creating a variant
- **WHEN** a user opens `Add Item` on `/products/:id` for a product with `use_item_measurements = true` and default unit `Weight / kg` (and optional required product-scoped custom fields) and expands `Variant & Barcode Details` without entering a variant name, barcode, or positive variant measurement
- **THEN** `Variant Measurement` starts pre-filled with type `weight`, unit `kg`, and an empty numeric value
- **AND** submitting the form without filling in a variant name, barcode, or positive variant measurement does not trigger inline variant creation or required variant custom-field validation

#### Scenario: Measured variant on fixed-measurement product leaves Item Measurement hidden
- **WHEN** a user opens `Add Item` for a product with `use_item_measurements = false` and selects a variant with measurement `750 ml`
- **THEN** `Item Measurement` is not populated and the per-item measurement inputs and `Unit` price mode remain hidden

#### Scenario: Product with disabled due dates hides due-date tile and modal due-date inputs
- **WHEN** a user views `/products/:id` for a product with `disable_due_date = true`
- **THEN** the metadata summary card omits the `Default Due Days` tile
- **AND** opening `Add Item` omits the `Due Date` input
- **AND** opening the unified item edit modal for one or more items omits the `Due Date` input and lays out `Purchased Date` and `Opened Date` in a 2-column row

#### Scenario: Bulk transfer of selected items
- **WHEN** a user selects multiple unconsumed items on a Product detail page, opens `Edit` in the floating bulk bar or mobile dock, chooses a target `Location`, and saves
- **THEN** the system sends `POST /api/items/bulk` (`action: "update"`) with the selected `location_id`, updates all selected items to the target location (applying freeze/thaw due-date rules unless `Due Date` was explicitly set or `disable_due_date` is `true`), and refreshes the UI immediately without a full page reload

#### Scenario: Bulk item action controls render at uniform height
- **WHEN** a user selects one or more unconsumed items on a Product detail page
- **THEN** desktop (`>= 896px`) renders a sticky bottom floating bulk bar whose interactive controls (`Clear`, `Consume` in `amber`, `Edit` in `indigo`, and `More`) share a uniform `h-8` height and aligned vertical centers (with `Select all` / `Deselect all` inside `More`), while mobile/tablet (`< 896px`) replaces the bottom `Scan` dock with `Clear (N)`, `Consume`, `Edit`, and `More` (opening an upward sheet with `Select all` / `Deselect all`, secondary actions, and divider-separated `Delete Item`)

#### Scenario: Mass editing selected items across multiple fields
- **WHEN** a user selects multiple items on `/products/:id`, clicks `Edit` in the bulk bar/dock, modifies `Location`, `Store`, `Item Price` (in `Each` mode) or `Total Price` (in `Total` mode), `Purchased Date`, `Opened Date`, `Due Date`, or `Notes`, and saves
- **THEN** only modified or explicitly cleared fields are sent via `POST /api/items/bulk` (`action: "update"`), untouched fields on each item remain unchanged, and the UI refreshes immediately without a full page reload

#### Scenario: Bulk deleting selected items from Product detail More overflow
- **WHEN** a user selects one or more items on `/products/:id`, opens `More` on the desktop floating bulk bar or mobile bottom dock sheet, and clicks `Delete Item` (styled in rose below a horizontal divider matching `Delete Product`)
- **THEN** the UI presents a confirmation prompt matching `Delete Product` (`Delete N selected item(s)?`), sending `DELETE /api/items/:id` for each selected item when confirmed, clearing the selection, and refreshing the product detail view immediately (or leaving selection and items unchanged if canceled)

#### Scenario: Displaying product default measurement
- **WHEN** a product has a volume, weight, length, or count measurement configured
- **THEN** the Product detail view metadata summary displays the formatted measurement (e.g., `67.63 fl oz` or `12 ct`)

#### Scenario: Displaying unit-only default measurement on variable-measurement product
- **WHEN** a user views `/products/:id` for a product with `use_item_measurements = true`, `weight_value = null`, and `weight_unit = "kg"`
- **THEN** the Product detail metadata summary card displays a `Default Unit` tile showing `kg`

#### Scenario: Displaying per-count unit prices in Price History and variant measurements
- **WHEN** a product or variant has a `count` measurement (e.g., `12 ct`) and recorded item prices on `/products/:id`
- **THEN** variant badges display the formatted count measurement (`12 ct`) and Price History summary/entries format normalized unit prices per count (e.g., `$0.25 / ct`) cleanly on both desktop and mobile viewports

#### Scenario: Displaying and adjusting an item's variant on the Product detail page
- **WHEN** a user views an in-stock item on a Product detail page
- **THEN** item `#id` numbers are omitted, the item displays its attached variant first in larger neutral text followed by its full location path in smaller muted text (mobile card) or in the `Location` column (desktop table) with no `"Variant:"` or `"Location:"` prefixes (falling back to location or measurement pill when no variant is attached), and selecting the item or choosing `Edit` from its `...` menu allows changing or clearing its variant in the unified item edit modal

#### Scenario: Product header shows next-due item location instead of default location
- **WHEN** a user views a Product detail page with a long product name and/or long category hierarchy
- **THEN** the header renders the full product name and category path wrapping cleanly across multiple lines without truncation ellipses, and omits location (both default location and next-due item location) from the header subtitle since each item in stock displays its own location below

#### Scenario: Displaying rolling-average default due days as ~X
- **WHEN** a user views `/products/:id` for a product with `use_average_for_due_date = true`, `disable_due_date = false`, and `calculated_due_days = 14`
- **THEN** the `Default Due Days` metadata tile displays `~14` (and displays `—` when no qualifying purchase history exists yet)

#### Scenario: Displaying human-readable Label Mode on Product detail page
- **WHEN** `printers_enabled` is `true` and a user views `/products/:id` for a product with `label_print_mode = "per_item"`
- **THEN** the `Label Mode` metadata tile displays `One label per item` instead of `per_item`

#### Scenario: Omitting Label Mode tile and Reprint Labels action when no printers are configured
- **WHEN** `printers_enabled` is `false` and a user views `/products/:id` (and selects one or more items)
- **THEN** the `Label Mode` metadata tile is omitted from the metadata summary grid and `Reprint Labels` is omitted from the bulk `More` menu while `More` remains available with `Mark Spoiled` and `Delete Item`

#### Scenario: Pressing Escape closes product detail modals without leaving the page
- **WHEN** the Add Item, Item Edit, or Variant modal is open on `/products/:id` and the user presses `Escape`
- **THEN** the active modal closes and the user remains on `/products/:id`

### Requirement: Collapsible optional measurement editor on product form
The Product create and edit form (and inline product creation in `Scan -> Purchase`) SHALL provide a **Variable measurement per item** (`use_item_measurements`) toggle alongside a tucked-away, expandable `Measurement (Optional)` section allowing users to set, adjust, or clear a product's unit type (`volume`, `weight`, `length`, or `count`) and unit (including `ct` for `count`) without cluttering the default form layout. When `use_item_measurements` is enabled, the product measurement editor SHALL act as an optional **Default Unit** picker (`type` + `unit`) without requiring a numeric value, and toggling **Variable measurement per item** ON SHALL clear any previously entered numeric value from the product measurement draft so a hidden value is never submitted. In `Scan -> Purchase`, inline product creation SHALL immediately reveal the per-item measurement input and `Unit` price mode in the same form.

#### Scenario: Editing a product's measurement
- **WHEN** a user opens the Product create or edit form with `use_item_measurements` unchecked, expands `Measurement (Optional)`, enters a measurement value and unit, and saves
- **THEN** the measurement is persisted on the product via the products API and displayed when the product is viewed or re-edited

#### Scenario: Enabling variable measurement per item with a default unit on Product form
- **WHEN** a user opens `/products/new` or `/products/:id/edit`, enables **Variable measurement per item**, selects `Weight` and `lb` (without a fixed value), and saves
- **THEN** the UI sends `use_item_measurements: true`, `weight_unit: "lb"`, and `weight_value: null` to `POST /api/products` or `PATCH /api/products/:id`

#### Scenario: Enabling Variable measurement per item clears a previously entered value
- **WHEN** a user enters `500` and `g` in `Measurement (Optional)` on `/products/new`, `/products/:id/edit`, or inline `Scan -> Purchase` product creation, then toggles **Variable measurement per item** ON, and saves
- **THEN** the hidden numeric value is cleared so the submitted product payload sends `weight_value: null` and `weight_unit: "g"`

#### Scenario: Creating a variable-measurement product inline in Scan -> Purchase
- **WHEN** a user creates a new product inside `Scan -> Purchase`, enables **Variable measurement per item**, picks default unit `Weight / lb`, enters `1.44` for the item measurement and `1.99` in `Unit` price mode, and submits
- **THEN** the form creates the product with `use_item_measurements: true` and `weight_unit: "lb"` and records the purchased/cart item with `weight_value: 1.44, weight_unit: "lb"` and `price_cents = 287` in a single submission

#### Scenario: Selecting Count measurement auto-selects ct and persists across forms
- **WHEN** a user expands `Measurement (Optional)` on a product, variant, or purchase form and selects `Count`
- **THEN** the unit selector defaults to `ct`, entering a numeric value (such as `12`) renders the `12 ct` summary badge and submits `count_value: 12` and `count_unit: "ct"` (or `variant_count_value` / `variant_count_unit` in purchase/cart payloads)

#### Scenario: Clearing a product's measurement
- **WHEN** a user edits a product that has an existing measurement, sets the measurement type to `None` (or clears the value when `use_item_measurements` is disabled), and saves
- **THEN** the product's measurement fields are cleared on save
