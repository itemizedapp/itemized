# Spec Delta

## ADDED Requirements

### Requirement: Consistent bulk action bar and overflow menu system
Product list bulk actions (`ProductsBulkBar`) and product detail bulk item actions (`ItemsBulkBar`) SHALL share a unified bulk action bar shell: a sticky floating bar with uniform `h-8` controls and a `w-48` adaptive `More` popover on desktop (`>= 1024px`) that opens upward (`bottom-full`) when sufficient space exists above the trigger inside `#main-content`, flips downward (`top-full`) when space above is insufficient and more space exists below (preventing clipping by the top header on short lists), and constrains height with internal scrolling on very short viewports, plus a 4-slot bottom dock takeover (`Clear (N)`, primary tiles, `More`) with an upward `More` action sheet (`Select all` / `Deselect all` plus grouped overflow actions) on mobile/tablet (`< 1024px`).

Overflow menus (`More` popover and mobile sheet) SHALL separate logical action domains with plain horizontal hairline dividers (without section header text), rendering dividers only between non-empty visible groups:
- On product lists: Stock (`Consume All`, `Mark Spoiled`) | Shopping (`Add to Cart`, `Add to List`, `Remove from List`) | Catalog (`Merge`, `Reclassify`) | Destructive (`Delete Product`).
- On product detail: Stock (`Open`, `Mark Spoiled`) | Labels (`Reprint Labels`) | Destructive (`Delete Item`).

All non-destructive overflow icons SHALL use muted neutral slate styling (`text-slate-500 dark:text-slate-400`), reserving saturated semantic color for primary bar/dock buttons and rose styling exclusively for destructive `Delete Product` / `Delete Item`.

`Consume All` in product list overflow menus SHALL use the `PackageMinus` icon and SHALL be displayed only when at least one selected product has `in_stock_count > 1` (hiding it when every selected product has `in_stock_count <= 1`, since primary `Consume` already depletes single-unit selections).

Mobile upward sheet headers SHALL display entity-accurate copy (`"Actions for N selected product(s)"` on product lists; `"Actions for N selected item(s)"` on product detail), product list bulk actions SHALL use `"Add to List"` consistently across the primary bar and `More` overflow, and bulk operation errors on `ProductsPage` SHALL render in a dismissible floating bottom error toast matching `quickConsumeError` and `ProductDetailPage` rather than an inline top-of-page banner.

#### Scenario: Grouped overflow dividers render only between non-empty domain groups
- **WHEN** a user selects two or more in-stock products (with at least one having `in_stock_count > 1`, an LLM configured, and shopping actions available) and opens `More` on the product list bulk bar
- **THEN** the `More` menu renders plain horizontal dividers separating the Stock group (`Consume All`, `Mark Spoiled`), Shopping group (`Add to List` / `Add to Cart` / `Remove from List`), Catalog group (`Merge`, `Reclassify`), and Destructive group (`Delete Product`) without section header labels
- **AND** when an optional group has zero visible actions (for example, 1 product selected without LLM configured), no empty, leading, or duplicate dividers are rendered

#### Scenario: Neutral overflow icon styling reserves color for primary controls and destructive Delete
- **WHEN** a user opens `More` in either the desktop popover or mobile upward sheet on a product list or product detail view
- **THEN** every non-destructive overflow menu item renders a muted neutral slate icon (`text-slate-500 dark:text-slate-400`) while `Delete Product` / `Delete Item` renders in destructive rose styling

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

## MODIFIED Requirements

### Requirement: Products list, sorting, and quick search
The Products view SHALL display matching inventory list views (`In Stock`, `Due Soon`, `Overdue`, `All Items`, and filtered category/location views) with stock counts, next-due item location, next due date, and status badges in a responsive table (desktop) / card layout (mobile with a padded checkbox tap target) with selection checkboxes, a mobile-only segmented status strip (`In Stock | Due Soon | Overdue | All`, using proportional tab widths without label truncation, matching Shopping Mode's tab height, and displaying responsive amber/rose indicator dots on narrow phones that upgrade to numeric count pills on wider mobile/tablet containers when counts `> 0`) and named removable Location/Category filter chips, bulk `Delete Product`, `Merge`, `Reclassify`, `Consume` (`amber`), `Add to List` (`indigo`), `Add to Cart` (`emerald`), and `Remove from List`, column/mobile sorting, filter/scroll/selection restoration across `/products/:id` drill-in, and Quick Search / `/search`. `/?status=shopping_list` SHALL redirect to `/shopping`.

#### Scenario: Mobile inventory view displays segmented status pills and active filter chips
- **WHEN** a user opens an inventory list page (`/`) on a mobile viewport (optionally filtered by a location or category)
- **THEN** a segmented `In Stock | Due Soon | Overdue | All` tab strip with proportional tab widths (no label truncation) and matching Shopping Mode tab height highlights the active inventory slice while preserving active filters when switching views
- **AND** any active `location_id` or `category_id` filter displays a named removable chip (`×`) below the toolbar showing the active location or category name

#### Scenario: Mobile status tabs adapt indicator dots and numeric count pills to container width
- **WHEN** `Due Soon` or `Overdue` has a status count greater than `0` on a mobile or tablet viewport (`< 1024px`)
- **THEN** on narrow mobile containers (`< 420px`), `Due Soon` (`amber`) and `Overdue` (`rose`) display a compact semantic indicator dot beside the untruncated tab label with the exact count exposed to assistive technologies and hover/long-press tooltips
- **AND** on wider mobile and tablet containers (`>= 420px` and `< 1024px`), those tabs display the numeric count pill instead of the indicator dot
- **AND** when a status count is `0` (or on `In Stock` and `All`), neither an indicator dot nor a count pill is rendered

#### Scenario: Desktop viewports display inventory list pages as a compact table
- **WHEN** a user views an inventory list page (`In Stock`, `Due Soon`, `Overdue`, `All Items`, or a filtered category/location view) on a desktop viewport (`>= 768px`)
- **THEN** matching products are rendered in a semantic HTML table with a leading selection checkbox column (including a select-all header checkbox) followed by columns for Product, Category, Location, Stock, Next Due, and Shopping List (showing overdue, due-soon, and shopping-list badges where applicable) instead of a multi-column card grid, and activating a product link or non-checkbox/non-action portion of a row navigates to `/products/:id`

#### Scenario: Mobile viewports retain the single-column card view
- **WHEN** a user views any list page (`In Stock`, `Due Soon`, `Overdue`, `All Items`, or a filtered category/location view) on a mobile viewport (`< 768px`)
- **THEN** the desktop table is hidden and matching products render in the single-column card layout with a selection checkbox (with an expanded touch target) in the top-right corner of each card, displaying product name, stock count pill in the badge row, category, next-due item location, due-date status, and shopping-list indicator, and tapping the card outside interactive controls navigates to `/products/:id`

#### Scenario: Selecting products and bulk deleting from the desktop table
- **WHEN** a user selects one or more products using row checkboxes, card checkboxes, the desktop header select-all checkbox, or the mobile `Select all` option in any list view
- **THEN** toggling checkboxes updates the selection without navigating to `/products/:id` or mutating data, the responsive bulk actions bar remains visible (sticky floating bar on `>= 1024px`, bottom navigation dock takeover on `< 1024px`) showing the selected count, primary workflow action(s), and `More` menu/sheet, confirming `Delete Product` inside `More` removes the selected products via `DELETE /api/products/{id}`, clears the selection, and refreshes the product list and sidebar counts (while canceling leaves products unchanged), and changing active filters, status, or search clears the current selection

#### Scenario: Mobile and tablet viewports take over the bottom dock during selection
- **WHEN** a user selects one or more products on a mobile or tablet viewport (`< 1024px`)
- **THEN** the default bottom navigation dock is replaced by a stacked icon-over-label 4-slot bulk action dock displaying `Clear (N)` (`slate`, left), two full-bleed colored primary action tiles in the center, and `More` (`slate`, right) opening an upward sheet titled `"Actions for N selected product(s)"` containing `Select all` / `Deselect all` and domain-grouped actions separated by plain hairline dividers (`Stock`, `Shopping`, `Catalog`, and `Delete Product`)
- **AND** when selected items include in-stock units and at least one item can be added to the shopping list, the two primary tiles display **`Consume`** (`amber`) and **`Add to List`** (`indigo`) (falling back to **`Add to Cart`** in `emerald` in the second slot if all selected items are already manually on the shopping list)
- **AND** when selected items have zero in-stock units, the primary tiles promote **`Add to List`** (`indigo`, when addable) alongside **`Add to Cart`** (`emerald`)
- **AND** clearing the selection or finishing a bulk action restores the context-aware bottom navigation dock

#### Scenario: Bulk consuming selected in-stock products with batch Undo
- **WHEN** a user selects one or more products that include in-stock units and activates `Consume` in the bulk action bar (or `More` menu)
- **THEN** the application calls `POST /api/products/{id}/consume-next` for each selected product with `in_stock_count > 0`, clears the selection on full success (retaining only failed IDs on partial failure), refreshes the product list and sidebar counts, and displays a toast with an `Undo` action that restores all consumed items in the batch via `PATCH /api/items/{id}` with `{"consumed_on_date": null}`

#### Scenario: Bulk marking selected products as bought across list views
- **WHEN** a user selects one or more products on any inventory list view and activates **`Add to Cart`** in the bulk action bar (or `More` menu/sheet)
- **THEN** the application calls `PUT /api/shopping-list/{id}` with `{"checked": true}` for each selected product, clears the selection on full success, refreshes inventory and shopping queries, and displays a status toast confirming the added items with a `View` link to `/shopping?tab=cart`

#### Scenario: Bulk adding to and removing from the shopping list
- **WHEN** a user selects one or more products and activates **`Add to List`** (either on the primary bulk bar or in the `More` menu/sheet)
- **THEN** the application calls `POST /api/shopping-list` with `{"product_id": id}` for selected products not already manually pinned and refreshes inventory and shopping queries
- **AND** when the user activates `Remove from List` (shown when selected items include removable manual items), the application calls `DELETE /api/shopping-list/{id}` for each selected manual item, refreshes queries, and displays a non-blocking notice if any selected low-stock items remained on the list

#### Scenario: Navigating back from a product detail page preserves checked list selections
- **WHEN** a user checks one or more products on an inventory list view, navigates to `/products/:id` (e.g., by tapping a card or link), and returns back to that list view
- **THEN** the previously checked products that remain visible in the list stay selected (while any product no longer in the visible list is dropped) and the prior scroll position is restored

#### Scenario: Merge bulk action appears only when at least two products are selected on desktop
- **WHEN** a user selects 1 product in a list view and opens the `More` menu/sheet in the bulk action bar
- **THEN** `Merge` is not displayed
- **AND** when the user selects a second product (2 or more selected), `Merge` appears in the `More` menu/sheet

#### Scenario: Merging selected products via destination selection modal
- **WHEN** a user selects two or more products, activates `Merge` from the bulk bar's `More` menu/sheet, selects which product to keep as the destination in the Merge Products modal, and confirms the merge
- **THEN** the application sends `POST /api/products/merge` with the selected `target_product_id` and remaining `source_product_ids`, closes the modal, clears the selection, and refreshes the product list and sidebar counts (while canceling or dismissing the modal leaves products unchanged, and API errors are displayed inside the modal without losing the user's selection)

#### Scenario: Reclassify bulk action appears on desktop when LLM is configured
- **WHEN** a user selects one or more products in a list view while an LLM provider is configured
- **THEN** a `Reclassify` action appears in the bulk bar's `More` menu/sheet
- **AND** when no LLM provider is configured, the `Reclassify` action is hidden

#### Scenario: Reviewing, tweaking, excluding, and applying bulk reclassification with live merge preview
- **WHEN** a user clicks `Reclassify` on selected products
- **THEN** the Reclassify Products modal opens, fetches suggested standardized names from `POST /api/products/reclassify/suggest` (showing progress), and displays an editable table with per-row include/exclude checkboxes (defaulting unchanged names to unchecked), editable target-name inputs, and live action badges showing whether each included row will be renamed, merged into an unselected existing product, or merged with another included row sharing the same target name
- **AND** confirming sends only the included rows to `POST /api/products/reclassify/apply`, closes the modal, clears the selection, and refreshes the product list and sidebar counts

#### Scenario: Search views do not expose product merge controls
- **WHEN** a user uses desktop Quick Search or the mobile `/search` page
- **THEN** no selection checkboxes, product merge actions, or bulk reclassification actions are displayed

#### Scenario: Sorting inventory list via desktop table column headers
- **WHEN** a user views an inventory list page on a desktop viewport and clicks the `Product`, `Category`, `Location`, `Stock`, `Next Due`, or `Shopping List` column header button
- **THEN** the product list sort order updates to `name`, `category`, `location`, `stock`, `due_date`, or `shopping_list` respectively, fetches `/api/products` with that `sort` parameter, stays synchronized with the shared sort state, and indicates the active sort column

#### Scenario: Desktop viewports hide toolbar sort dropdown controls
- **WHEN** a user views an inventory list page on a desktop viewport (`>= 768px`) where the desktop table is displayed
- **THEN** both the full `Sort: ...` `<select>` dropdown and the compact icon-only sort dropdown button in the toolbar are hidden so users sort via the table column headers instead

#### Scenario: Compact single-row toolbar on narrow index viewports
- **WHEN** a user views an inventory index page (`In Stock`, `Due Soon`, `Overdue`, `All Items`, or a filtered category/location view) on a narrow mobile viewport (`< 768px`) where the filter input, full `Sort: ...` select, and `+ New Product` button do not fit on one line
- **THEN** the toolbar keeps the filter input, sort control, and create button on a single horizontal line by rendering an icon-only sort dropdown button (with accessible label `Sort products`) and an icon-only `+` link (with accessible label `New Product`) instead of the full-width text controls

#### Scenario: Changing sort order via the compact sort dropdown button
- **WHEN** a user activates the compact sort dropdown button on a mobile index page (`< 768px`)
- **THEN** a dropdown menu opens displaying the available sort options in the exact order of the desktop table columns (`Name`, `Category`, `Location`, `Stock Count`, `Soonest Due`, `Shopping List`) with the active option indicated, selecting an option updates the product list sort order and closes the menu, and clicking outside or pressing `Escape` closes the menu without changing the sort order

#### Scenario: Full-label toolbar controls on wider viewports
- **WHEN** a user views an inventory index page on a wider mobile viewport (`< 768px` with container width `>= 540px`)
- **THEN** the toolbar displays the filter input, full `Sort: ...` dropdown (with options in table column order), and `+ New Product` button with visible text labels on a single row
- **AND** on desktop viewports (`>= 768px`), the toolbar displays the filter input and `+ New Product` button without the toolbar sort dropdown

#### Scenario: Applying a filter on wider viewports shows inline Clear Filters without vertical layout shift
- **WHEN** a user applies an active filter (search text, category, or location) on an inventory index page at a wider viewport where the `Clear Filters` button fits inline in the primary toolbar row
- **THEN** the inline `Clear Filters` button appears in the primary toolbar row without adding extra vertical spacing below the toolbar or pushing the product list downward, while narrower viewports continue to render the wrapped `Clear Filters` button in a spaced secondary row below the primary toolbar row

#### Scenario: Quick fuzzy search navigates to product
- **WHEN** a user opens Quick Search from the desktop sidebar, types a partial product name, and selects a result
- **THEN** the application navigates directly to that product's detail view

#### Scenario: Mobile dock Search opens dedicated search page with identical behavior
- **WHEN** a user visits `/search` directly on a mobile viewport (without a `Search` button in the bottom dock)
- **THEN** the page displays an auto-focused `"Search products..."` input box with the same height, vertical padding (`py-2`), icon inset (`left-3` / `pl-9`), and corner radius (`rounded-xl`) as the `"Filter products..."` input box on the Inventory tab and no divider or empty results space while the query is empty, queries `GET /api/products?status=all&q=...` as the user types, and displays a divider followed by matching products with their name and in-stock count identically to the Quick Search modal

#### Scenario: Mobile search page displays empty-results message when no products match
- **WHEN** a user enters a non-empty search query on `/search` that matches no products
- **THEN** the page displays the divider below the search input and renders `"No products match this search."`

#### Scenario: Navigating back from a product opened via mobile search restores prior search results
- **WHEN** a user enters a query on `/search`, scrolls the results list, selects a matching product to navigate to `/products/:id`, and then navigates back (either via browser/iOS back navigation or the Product Detail page's back button)
- **THEN** the application returns to `/search?q=<query>` with the prior search query populated, the prior matching search results displayed, and the prior scroll position restored

#### Scenario: Navigating back from a product opened via a filtered inventory list restores list, filters, sort order, and scroll position
- **WHEN** a user views an inventory list (such as `In Stock` with a category/location filter, text filter `q`, and/or `sort` order), scrolls down the list, opens a product at `/products/:id`, and presses the Product Detail page's back button (or browser back)
- **THEN** the application returns to the exact originating list URL with `status`, `category_id`, `location_id`, `q`, and `sort` intact and restores the prior scroll position of the main content container

#### Scenario: Inventory list displays next-due item location
- **WHEN** a user views the inventory list for a product whose next-due item is in `"Fridge"` while its default location is `"Pantry"`
- **THEN** the product entry (table row on desktop and card on mobile) displays `"Fridge"` instead of `"Pantry"`
