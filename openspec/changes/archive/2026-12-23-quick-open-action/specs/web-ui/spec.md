# Spec Delta

## MODIFIED Requirements

### Requirement: Quick inline actions with undo toast on list views
When `quick_actions_enabled` is enabled (default `true`), list views SHALL render one-tap inline quick actions on mobile cards (footer row) and in a trailing desktop action column:
- On inventory lists: **`Open`** (`PackageOpen` icon, calling `POST /api/products/{id}/open-next`) to the left of **`Consume`** whenever `unopened_count > 0` (even when `default_due_days_on_open` is unset), omitted when `unopened_count === 0` so **`Consume`** stays vertically aligned across desktop rows; and **`Consume`** when `in_stock_count > 0` (calling `POST /api/products/{id}/consume-next`). On mobile cards, the inline quick-action group SHALL remain right-aligned even when the card footer wraps onto a second line on narrow viewports. Both buttons for a product SHALL be disabled while either inline action for that product is in flight.
- On the unified Shopping `List` tab: **`Add to Cart`** (staging the needed quantity into `In Cart` with `details_confirmed = false`).

Clicking **`Open`** on an inventory list SHALL keep the user on the list, open any returned `pdf_urls` for browser PDF printing, surface any `print_warnings` without dismissing the Undo toast, refresh inventory queries and sidebar counts, and display an 8-second Undo toast whose **`Undo`** button calls `PATCH /api/items/{id}` restoring `opened_on_date` and `due_on_date` from `previous`. Clicking **`Consume`** SHALL continue to show an 8-second Undo toast backed by `PATCH /api/items/{id}` with `{"consumed_on_date": null}`.

#### Scenario: Quick consuming a product from mobile card or desktop row
- **WHEN** a user with `quick_actions_enabled: true` clicks `Consume` on an in-stock product in an inventory list
- **THEN** the browser remains on the inventory list (does not navigate to `/products/:id`), calls `POST /api/products/{id}/consume-next`, refreshes the product list and sidebar counts, and displays a toast naming the consumed product (and location when present) with an `Undo` button

#### Scenario: Undoing a quick consume restores the item
- **WHEN** a user clicks `Undo` on the quick-consume toast
- **THEN** the application calls `PATCH /api/items/{id}` with `{"consumed_on_date": null}`, refreshes the product list and sidebar counts, and dismisses the toast

#### Scenario: Quick opening an unopened product from mobile card or desktop row
- **WHEN** a user with `quick_actions_enabled: true` clicks `Open` on a product with `unopened_count > 0` in an inventory list (whether or not `default_due_days_on_open` is set)
- **THEN** the browser remains on the inventory list (does not navigate to `/products/:id`), calls `POST /api/products/{id}/open-next`, refreshes the product list and sidebar counts, and displays an 8-second toast naming the opened product (and location when present) with an `Undo` button

#### Scenario: Undoing a quick open restores opened_on_date and due_on_date
- **WHEN** a user clicks `Undo` on the quick-open toast after opening an item whose previous state had `opened_on_date: null` and `due_on_date: "2026-12-30"`
- **THEN** the application calls `PATCH /api/items/{id}` with `{"opened_on_date": null, "due_on_date": "2026-12-30"}`, refreshes the product list and sidebar counts, and dismisses the toast

#### Scenario: Quick open handles returned PDF print URLs and print warnings
- **WHEN** `POST /api/products/{id}/open-next` returns non-empty `pdf_urls` and/or `print_warnings`
- **THEN** the UI opens each returned PDF URL for printing and displays any `print_warnings` in a dismissible error toast without dismissing the Undo toast

#### Scenario: Open is hidden when all in-stock units are already opened
- **WHEN** a product in an inventory list has `in_stock_count > 0` and `unopened_count === 0`
- **THEN** no `Open` button is rendered for that product while `Consume` remains visible and right-aligned on desktop rows

#### Scenario: Mobile card quick actions stay right-aligned when the footer wraps
- **WHEN** a mobile product card's footer badges and quick-action buttons (`Open` and `Consume`, or `Consume` alone) wrap onto a second line on a narrow viewport
- **THEN** the quick-action button group remains right-aligned to the card's trailing edge rather than snapping to the left edge

#### Scenario: Out-of-stock products do not show quick consume
- **WHEN** a product in an inventory list (such as `All Items`) has `in_stock_count === 0`
- **THEN** neither an `Open` nor a `Consume` button is rendered for that product

#### Scenario: Quick marking an item bought from the Shopping List
- **WHEN** a user clicks **`Add to Cart`** on an item in `/shopping` (`List` tab)
- **THEN** the browser remains on `/shopping`, adds the needed quantity to `In Cart` (`details_confirmed = false`), updates cart progress/counts, and crosses off fully staged items on the `List` tab while decrementing the remaining `List` to-buy count and updating `In Cart` counts

#### Scenario: Disabling quick actions hides quick-consume buttons and column
- **WHEN** the signed-in user has `quick_actions_enabled: false`
- **THEN** inline `Open` and `Consume` buttons are hidden across mobile product cards and the trailing action column is omitted from the desktop inventory table, while both actions remain accessible via selection checkboxes and the bulk action bar

### Requirement: Consistent bulk action bar and overflow menu system
The web application SHALL provide a shared, reusable `ActionMenu` overflow component used consistently across both bulk action bars (`ProductsBulkBar`, `ItemsBulkBar` via `BulkActionBar`) and single-entity header/row/card overflow menus (Product Detail header, items, and variants; Location detail header; Locations and Categories tree rows; Stores cards). On desktop (`>= 1024px`), `ActionMenu` SHALL render a `w-48` adaptive popover (rendered outside scroll-container clipping bounds such as `overflow-x-auto` tables) that opens upward or downward based on available space inside `#main-content` (constraining height with internal scrolling on very short viewports) and closes on `Escape` or outside click. On mobile/tablet (`< 1024px`), `ActionMenu` SHALL render an upward bottom sheet with a clear title header and close button, dismissing on backdrop click or `Escape`.

Product list bulk actions (`ProductsBulkBar`) and product detail bulk item actions (`ItemsBulkBar`) SHALL share a unified bulk action bar shell: a sticky floating bar with uniform `h-8` controls and the shared `w-48` adaptive `More` popover on desktop (`>= 1024px`) that opens upward (`bottom-full`) when sufficient space exists above the trigger inside `#main-content`, flips downward (`top-full`) when space above is insufficient and more space exists below (preventing clipping by the top header on short lists), plus a 4-slot bottom dock takeover (`Clear (N)`, primary tiles, `More`) with an upward `More` action sheet (`Select all` / `Deselect all` plus grouped overflow actions) on mobile/tablet (`< 1024px`).

Overflow menus (both desktop popovers and mobile sheets) SHALL separate logical action domains with plain horizontal hairline dividers (without section header text), rendering dividers only between non-empty visible groups:
- On product lists bulk bar: Stock (`Open`, `Consume All`, `Mark Spoiled`) | Shopping (`Add to Cart`, `Add to List`, `Remove from List`) | Catalog (`Merge`, `Reclassify`) | Destructive (`Delete Product`).
- On product detail bulk bar: Stock (`Open`, `Mark Spoiled`) | Labels (`Reprint Labels`) | Destructive (`Delete Item`).
- On product detail single item: Stock (`Open`, `Edit`, `Mark Spoiled`) | Labels (`Print Label`) | Destructive (`Delete Item`).
- On product detail header: Labels (`Print Label`) | Destructive (`Delete Product`).
- On product detail variant cards: Manage (`Edit Variant`) | Destructive (`Delete Variant`).
- On Location detail header: Manage (`Add Sub-location`), Labels (`Print Label` when enabled) | Destructive (`Delete Location`).
- On Categories rows: Manage (`Edit`, `Custom Fields`) | Destructive (`Delete`).
- On Locations rows: Manage (`Edit`), Labels (`Print Label` when enabled) | Destructive (`Delete`).
- On Stores cards: Manage (`Edit`) | Destructive (`Delete`).

All non-destructive overflow icons SHALL use muted neutral slate styling (`text-slate-500 dark:text-slate-400`), reserving saturated semantic color for primary bar/dock buttons and rose styling exclusively for destructive `Delete` actions.

`Open` in product list overflow menus SHALL use the `PackageOpen` icon with muted neutral slate styling and SHALL be displayed only when at least one selected product has `unopened_count > 0`.

`Consume All` in product list overflow menus SHALL use the `PackageMinus` icon and SHALL be displayed only when at least one selected product has `in_stock_count > 1` (hiding it when every selected product has `in_stock_count <= 1`, since primary `Consume` already depletes single-unit selections).

Mobile upward sheet headers SHALL display entity-accurate copy (`"Actions for N selected product(s)"` on product lists; `"Actions for N selected item(s)"` on product detail; and contextual titles on single-entity menus), product list bulk actions SHALL use `"Add to List"` consistently across the primary bar and `More` overflow, and bulk operation errors on `ProductsPage` SHALL render in a dismissible floating bottom error toast matching `quickConsumeError` and `ProductDetailPage` rather than an inline top-of-page banner.

#### Scenario: Grouped overflow dividers render only between non-empty domain groups
- **WHEN** a user selects two or more in-stock products (with at least one having `unopened_count > 0` and `in_stock_count > 1`, an LLM configured, and shopping actions available) and opens `More` on the product list bulk bar
- **THEN** the `More` menu renders plain horizontal dividers separating the Stock group (`Open`, `Consume All`, `Mark Spoiled`), Shopping group (`Add to List` / `Add to Cart` / `Remove from List`), Catalog group (`Merge`, `Reclassify`), and Destructive group (`Delete Product`) without section header labels
- **AND** when an optional group has zero visible actions (for example, 1 product selected without LLM configured), no empty, leading, or duplicate dividers are rendered

#### Scenario: Neutral overflow icon styling reserves color for primary controls and destructive Delete
- **WHEN** a user opens `More` or a `...` `ActionMenu` in either the desktop popover or mobile upward sheet
- **THEN** every non-destructive menu item renders a muted neutral slate icon (`text-slate-500 dark:text-slate-400`) while `Delete` actions render in destructive rose styling

#### Scenario: Consume All is hidden when all selected products have at most 1 unit in stock
- **WHEN** a user selects one product with `in_stock_count: 1`, or multiple products that each have `in_stock_count: 1`, on an inventory product list and opens `More`
- **THEN** `Consume All` is not rendered in the `More` menu or mobile sheet while `Mark Spoiled` remains visible
- **AND** when at least one selected product has `in_stock_count > 1`, `Consume All` renders in the Stock group with a `PackageMinus` icon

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

### Requirement: Quick actions preference toggle in Account settings
The Settings page (for all roles) SHALL provide a `Quick Actions` preference styled cohesively with `Appearance`—bold heading, concise description explaining one-tap list actions (`Open`, `Consume`, and `Add to Cart`) while noting label-printing power users, and an `Enabled | Disabled` segmented `radiogroup` initialized from `user.quick_actions_enabled`. Changing it SHALL persist via `PATCH /api/auth/account` (or update locally in demo mode) and immediately reflect on list views.

#### Scenario: User disables quick actions in Settings
- **WHEN** an authenticated user selects `Disabled` in the `Quick Actions` segmented control in Settings
- **THEN** the application sends `PATCH /api/auth/account` with `{"quick_actions_enabled": false}`, updates the cached auth status, and displays confirmation (reverting with an inline error if the request fails)

#### Scenario: Toggling quick actions in demo mode updates locally
- **WHEN** a visitor selects `Disabled` in the `Quick Actions` segmented control while running in demo mode
- **THEN** the application updates the cached user preference locally without calling `PATCH /api/auth/account`

## ADDED Requirements

### Requirement: Bulk Open action on product list views
Product list views (`In Stock`, `Due Soon`, `Overdue`, `All Items`, and filtered category/location product lists) SHALL provide an **`Open`** action (`PackageOpen` icon) at the top of the Stock group inside `ProductsBulkBar`'s `More` overflow menu (desktop popover and mobile upward sheet) whenever at least one selected product has `unopened_count > 0`. Activating **`Open`** SHALL call `POST /api/products/{id}/open-next` for each selected product with `unopened_count > 0` (skipping products with `unopened_count === 0`), open any returned `pdf_urls` for printing, surface any `print_warnings`, clear the selection on full success (or retain only failed product IDs and show a dismissible floating bottom error toast on partial failure), refresh inventory and product queries, and display an 8-second batch `Undo` toast that restores each opened item's previous `opened_on_date` and `due_on_date` via `PATCH /api/items/{id}`. **`Open`** SHALL be hidden in the `More` menu and mobile sheet when no selected products have `unopened_count > 0`, and SHALL remain accessible on product lists even when `quick_actions_enabled` is `false`.

#### Scenario: Bulk opening multiple selected products with batch Undo
- **WHEN** a user selects two products with `unopened_count > 0` and one already-opened or out-of-stock product (`unopened_count === 0`), opens `More`, and selects `Open`
- **THEN** the UI calls `POST /api/products/{id}/open-next` only for the two products with `unopened_count > 0`, clears the selection on success, refreshes inventory queries, and displays an 8-second Undo toast covering both opened items
- **AND** clicking `Undo` sends `PATCH /api/items/{id}` with each item's previous `opened_on_date` and `due_on_date`

#### Scenario: Partial failure when bulk opening retains failed product IDs
- **WHEN** a user selects two products with `unopened_count > 0`, activates `Open` in `More`, and one `POST /api/products/{id}/open-next` request succeeds while the other fails
- **THEN** the failed product ID remains selected, a dismissible floating bottom error toast (`role="alert"`) displays the failure count, inventory queries refresh, and the Undo toast remains available for the succeeded item

#### Scenario: Bulk Open is hidden when no selected products have unopened stock
- **WHEN** a user selects only products with `unopened_count === 0` (all opened or out of stock) and opens `More`
- **THEN** `Open` is not rendered in the `More` menu or mobile sheet
