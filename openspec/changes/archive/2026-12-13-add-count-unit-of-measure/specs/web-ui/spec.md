# Spec Delta

## MODIFIED Requirements

### Requirement: Product detail view and bulk item management
The Product detail view SHALL display product metadata (default measurement when set, `~X` rolling-average due days, and human-readable `Label Mode` when a printer is configured), a header showing the wrapping product name and wrapping category subtitle (omitting location from the header), variants, barcodes, header actions, an **`Add Item`** button in the `Items in Stock` header, and a list of `Item` records (Variant then Location, omitting `#id`) with single-item actions (`Open` when unopened, `Consume`, `Edit`, `Print` when a printer is configured). Clicking **`Add Item`** SHALL open a product-scoped purchase modal reusing the shared purchase form (without a top barcode scanner strip, pre-mapped to the current product with variant selection readily accessible) that submits via `POST /api/workflows/purchase` and closes immediately on save. Selecting one or more items SHALL display a sticky floating bottom bulk bar on desktop (`>= 1024px`) and replace the mobile bottom navigation dock (`< 1024px`) with **`Clear (N)`**, primary **`Consume`** (`amber`), primary **`Edit`** (`indigo`), and **`More`** (`Mark Spoiled`, `Open` when any selected item is unopened, `Reprint Labels` when a printer is configured, plus `Select all` / `Deselect all` on mobile, followed by a horizontal divider and destructive rose **`Delete Item`**). Clicking **`Edit`** on one item or on a multi-item selection SHALL open a unified item edit modal supporting all item fields (`Variant`, `Location`, `Purchased Date`, `Opened Date`, `Due Date`, `Store`, `Price` with `Each | Total` mode for multiple items, and `Notes`), leaving untouched fields unchanged when editing multiple items and closing on `Escape` without navigating away from the page.

#### Scenario: Adding items via the product-scoped Add Item modal
- **WHEN** a user clicks `Add Item` on `/products/:id`
- **THEN** a modal dialog opens containing the shared purchase form pre-mapped to the current product (without a top barcode scanner strip, with its existing variant selector accessible when variants exist, default location, and auto-calculated due date)
- **AND** submitting the form sends `POST /api/workflows/purchase`, handles any returned label PDFs or print warnings, refreshes the product detail view, and closes the modal immediately

#### Scenario: Bulk transfer of selected items
- **WHEN** a user selects multiple unconsumed items on a Product detail page, opens `Edit` in the floating bulk bar or mobile dock, chooses a target `Location`, and saves
- **THEN** the system sends `POST /api/items/bulk` (`action: "update"`) with the selected `location_id`, updates all selected items to the target location (applying freeze/thaw due-date rules unless `Due Date` was explicitly set), and refreshes the UI immediately without a full page reload

#### Scenario: Bulk item action controls render at uniform height
- **WHEN** a user selects one or more unconsumed items on a Product detail page
- **THEN** desktop (`>= 1024px`) renders a sticky bottom floating bulk bar whose interactive controls (`Clear`, `Consume` in `amber`, `Edit` in `indigo`, and `More`) share a uniform `h-8` height and aligned vertical centers, while mobile/tablet (`< 1024px`) replaces the bottom `Scan` dock with `Clear (N)`, `Consume`, `Edit`, and `More` (opening an upward sheet with `Select all` / `Deselect all`, secondary actions, and divider-separated `Delete Item`)

#### Scenario: Mass editing selected items across multiple fields
- **WHEN** a user selects multiple items on `/products/:id`, clicks `Edit` in the bulk bar/dock, modifies `Location`, `Store`, `Price` (in `Each` or `Total` mode), `Purchased Date`, `Opened Date`, `Due Date`, or `Notes`, and saves
- **THEN** only modified or explicitly cleared fields are sent via `POST /api/items/bulk` (`action: "update"`), untouched fields on each item remain unchanged, and the UI refreshes immediately without a full page reload

#### Scenario: Bulk deleting selected items from Product detail More overflow
- **WHEN** a user selects one or more items on `/products/:id`, opens `More` on the desktop floating bulk bar or mobile bottom dock sheet, and clicks `Delete Item` (styled in rose below a horizontal divider matching `Delete Product`)
- **THEN** the UI presents a confirmation prompt matching `Delete Product` (`Delete N selected item(s)?`), sending `DELETE /api/items/:id` for each selected item when confirmed, clearing the selection, and refreshing the product detail view immediately (or leaving selection and items unchanged if canceled)

#### Scenario: Displaying product default measurement
- **WHEN** a product has a volume, weight, length, or count measurement configured
- **THEN** the Product detail view metadata summary displays the formatted measurement (e.g., `67.63 fl oz` or `12 ct`)

#### Scenario: Displaying per-count unit prices in Price History and variant measurements
- **WHEN** a product or variant has a `count` measurement (e.g., `12 ct`) and recorded item prices on `/products/:id`
- **THEN** variant badges display the formatted count measurement (`12 ct`) and Price History summary/entries format normalized unit prices per count (e.g., `$0.25 / ct`) cleanly on both desktop and mobile viewports

#### Scenario: Displaying and adjusting an item's variant on the Product detail page
- **WHEN** a user views an in-stock item on a Product detail page
- **THEN** item `#id` numbers are omitted, the item displays its attached variant first in larger neutral text followed by its full location path in smaller muted text with no `"Variant:"` or `"Location:"` prefixes (falling back to location on the primary line when no variant is attached), and selecting the item or clicking `Edit` allows changing or clearing its variant in the unified item edit modal

#### Scenario: Product header shows next-due item location instead of default location
- **WHEN** a user views a Product detail page with a long product name and/or long category hierarchy
- **THEN** the header renders the full product name and category path wrapping cleanly across multiple lines without truncation ellipses, and omits location (both default location and next-due item location) from the header subtitle since each item in stock displays its own location below

#### Scenario: Displaying rolling-average default due days as ~X
- **WHEN** a user views `/products/:id` for a product with `use_average_for_due_date = true` and `calculated_due_days = 14`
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
The Product create and edit form SHALL provide a tucked-away, expandable `Measurement (Optional)` section allowing users to set, adjust, or clear a product's unit type (`volume`, `weight`, `length`, or `count`), numeric value, and unit (including `ct` for `count`) without cluttering the default form layout.

#### Scenario: Editing a product's measurement
- **WHEN** a user opens the Product create or edit form, expands `Measurement (Optional)`, enters a measurement value and unit, and saves
- **THEN** the measurement is persisted on the product via the products API and displayed when the product is viewed or re-edited

#### Scenario: Selecting Count measurement auto-selects ct and persists across forms
- **WHEN** a user expands `Measurement (Optional)` on a product, variant, or purchase form and selects `Count`
- **THEN** the unit selector defaults to `ct`, entering a numeric value (such as `12`) renders the `12 ct` summary badge and submits `count_value: 12` and `count_unit: "ct"` (or `variant_count_value` / `variant_count_unit` in purchase/cart payloads)

#### Scenario: Clearing a product's measurement
- **WHEN** a user edits a product that has an existing measurement, sets the measurement type to `None` (or clears the value), and saves
- **THEN** the product's measurement fields are cleared on save
