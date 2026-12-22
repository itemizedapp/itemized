# Spec Delta

## MODIFIED Requirements

### Requirement: Product detail view and bulk item management
The Product detail view SHALL display product metadata (default measurement when set, `~X` rolling-average due days or fixed `default_due_days` omitted when `product.disable_due_date` is `true`, and human-readable `Label Mode` when a printer is configured), a header showing the wrapping product name and wrapping category subtitle (omitting location from the header), header actions (`Add to List` / `On List`, neutral secondary `Edit`, and a `[...]` `ActionMenu` with `Print Label` when a printer is configured and divider-separated rose `Delete Product`), variants and barcodes (with collapsible inline Add Barcode forms behind `+ Add barcode` and variant `Edit`/`Delete` inside each card's `ActionMenu`), a primary solid-indigo **`Add Item`** button in the `Items in Stock` header, and a list of `Item` records (5-column desktop table—or 4 data columns omitting `Due` when `product.disable_due_date` is `true`—and compact mobile cards; Variant then Location, omitting `#id`) with a quiet neutral inline **`Consume`** button and a grouped `[...]` `ActionMenu` (`Open` when unopened, `Edit`, `Mark Spoiled` | `Print Label` when a printer is configured | destructive rose `Delete Item`). Clicking **`Add Item`** SHALL open a product-scoped purchase modal reusing the shared purchase form (without a top barcode scanner strip, pre-mapped to the current product with variant selection readily accessible, hiding `Due Date` when `product.disable_due_date` is `true`, and labeling price entry as `Item Price` / `Total Price`) that submits via `POST /api/workflows/purchase` and closes immediately on save. Selecting one or more items SHALL display a sticky floating bottom bulk bar on desktop (`>= 1024px`) and replace the mobile bottom navigation dock (`< 1024px`) with **`Clear (N)`**, primary **`Consume`** (`amber`), primary **`Edit`** (`indigo`), and **`More`** (`Mark Spoiled`, `Open` when any selected item is unopened, `Reprint Labels` when a printer is configured, plus `Select all` / `Deselect all` on mobile, followed by a horizontal divider and destructive rose **`Delete Item`**). Clicking **`Edit`** on one item (via its `ActionMenu`) or on a multi-item selection (via the bulk bar) SHALL open a unified item edit modal supporting item fields (`Variant`, `Location`, `Purchased Date`, `Opened Date`, `Due Date` omitted when `product.disable_due_date` is `true`, `Store`, `Item Price` in single/each mode and `Total Price` in bulk `Total` mode, and `Notes`), leaving untouched fields unchanged when editing multiple items and closing on `Escape` without navigating away from the page, while reserving `Unit Price` strictly for normalized measurement pricing in Price History.

#### Scenario: Adding items via the product-scoped Add Item modal
- **WHEN** a user clicks `Add Item` on `/products/:id`
- **THEN** a modal dialog opens containing the shared purchase form pre-mapped to the current product (without a top barcode scanner strip, with its existing variant selector accessible when variants exist, default location, auto-calculated due date when `disable_due_date` is `false`, and `Item Price` / `Total Price` entry)
- **AND** submitting the form sends `POST /api/workflows/purchase`, handles any returned label PDFs or print warnings, refreshes the product detail view, and closes the modal immediately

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
- **THEN** desktop (`>= 1024px`) renders a sticky bottom floating bulk bar whose interactive controls (`Clear`, `Consume` in `amber`, `Edit` in `indigo`, and `More`) share a uniform `h-8` height and aligned vertical centers, while mobile/tablet (`< 1024px`) replaces the bottom `Scan` dock with `Clear (N)`, `Consume`, `Edit`, and `More` (opening an upward sheet with `Select all` / `Deselect all`, secondary actions, and divider-separated `Delete Item`)

#### Scenario: Mass editing selected items across multiple fields
- **WHEN** a user selects multiple items on `/products/:id`, clicks `Edit` in the bulk bar/dock, modifies `Location`, `Store`, `Item Price` (in `Each` mode) or `Total Price` (in `Total` mode), `Purchased Date`, `Opened Date`, `Due Date`, or `Notes`, and saves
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

## REMOVED Requirements

### Requirement: Rolling-average due-days default and manual input lock
**Reason**: Replaced by the grouped **Due Date Tracking** card on the Product form and compact inline controls in `PurchaseItemForm`, which unify the `Track due dates` opt-out toggle, 3-way `Rolling average` / `Fixed days` / `Manual` purchase default selector, and collapsible lifecycle overrides.
**Migration**: Use the `Due Date Tracking card and inline due-date controls` requirement.

## ADDED Requirements

### Requirement: Due Date Tracking card and inline due-date controls
The Product create and edit form (`/products/new` and `/products/:id/edit`) SHALL group all due-date controls into a single **Due Date Tracking** card with a master **Track due dates** toggle (ON by default for new products; mapping to `!disable_due_date`). When **Track due dates** is OFF, the card SHALL collapse to a single row explaining that due dates are disabled while non-destructively preserving any previously configured default mode and day overrides in form state on save. When **Track due dates** is ON, the card SHALL present a 3-way **Default on purchase** selector (`Rolling average`, `Fixed days`, `Manual`)—defaulting to `Rolling average` on new products and revealing the manual `Due Days` numeric input only when `Fixed days` is selected—alongside a collapsible **Lifecycle rules (On Open, Freeze, Thaw)** drawer that starts collapsed with a concise summary when all three overrides are empty and auto-expands when any override is set. Inline product creation in `PurchaseItemForm` SHALL provide a compact **Track due dates** toggle and 3-way mode selector (`Rolling avg`, `Fixed`, `Manual`, revealing `Due Days` when `Fixed`) that immediately hides the item `Due Date` field below it when turned OFF.

#### Scenario: Creating a new product defaults Track due dates ON and Rolling average selected
- **WHEN** a user opens `/products/new` (or creates a new product in Purchase mode)
- **THEN** `Track due dates` is ON, `Rolling average` is selected by default, and the manual `Due Days` input is hidden until the user selects `Fixed days` (and on `/products/new`, `Lifecycle rules (On Open, Freeze, Thaw)` starts collapsed showing `None set`)

#### Scenario: Selecting Fixed days reveals manual Due Days input
- **WHEN** a user selects `Fixed days` in the **Due Date Tracking** card on the Product form and enters `14`
- **THEN** the `Due Days` input is visible and saving submits `use_average_for_due_date: false`, `default_due_days: 14`, and `disable_due_date: false`

#### Scenario: Selecting Manual clears automatic default on purchase
- **WHEN** a user selects `Manual` in the **Due Date Tracking** card and saves
- **THEN** saving submits `use_average_for_due_date: false`, `default_due_days: null`, and `disable_due_date: false`

#### Scenario: Editing a product with lifecycle overrides auto-expands Lifecycle rules
- **WHEN** a user opens `/products/:id/edit` for a product with `default_due_days_on_open`, `default_due_days_on_freeze`, or `default_due_days_on_thaw` set
- **THEN** the `Lifecycle rules (On Open, Freeze, Thaw)` drawer is automatically expanded showing the saved values

#### Scenario: Turning Track due dates OFF collapses card without wiping saved rules
- **WHEN** a user edits a product that has `default_due_days = 14` and `default_due_days_on_freeze = 90`, toggles `Track due dates` OFF, and saves
- **THEN** the card collapses to a single row while `Track due dates` is OFF
- **AND** the save request submits `disable_due_date: true` while preserving `default_due_days: 14` and `default_due_days_on_freeze: 90` in the payload

#### Scenario: Compact inline toggle hides item Due Date immediately
- **WHEN** a user is creating a new product inline inside `PurchaseItemForm` and turns `Track due dates` OFF
- **THEN** the inline due-mode controls and the item `Due Date` field below them are immediately hidden
