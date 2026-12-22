# Spec Delta

## MODIFIED Requirements

### Requirement: Categories and locations management views
The web application SHALL provide views to create, edit, nest, filter, and delete `Category` and `Location` trees, including renaming categories and locations, changing or clearing their parent via the hierarchical drill-down selector (excluding the edited node and its descendants from valid parent choices), toggling `is_freezer` on locations, and—when at least one printer is configured—triggering a location QR label print from the Locations list or Location detail view.

On `/categories` and `/locations`:
- The page SHALL display a top toolbar with a live filter input (`Filter categories...` / `Filter locations...`, keeping matching nodes and their ancestor rows visible to preserve tree indentation and hierarchy context, plus an empty-filter state with a clear action) paired with a primary solid-indigo **`+ New Category`** / **`+ New Location`** button (matching `ProductsPage` and `StoreLayoutsPage`).
- When zero categories or locations exist, the page SHALL render a dashed empty state offering both the **`+ New ...`** button and the 1-click starter taxonomy load action.
- Creating and editing categories and locations SHALL use responsive `ModalBackdrop` dialogs (bottom sheet on mobile, centered card on desktop) with `Escape` and backdrop dismissal and inline `role="alert"` API error display. Create mode SHALL include a **`Save & Add Another`** action alongside `Cancel` and `Create` that persists the new node, retains the selected parent (and `is_freezer` state for locations), clears and refocuses the name input, and displays a brief confirmation message.
- Every category and location tree row SHALL include a quiet inline `+` button (`Add child`) that opens the Create modal pre-selected to that node as parent (and pre-checking `Freezer` when the parent location has `is_freezer: true`, remaining editable).
- On `/locations` rows, `Audit` (on populated locations) SHALL remain inline while `Edit`, `Print Label` (when `printers_enabled` is `true`), and divider-separated destructive rose `Delete` are grouped inside a shared `[...]` `ActionMenu`. On `/categories` rows, `Edit` and `Custom Fields` (above a hairline divider and destructive rose `Delete`) SHALL be grouped inside a shared `[...]` `ActionMenu` without an inline `Fields` button.
- Deleting a category or location from `/categories`, `/locations`, or `/locations/:id` SHALL require confirmation via a `ModalBackdrop` dialog that surfaces API errors (such as `409 Conflict` when in use by products) inside the dialog rather than failing silently.

On `/locations/:id`:
- The header SHALL include a back link (`ArrowLeft`) to `/locations`, display the location short `name` with a parent path breadcrumb subtitle (plus freezer indicator and audit freshness status), use **`Audit`** as the single primary solid-indigo CTA, render `Edit` as a quiet neutral secondary button opening the shared Location modal, and group `Add Sub-location`, `Print Label` (when `printers_enabled` is `true`), and divider-separated destructive rose `Delete Location` (opening the delete confirmation modal and redirecting to `/locations` on success) inside a shared `[...]` `ActionMenu`.
- Above the stored items list, the view SHALL display a **`Sub-locations`** card listing direct child locations (clickable links to `/locations/:childId`, with freezer icon and item count) and an **`+ Add Sub-location`** action that opens the Location Create modal pre-filled with this location as parent (and pre-checking `Freezer` when this location is a freezer).

On `/shopping/stores`, each store card SHALL group `Edit` and divider-separated destructive rose `Delete` inside a shared `[...]` `ActionMenu`.

On `/locations` and `/locations/:id`, the UI SHALL also surface location audit freshness without nagging about undated items:
- Locations with `last_audited_at` set SHALL display when they were last audited (`Audited today` or `Audited Xd ago`); locations with `last_audited_at = null` SHALL display `Never audited` only when `item_count > 0` (omitting `Never audited` on empty container locations).
- When `audit_interval_days > 0`, locations with `item_count > 0` whose `last_audited_at` is `null` or older than `audit_interval_days` SHALL display a subtle overdue-audit badge, and `/locations` SHALL show a compact top callout summarizing how many populated locations are due for an audit. When `audit_interval_days === 0` or zero populated locations are overdue, overdue badges and the top callout SHALL be hidden.
- Populated locations (`item_count > 0`, or on `/locations/:id`) SHALL provide a direct **Audit** action that opens the Scanner in `Audit` mode pre-selected to that location.
- Inventory status tabs (`In Stock`, `Due Soon`, `Overdue`, `All`) SHALL remain unchanged without adding undated/"ghost item" filters or alerts.

#### Scenario: Creating a category or location via modal and Save & Add Another
- **WHEN** a user clicks `+ New Location` on `/locations`, selects `Kitchen` as parent, enters `"Fridge"`, and clicks `Save & Add Another`
- **THEN** the app sends `POST /api/locations` with `name: "Fridge"` and `parent_id` for `Kitchen`, refreshes the location tree and sidebar, keeps `Kitchen` selected as parent (and retains the freezer toggle state), clears and refocuses the name input, shows a confirmation message, and keeps the modal open for rapid sibling entry
- **AND** clicking `Create` after entering another name saves it and closes the modal

#### Scenario: Adding a child node in one tap from a tree row
- **WHEN** a user clicks the inline `+` button on a location row marked `is_freezer: true` (for example, `Chest Freezer`)
- **THEN** the Location Create modal opens with `Chest Freezer` pre-selected as `Parent` and the `Freezer` checkbox pre-checked (still editable)
- **AND** clicking the inline `+` button on a category row opens the Category Create modal with that category pre-selected as `Parent`

#### Scenario: Filtering taxonomy trees preserves ancestor context
- **WHEN** a user enters `"cheese"` into `Filter categories...` on `/categories` containing `Food > Dairy > Cheese` and `Beverages`
- **THEN** `Food`, `Dairy`, and `Cheese` remain visible in indented tree order (with non-matching ancestors muted) while `Beverages` is hidden
- **AND** when no nodes match the filter query, an empty-filter state offers a clear button to restore the full tree

#### Scenario: Printing a location label from the UI
- **WHEN** `printers_enabled` is `true` and a user opens the `...` menu on `/locations/:id` (or on a location row on `/locations`) and chooses `Print Label`
- **THEN** the application triggers a `location` label print and displays confirmation or any printer warning

#### Scenario: Omitting location print buttons when no printers are configured
- **WHEN** `printers_enabled` is `false` and a user views `/locations` or `/locations/:id`
- **THEN** `Print Label` is omitted from location row `...` menus on `/locations` and from the `...` menu on `/locations/:id`

#### Scenario: Location detail header uses Audit as the sole primary CTA
- **WHEN** a user views `/locations/:id` for a child location with `printers_enabled: true`
- **THEN** the header renders a back link to `/locations`, displays the short location name with its parent breadcrumb subtitle, renders `Audit` as the sole solid-indigo primary button, `Edit` as a quiet neutral secondary button opening the Location edit modal, and a `...` `ActionMenu` containing `Add Sub-location` and `Print Label` above a hairline divider and destructive rose `Delete Location`
- **AND** deleting the location via the confirmation modal navigates back to `/locations`

#### Scenario: Location detail displays Sub-locations card
- **WHEN** a user views `/locations/:id` for `Kitchen` which has direct children `Fridge` and `Pantry`
- **THEN** a `Sub-locations` card appears above `Items Stored Here` listing clickable links to `Fridge` and `Pantry` alongside an `+ Add Sub-location` button

#### Scenario: Confirming deletion and surfacing API conflict errors
- **WHEN** a user chooses `Delete` from a category or location `ActionMenu` (or `Delete Location` on `/locations/:id`)
- **THEN** a `ModalBackdrop` confirmation dialog opens naming the target without sending `DELETE` yet
- **AND** if the user confirms and the API returns an error (such as `409 Conflict` because products still reference it), the dialog remains open and displays the error message inline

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
- **WHEN** a user opens a category row's `...` menu on `/categories`, chooses `Edit`, updates its name and/or changes its parent (including selecting `Top-level` to clear the parent) in the edit modal, and saves
- **THEN** the application sends `PATCH /api/categories/{id}` with the updated `name` and `parent_id`, closes the modal, and refreshes the category list, sidebar tree, and product views with the updated name and hierarchy

#### Scenario: Editing a location inline on the Locations page
- **WHEN** a user opens a location row's `...` menu on `/locations`, chooses `Edit`, updates its name, changes or clears its parent, and/or toggles the `Freezer` checkbox in the edit modal, and saves
- **THEN** the application sends `PATCH /api/locations/{id}` with the updated `name`, `parent_id`, and `is_freezer`, closes the modal, and refreshes the location list, sidebar tree, and product views (showing or hiding the freezer indicator accordingly)

#### Scenario: Editing a location from the Location detail view
- **WHEN** a user clicks `Edit` on `/locations/:id`, updates the location's name, parent, or `Freezer` flag in the modal, and saves
- **THEN** the application sends `PATCH /api/locations/{id}`, closes the modal, and updates the Location detail header and cached location and product queries

#### Scenario: Preventing circular parent selection in the edit parent picker
- **WHEN** a user edits a category or location that has children or grandchildren and opens its parent selector
- **THEN** the edited node itself and all of its descendants are excluded from the selectable parent options (both in drill-down browsing and cross-hierarchy search)

#### Scenario: Canceling an edit or displaying an API validation error
- **WHEN** a user clicks `Cancel` (or presses `Escape` or clicks the backdrop) while editing a category or location in the modal
- **THEN** the modal closes without sending a request and the node remains unchanged
- **AND** if saving fails with an API error, the modal remains open and displays the error message inline

### Requirement: Consistent bulk action bar and overflow menu system
The web application SHALL provide a shared, reusable `ActionMenu` overflow component used consistently across both bulk action bars (`ProductsBulkBar`, `ItemsBulkBar` via `BulkActionBar`) and single-entity header/row/card overflow menus (Product Detail header, items, and variants; Location detail header; Locations and Categories tree rows; Stores cards). On desktop (`>= 1024px`), `ActionMenu` SHALL render a `w-48` adaptive popover (rendered outside scroll-container clipping bounds such as `overflow-x-auto` tables) that opens upward or downward based on available space inside `#main-content` (constraining height with internal scrolling on very short viewports) and closes on `Escape` or outside click. On mobile/tablet (`< 1024px`), `ActionMenu` SHALL render an upward bottom sheet with a clear title header and close button, dismissing on backdrop click or `Escape`.

Product list bulk actions (`ProductsBulkBar`) and product detail bulk item actions (`ItemsBulkBar`) SHALL share a unified bulk action bar shell: a sticky floating bar with uniform `h-8` controls and the shared `w-48` adaptive `More` popover on desktop (`>= 1024px`) that opens upward (`bottom-full`) when sufficient space exists above the trigger inside `#main-content`, flips downward (`top-full`) when space above is insufficient and more space exists below (preventing clipping by the top header on short lists), plus a 4-slot bottom dock takeover (`Clear (N)`, primary tiles, `More`) with an upward `More` action sheet (`Select all` / `Deselect all` plus grouped overflow actions) on mobile/tablet (`< 1024px`).

Overflow menus (both desktop popovers and mobile sheets) SHALL separate logical action domains with plain horizontal hairline dividers (without section header text), rendering dividers only between non-empty visible groups:
- On product lists bulk bar: Stock (`Consume All`, `Mark Spoiled`) | Shopping (`Add to Cart`, `Add to List`, `Remove from List`) | Catalog (`Merge`, `Reclassify`) | Destructive (`Delete Product`).
- On product detail bulk bar: Stock (`Open`, `Mark Spoiled`) | Labels (`Reprint Labels`) | Destructive (`Delete Item`).
- On product detail single item: Stock (`Open`, `Edit`, `Mark Spoiled`) | Labels (`Print Label`) | Destructive (`Delete Item`).
- On product detail header: Labels (`Print Label`) | Destructive (`Delete Product`).
- On product detail variant cards: Manage (`Edit Variant`) | Destructive (`Delete Variant`).
- On Location detail header: Manage (`Add Sub-location`), Labels (`Print Label` when enabled) | Destructive (`Delete Location`).
- On Categories rows: Manage (`Edit`, `Custom Fields`) | Destructive (`Delete`).
- On Locations rows: Manage (`Edit`), Labels (`Print Label` when enabled) | Destructive (`Delete`).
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

### Requirement: Category custom field management UI on Categories page
Users SHALL be able to open a `ModalBackdrop` dialog via `Custom Fields` inside any category row's `...` `ActionMenu` on `/categories` to view inherited fields (read-only) and add, edit, reorder, and delete direct custom fields (name with default placeholder `"Field name (e.g. Serial Number)"`, `product` or `item` scope, `Text`/`Number`/`Yes/No`/`Image` type labels backed by `text`/`number`/`boolean`/`image`, `required` flag defaulting to off, and `sensitive` flag).

#### Scenario: Adding a custom field from the Categories page
- **WHEN** a user opens a category row's `...` `ActionMenu` on `/categories`, selects `Custom Fields`, enters `"Serial Number"` with scope `Item`, type `Text`, and `Sensitive` checked (leaving `Required` unchecked or checking it) inside the custom fields modal, and saves
- **THEN** the UI sends `POST /api/categories/{id}/fields`, displays the new field under that category inside the modal (with `Yes/No` shown for boolean types, `Image` shown for image types, and a `Required` badge when enabled), and renders inherited parent fields read-only
- **AND** closing the modal via `Done`, the close button, backdrop click, or `Escape` returns cleanly to the category tree

#### Scenario: Adding an image custom field from the Categories page
- **WHEN** a user opens the custom fields modal on `/categories` and adds `"Cooking Instructions"` with scope `Product` and type `Image`
- **THEN** the UI sends `POST /api/categories/{id}/fields` with `field_type: "image"` and displays `Image` as the field type label

#### Scenario: Deleting a category custom field requires confirmation
- **WHEN** a user clicks delete on a custom field inside the custom fields modal on `/categories` and confirms
- **THEN** the UI sends `DELETE /api/categories/{id}/fields/{fieldId}` and removes the field from the category view
