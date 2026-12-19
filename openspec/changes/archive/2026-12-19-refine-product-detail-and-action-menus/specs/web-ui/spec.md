# Spec Delta

## MODIFIED Requirements

### Requirement: Product detail view and bulk item management
The Product detail view SHALL display product metadata (default measurement when set, `~X` rolling-average due days, and human-readable `Label Mode` when a printer is configured), a header showing the wrapping product name and wrapping category subtitle (omitting location from the header), header actions (`Add to List` / `On List`, neutral secondary `Edit`, and a `[...]` `ActionMenu` with `Print Label` when a printer is configured and divider-separated rose `Delete Product`), variants and barcodes (with collapsible inline Add Barcode forms behind `+ Add barcode` and variant `Edit`/`Delete` inside each card's `ActionMenu`), a primary solid-indigo **`Add Item`** button in the `Items in Stock` header, and a list of `Item` records (5-column desktop table and compact mobile cards; Variant then Location, omitting `#id`) with a quiet neutral inline **`Consume`** button and a grouped `[...]` `ActionMenu` (`Open` when unopened, `Edit`, `Mark Spoiled` | `Print Label` when a printer is configured | destructive rose `Delete Item`). Clicking **`Add Item`** SHALL open a product-scoped purchase modal reusing the shared purchase form (without a top barcode scanner strip, pre-mapped to the current product with variant selection readily accessible, and labeling price entry as `Item Price` / `Total Price`) that submits via `POST /api/workflows/purchase` and closes immediately on save. Selecting one or more items SHALL display a sticky floating bottom bulk bar on desktop (`>= 1024px`) and replace the mobile bottom navigation dock (`< 1024px`) with **`Clear (N)`**, primary **`Consume`** (`amber`), primary **`Edit`** (`indigo`), and **`More`** (`Mark Spoiled`, `Open` when any selected item is unopened, `Reprint Labels` when a printer is configured, plus `Select all` / `Deselect all` on mobile, followed by a horizontal divider and destructive rose **`Delete Item`**). Clicking **`Edit`** on one item (via its `ActionMenu`) or on a multi-item selection (via the bulk bar) SHALL open a unified item edit modal supporting all item fields (`Variant`, `Location`, `Purchased Date`, `Opened Date`, `Due Date`, `Store`, `Item Price` in single/each mode and `Total Price` in bulk `Total` mode, and `Notes`), leaving untouched fields unchanged when editing multiple items and closing on `Escape` without navigating away from the page, while reserving `Unit Price` strictly for normalized measurement pricing in Price History.

#### Scenario: Adding items via the product-scoped Add Item modal
- **WHEN** a user clicks `Add Item` on `/products/:id`
- **THEN** a modal dialog opens containing the shared purchase form pre-mapped to the current product (without a top barcode scanner strip, with its existing variant selector accessible when variants exist, default location, auto-calculated due date, and `Item Price` / `Total Price` entry)
- **AND** submitting the form sends `POST /api/workflows/purchase`, handles any returned label PDFs or print warnings, refreshes the product detail view, and closes the modal immediately

#### Scenario: Bulk transfer of selected items
- **WHEN** a user selects multiple unconsumed items on a Product detail page, opens `Edit` in the floating bulk bar or mobile dock, chooses a target `Location`, and saves
- **THEN** the system sends `POST /api/items/bulk` (`action: "update"`) with the selected `location_id`, updates all selected items to the target location (applying freeze/thaw due-date rules unless `Due Date` was explicitly set), and refreshes the UI immediately without a full page reload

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

### Requirement: Categories and locations management views
The web application SHALL provide views to create, edit, nest, and delete `Category` and `Location` trees, including renaming categories and locations, changing or clearing their parent via the hierarchical drill-down selector (excluding the edited node and its descendants from valid parent choices), toggling `is_freezer` on locations, and—when at least one printer is configured—triggering a location QR label print from the Locations list or Location detail view. On `/locations` and `/categories` tree rows, primary domain actions (`Audit` on populated locations, `Fields` on categories) SHALL remain inline while `Edit`, `Print Location Label` (on `/locations` when `printers_enabled` is `true`), and divider-separated destructive rose `Delete` are grouped inside a shared `[...]` `ActionMenu`. On `/locations/:id`, the header SHALL use **`Audit`** as the single primary solid-indigo CTA and render `Edit` and (when `printers_enabled` is `true`) `Print Location Label` as quiet neutral secondary buttons. On `/shopping/stores`, each store card SHALL group `Edit` and divider-separated destructive rose `Delete` inside a shared `[...]` `ActionMenu`. On `/locations` and `/locations/:id`, the UI SHALL also surface location audit freshness without nagging about undated items:
- Locations with `last_audited_at` set SHALL display when they were last audited (`Audited today` or `Audited Xd ago`); locations with `last_audited_at = null` SHALL display `Never audited` only when `item_count > 0` (omitting `Never audited` on empty container locations).
- When `audit_interval_days > 0`, locations with `item_count > 0` whose `last_audited_at` is `null` or older than `audit_interval_days` SHALL display a subtle overdue-audit badge, and `/locations` SHALL show a compact top callout summarizing how many populated locations are due for an audit. When `audit_interval_days === 0` or zero populated locations are overdue, overdue badges and the top callout SHALL be hidden.
- Populated locations (`item_count > 0`, or on `/locations/:id`) SHALL provide a direct **Audit** action that opens the Scanner in `Audit` mode pre-selected to that location.
- Inventory status tabs (`In Stock`, `Due Soon`, `Overdue`, `All`) SHALL remain unchanged without adding undated/"ghost item" filters or alerts.

#### Scenario: Printing a location label from the UI
- **WHEN** `printers_enabled` is `true` and a user clicks `Print Location Label` on a Location detail view (or opens a location row's `...` menu on `/locations` and chooses `Print Label`)
- **THEN** the application triggers a `location` label print and displays confirmation or any printer warning

#### Scenario: Omitting location print buttons when no printers are configured
- **WHEN** `printers_enabled` is `false` and a user views `/locations` or `/locations/:id`
- **THEN** `Print Label` is omitted from location row `...` menus on `/locations` and the `Print Location Label` header button is omitted on `/locations/:id`

#### Scenario: Location detail header uses Audit as the sole primary CTA
- **WHEN** `printers_enabled` is `true` and a user views `/locations/:id`
- **THEN** `Audit` renders as the solid indigo primary button while `Edit` and `Print Location Label` render as quiet neutral secondary buttons

#### Scenario: Stores list groups Edit and Delete in shared ActionMenu
- **WHEN** a user views `/shopping/stores` and opens a store card's `...` menu
- **THEN** `Edit` renders above a plain hairline divider and destructive rose `Delete` without repeating inline `Edit` and red `Delete` buttons on every card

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
- **WHEN** a user opens a category row's `...` menu on `/categories`, chooses `Edit`, updates its name and/or changes its parent (including selecting `Top-level` to clear the parent), and saves
- **THEN** the application sends `PATCH /api/categories/{id}` with the updated `name` and `parent_id`, exits edit mode, and refreshes the category list, sidebar tree, and product views with the updated name and hierarchy

#### Scenario: Editing a location inline on the Locations page
- **WHEN** a user opens a location row's `...` menu on `/locations`, chooses `Edit`, updates its name, changes or clears its parent, and/or toggles the `Freezer` checkbox, and saves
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

### Requirement: Consistent bulk action bar and overflow menu system
The web application SHALL provide a shared, reusable `ActionMenu` overflow component used consistently across both bulk action bars (`ProductsBulkBar`, `ItemsBulkBar` via `BulkActionBar`) and single-entity header/row/card overflow menus (Product Detail header, items, and variants; Locations and Categories tree rows; Stores cards). On desktop (`>= 1024px`), `ActionMenu` SHALL render a `w-48` adaptive popover (rendered outside scroll-container clipping bounds such as `overflow-x-auto` tables) that opens upward or downward based on available space inside `#main-content` (constraining height with internal scrolling on very short viewports) and closes on `Escape` or outside click. On mobile/tablet (`< 1024px`), `ActionMenu` SHALL render an upward bottom sheet with a clear title header and close button, dismissing on backdrop click or `Escape`.

Product list bulk actions (`ProductsBulkBar`) and product detail bulk item actions (`ItemsBulkBar`) SHALL share a unified bulk action bar shell: a sticky floating bar with uniform `h-8` controls and the shared `w-48` adaptive `More` popover on desktop (`>= 1024px`) that opens upward (`bottom-full`) when sufficient space exists above the trigger inside `#main-content`, flips downward (`top-full`) when space above is insufficient and more space exists below (preventing clipping by the top header on short lists), plus a 4-slot bottom dock takeover (`Clear (N)`, primary tiles, `More`) with an upward `More` action sheet (`Select all` / `Deselect all` plus grouped overflow actions) on mobile/tablet (`< 1024px`).

Overflow menus (both desktop popovers and mobile sheets) SHALL separate logical action domains with plain horizontal hairline dividers (without section header text), rendering dividers only between non-empty visible groups:
- On product lists bulk bar: Stock (`Consume All`, `Mark Spoiled`) | Shopping (`Add to Cart`, `Add to List`, `Remove from List`) | Catalog (`Merge`, `Reclassify`) | Destructive (`Delete Product`).
- On product detail bulk bar: Stock (`Open`, `Mark Spoiled`) | Labels (`Reprint Labels`) | Destructive (`Delete Item`).
- On product detail single item: Stock (`Open`, `Edit`, `Mark Spoiled`) | Labels (`Print Label`) | Destructive (`Delete Item`).
- On product detail header: Labels (`Print Label`) | Destructive (`Delete Product`).
- On product detail variant cards: Manage (`Edit Variant`) | Destructive (`Delete Variant`).
- On Locations and Categories rows: Manage (`Edit`), Labels (`Print Label` on Locations when enabled) | Destructive (`Delete`).
- On Stores cards: Manage (`Edit`) | Destructive (`Delete`).

All non-destructive overflow icons SHALL use muted neutral slate styling (`text-slate-500 dark:text-slate-400`), reserving saturated semantic color for primary bar/dock buttons and rose styling exclusively for destructive `Delete` actions.

`Consume All` in product list overflow menus SHALL use the `PackageMinus` icon and SHALL be displayed only when at least one selected product has `in_stock_count > 1` (hiding it when every selected product has `in_stock_count <= 1`, since primary `Consume` already depletes single-unit selections).

Mobile upward sheet headers SHALL display entity-accurate copy (`"Actions for N selected product(s)"` on product lists; `"Actions for N selected item(s)"` on product detail; and contextual titles on single-entity menus), product list bulk actions SHALL use `"Add to List"` consistently across the primary bar and `More` overflow, and bulk operation errors on `ProductsPage` SHALL render in a dismissible floating bottom error toast matching `quickConsumeError` and `ProductDetailPage` rather than an inline top-of-page banner.

#### Scenario: Grouped overflow dividers render only between non-empty domain groups
- **WHEN** a user selects two or more in-stock products (with at least one having `in_stock_count > 1`, an LLM configured, and shopping actions available) and opens `More` on the product list bulk bar
- **THEN** the `More` menu renders plain horizontal dividers separating the Stock group (`Consume All`, `Mark Spoiled`), Shopping group (`Add to List` / `Add to Cart` / `Remove from List`), Catalog group (`Merge`, `Reclassify`), and Destructive group (`Delete Product`) without section header labels
- **AND** when an optional group has zero visible actions (for example, 1 product selected without LLM configured), no empty, leading, or duplicate dividers are rendered

#### Scenario: Neutral overflow icon styling reserves color for primary controls and destructive Delete
- **WHEN** a user opens `More` or a `...` `ActionMenu` in either the desktop popover or mobile upward sheet
- **THEN** every non-destructive menu item renders a muted neutral slate icon (`text-slate-500 dark:text-slate-400`) while `Delete` actions render in destructive rose styling

#### Scenario: Consume All is hidden when all selected products have at most 1 unit in stock
- **WHEN** a user selects one product with `in_stock_count: 1`, or multiple products that each have `in_stock_count: 1`, on an inventory product list and opens `More`
- **THEN** `Consume All` is not rendered in the `More` menu or mobile sheet while `Mark Spoiled` remains visible
- **AND** when at least one selected product has `in_stock_count > 1`, `Consume All` renders at the top of the Stock group with a `PackageMinus` icon

#### Scenario: Entity-accurate mobile sheet header and consistent Add to List label
- **WHEN** a user selects 2 products on an inventory list in a mobile viewport (`< 1024px`) and opens `More`
- **THEN** the mobile sheet header reads `"Actions for 2 selected products"` and any overflow shopping-list add action reads `"Add to List"` (matching the primary bar)
- **AND** when a user selects 2 items on `/products/:id` in a mobile viewport and opens `More`, the mobile sheet header reads `"Actions for 2 selected items"`

#### Scenario: Bulk errors on ProductsPage render in a dismissible floating bottom error toast
- **WHEN** a bulk action on `ProductsPage` fails partially or completely
- **THEN** the error message appears in a dismissible floating bottom error toast (`role="alert"`) matching `ProductDetailPage` rather than an inline top-of-page banner, and clicking its close button dismisses it

#### Scenario: Desktop More popover flips downward when near the top header on short lists
- **WHEN** a user selects a product on a short product list (or an item on a short product detail page) where the sticky bulk bar sits close to the top `<header>` inside `#main-content` and opens `More`
- **THEN** the `More` popover flips below the trigger (`top-full`) instead of clipping behind the header, while longer lists where space above is sufficient continue to open upward (`bottom-full`)

#### Scenario: Single-entity ActionMenu dismisses on Escape and outside click
- **WHEN** a user opens any `ActionMenu` popover (desktop) or bottom sheet (mobile) and presses `Escape` or clicks outside / on the backdrop
- **THEN** the menu closes cleanly without navigating away or triggering any menu action
