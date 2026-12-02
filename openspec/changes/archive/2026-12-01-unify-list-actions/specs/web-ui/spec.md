# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: Quick consume action with undo toast on inventory list`
- TO: `### Requirement: Quick inline actions with undo toast on list views`

## MODIFIED Requirements

### Requirement: Products list, sorting, and quick search
The Products view SHALL display matching products with stock counts, next-due item location when in stock, next due date, and shopping-list/overdue indicators in a compact desktop table with selection checkboxes, bulk deletion, bulk product merging (when at least two products are selected), bulk LLM name reclassification (when at least one product is selected and an LLM provider is configured), bulk `Consume`, bulk `Mark Bought`, bulk `Add to Shopping List`, and bulk `Remove from List` across all list views (`In Stock`, `Shopping List`, `Due Soon`, `Overdue`, `All Items`, and filtered category/location views), plus a single-column mobile card layout with top-right selection checkboxes and responsive bulk action bar (floating bar on desktop `>= 1024px`, bottom navigation dock takeover on `< 1024px`) featuring primary workflow actions and a `More` overflow menu/sheet; provide responsive filter (synced to URL query parameters along with sort), clear-filters, and create controls alongside desktop table column-header sorting across all six data columns (`Product`, `Category`, `Location`, `Stock`, `Next Due`, `Shopping List`) and a mobile-only sort dropdown (hidden on desktop viewports `>= 768px`) whose options appear in the exact order of the table columns; preserve the originating list route, active filters, sort order, and scroll position when navigating to `/products/:id` and returning back; and expose fuzzy search via desktop Quick Search and a dedicated mobile `/search` page whose search input box matches the dimensions and styling of the Inventory filter input box and preserves results and scroll position when navigating back without exposing selection checkboxes, product merge, or reclassification controls.

#### Scenario: Desktop viewports display inventory list pages as a compact table
- **WHEN** a user views an inventory list page (`In Stock`, `Shopping List`, `Due Soon`, `Overdue`, `All Items`, or a filtered category/location view) on a desktop viewport (`>= 768px`)
- **THEN** matching products are rendered in a semantic HTML table with a leading selection checkbox column (including a select-all header checkbox) followed by columns for Product, Category, Location, Stock, Next Due, and Shopping List (showing overdue, due-soon, and shopping-list badges where applicable) instead of a multi-column card grid, and activating a product link or non-checkbox/non-action portion of a row navigates to `/products/:id`

#### Scenario: Mobile viewports retain the single-column card view
- **WHEN** a user views any list page (`In Stock`, `Shopping List`, `Due Soon`, `Overdue`, `All Items`, or a filtered category/location view) on a mobile viewport (`< 768px`)
- **THEN** the desktop table is hidden and matching products render in the single-column card layout with a selection checkbox in the top-right corner of each card, displaying product name, stock count pill in the badge row, category, next-due item location, due-date status, and shopping-list indicator, and tapping the card outside interactive controls navigates to `/products/:id`

#### Scenario: Selecting products and bulk deleting from the desktop table
- **WHEN** a user selects one or more products using row checkboxes, card checkboxes, the desktop header select-all checkbox, or the mobile `Select all` option in any list view
- **THEN** toggling checkboxes updates the selection without navigating to `/products/:id` or mutating data, the responsive bulk actions bar remains visible (sticky floating bar on `>= 1024px`, bottom navigation dock takeover on `< 1024px`) showing the selected count, primary workflow action(s), and `More` menu/sheet, confirming `Delete Product` inside `More` removes the selected products via `DELETE /api/products/{id}`, clears the selection, and refreshes the product list and sidebar counts (while canceling leaves products unchanged), and changing active filters, status, or search clears the current selection

#### Scenario: Mobile and tablet viewports take over the bottom dock during selection
- **WHEN** a user selects one or more products on a mobile or tablet viewport (`< 1024px`)
- **THEN** the default bottom navigation dock (`Inventory`, `Scan / Action`, `Search`) is replaced by the bulk action dock displaying a clear-selection control with the selected count, one primary workflow button (promoting `Mark Bought` on inventory lists when none of the selected products have `in_stock_count > 0`), and a `More` button that opens an upward sheet containing `Select all` / `Deselect all`, secondary workflow actions, `Merge`, `Reclassify`, and `Delete Product`
- **AND** clearing the selection or finishing a bulk action restores the default bottom navigation dock

#### Scenario: Bulk consuming selected in-stock products with batch Undo
- **WHEN** a user selects one or more products that include in-stock units and activates `Consume` in the bulk action bar (or `More` menu)
- **THEN** the application calls `POST /api/products/{id}/consume-next` for each selected product with `in_stock_count > 0`, clears the selection on full success (retaining only failed IDs on partial failure), refreshes the product list and sidebar counts, and displays a toast with an `Undo` action that restores all consumed items in the batch via `PATCH /api/items/{id}` with `{"consumed_on_date": null}`

#### Scenario: Bulk marking selected products as bought across list views
- **WHEN** a user selects one or more products on any list view and activates `Mark Bought` in the bulk action bar (or `More` menu)
- **THEN** the application calls `PUT /api/shopping-list/{id}` with `{"checked": true}` for each selected product, clears the selection on full success, and refreshes inventory and shopping-list queries
- **AND** on `/?status=shopping_list` the staged items move into the `"Ready to put away"` section, while on non-shopping-list views a status toast confirms the staged items with a `View` link to `/?status=shopping_list`

#### Scenario: Bulk adding to and removing from the shopping list
- **WHEN** a user selects one or more products and activates `Add to Shopping List` from the `More` menu/sheet
- **THEN** the application calls `POST /api/shopping-list` with `{"product_id": id}` for selected products not already manually pinned and refreshes inventory and shopping-list queries
- **AND** when the user activates `Remove from List` (shown when selected items include removable manual items), the application calls `DELETE /api/shopping-list/{id}` for each selected manual item, refreshes queries, and displays a non-blocking notice if any selected low-stock items remained on the list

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
- **AND** on the dedicated Shopping List view the same column controls update the client-side sort order over `GET /api/shopping-list` as defined in that view's requirement

#### Scenario: Desktop viewports hide toolbar sort dropdown controls
- **WHEN** a user views an inventory list page on a desktop viewport (`>= 768px`) where the desktop table is displayed
- **THEN** both the full `Sort: ...` `<select>` dropdown and the compact icon-only sort dropdown button in the toolbar are hidden so users sort via the table column headers instead

#### Scenario: Compact single-row toolbar on narrow index viewports
- **WHEN** a user views an inventory index page (`In Stock`, `Shopping List`, `Due Soon`, `Overdue`, `All Items`, or a filtered category/location view) on a narrow mobile viewport (`< 768px`) where the filter input, full `Sort: ...` select, and `+ New Product` button do not fit on one line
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
- **WHEN** a user taps `Search` in the mobile bottom navigation dock
- **THEN** the application navigates to `/search` (instead of opening a modal dialog), displays an auto-focused `"Search products..."` input box with the same height, vertical padding (`py-2`), icon inset (`left-3` / `pl-9`), and corner radius (`rounded-xl`) as the `"Filter products..."` input box on the Inventory tab and no divider or empty results space while the query is empty, queries `GET /api/products?status=all&q=...` as the user types, and displays a divider followed by matching products with their name and in-stock count identically to the Quick Search modal

#### Scenario: Mobile search page displays empty-results message when no products match
- **WHEN** a user enters a non-empty search query on `/search` that matches no products
- **THEN** the page displays the divider below the search input and renders `"No products match this search."`

#### Scenario: Navigating back from a product opened via mobile search restores prior search results
- **WHEN** a user enters a query on `/search`, scrolls the results list, selects a matching product to navigate to `/products/:id`, and then navigates back (either via browser/iOS back navigation or the Product Detail page's back button)
- **THEN** the application returns to `/search?q=<query>` with the prior search query populated, the prior matching search results displayed, and the prior scroll position restored

#### Scenario: Navigating back from a product opened via a filtered inventory list restores list, filters, sort order, and scroll position
- **WHEN** a user views an inventory list (such as `Shopping List` at `/?status=shopping_list` with a category/location filter, text filter `q`, and/or `sort` order), scrolls down the list, opens a product at `/products/:id`, and presses the Product Detail page's back button (or browser back)
- **THEN** the application returns to the exact originating list URL with `status`, `category_id`, `location_id`, `q`, and `sort` intact and restores the prior scroll position of the main content container

#### Scenario: Inventory list displays next-due item location
- **WHEN** a user views the inventory list for a product whose next-due item is in `"Fridge"` while its default location is `"Pantry"`
- **THEN** the product entry (table row on desktop and card on mobile) displays `"Fridge"` instead of `"Pantry"`

### Requirement: Quick inline actions with undo toast on list views
When `quick_actions_enabled` is enabled (default `true`), list views SHALL render a one-tap inline quick action on mobile cards (footer row) and in a trailing desktop action column: `Consume` on inventory lists when `in_stock_count > 0` (calling `POST /api/products/{id}/consume-next` with an Undo toast backed by `PATCH /api/items/{id}`), and `Mark Bought` on the Shopping List (calling `PUT /api/shopping-list/{id}` with `{"checked": true}`).

#### Scenario: Quick consuming a product from mobile card or desktop row
- **WHEN** a user with `quick_actions_enabled: true` clicks `Consume` on an in-stock product in an inventory list
- **THEN** the browser remains on the inventory list (does not navigate to `/products/:id`), calls `POST /api/products/{id}/consume-next`, refreshes the product list and sidebar counts, and displays a toast naming the consumed product (and location when present) with an `Undo` button

#### Scenario: Undoing a quick consume restores the item
- **WHEN** a user clicks `Undo` on the quick-consume toast
- **THEN** the application calls `PATCH /api/items/{id}` with `{"consumed_on_date": null}`, refreshes the product list and sidebar counts, and dismisses the toast

#### Scenario: Out-of-stock products do not show quick consume
- **WHEN** a product in an inventory list (such as `All Items`) has `in_stock_count === 0`
- **THEN** no `Consume` button is rendered for that product

#### Scenario: Quick marking an item bought from the Shopping List
- **WHEN** a user with `quick_actions_enabled: true` clicks `Mark Bought` on an unchecked item in `/?status=shopping_list`
- **THEN** the browser remains on the Shopping List, calls `PUT /api/shopping-list/{id}` with `{"checked": true}`, refreshes inventory and shopping-list queries, and moves the item into the `"Ready to put away"` section

#### Scenario: Disabling quick actions hides quick-consume buttons and column
- **WHEN** the signed-in user has `quick_actions_enabled: false`
- **THEN** inline `Consume` and `Mark Bought` buttons are hidden across mobile product cards and the trailing action column is omitted from the desktop table across both inventory lists and the Shopping List, while all actions remain accessible via selection checkboxes and the bulk action bar

### Requirement: Quick actions preference toggle in Account settings
The Settings page (for all roles) SHALL provide a `Quick Actions` preference styled cohesively with `Appearance`—bold heading, concise description explaining one-tap list actions (`Consume` and `Mark Bought`) while noting label-printing power users, and an `Enabled | Disabled` segmented `radiogroup` initialized from `user.quick_actions_enabled`. Changing it SHALL persist via `PATCH /api/auth/account` (or locally in demo mode) and immediately reflect on list views.

#### Scenario: User disables quick actions in Settings
- **WHEN** an authenticated user selects `Disabled` in the `Quick Actions` segmented control in Settings
- **THEN** the application sends `PATCH /api/auth/account` with `{"quick_actions_enabled": false}`, updates the cached auth status, and displays confirmation (reverting with an inline error if the request fails)

#### Scenario: Toggling quick actions in demo mode updates locally
- **WHEN** a visitor selects `Disabled` in the `Quick Actions` segmented control while running in demo mode
- **THEN** the application updates the cached user preference locally without calling `PATCH /api/auth/account`

### Requirement: Layout-less Shopping List view
The `/?status=shopping_list` view SHALL read `GET /api/shopping-list` as its only data source and present unchecked items as the active to-buy list and checked items in a "Ready to put away" queue. It SHALL support checkbox selection with bulk actions (`Mark Bought`, `Remove from List`, `Consume`, `Merge`, `Reclassify`, `Delete Product`), inline `Mark Bought` when Quick Actions are enabled, undoing a check-off, editing pending quantity, and partial put-away without requiring a store layout.

#### Scenario: Shopping List loads from the shopping-list API
- **WHEN** a user opens `/?status=shopping_list`
- **THEN** the page fetches `GET /api/shopping-list` instead of `/api/products?status=shopping_list`, renders only items whose `checked` value is `false` in the active list, and renders checked items only in the "Ready to put away" section so no item appears twice

#### Scenario: URL filters and sorting apply client-side
- **WHEN** a user applies `q`, `category_id`, `location_id`, or `sort` on the Shopping List
- **THEN** the same URL parameters remain populated, filtering matches product name, category name, and default location name while including category and location descendants, and sorting supports `name`, `category`, `location`, `stock`, `due_date`, and `shopping_list` with the last ordering unchecked items before checked items, then needed quantity descending, then name

#### Scenario: Selection checkboxes on the Shopping List stage bulk actions without mutating on click
- **WHEN** a user toggles a row or card checkbox (or the select-all control) on `/?status=shopping_list`
- **THEN** the item is selected and the bulk action bar appears (with `Mark Bought` and `Remove from List` when manual items are selected, plus `More` options) without immediately sending `PUT /api/shopping-list/{id}` or moving the item to `"Ready to put away"`

#### Scenario: Checking off an item records the full needed quantity
- **WHEN** a user activates the inline `Mark Bought` button for an unchecked item (with `quick_actions_enabled: true`) or selects one or more unchecked items and activates `Mark Bought` in the bulk action bar
- **THEN** the page sends `PUT /api/shopping-list/{id}` with `{"checked": true}` for each item without navigating away, refreshes inventory queries, and moves the items from the active list to `"Ready to put away"` with their pending quantities and purchase dates

#### Scenario: Low-stock item checked off with default quantity moves to Ready to put away
- **WHEN** a low-stock item with a needed quantity is marked bought without an explicit quantity
- **THEN** the response pending quantity is the item's needed quantity, the item leaves the active list, and it appears in "Ready to put away" with that pending quantity

#### Scenario: Repeated check-off is idempotent
- **WHEN** a user marks an item bought that already has a pending row
- **THEN** the page does not create a duplicate pending row, does not render the item twice, and the existing pending quantity is preserved unless the request includes a correction

#### Scenario: Correcting a pending quantity
- **WHEN** a user changes the quantity editor on a "Ready to put away" row and saves it
- **THEN** the page sends `PUT /api/shopping-list/{id}` with `{"checked": true, "quantity": n}`, updates the pending quantity, and does not send a request for every keystroke

#### Scenario: Undo returns an item or removes a no-longer-needed item
- **WHEN** a user clicks Undo on a "Ready to put away" row
- **THEN** the page sends `PUT /api/shopping-list/{id}` with `{"checked": false}` and refreshes inventory queries; a manual or low-stock item returns to the active list, while a pending-only item whose response has `on_shopping_list: false` disappears and the page shows a short "No longer needed" notice

#### Scenario: Putting away a partial or full pending quantity
- **WHEN** a user opens the Put-Away dialog and submits a quantity no greater than the pending quantity
- **THEN** the page sends `POST /api/shopping-list/{id}/put-away` with the selected quantity, location, purchased date, due date, notes, and label print mode, closes the dialog, refreshes inventory queries, and reports how many items were put away and how many remain pending

#### Scenario: Put-away due date follows the product and freezer selection
- **WHEN** the user changes the put-away location or purchased date before editing the due date
- **THEN** the due date recomputes from the selected location's freezer status and the product's calculated, default, and freezer due-day values, the dialog shows a snowflake hint for freezer locations, and user edits to the due date are preserved

#### Scenario: Put-away reports printer warnings and PDFs
- **WHEN** a put-away response includes `print_warnings` or `pdf_urls`
- **THEN** the page shows an amber warning notice for each warning and opens each PDF for printing regardless of whether the printer-enabled UI flag is true, while the label mode control is hidden and the product's label print mode is still sent when printers are disabled

#### Scenario: Put-away conflict refreshes without duplicate items
- **WHEN** the put-away request fails with HTTP `409`
- **THEN** the page closes the dialog, refreshes the shopping list and inventory queries, and shows a non-blocking notice that the item was already put away elsewhere, without a stack trace or duplicate row

#### Scenario: Removing manual items but not low-stock items
- **WHEN** a user selects one or more manual items on the Shopping List and activates `Remove from List` in the bulk action bar
- **THEN** the page sends `DELETE /api/shopping-list/{id}` for each selected manual item, refreshes inventory queries, clears the selection, and displays a notice if any selected item remains on the list because stock is below its minimum
- **AND** when only low-stock-only items are selected, `Remove from List` is omitted so low-stock items show their `"Low stock"` badge instead

#### Scenario: Shopping List empty states are distinct
- **WHEN** the shopping-list response has no items
- **THEN** the page shows "Shopping list is empty."; when items exist but no item matches the active filters it shows "No items match your filters." with a Clear filters action; and when filtered items exist but all are checked it shows "Nothing left to buy" while still rendering the "Ready to put away" section

#### Scenario: Shopping List works without store layouts
- **WHEN** no store layouts are configured
- **THEN** marking items bought, undoing, and putting away items still works, and the Shopping List does not require starting a Shopping Mode session

#### Scenario: Shopping Mode behavior is unchanged
- **WHEN** a user opens `/shopping` or `/shopping/:id`
- **THEN** the store-layout list, session join, cart, commit, and transfer behavior remain unchanged, and the new Shopping List pending queue refreshes through the existing inventory query invalidation

#### Scenario: Navigating to a product preserves the Shopping List view
- **WHEN** a user opens a product from the Shopping List and returns
- **THEN** the page restores the same `status`, `category_id`, `location_id`, `q`, and `sort` URL parameters and the prior scroll position
