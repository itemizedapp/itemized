## MODIFIED Requirements

### Requirement: Responsive application shell and PWA support
The web application SHALL provide a responsive layout with a persistent desktop sidebar (replacing `Scan / Action` with **`Scan`** and using the `Store` icon for **`Shopping`**), a solid non-blurred top header bar that uses `position: fixed` across the full viewport width at `top: 0` on mobile viewports (with matching top offset on the main column below it so content is unobstructed) to suppress iOS standalone PWA top scroll-edge blur, a 1-tap **`Quick Search`** icon button in the mobile top header (`< 1024px`) alongside the Help button so global cross-status search is reachable from any screen, a mobile drawer and pure-action mobile bottom dock (`< 1024px`) using stacked icon-over-label tiles, top and bottom safe-area inset handling, document root (`html` and `body`) backgrounds matching the top header surface (`#ffffff` in light mode, `#0f172a` in dark mode) so the iOS status bar / notch area blends seamlessly with the header in both themes, automatic iOS input-focus zoom prevention without disabling manual pinch-to-zoom, the custom box brand logo in navigation and auth screens, and an installable PWA manifest with iOS full-screen home-screen meta tags (using `apple-mobile-web-app-status-bar-style` set to `default` rather than `black-translucent`), favicons, and Apple Touch Icon assets.

On mobile viewports (`< 1024px`), the top header SHALL display text-only **`Inventory`** (`indigo` bottom underline when active on `/`) and **`Shopping`** (`emerald` bottom underline when active on `/shopping`, with an inline `emerald` count pill when active shopping count `N > 0`) navigation tabs when viewing `/` or `/shopping`, and SHALL display the screen `{title}` on all other routes (and on desktop `>= 1024px`). Switching from `/` to `/shopping` SHALL save the current list URL and scroll position, and tapping **`Inventory`** in the mobile top header SHALL return to the most recently visited inventory list URL (defaulting to `/` when none was visited yet) with its prior scroll position restored.

When no page-level dock takeover is active, the mobile bottom dock (`< 1024px`) SHALL render pure contextual actions (omitting `Inventory`, `Shopping`, and `Search` navigation links):
- On `/settings`, `/shopping/stores`, and `/help` (`/help/*`), the mobile bottom dock SHALL be omitted completely and `<main>` SHALL omit extra bottom-dock clearance padding.
- On inventory list views (`/` with no selection) and all other non-settings subpages (such as `/search`, `/products/:id`, `/locations`, `/categories`, or `/go/*`), the mobile bottom dock SHALL render a full-width `grid-cols-1` **`Scan`** action (`indigo`).

#### Scenario: Mobile viewport displays bottom navigation dock
- **WHEN** a user opens an inventory list page (`/`) on a mobile viewport with no items selected
- **THEN** the sidebar collapses into a toggleable drawer, the mobile top header displays text-only `Inventory` (`indigo` underline) and `Shopping` (`emerald` count pill when `N > 0`), and the bottom dock renders a full-width `grid-cols-1` `Scan` (`indigo`) button

#### Scenario: Mobile top header provides 1-tap global Quick Search without altering bottom dock
- **WHEN** a user views any main screen (such as `/`, `/shopping`, `/locations`, or `/settings`) on a mobile viewport (`< 1024px`) and taps the `Quick Search` button in the top header
- **THEN** the unified Quick Search modal opens immediately over the current screen
- **AND** the mobile bottom dock layout remains unchanged (`grid-cols-1` `Scan` on inventory/subpages, or omitted on `/settings`, `/shopping/stores`, and `/help`)

#### Scenario: Active tab highlighted in mobile bottom navigation dock
- **WHEN** a user views `/shopping` on a mobile viewport
- **THEN** the mobile top header highlights `Shopping` with an `emerald` underline alongside `Inventory`

#### Scenario: Non-dock routes leave Inventory and Search tabs unhighlighted
- **WHEN** a user views a route outside `/` and `/shopping` (such as `/categories`, `/locations`, or `/products/:id`) on a mobile viewport
- **THEN** the mobile top header displays the screen `{title}` instead of the `Inventory | Shopping` tabs, and the bottom dock renders full-width `Scan` (`indigo`) without navigation links
- **AND** when a user views `/settings`, `/shopping/stores`, or `/help` on a mobile viewport, the mobile bottom dock is omitted completely

#### Scenario: Tapping Inventory from Shopping or a subpage restores the last visited inventory view and scroll offset
- **WHEN** a user views `/?status=overdue`, scrolls down the list, taps `Shopping` in the mobile top header to switch to `/shopping`, and then taps `Inventory` in the mobile top header
- **THEN** the application navigates back to `/?status=overdue` and restores the prior scroll position of the main content container

#### Scenario: Top header renders without backdrop blur on iOS
- **WHEN** a user views any page of the application on iOS Safari or in standalone PWA mode
- **THEN** the top `<header>` renders with a solid opaque background matching the active theme (`bg-white` in light mode, `dark:bg-slate-900` in dark mode), no `backdrop-blur` (`backdrop-filter`), and `fixed inset-x-0 top-0` positioning on mobile viewports (with matching top offset on the main content column and z-index below the slide-out drawer) so iOS WebKit registers the opaque top bar and renders the menu icon, page title, and help button crisply without top-edge blur artifacts

#### Scenario: Document root background matches top header in light and dark modes
- **WHEN** a user views the application in standalone iOS PWA mode in either light mode or dark mode
- **THEN** the document root (`:root` / `html` and `body`) uses `#ffffff` (`bg-white`) in light mode and `#0f172a` (`dark:bg-slate-900`) in dark mode so the iOS status bar / notch area matches the top `<header>` seamlessly without a darker band in dark mode, while the page canvas inside the layout retains `bg-slate-50` / `dark:bg-slate-950`

#### Scenario: Desktop viewport displays persistent sidebar
- **WHEN** a user opens the application on a desktop viewport
- **THEN** the navigation sidebar remains visible alongside the main content area (with the **`Scan`** button above `Shopping`) and the mobile bottom dock is hidden

#### Scenario: Brand logo displayed in navigation and auth screens
- **WHEN** a user views the application sidebar or the login/setup screen
- **THEN** the custom minimal box brand logo is rendered alongside the `itemized` wordmark instead of the generic box icon

#### Scenario: Favicon and PWA icons configured for browser and home-screen install
- **WHEN** a browser loads the application or installs it as a PWA on desktop, iOS, or Android
- **THEN** `index.html` links the custom SVG/PNG favicons and `apple-touch-icon` (`/apple-touch-icon.png`), declares iOS/mobile standalone full-screen meta tags (`apple-mobile-web-app-capable`, `mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style` set to `default` so iOS does not composite a translucent status-bar blur overlay over the top of the app, `apple-mobile-web-app-title`, and `viewport-fit=cover`), and `manifest.json` declares `192x192`, `512x512`, and maskable `512x512` PNG icons matching the custom brand logo

#### Scenario: Focusing a text input on iOS does not trigger automatic page zoom
- **WHEN** a user on iOS focuses any `<input>`, `<textarea>`, or `<select>` control in the application (such as Quick Search, mobile Search, scanner input, auth fields, or product forms)
- **THEN** the control renders with a font size of at least `16px` so iOS Safari and standalone web apps do not automatically zoom the viewport or push navigation items off-screen, while preserving user pinch-to-zoom accessibility

#### Scenario: Standalone iOS full-screen layout respects top safe-area inset
- **WHEN** the application runs as an added-to-home-screen full-screen app on an iOS device with a status bar notch or Dynamic Island
- **THEN** the top header and slide-out navigation drawer include top safe-area inset padding (`env(safe-area-inset-top)`) and the shell uses dynamic viewport height (`100dvh`) so navigation controls remain unobstructed

#### Scenario: Standalone iOS full-screen layout respects bottom safe-area inset without compressing the bottom dock
- **WHEN** the application runs as an added-to-home-screen full-screen app on an iOS device with a home indicator (`env(safe-area-inset-bottom) > 0`)
- **THEN** the mobile bottom navigation dock expands its total height by `env(safe-area-inset-bottom)` (`calc(4rem + env(safe-area-inset-bottom))`) alongside `pb-[env(safe-area-inset-bottom)]` so its buttons retain a full `4rem` height without vertical squishing or clipping, and the mobile navigation drawer footer includes bottom safe-area inset padding so account controls remain clear of the home indicator

### Requirement: Products list, sorting, and quick search
The Products view SHALL display matching inventory list views (`In Stock`, `Due Soon`, `Overdue`, `All Items`, and filtered category/location views) with stock counts, next-due item location, next due date, and status badges in a responsive table (desktop) / card layout (mobile with a padded checkbox tap target) with selection checkboxes, a mobile-only segmented status strip (`In Stock | Due Soon | Overdue | All`, using proportional tab widths without label truncation, matching Shopping Mode's tab height, and displaying responsive amber/rose indicator dots on narrow phones that upgrade to numeric count pills on wider mobile/tablet containers when counts `> 0`) and named removable Location/Category filter chips, bulk `Delete Product`, `Merge`, `Reclassify`, `Consume` (`amber`), `Consume All`, `Mark Spoiled`, `Add to List` (`indigo`), `Add to Cart` (`emerald`), and `Remove from List`, column/mobile sorting, filter/scroll/selection restoration across `/products/:id` drill-in, and a unified global Quick Search shared by the desktop/mobile modal and `/search`. `/?status=shopping_list` SHALL redirect to `/shopping`.

The unified Quick Search presentation SHALL use modal/sheet chrome matching the application's dialogs (top-anchored with top safe-area spacing on mobile so results remain above soft keyboards, centered command-palette sizing on desktop with a keyboard hint footer), query `GET /api/products?status=all&q=...` as the user types, omit the results divider and empty-results message while the query is empty, render `"No products match this search."` when a non-empty query returns zero matches, preserve `>= 16px` mobile input font sizing, and support `ArrowDown`, `ArrowUp`, `Enter` (opening the active result), and `Escape` (closing the modal even when focus is inside the search input). Each result row SHALL display the product name, matched active custom item names (`Product · Item Name`, summarizing additional matches when more than two match), category and location context (`next_location_name` falling back to `default_location_name`), stock count pill (`N in stock`), and `Overdue`, `Due`, and `Shopping List` / `Need N` status badges matching the inventory views, without selection checkboxes or merge controls. `/search` SHALL delegate to the same shared Quick Search presentation while keeping `?q=` URL syncing, deep-linking, and scroll/back-navigation restoration across `/products/:id`.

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
- **WHEN** a user uses Quick Search (modal or `/search`)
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
- **WHEN** a user opens Quick Search (from the desktop sidebar, mobile header, or keyboard shortcut), types a partial product name, and selects a result
- **THEN** the application navigates directly to that product's detail view and closes the Quick Search modal

#### Scenario: Quick Search renders rich product metadata, status badges, and matched custom item names
- **WHEN** Quick Search displays matching products from `GET /api/products?status=all&q=...`
- **THEN** each result row shows the product name, category and location context (`next_location_name` or `default_location_name`), stock count pill (`N in stock`), and applicable `Overdue`, `Due`, and `Shopping List` / `Need N` badges matching the inventory list
- **AND** when a result includes `matched_item_names` (such as `["Chicken Tortilla Soup"]` for `"Leftovers"`), the row renders the matched custom item name(s) alongside the product name (e.g., `Leftovers · Chicken Tortilla Soup`)

#### Scenario: Navigating Quick Search results with arrow keys, Enter, and Escape
- **WHEN** Quick Search has one or more results and focus is in the search input
- **THEN** pressing `ArrowDown` and `ArrowUp` cycles the active result selection, pressing `Enter` navigates to the active product, and pressing `Escape` closes the Quick Search modal

#### Scenario: Dedicated /search route delegates to the shared Quick Search UI
- **WHEN** a user visits `/search` directly (or deep-links to `/search?q=<query>`)
- **THEN** the page renders the same shared Quick Search presentation and rich result rows as the Quick Search modal, omits the divider and empty-results message while the query is empty, syncs `?q=` in the URL, and queries `GET /api/products?status=all&q=...` as the user types

#### Scenario: Mobile dock Search opens dedicated search page with identical behavior
- **WHEN** a user visits `/search` directly on a mobile viewport (without a `Search` button in the bottom dock)
- **THEN** the page displays the shared auto-focused `"Search products..."` input box (`>= 16px` font size on mobile, matching the Inventory filter input dimensions) with no divider or empty results space while the query is empty, queries `GET /api/products?status=all&q=...` as the user types, and displays a divider followed by matching products with the same rich metadata, status badges, and matched item names as the Quick Search modal

#### Scenario: Mobile search page displays empty-results message when no products match
- **WHEN** a user enters a non-empty search query on `/search` (or in the Quick Search modal) that matches no products
- **THEN** the view displays the divider below the search input and renders `"No products match this search."`

#### Scenario: Navigating back from a product opened via mobile search restores prior search results
- **WHEN** a user enters a query on `/search`, scrolls the results list, selects a matching product to navigate to `/products/:id`, and then navigates back (either via browser/iOS back navigation or the Product Detail page's back button)
- **THEN** the application returns to `/search?q=<query>` with the prior search query populated, the prior matching search results displayed, and the prior scroll position restored

#### Scenario: Navigating back from a product opened via a filtered inventory list restores list, filters, sort order, and scroll position
- **WHEN** a user views an inventory list (such as `In Stock` with a category/location filter, text filter `q`, and/or `sort` order), scrolls down the list, opens a product at `/products/:id`, and presses the Product Detail page's back button (or browser back)
- **THEN** the application returns to the exact originating list URL with `status`, `category_id`, `location_id`, `q`, and `sort` intact and restores the prior scroll position of the main content container

#### Scenario: Inventory list displays next-due item location
- **WHEN** a user views the inventory list for a product whose next-due item is in `"Fridge"` while its default location is `"Pantry"`
- **THEN** the product entry (table row on desktop and card on mobile) displays `"Fridge"` instead of `"Pantry"`

### Requirement: Keyboard shortcuts for desktop navigation
The web application SHALL support desktop and command-palette keyboard shortcuts: `Cmd+K` / `Ctrl+K` globally (even inside inputs) to toggle Quick Search, `/` outside inputs to open Quick Search, `g i` (In Stock), `g s` (Shopping), `g d` (Due Soon), `g o` (Overdue), `g a` (All Items), `g ?` (Open Help), `n` (New), `Esc` (close active modal or navigate back), and `?` (shortcuts modal), listing Quick Search in the shortcuts modal.

#### Scenario: Navigating with keyboard shortcut
- **WHEN** a user presses `g` followed by `s` outside of an input field
- **THEN** the application navigates to `/shopping`

#### Scenario: Opening and toggling Quick Search with Cmd+K, Ctrl+K, or /
- **WHEN** a user presses `Cmd+K` or `Ctrl+K` anywhere in the app (even while focus is inside an input), or presses `/` outside of an input field
- **THEN** Quick Search opens and focuses its search input (without typing `/` into the field), and pressing `Cmd+K` or `Ctrl+K` again while Quick Search is open closes it
- **AND** opening the Keyboard Shortcuts help modal (`?`) lists the Quick Search shortcut

#### Scenario: Shortcuts suppressed while typing
- **WHEN** a user types `g`, `n`, or `/` inside a search or form input
- **THEN** no navigation or `/` Quick Search shortcut is triggered
