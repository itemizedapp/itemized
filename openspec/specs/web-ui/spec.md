# web-ui Specification

## Purpose

Defines the responsive React web interface and installable PWA for browsing, searching, and managing household inventory, categories, locations, settings, printers, and label templates with a fresh, modern presentation built around the familiar sidebar-and-dock structure.

## Requirements

### Requirement: Responsive application shell and PWA support
The web application SHALL provide a responsive layout with a persistent desktop sidebar (replacing `Scan / Action` with **`Scan`** and using the `Store` icon for **`Shopping`**), a solid non-blurred top header bar that uses `position: fixed` across the full viewport width at `top: 0` on mobile viewports (`< 896px`, `< nav` with `--breakpoint-nav: 56rem`; with matching top offset on the main column below it so content is unobstructed) to suppress iOS standalone PWA top scroll-edge blur, a 1-tap **`Quick Search`** icon button in the mobile top header (`< 896px`) alongside the Help button so global cross-status search is reachable from any screen, a mobile drawer and pure-action mobile bottom dock (`< 896px`) using stacked icon-over-label tiles, top and bottom safe-area inset handling, document root (`html` and `body`) backgrounds matching the top header surface (`#ffffff` in light mode, `#0f172a` in dark mode) so the iOS status bar / notch area blends seamlessly with the header in both themes, automatic iOS input-focus zoom prevention without disabling manual pinch-to-zoom, the custom box brand logo in navigation and auth screens, and an installable PWA manifest with iOS full-screen home-screen meta tags (using `apple-mobile-web-app-status-bar-style` set to `default` rather than `black-translucent`), favicons, and Apple Touch Icon assets.

On mobile viewports (`< 896px`), the top header SHALL display text-only **`Inventory`** (`indigo` bottom underline when active on `/`) and **`Shopping`** (`emerald` bottom underline when active on `/shopping`, with an inline `emerald` count pill when active shopping count `N > 0`) navigation tabs when viewing `/` or `/shopping`, and SHALL display the screen `{title}` on all other routes (and on desktop `>= 896px`). Switching from `/` to `/shopping` SHALL save the current list URL and scroll position, and tapping **`Inventory`** in the mobile top header SHALL return to the most recently visited inventory list URL (defaulting to `/` when none was visited yet) with its prior scroll position restored.

When no page-level dock takeover is active, the mobile bottom dock (`< 896px`) SHALL render pure contextual actions (omitting `Inventory`, `Shopping`, and `Search` navigation links):
- On `/settings`, `/shopping/stores`, and `/help` (`/help/*`), the mobile bottom dock SHALL be omitted completely and `<main>` SHALL omit extra bottom-dock clearance padding.
- On inventory list views (`/` with no selection) and all other non-settings subpages (such as `/search`, `/products/:id`, `/locations`, `/categories`, or `/go/*`), the mobile bottom dock SHALL render a full-width `grid-cols-1` **`Scan`** action (`indigo`).

#### Scenario: Mobile viewport displays bottom navigation dock
- **WHEN** a user opens an inventory list page (`/`) on a mobile viewport (`< 896px`) with no items selected
- **THEN** the sidebar collapses into a toggleable drawer, the mobile top header displays text-only `Inventory` (`indigo` underline) and `Shopping` (`emerald` count pill when `N > 0`), and the bottom dock renders a full-width `grid-cols-1` `Scan` (`indigo`) button

#### Scenario: Mobile top header provides 1-tap global Quick Search without altering bottom dock
- **WHEN** a user views any main screen (such as `/`, `/shopping`, `/locations`, or `/settings`) on a mobile viewport (`< 896px`) and taps the `Quick Search` button in the top header
- **THEN** the unified Quick Search modal opens immediately over the current screen
- **AND** the mobile bottom dock layout remains unchanged (`grid-cols-1` `Scan` on inventory/subpages, or omitted on `/settings`, `/shopping/stores`, and `/help`)

#### Scenario: Active tab highlighted in mobile bottom navigation dock
- **WHEN** a user views `/shopping` on a mobile viewport (`< 896px`)
- **THEN** the mobile top header highlights `Shopping` with an `emerald` underline alongside `Inventory`

#### Scenario: Non-dock routes leave Inventory and Search tabs unhighlighted
- **WHEN** a user views a route outside `/` and `/shopping` (such as `/categories`, `/locations`, or `/products/:id`) on a mobile viewport (`< 896px`)
- **THEN** the mobile top header displays the screen `{title}` instead of the `Inventory | Shopping` tabs, and the bottom dock renders full-width `Scan` (`indigo`) without navigation links
- **AND** when a user views `/settings`, `/shopping/stores`, or `/help` on a mobile viewport, the mobile bottom dock is omitted completely

#### Scenario: Tapping Inventory from Shopping or a subpage restores the last visited inventory view and scroll offset
- **WHEN** a user views `/?status=overdue`, scrolls down the list, taps `Shopping` in the mobile top header to switch to `/shopping`, and then taps `Inventory` in the mobile top header
- **THEN** the application navigates back to `/?status=overdue` and restores the prior scroll position of the main content container

#### Scenario: Top header renders without backdrop blur on iOS
- **WHEN** a user views any page of the application on iOS Safari or in standalone PWA mode
- **THEN** the top `<header>` renders with a solid opaque background matching the active theme (`bg-white` in light mode, `dark:bg-slate-900` in dark mode), no `backdrop-blur` (`backdrop-filter`), and `fixed inset-x-0 top-0` positioning on mobile viewports (`< 896px`, with matching top offset on the main content column and z-index below the slide-out drawer) so iOS WebKit registers the opaque top bar and renders the menu icon, page title, and help button crisply without top-edge blur artifacts

#### Scenario: Document root background matches top header in light and dark modes
- **WHEN** a user views the application in standalone iOS PWA mode in either light mode or dark mode
- **THEN** the document root (`:root` / `html` and `body`) uses `#ffffff` (`bg-white`) in light mode and `#0f172a` (`dark:bg-slate-900`) in dark mode so the iOS status bar / notch area matches the top `<header>` seamlessly without a darker band in dark mode, while the page canvas inside the layout retains `bg-slate-50` / `dark:bg-slate-950`

#### Scenario: Desktop viewport displays persistent sidebar
- **WHEN** a user opens the application on a desktop viewport (`>= 896px`)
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

### Requirement: Sidebar status filters and hierarchy tree navigation
The navigation sidebar SHALL provide inventory status views (`In Stock`, `Due Soon`, `Overdue`, `All Items`) with live item/product badge counts for actionable lists, alongside a single unified **`Shopping`** navigation link (`/shopping`) and tabbed `Locations` and `Categories` hierarchy trees that filter the active inventory view while preserving the selected status.

#### Scenario: Filtering a status view by location
- **WHEN** a user is viewing `In Stock` and selects a nested location in the sidebar `Locations` tab
- **THEN** the product list filters to in-stock products in that location (and its descendants) while keeping the `In Stock` status active

#### Scenario: Sidebar shows unified Shopping link instead of separate Shopping List and Shopping Mode links
- **WHEN** a user views the desktop sidebar or mobile navigation drawer
- **THEN** one `Shopping` link (`/shopping`) is rendered with live shopping badges instead of separate `Shopping List` and `Shopping Mode` links

### Requirement: Products list, sorting, and quick search
The Products view SHALL display matching inventory list views (`In Stock`, `Due Soon`, `Overdue`, `All Items`, and filtered category/location views) with stock counts, next-due item location (or multi-location breakdown when stock spans two or more locations), next due date, and status badges in a responsive table (when the products content container is `>= 912px`, corresponding to `>= 1200px` viewport with the persistent `256px` desktop sidebar) / single-column card layout (when the products content container is `< 912px`, with a padded checkbox tap target) with selection checkboxes, a mobile-only segmented status strip (`In Stock | Due Soon | Overdue | All`, on `< 896px` viewports, using proportional tab widths without label truncation, matching Shopping Mode's tab height, and displaying responsive amber/rose indicator dots on narrow phones that upgrade to numeric count pills on wider mobile/tablet containers when counts `> 0`) and named removable Location/Category filter chips (`< 896px`), bulk `Delete Product`, `Merge`, `Reclassify`, `Consume` (`amber`), `Consume All`, `Mark Spoiled`, `Add to List` (`indigo`), `Add to Cart` (`emerald`), and `Remove from List`, column/toolbar sorting (synchronized to the same `912px` container threshold), filter/scroll/selection restoration across `/products/:id` drill-in, and a unified global Quick Search shared by the desktop/mobile modal and `/search`. `/?status=shopping_list` SHALL redirect to `/shopping`.

When a product has `location_counts` spanning a single location, `ProductsPage` and `QuickSearch` SHALL render that location name without a redundant count suffix (matching prior behavior). When a product has `location_counts` spanning two or more locations, `ProductsPage` desktop table rows and single-column cards (placed on a dedicated block below Category) SHALL display stacked rows with a leading tabular count pill and hanging-indent location path (dimming hierarchical parent prefixes so the leaf name stands out), capped at 2 entries plus `+N more` when 3 or more locations exist (with a `title` tooltip listing every location and count). `QuickSearch` (`/search` and modal) SHALL display Category on its own line followed by a compact wrapped inline row of matching leading-count-pill entries capped at 2 plus `+N more` (with the same full-breakdown `title` tooltip). When `location_counts` is empty, `ProductsPage` SHALL render `—` in the desktop table and omit the location segment on cards, while `QuickSearch` SHALL fall back to `default_location_name`.

The unified Quick Search presentation SHALL use modal/sheet chrome matching the application's dialogs (top-anchored with top safe-area spacing on mobile so results remain above soft keyboards, centered command-palette sizing on desktop with a keyboard hint footer), query `GET /api/products?status=all&q=...` as the user types, omit the results divider and empty-results message while the query is empty, render `"No products match this search."` when a non-empty query returns zero matches, preserve `>= 16px` mobile input font sizing, reflect products, variants, named items, barcodes, and QR codes in prompt/footer copy, and support `ArrowDown`, `ArrowUp`, `Enter` (opening the active result), and `Escape` (closing the modal even when focus is inside the search input). In modal mode, the header SHALL render a compact camera toggle button and a single trailing `X` button in a fixed slot that clears the input and retains input focus (`Clear search`) whenever the input is non-empty (`query.length > 0`) and dismisses the modal (`Close Quick Search`) when the input is empty, while `Escape` and backdrop clicks continue to dismiss the modal immediately. In `/search` page mode, the header SHALL also render the camera toggle button alongside the clear button when non-empty. Each product result row SHALL display the product name, matched variant names and/or matched active custom item names (`Product · Match Name`, combining `matched_variant_names` and `matched_item_names` with variants first, case-insensitively deduplicated, and summarizing additional matches when more than two match), category and location context (using the shared `location_counts` breakdown falling back to `next_location_name` or `default_location_name`), stock count pill (`N in stock`), and `Overdue`, `Due`, and `Shopping List` / `Need N` status badges matching the inventory views, without selection checkboxes or merge controls. `/search` SHALL delegate to the same shared Quick Search presentation while keeping `?q=` URL syncing, deep-linking, and scroll/back-navigation restoration across `/products/:id`.

Quick Search SHALL support scanning itemized QR codes, bare legacy UUIDs, and retail/custom barcodes via either hardware HID scanners or an optional live camera viewfinder, while leaving the inline `Filter products...` input on Inventory list views (`/`) unchanged as a plain list filter:
- **Itemized QR URLs**: When the trimmed query matches an itemized QR path (`/go/{i,p,l}/{token}` on any hostname or subpath prefix), Quick Search SHALL skip calling `GET /api/products`, suppress any `"No products match this search."` state, and render a highlighted, keyboard-selectable top option labeling the action for the matched kind (`item`, `product`, or `location`) together with the extracted `/go/{i,p,l}/{token}` path. Pressing `Enter` (including trailing `Enter` from an HID scanner) or activating that option SHALL navigate straight to `/go/{i,p,l}/{token}` (closing Quick Search in modal mode). Typing or pasting a QR URL SHALL NOT auto-redirect on input change so manual edits are not hijacked and navigating back to `/search?q=...` does not trigger a redirect loop.
- **Bare legacy UUIDs**: When the trimmed query is a bare UUID and the user submits via `Enter` (e.g., HID scanner) or camera scan, Quick Search SHALL resolve it via `POST /api/scan/resolve`. If resolved to `item`, `product`, or `location`, Quick Search SHALL navigate straight to `/go/i/{item.id}`, `/go/p/{product.id}`, or `/go/l/{location.id}` (closing Quick Search in modal mode). If resolved as `unknown`, Quick Search SHALL display `"No products match this search."`.
- **Optional live camera (always off by default)**: The Quick Search camera viewfinder SHALL always start **OFF** on all devices (both desktop and mobile), ignoring the `Scan` modal's device-local `Scanner Camera` auto-start preference. Toggling it on SHALL open a shared live barcode/QR viewfinder supporting native `BarcodeDetector` and self-hosted ZXing-WASM decoding, rear-camera default, torch toggle, lens selector, reticle/lock-on overlay, audio/haptic feedback, HTTPS-required error guidance, and leading-zero barcode debouncing. Scanning an itemized QR URL with the camera SHALL hold briefly for lock-on feedback, stop the camera, close the modal (in modal mode), and navigate straight to `/go/{i,p,l}/{token}`. Scanning a retail or custom barcode with the camera SHALL stop the camera and populate the search query with the scanned code so Quick Search displays matching product results for user selection (or `"No products match this search."` with the scanned code visible when unmatched). Toggling the camera off, closing the modal, pressing `Escape`, or unmounting Quick Search SHALL stop and release the active camera stream.

#### Scenario: Mobile inventory view displays segmented status pills and active filter chips
- **WHEN** a user opens an inventory list page (`/`) on a mobile viewport (`< 896px`, optionally filtered by a location or category)
- **THEN** a segmented `In Stock | Due Soon | Overdue | All` tab strip with proportional tab widths (no label truncation) and matching Shopping Mode tab height highlights the active inventory slice while preserving active filters when switching views
- **AND** any active `location_id` or `category_id` filter displays a named removable chip (`×`) below the toolbar showing the active location or category name

#### Scenario: Mobile status tabs adapt indicator dots and numeric count pills to container width
- **WHEN** `Due Soon` or `Overdue` has a status count greater than `0` on a mobile or tablet viewport (`< 896px`)
- **THEN** on narrow mobile containers (`< 420px`), `Due Soon` (`amber`) and `Overdue` (`rose`) display a compact semantic indicator dot beside the untruncated tab label with the exact count exposed to assistive technologies and hover/long-press tooltips
- **AND** on wider mobile and tablet containers (`>= 420px` and `< 896px`), those tabs display the numeric count pill instead of the indicator dot
- **AND** when a status count is `0` (or on `In Stock` and `All`), neither an indicator dot nor a count pill is rendered

#### Scenario: Desktop viewports display inventory list pages as a compact table
- **WHEN** a user views an inventory list page (`In Stock`, `Due Soon`, `Overdue`, `All Items`, or a filtered category/location view) on a desktop viewport where the local products container is `>= 912px` (`>= 1200px` viewport with the persistent `256px` desktop sidebar)
- **THEN** matching products are rendered in a semantic HTML table with a leading selection checkbox column (including a select-all header checkbox) followed by columns for Product, Category, Location, Stock, Next Due, and Shopping List (showing overdue, due-soon, and shopping-list badges where applicable) instead of cards, and activating a product link or non-checkbox/non-action portion of a row navigates to `/products/:id`

#### Scenario: Desktop sidebar with medium-width content pane shows single-column cards and toolbar sort
- **WHEN** a user views an inventory list page at a viewport between `896px` and `1199px` (persistent desktop sidebar visible, local products container `< 912px`)
- **THEN** the persistent desktop sidebar remains visible without the mobile segmented status strip or mobile bottom dock
- **AND** matching products render in the single-column card layout (`grid-cols-1`) with the toolbar sort control visible (`products-mobile-sort`) and the sticky floating bulk action bar (including `Select all` / `Deselect all` inside `More`) when products are selected

#### Scenario: Mobile viewports retain the single-column card view
- **WHEN** a user views any list page (`In Stock`, `Due Soon`, `Overdue`, `All Items`, or a filtered category/location view) on a mobile viewport (`< 896px`, where container width stays below `912px`)
- **THEN** the desktop table is hidden and matching products render in the single-column card layout with a selection checkbox (with an expanded touch target) in the top-right corner of each card, displaying product name, stock count pill in the badge row, category, next-due item location (or inline multi-location breakdown), due-date status, and shopping-list indicator, and tapping the card outside interactive controls navigates to `/products/:id`

#### Scenario: Multi-location product renders stacked leading-count-pill breakdown on desktop and mobile
- **WHEN** `Thai Basil` has `location_counts` `[{"location_id": 1, "location_name": "HWR", "count": 7}, {"location_id": 2, "location_name": "Guest Room", "count": 1}]`
- **THEN** the desktop `ProductsPage` table `Location` cell and the `ProductsPage` card (below Category) render stacked rows with leading count pills (`7` `HWR` and `1` `Guest Room`) and hanging indents, with `title="HWR (7), Guest Room (1)"`

#### Scenario: Three or more locations cap at two entries with +N more and full tooltip
- **WHEN** a product has `location_counts` across 4 locations (`HWR`: 5, `Guest Room`: 2, `Garage`: 1, `Cellar`: 1)
- **THEN** the desktop `ProductsPage` table cell, cards, and `QuickSearch` display the first 2 leading-count-pill entries (`5` `HWR`, `2` `Guest Room`) and `+2 more` with a `title` tooltip listing all 4 locations and counts

#### Scenario: Single-location product displays unchanged without count suffix
- **WHEN** a product has `location_counts` `[{"location_id": 1, "location_name": "HWR", "count": 8}]`
- **THEN** `ProductsPage` (table and cards) and `QuickSearch` display `HWR` without `(8)`

#### Scenario: Selecting products and bulk deleting from the desktop table
- **WHEN** a user selects one or more products using row checkboxes, card checkboxes, the desktop header select-all checkbox, or the `Select all` option inside the bulk `More` menu/sheet in any list view
- **THEN** toggling checkboxes updates the selection without navigating to `/products/:id` or mutating data, the responsive bulk actions bar remains visible (sticky floating bar on `>= 896px`, bottom navigation dock takeover on `< 896px`) showing the selected count, primary workflow action(s), and `More` menu/sheet, confirming `Delete Product` inside `More` removes the selected products via `DELETE /api/products/{id}`, clears the selection, and refreshes the product list and sidebar counts (while canceling leaves products unchanged), and changing active filters, status, or search clears the current selection

#### Scenario: Mobile and tablet viewports take over the bottom dock during selection
- **WHEN** a user selects one or more products on a mobile or tablet viewport (`< 896px`)
- **THEN** the default bottom navigation dock is replaced by a stacked icon-over-label 4-slot bulk action dock displaying `Clear (N)` (`slate`, left), two full-bleed colored primary action tiles in the center, and `More` (`slate`, right) opening an upward sheet titled `"Actions for N selected product(s)"` containing `Select all` / `Deselect all` and domain-grouped actions separated by plain hairline dividers (`Stock`, `Shopping`, `Catalog`, and `Delete Product`)
- **AND** when selected items include in-stock units and at least one item can be added to the shopping list, the two primary tiles display **`Consume`** (`amber`) and **`Add to List`** (`indigo`) (falling back to **`Add to Cart`** in `emerald` in the second slot if all selected items are already manually on the shopping list)
- **AND** when selected items have zero in-stock units, the primary tiles promote **`Add to List`** (`indigo`, when addable) alongside **`Add to Cart`** (`emerald`)
- **AND** clearing the selection or finishing a bulk action restores the context-aware bottom navigation dock

#### Scenario: Bulk consuming selected in-stock products with batch Undo
- **WHEN** a user selects one or more products that include in-stock units and activates `Consume` in the bulk action bar (or `More` menu)
- **THEN** the application calls `POST /api/products/{id}/consume-next` (including `{ "location_id": <active> }` when a `location_id` filter is active) for each selected product with `in_stock_count > 0`, clears the selection on full success (retaining only failed IDs on partial failure), refreshes the product list and sidebar counts, and displays a toast with an `Undo` action that restores all consumed items in the batch via `PATCH /api/items/{id}` with `{"consumed_on_date": null}`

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
- **WHEN** a user views an inventory list page where the table is visible (`>= 912px` container) and clicks the `Product`, `Category`, `Location`, `Stock`, `Next Due`, or `Shopping List` column header button
- **THEN** the product list sort order updates to `name`, `category`, `location`, `stock`, `due_date`, or `shopping_list` respectively, fetches `/api/products` with that `sort` parameter, stays synchronized with the shared sort state, and indicates the active sort column

#### Scenario: Desktop viewports hide toolbar sort dropdown controls
- **WHEN** a user views an inventory list page where the table is displayed (local products container `>= 912px`)
- **THEN** both the full `Sort: ...` `<select>` dropdown and the compact icon-only sort dropdown button in the toolbar are hidden so users sort via the table column headers instead

#### Scenario: Compact single-row toolbar on narrow index viewports
- **WHEN** a user views an inventory index page (`In Stock`, `Due Soon`, `Overdue`, `All Items`, or a filtered category/location view) on a narrow viewport (container `< 540px`) where the filter input, full `Sort: ...` select, and `+ New Product` button do not fit on one line
- **THEN** the toolbar keeps the filter input, sort control, and create button on a single horizontal line by rendering an icon-only sort dropdown button (with accessible label `Sort products`) and an icon-only `+` link (with accessible label `New Product`) instead of the full-width text controls

#### Scenario: Changing sort order via the compact sort dropdown button
- **WHEN** a user activates the compact sort dropdown button on a narrow index page (container `< 540px`)
- **THEN** a dropdown menu opens displaying the available sort options in the exact order of the desktop table columns (`Name`, `Category`, `Location`, `Stock Count`, `Soonest Due`, `Shopping List`) with the active option indicated, selecting an option updates the product list sort order and closes the menu, and clicking outside or pressing `Escape` closes the menu without changing the sort order

#### Scenario: Full-label toolbar controls on wider viewports
- **WHEN** a user views an inventory index page with container width `>= 540px` and `< 912px` (either wider mobile `< 896px` or desktop sidebar + cards `896px–1199px`)
- **THEN** the toolbar displays the filter input, full `Sort: ...` dropdown (with options in table column order), and `+ New Product` button with visible text labels on a single row
- **AND** when the container is `>= 912px` (table view), the toolbar displays the filter input and `+ New Product` button without the toolbar sort dropdown

#### Scenario: Applying a filter on wider viewports shows inline Clear Filters without vertical layout shift
- **WHEN** a user applies an active filter (search text, category, or location) on an inventory index page at a wider viewport where the `Clear Filters` button fits inline in the primary toolbar row
- **THEN** the inline `Clear Filters` button appears in the primary toolbar row without adding extra vertical spacing below the toolbar or pushing the product list downward, while narrower viewports continue to render the wrapped `Clear Filters` button in a spaced secondary row below the primary toolbar row

#### Scenario: Quick fuzzy search navigates to product
- **WHEN** a user opens Quick Search (from the desktop sidebar, mobile header, or keyboard shortcut), types a partial product name, and selects a result
- **THEN** the application navigates directly to that product's detail view and closes the Quick Search modal

#### Scenario: Quick Search renders rich product metadata, status badges, and matched custom item names
- **WHEN** Quick Search displays matching products from `GET /api/products?status=all&q=...`
- **THEN** each result row shows the product name, category and location context (inline `location_counts` breakdown when split across 2+ locations, single location when 1, or `default_location_name` when 0), stock count pill (`N in stock`), and applicable `Overdue`, `Due`, and `Shopping List` / `Need N` badges matching the inventory list
- **AND** when a result includes `matched_item_names` (such as `["Chicken Tortilla Soup"]` for `"Leftovers"`), the row renders the matched custom item name(s) alongside the product name (e.g., `Leftovers · Chicken Tortilla Soup`)

#### Scenario: Quick Search renders matched variant names and combines variant and item matches
- **WHEN** Quick Search displays a product with `matched_variant_names` (such as `["Spaghetti 16 oz Box"]` for `"Pasta"`)
- **THEN** the row renders the matched variant name(s) alongside the product name (e.g., `Pasta · Spaghetti 16 oz Box`)
- **AND** when both `matched_variant_names` and `matched_item_names` are present, they are combined (variants first, case-insensitively deduplicated) and truncated to at most two names plus `+N more`
- **AND** inventory list views (`ProductsPage`) continue to filter by variant name via `GET /api/products?q=...` without adding inline variant subtitles to product rows

#### Scenario: Navigating Quick Search results with arrow keys, Enter, and Escape
- **WHEN** Quick Search has one or more results and focus is in the search input
- **THEN** pressing `ArrowDown` and `ArrowUp` cycles the active result selection, pressing `Enter` navigates to the active product, and pressing `Escape` closes the Quick Search modal

#### Scenario: Quick Search modal shows a single X button that clears text before dismissing
- **WHEN** a user opens the Quick Search modal with an empty query
- **THEN** the header displays a compact camera toggle button and a single trailing `X` button (`Close Quick Search`) that dismisses the modal when activated
- **AND** when the user enters any text (including whitespace), the header still displays only one `X` button (`Clear search`) in the same fixed slot alongside the camera toggle; activating it clears the query and refocuses the search input without closing the modal
- **AND** activating the `X` button again once the input is empty dismisses the modal, while pressing `Escape` or clicking the backdrop still closes the modal immediately even when text is entered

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
- **THEN** the product entry (table row or card) displays `"Fridge"` instead of `"Pantry"`

#### Scenario: Scanning or entering an itemized QR URL in Quick Search navigates directly to the label page
- **WHEN** a user enters or scans an itemized QR URL such as `https://example.com/go/i/42`, `https://my.itemizedapp.com/go/p/12`, or `/itemized/go/l/3` into Quick Search (modal or `/search`)
- **THEN** Quick Search does not call `GET /api/products` and displays a highlighted top action option showing the matched entity action and `/go/{i,p,l}/{token}` path instead of `"No products match this search."`
- **AND** pressing `Enter` (such as from an HID hardware scanner) or clicking that option navigates straight to `/go/{i,p,l}/{token}` and closes the modal when in modal mode
- **AND** navigating back to `/search?q=<qr-url>` does not trigger an automatic redirect loop

#### Scenario: Scanning an itemized QR URL with the Quick Search camera navigates directly
- **WHEN** a user enables the Quick Search camera toggle and scans an itemized QR code (`/go/{i,p,l}/{token}` on any hostname or subpath)
- **THEN** Quick Search stops the camera after brief lock-on feedback, closes the modal when in modal mode, and navigates straight to `/go/{i,p,l}/{token}`

#### Scenario: Submitting a bare legacy UUID in Quick Search resolves and navigates
- **WHEN** a user submits a bare UUID via `Enter` (such as from an HID scanner) or camera scan in Quick Search
- **THEN** Quick Search calls `POST /api/scan/resolve` with the UUID and, when resolved to `item`, `product`, or `location`, navigates straight to `/go/i/{item.id}`, `/go/p/{product.id}`, or `/go/l/{location.id}` (closing the modal in modal mode)
- **AND** when `POST /api/scan/resolve` returns `kind: "unknown"`, Quick Search displays `"No products match this search."`

#### Scenario: Quick Search camera starts off by default on all devices and releases on close
- **WHEN** a user opens Quick Search (modal or `/search`) on desktop or mobile, even if the `Scan` modal's `Scanner Camera` preference is set to `Auto` or `On`
- **THEN** the live camera viewfinder is hidden and inactive until the user activates the camera toggle button
- **AND** toggling the camera off, closing the modal, pressing `Escape`, or leaving `/search` stops and releases the active camera stream

#### Scenario: Scanning a retail or custom barcode with the Quick Search camera populates search results
- **WHEN** a user enables the Quick Search camera toggle and scans a retail or custom barcode (such as a UPC/EAN or Code128 value)
- **THEN** Quick Search stops the camera, populates the search input with the scanned barcode value, and queries `GET /api/products?status=all&q=...` so the user can pick from matching results (or see `"No products match this search."` with the scanned barcode still visible)

#### Scenario: Inline Inventory filter remains a plain list filter
- **WHEN** a user interacts with the `Filter products...` input on the main Inventory list view (`/`)
- **THEN** no camera toggle or QR quick-action navigation option is rendered in that filter input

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

### Requirement: Keyboard shortcuts for desktop navigation
The web application SHALL support desktop and command-palette keyboard shortcuts: `Cmd+K` / `Ctrl+K` globally (even inside inputs) to toggle Quick Search, `/` outside inputs to open Quick Search, `g i` (In Stock), `g s` (Shopping), `g d` (Due Soon), `g o` (Overdue), `g a` (All Items), `g ?` (Open User Guide), `n` (New), `Esc` (close active modal or navigate back), and `?` (shortcuts modal), listing Quick Search in the shortcuts modal.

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

### Requirement: Authentication and settings views
The web application SHALL provide dedicated views for first-run Admin setup, Login (displaying an OIDC sign-in button when OIDC is configured, or automatically redirecting to `/api/auth/oidc/login` without rendering the local email/password form when Force OIDC is active on an initialized instance), and Settings organized into navigable panels synced to the URL query parameter (`/settings?tab=<id>`, defaulting to `account`): a consistent, top-anchored, independently scrollable left vertical sub-navigation and independently scrollable content pane on desktop (`>= lg`, `>= 1024px`, preventing two sidebars from appearing simultaneously alongside the `896px+` main sidebar) collapsing to a custom styled grouped dropdown menu preserving hierarchy (closing on selection, outside click, or `Escape`) on narrower viewports (`< lg`, `< 1024px`), grouped into **Personal** panels accessible to all authenticated users (**Account & Preferences** [`account`]: email, password, appearance theme, and quick-actions preference; **Notifications** [`notifications`]: PWA push device enrollment, test notification, and daily digest preferences; **API Tokens** [`api-tokens`]: personal Bearer token creation and revocation) and **Admin** panels visible only to administrators (**General** [`general`]: `base_url`, `due_date_average_count`, `currency_code`, `timezone`, and `audit_interval_days`; **Users & SSO** [`users-sso`]: household user management and OIDC configuration including Force OIDC, configurable scopes, and opt-in Admin group role mapping; **AI & Classification** [`ai`]: LLM product classification provider settings; **Label Printing** [`printing`]: printers CRUD + test print and ZPL label template editor with variable reference and reset-to-default). General, OIDC, and AI & Classification forms SHALL each save independently via partial `PATCH /api/settings` requests. In the General panel, when `base_url_source` is `"env"`, the Base URL input SHALL be read-only with a `"Managed by BASE_URL environment variable"` notice and omitted from `PATCH /api/settings`; when not env-managed, the input SHALL bind to `base_url_configured` with the effective `base_url` shown as a placeholder and SHALL include `base_url` in `PATCH /api/settings` only when edited (so saving unrelated General fields never persists a request-derived URL, and clearing the input reverts to the derived fallback). When an authenticated user clicks Logout, the web application SHALL revoke the session via `POST /api/auth/logout`, clear cached authenticated application data, reset the browser route to `/`, and immediately transition to the Login view (or trigger the Force OIDC redirect when Force OIDC is active) without requiring a manual page refresh.

When `GET /api/auth/status` reports `auth_mode: "home_assistant"`, the web application SHALL:
- Display `user.display_name || user.username || user.email` as the signed-in user label in navigation and Settings;
- Omit the Logout button from the navigation shell;
- Display a Home Assistant access-required message (without local login or setup forms) if `user` is `null`;
- In **Account & Preferences**, omit the email/password edit form in favor of a read-only Home Assistant identity summary (`"Managed by Home Assistant"`) while keeping **Appearance** (theme) and **Quick Actions** editable;
- In **Users & SSO**, hide the OIDC configuration card, user creation form, and role-editing controls (indicating Home Assistant manages users and roles) while retaining the delete button for non-self user rows so admins can prune departed or legacy accounts.

#### Scenario: Non-admin user opens Settings
- **WHEN** a logged-in `member` opens Settings (including via a direct admin tab URL such as `/settings?tab=printing`)
- **THEN** only the **Personal** navigation group (`Account & Preferences`, `Notifications`, `API Tokens`) is displayed, any admin tab parameter falls back to `Account & Preferences`, the **Admin** navigation group and panels are hidden, and admin API endpoints (`/api/settings`, `/api/users`, `/api/printers`, `/api/label-templates`) are not queried

#### Scenario: Switching Settings panels updates the URL and active panel
- **WHEN** a logged-in `admin` clicks **Label Printing** in the Settings sub-navigation (or opens the custom mobile dropdown and selects **Label Printing** under **Admin**)
- **THEN** the URL updates to `/settings?tab=printing`, **Label Printing** is indicated as the active navigation item, the desktop left sub-navigation remains anchored at the exact same top and left position without shifting and scrolls independently of the content pane, and the Label Printers and ZPL Label Templates cards are rendered in the content area

#### Scenario: Mobile Settings dropdown preserves Personal and Admin grouping
- **WHEN** a logged-in `admin` opens the custom mobile Settings dropdown on a viewport below `lg` (`< 1024px`)
- **THEN** the popover menu displays **Personal** (`Account & Preferences`, `Notifications`, `API Tokens`) and **Admin** (`General`, `Users & SSO`, `AI & Classification`, `Label Printing`) group headings, closes when selecting an item, clicking outside, or pressing `Escape`, whereas a logged-in `member` sees only the **Personal** group

#### Scenario: Admin changes another user's role in Settings
- **WHEN** `auth_mode` is `local` and a logged-in `admin` opens the **Users & SSO** panel in Settings and changes another user's role dropdown in Household Users from `member` to `admin` (or `admin` to `member`)
- **THEN** the application calls `PATCH /api/users/{id}` with the new role, refreshes the user list, and displays confirmation (while keeping the signed-in admin's own role non-editable)

#### Scenario: Admin configures OIDC options in Settings
- **WHEN** `auth_mode` is `local` and a logged-in `admin` opens **Users & SSO** in Settings
- **THEN** both the "Auto-provision new household members on OIDC login" and "Force OIDC login" checkboxes under OIDC settings are disabled until both Issuer URL and Client ID are populated, and saving persists `oidc_auto_provision` and `oidc_force` (alongside the other OIDC fields) via `PATCH /api/settings` without requiring or overwriting unrelated General or LLM fields

#### Scenario: Admin configures OIDC scopes and Admin group mapping in Settings
- **WHEN** `auth_mode` is `local` and a logged-in `admin` opens **Users & SSO** in Settings with Issuer URL and Client ID populated
- **THEN** the **OIDC Scopes** input is editable (placeholder `openid profile email`), the **Assign Admin role from OIDC group** checkbox is enabled (disabled when Issuer URL/Client ID are empty or in Demo Mode), toggling it on reveals the **Groups claim** (placeholder `groups`) and **Admin group** (placeholder `itemized-admins`) inputs, and saving persists `oidc_scopes`, `oidc_groups_claim`, and `oidc_admin_group` via `PATCH /api/settings` with all labels localized across supported locales

#### Scenario: Unchecking Admin group mapping clears oidc_admin_group on save
- **WHEN** `oidc_admin_group` was previously configured and an admin unchecks **Assign Admin role from OIDC group** and saves OIDC settings
- **THEN** the `PATCH /api/settings` payload sends `oidc_admin_group: ""` so role mapping is disabled without requiring a separate boolean setting

#### Scenario: Admin saves General or AI settings independently
- **WHEN** a logged-in `admin` edits **Base URL** or **Location Audit Interval (days)** in the **General** panel (or **LLM Provider** in **AI & Classification**) and clicks its Save button
- **THEN** the application sends a partial `PATCH /api/settings` payload containing only that panel's fields and displays confirmation

#### Scenario: Env-managed Base URL is read-only in General settings
- **WHEN** `GET /api/settings` returns `base_url_source: "env"` and an admin views **Settings → General** and saves a currency, audit interval, or due-date average change
- **THEN** the Base URL input is disabled/read-only displaying `"Managed by BASE_URL environment variable"` and the `PATCH /api/settings` payload omits `base_url`

#### Scenario: Saving currency without editing Base URL does not persist derived URL
- **WHEN** `GET /api/settings` returns `base_url_source: "request"`, `base_url_configured: ""`, and `base_url: "http://localhost:8080"`, and the admin changes `currency_code` without modifying Base URL
- **THEN** the Base URL input displays `http://localhost:8080` as placeholder text and `PATCH /api/settings` omits `base_url`

#### Scenario: Unauthenticated user lands on login screen with Force OIDC active
- **WHEN** `auth_mode` is `local` and an unauthenticated visitor opens the application on an initialized instance where `GET /api/auth/status` returns `oidc_enabled: true` and `oidc_force: true`
- **THEN** the login view does not render the local email/password form, automatically redirects the browser to `/api/auth/oidc/login`, and displays a redirecting message with a manual "Sign in with OIDC" fallback link

#### Scenario: Logging out returns the user to the login screen immediately
- **WHEN** `auth_mode` is `local` and an authenticated user (signed in via local credentials or optional OIDC) on any route (such as `/` or `/settings`) clicks the Logout button
- **THEN** the application calls `POST /api/auth/logout`, clears cached authenticated data, resets the URL path to `/`, and immediately renders the Login view without requiring a manual page refresh

#### Scenario: Logging out with Force OIDC active initiates OIDC redirect
- **WHEN** `auth_mode` is `local` and an authenticated user on an initialized instance with `oidc_enabled: true` and `oidc_force: true` clicks the Logout button
- **THEN** the application calls `POST /api/auth/logout`, clears cached authenticated data, resets the URL path to `/`, and immediately renders the unauthenticated Force OIDC view which redirects the browser to `/api/auth/oidc/login` without requiring a manual page refresh

#### Scenario: Home Assistant mode adapts navigation, Account, and Users views
- **WHEN** `GET /api/auth/status` returns `auth_mode: "home_assistant"` with a signed-in admin user having `display_name: "Alice"`
- **THEN** the sidebar/drawer displays `"Alice"` without a Logout button, **Account & Preferences** hides email/password inputs while allowing theme and quick-action updates, and **Users & SSO** hides the OIDC card, Add User form, and role dropdowns while allowing deletion of non-self users

#### Scenario: Direct unauthenticated access in Home Assistant mode explains how to open the app
- **WHEN** `GET /api/auth/status` returns `auth_mode: "home_assistant"` and `user: null`
- **THEN** the application displays an informational screen instructing the user to open itemized via Home Assistant rather than rendering a local email/password or first-run setup form

### Requirement: Modal dialog backdrop dismissal
Every modal dialog in the web application (including the Scanner modal, Barcode Scan modal, Quick Search dialog, Keyboard Shortcuts help dialog, Merge Products dialog, and Reclassify Products dialog) SHALL close when the user clicks or taps the backdrop area outside the dialog panel, and SHALL remain open when the user interacts with elements inside the dialog panel or finishes a pointer drag on the backdrop that started inside the dialog panel.

#### Scenario: Clicking outside a modal dialog closes it
- **WHEN** a modal dialog (Scanner, Barcode Scan, Quick Search, Keyboard Shortcuts, Merge Products, or Reclassify Products) is open and the user clicks or taps the darkened backdrop outside the dialog panel
- **THEN** the modal dialog closes (triggering the same close behavior as its close button)

#### Scenario: Clicking inside a modal dialog does not close it
- **WHEN** a modal dialog is open and the user clicks or taps inside the dialog panel (including its header, body, form inputs, or non-closing controls)
- **THEN** the modal dialog remains open

#### Scenario: Dragging from inside a modal dialog onto the backdrop does not close it
- **WHEN** a modal dialog is open and the user presses the pointer inside the dialog panel (for example, to select text in an input) and releases it on the backdrop outside the dialog panel
- **THEN** the modal dialog remains open

### Requirement: iOS and mobile form control layout and dark-mode styling
Form controls in multi-column responsive grids—including `<input type="date">` and `<select>`—SHALL stay within column bounds on iOS, clip long option text, keep uniform heights, and match theme `color-scheme`. Main vertical scroll containers SHALL set `overflow-x-hidden`. In the cohesive Purchase and Cart Enrichment form, `Label Mode` SHALL render only when `printers_enabled` is `true` without empty trailing columns.

#### Scenario: Due Date does not overlap Label Mode in the Purchase form on iOS
- **WHEN** `printers_enabled` is `true` and a user opens the `Scan & Action` Purchase form (or Cart Enrichment sheet) on an iOS mobile viewport (whether `Due Date` is empty or populated)
- **THEN** the `Due Date` input stays strictly within its assigned grid column (`min-width: 0`, `max-width: 100%`) without extending behind the adjacent `Label Mode` selector

#### Scenario: Adjacent Purchase form controls align vertically with consistent height
- **WHEN** a user views the `Quantity`, `Purchased Date`, `Due Date`, and (when `printers_enabled` is `true`) `Label Mode` grid in the `Scan & Action` Purchase form or Cart Enrichment sheet on iOS or desktop
- **THEN** all visible controls render with uniform height and aligned baselines without vertical collapse when `Due Date` is empty

#### Scenario: Purchase form omits Label Mode when no printers are configured
- **WHEN** `printers_enabled` is `false` and a user opens the `Scan & Action` Purchase form or Cart Enrichment sheet
- **THEN** the `Label Mode` selector is not rendered and the remaining `Quantity`, `Purchased Date`, and `Due Date` controls render cleanly without an empty trailing column on desktop

#### Scenario: Native form chrome respects dark theme contrast
- **WHEN** a user views native `<select>` or `<input type="date">` controls across the web application on iOS or desktop while dark mode is active
- **THEN** the root document declares `color-scheme: dark` so native select chevrons, calendar icons, and picker sheets render with dark-theme contrast

#### Scenario: Native form chrome respects light theme contrast
- **WHEN** a user views native `<select>` or `<input type="date">` controls across the web application on iOS or desktop while light mode is active
- **THEN** the root document declares `color-scheme: light` so native select chevrons, calendar icons, and picker sheets render with light-theme contrast

#### Scenario: Long native select options do not trigger horizontal scrolling on iOS PWA
- **WHEN** a user views a page containing long native `<select>` options (such as `/settings?tab=printing`) in iOS Safari or standalone PWA mode where form controls render at `16px`
- **THEN** `<select>` text is clipped cleanly inside its box (`max-width: 100%`, `overflow: hidden`, `text-overflow: ellipsis`) and `<main id="main-content">` explicitly sets `overflow-x-hidden` so the page cannot scroll horizontally into blank space

### Requirement: Duplicate prevention and similar-product guidance on product form
On `/products/new` and `/products/:id/edit`, the Product Name field SHALL display a concise naming convention hint (e.g., `Item, Variety, Detail`) and, as the user types, SHALL query and display a live debounced list of similar existing products (excluding the product currently being edited) with links to view them, clearly highlighting any exact case-insensitive duplicate name and surfacing API `409 Conflict` duplicate errors inline.

#### Scenario: Typing a product name shows similar existing products on the Product form
- **WHEN** a user opens `/products/new` and types `"Apples, Fuji"` while `"Apples, Gala"` and `"Apples, Red"` exist
- **THEN** the form displays a `"Similar existing products"` list containing links to `"Apples, Gala"` and `"Apples, Red"`

#### Scenario: Exact duplicate name conflict is surfaced inline on Product form
- **WHEN** a user submits `/products/new` with a name that already exists case-insensitively and the API responds with HTTP 409 Conflict
- **THEN** the form displays an inline error message naming the existing product (with a link to it) without losing the entered form state

### Requirement: Brand name capitalization
The web application SHALL render the brand name in lowercase as `itemized` everywhere—including the browser `<title>`, PWA manifest (`name` and `short_name`), iOS `apple-mobile-web-app-title`, navigation wordmark, loading states, error messages, and UI copy—except when `Itemized` is the first word of a sentence.

#### Scenario: Metadata and PWA manifest use lowercase brand name
- **WHEN** a browser loads `index.html` or installs the application via `manifest.json`
- **THEN** `<title>`, `apple-mobile-web-app-title`, `manifest.json` `name`, and `manifest.json` `short_name` all use lowercase `itemized`

#### Scenario: In-app UI copy uses lowercase brand name mid-sentence
- **WHEN** a user views the loading screen, navigation wordmark, or camera HTTPS error message
- **THEN** `itemized` appears in lowercase everywhere mid-sentence or in labels, and `Itemized` is capitalized only when it starts a sentence

### Requirement: Sidebar footer menu alignment
The navigation sidebar footer (in both the desktop sidebar and mobile slide-out drawer) SHALL align the `User Guide` link (`BookOpen` icon linking to `/help`) and the account/settings link (`user.email`) on the same leading horizontal axis with matching padding, icon sizing, icon-to-label spacing, and interactive surface styling, while preserving email truncation, the right-aligned `Logout` button (outside demo mode), and mobile bottom safe-area inset padding.

#### Scenario: Help and account settings links align vertically in sidebar footer
- **WHEN** a user views the navigation sidebar footer on desktop or in the mobile slide-out drawer
- **THEN** the `User Guide` link and the account/settings (`user.email`) link share the same horizontal inset (`px-2`), vertical padding (`py-1.5`), rounded surface treatment (`rounded-lg`), and icon-to-label gap (`gap-2`) so their icons and text labels align on the same vertical axis

#### Scenario: Long email address truncates without misaligning icons or pushing Logout out of view
- **WHEN** a signed-in user has a long email address in a non-demo session
- **THEN** the settings icon remains fixed-size (`shrink-0`), the email text truncates cleanly with an ellipsis inside its flex container (`min-w-0 flex-1`), and the `Logout` button remains visible and right-aligned beside it

#### Scenario: Active route state highlighted for both Help and Settings links
- **WHEN** a user navigates to `/help` or `/settings`
- **THEN** the corresponding sidebar footer link displays the active highlight style while maintaining identical horizontal alignment with the other footer link

### Requirement: Conditional Label Print Mode field on product form
On `/products/new` and `/products/:id/edit`, the Product form SHALL display the `Label Print Mode` selector only when at least one printer is configured (`printers_enabled` is `true`). When no printers are configured, the form SHALL omit the `Label Print Mode` selector and submit the existing product's `label_print_mode` (or default `"per_item"` when creating a new product) unchanged.

#### Scenario: Product form omits Label Print Mode when no printers are configured
- **WHEN** `printers_enabled` is `false` and a user opens `/products/new` or `/products/:id/edit`
- **THEN** the `Label Print Mode` select field is not rendered and saving the form succeeds while preserving the product's stored or default `label_print_mode`

#### Scenario: Product form shows Label Print Mode when a printer is configured
- **WHEN** `printers_enabled` is `true` and a user opens `/products/new` or `/products/:id/edit`
- **THEN** the `Label Print Mode` select field (`One label per item`, `Single product label`, `No label`) is displayed and editable

### Requirement: Empty-catalog onboarding card on the home page
When the household catalog has zero total products (`status_counts.all === 0`) and no active filters on `/`, the web application SHALL render a Get Started onboarding card instead of `"No products match this view."`. The card SHALL provide a 1-click `Load Starter Setup` action (with completion state and links to `/locations` and `/categories`), direct `Scan / Action` and `+ New Product` controls, and a conditional HTTPS/camera notice when `!window.isSecureContext` on non-localhost hosts.

For signed-in `admin` users, the card SHALL also render two guided configuration steps before adding the first item:
1. **Confirm timezone & currency**: Displays the effective household timezone and currency code, provides a 1-click button that saves the browser-detected IANA timezone (or confirms the current effective timezone when it matches or no browser timezone is available) via `PATCH /api/settings` so `timezone_configured` is persisted and the step marks completed, and includes a link to `/settings?tab=general` to customize currency or timezone.
2. **Enable AI naming & receipt matching (Optional)**: Shown only when Demo Mode is inactive, summarizes free-tier benefits for UPC name normalization and receipt matching, links to `/settings?tab=ai`, and displays a completed state when `llm_enabled` or `receipt_scan_enabled` is `true` (including environment-configured or operator-managed configurations).

Non-admin (`member`) users SHALL NOT see the admin-only timezone/currency or AI setup steps.

#### Scenario: Fresh instance displays Get Started card with 1-click starter setup
- **WHEN** a user lands on `/` on a fresh instance with zero products, zero categories, and zero locations
- **THEN** the page displays the Get Started onboarding card instead of `"No products match this view."`, with a `Load Starter Setup` button and links to `/locations` and `/categories`
- **AND** clicking `Load Starter Setup` calls `POST /api/onboarding/starter-taxonomy`, refreshes the sidebar category/location trees, and updates Step 1 to show a completed state

#### Scenario: Admin confirms browser-detected timezone in 1 click on onboarding card
- **WHEN** a signed-in `admin` lands on `/` with an empty catalog, `timezone_configured` is empty, and the browser reports an IANA timezone (for example `"America/New_York"`) while the server defaults to `"UTC"` and `"USD"`
- **THEN** the onboarding card shows the current timezone/currency alongside a 1-click confirmation button and a link to `/settings?tab=general`
- **AND** clicking the 1-click button sends `PATCH /api/settings` with `{ "timezone": "America/New_York" }`, refreshes settings, and updates the timezone step to a completed state

#### Scenario: Admin sees optional AI step linking to Settings or completed state when active
- **WHEN** a signed-in `admin` lands on `/` with an empty catalog outside Demo Mode
- **THEN** if `llm_enabled` and `receipt_scan_enabled` are both `false`, the AI step links to `/settings?tab=ai`
- **AND** if either `llm_enabled` or `receipt_scan_enabled` is `true`, the AI step displays a completed state summarizing the active AI capability with a link to `/settings?tab=ai`

#### Scenario: Demo mode hides AI setup step and non-admins omit admin-only steps
- **WHEN** a `member` user views the empty-catalog onboarding card on `/` (or an admin views it while Demo Mode is active)
- **THEN** non-admin users see only the starter setup step, add-first-item step, and conditional HTTPS notice without timezone or AI setup actions
- **AND** in Demo Mode, the AI setup mutation step is hidden

#### Scenario: Onboarding card triggers Scan / Action and New Product
- **WHEN** a user views the Get Started onboarding card on `/`
- **THEN** clicking `Scan / Action` opens the Scan / Action modal in Purchase mode, and clicking `+ New Product` navigates to `/products/new`

#### Scenario: Conditional non-HTTPS camera warning on onboarding card
- **WHEN** a user views the Get Started onboarding card over plain `http://` on a non-localhost hostname (`window.isSecureContext === false`)
- **THEN** the card displays a concise notice explaining that mobile browsers require HTTPS for camera barcode scanning, with a link to the HTTPS / reverse-proxy help documentation
- **AND** when `window.isSecureContext === true` (HTTPS or localhost), the warning is not shown

#### Scenario: Filtered empty view retains standard empty message
- **WHEN** the household has at least one product (or an active search/category/location filter returns zero matches)
- **THEN** the page displays `"No products match this view."` rather than the Get Started onboarding card

### Requirement: One-click starter taxonomy load on empty taxonomy pages
When `/categories` has zero categories or `/locations` has zero locations, the respective page SHALL display a 1-click button to load starter categories (`{ categories: true, locations: false }`) or starter locations (`{ categories: false, locations: true }`) via `POST /api/onboarding/starter-taxonomy` and refresh the list and sidebar tree.

#### Scenario: Loading starter categories from an empty Categories page
- **WHEN** a user visits `/categories` while zero categories exist and clicks `Load Starter Categories`
- **THEN** the application calls `POST /api/onboarding/starter-taxonomy` with `{ "categories": true, "locations": false }` and displays the newly created grocery-store category hierarchy

#### Scenario: Loading starter locations from an empty Locations page
- **WHEN** a user visits `/locations` while zero locations exist and clicks `Load Starter Locations`
- **THEN** the application calls `POST /api/onboarding/starter-taxonomy` with `{ "categories": false, "locations": true }` and displays the newly created household location hierarchy

### Requirement: Inline category and location creation in Purchase and Product forms
The Purchase workflow in the `Scan / Action` drawer (both new-product `Category` and `Default Location`, and purchase `Location`) and the New/Edit Product form (`/products/new`, `/products/:id/edit`) SHALL enable inline creation on their `HierarchySelect` category and location dropdowns so users can create a new category or location without leaving the workflow.

#### Scenario: Creating a category and location inline during Purchase scan workflow
- **WHEN** a user opens `Scan / Action` in Purchase mode to add a new product and creates a category or location inline from its dropdown
- **THEN** the new category or location is created via `POST /api/categories` or `POST /api/locations`, React Query `["categories"]` / `["locations"]` caches are invalidated, and the newly created node is selected in the Purchase form without losing other entered fields

#### Scenario: Creating a category or location inline on the Product form
- **WHEN** a user opens `/products/new` and creates a new category or default location inline from its dropdown
- **THEN** the new category or location is persisted, immediately selected on the form, and reflected in the navigation sidebar tree

### Requirement: Immediate client-side refresh after product create, edit, and inventory mutations
When a user creates, edits, or deletes a product—or mutates product or item records from any inventory view or workflow—the web application SHALL immediately reflect the updated records across the Product detail view, inventory list views, sidebar status counts, desktop Quick Search, mobile `/search`, and Location detail views without requiring a manual browser reload.

#### Scenario: Editing a product immediately displays updated details on the Product detail page
- **WHEN** a user opens `/products/:id`, clicks Edit to open `/products/:id/edit`, changes the product's name or metadata, and clicks Save
- **THEN** the application navigates back to `/products/:id` and immediately displays the updated product name and metadata without requiring a browser reload

#### Scenario: Editing a product refreshes inventory lists, search results, and location views
- **WHEN** a user edits a product's name or metadata on `/products/:id/edit` and saves, and then navigates to an inventory list (`/`), opens Quick Search or `/search`, or visits a Location detail page (`/locations/:id`) containing items of that product
- **THEN** those views display the updated product name and metadata without requiring a browser reload

#### Scenario: Creating a new product refreshes inventory lists, sidebar counts, and search results
- **WHEN** a user creates a new product via `/products/new` and clicks Save
- **THEN** the application navigates to `/products/:id` displaying the new product, and sidebar status counts, inventory list views (such as `All Items` or `Shopping List`), and Quick Search / `/search` results reflect the newly created product without requiring a browser reload

#### Scenario: Deleting, merging, reclassifying, or scanning products refreshes dependent views
- **WHEN** a user deletes a product from `/products/:id`, performs bulk delete/merge/reclassify on `/`, or creates/updates products or items via `Scan / Action` or `/go/:kind/:id`
- **THEN** all dependent cached views (Product detail, inventory lists, sidebar counts, Quick Search / `/search`, and Location detail views) refresh automatically without requiring a browser reload

### Requirement: Numeric input editing and normalization
Numeric form inputs across the web application SHALL allow users to clear the current value while editing without coercing an empty field to `0`, SHALL strip redundant leading zeros while preserving `"0"` and decimal values, SHALL safely evaluate simple arithmetic expressions (`+`, `-`, `*`, `/`, parentheses) to their numeric result on blur or submit, and SHALL restore required positive-integer fields to a valid value on blur while letting optional fields remain empty.

#### Scenario: Replacing a default quantity of 1 with 2 without snapping to 0
- **WHEN** a user focuses a required quantity field whose current value is `1` (such as Purchase `Quantity`, primary or second pack quantity, Inventory Audit scanned product quantity, or Variant barcode pack quantity), clears the field with Backspace, and types `2`
- **THEN** clearing the field displays an empty input instead of snapping to `0`, typing `2` results in `"2"` rather than `"02"`, and the form reflects and submits `2`

#### Scenario: Clearing a required positive-integer field and blurring restores a valid value
- **WHEN** a user clears a required positive-integer field (such as Purchase `Quantity` with minimum `1`, or `Due Date Rolling Average Count` with minimum `1`) and moves focus away without entering a new number
- **THEN** the field restores a valid value meeting its minimum constraint (such as `1` for quantities or the fallback default for rolling-average count) instead of remaining `0` or invalid

#### Scenario: Entering a value with redundant leading zeros normalizes cleanly
- **WHEN** a user types or pastes `"02"` into an integer numeric field (or `"00.5"` into a decimal measurement field)
- **THEN** redundant leading zeros are stripped so the field displays `"2"` (or `"0.5"` for decimals), while standalone `"0"` and `"0.5"` remain valid where allowed

#### Scenario: Evaluating a simple arithmetic expression in a measurement or quantity field
- **WHEN** a user enters `"500/5"` into a measurement value field (or `"2*6"` into a Purchase `Quantity` field) and blurs the field or submits the form
- **THEN** the expression resolves to `"100"` (or `"12"` for `2*6`), the displayed value updates to the resolved number on blur, and the form submits `100` (or `12`)

#### Scenario: Rounding and clamping evaluated arithmetic expressions
- **WHEN** a user enters an arithmetic expression whose result has decimals into an integer field (such as `"5/2"` in a quantity field) or a floating-point expression into a decimal field (such as `"0.1+0.2"` or `"100/3"` in a measurement field) and blurs
- **THEN** integer fields round to the nearest integer and clamp to their minimum constraint (e.g., `"5/2"` → `"3"`, `"1-5"` → `"1"` when `min` is `1`), and decimal fields clean floating-point noise (e.g., `"0.1+0.2"` → `"0.3"`, `"100/3"` → `"33.3333"`)

#### Scenario: Invalid expressions and division by zero fail safely
- **WHEN** a user enters an incomplete or invalid expression such as `"500/"`, `"abc"`, or `"500/0"` and moves focus away
- **THEN** no `NaN` or `Infinity` value is committed: required numeric fields restore their fallback or last valid value, and optional numeric fields restore their last valid value (or empty `""` if unset)

#### Scenario: Optional numeric fields remain clearable
- **WHEN** a user clears an optional numeric field (such as `Due Days`, `On Open (days)`, `On Freeze (days)`, `On Thaw (days)`, `Minimum Stock`, or a measurement value) and moves focus away
- **THEN** the field remains empty (`""`) and submits as unset/`null`

#### Scenario: Programmatic resets update displayed numeric value
- **WHEN** the application programmatically resets or populates a numeric field (such as Purchase `Quantity` resetting to `1` after submitting a purchase or scanning a new unknown barcode, or populating a scanned barcode's `default_quantity`)
- **THEN** the displayed input value updates immediately to match the new programmatic value

### Requirement: Light and dark theme support with profile-backed preference
The web application SHALL support both light mode (matching the `itemizedapp.com` light color palette) and dark mode across all views, modals, drawers, forms, auth screens, and help prose. Theme mode SHALL default to `system` (reactively tracking OS `prefers-color-scheme: dark`), allow any authenticated user to select `System`, `Light`, or `Dark` in Settings saved to their profile (or previewed locally in demo mode), prevent flash of wrong theme on initial load, and keep `<meta name="theme-color">` synchronized with the active theme.

#### Scenario: Default system mode follows OS color scheme
- **WHEN** a user has `theme` set to `"system"` (or is unauthenticated with no stored override)
- **THEN** the application renders in light mode when the OS prefers light (`prefers-color-scheme: dark` is false) and in dark mode when the OS prefers dark (`prefers-color-scheme: dark` is true), and updates immediately if the OS color scheme changes while the app is open

#### Scenario: User selects Light or Dark mode in Settings and saves to profile
- **WHEN** an authenticated `member` or `admin` user opens `/settings` and selects `Light` (or `Dark` or `System`) in the Appearance / Theme selector
- **THEN** the application immediately applies the selected theme across the UI, updates `<meta name="theme-color">` and root `color-scheme`, and persists the preference via `PATCH /api/auth/account` with `{"theme": "<mode>"}` so subsequent sessions and devices load the saved preference

#### Scenario: Demo mode allows local theme preview without failing on disabled account mutations
- **WHEN** a user in demo mode opens `/settings` and selects `Light`, `Dark`, or `System`
- **THEN** the application immediately applies the selected theme locally in the browser without calling the disabled `PATCH /api/auth/account` endpoint or displaying an error

#### Scenario: Initial load avoids flash of wrong theme
- **WHEN** a user whose cached theme preference is `light` (or `system` on a light-mode OS) loads or refreshes the application
- **THEN** the document root initializes in light mode before React hydrates so the page does not flash dark chrome before switching to light

### Requirement: Neutral location-matched freezer indicator icon
Freezer location snowflake icons rendered in location lists, trees, and pickers (sidebar location tree, hierarchical location selector options, Locations management list, and Location QR sub-location chips) SHALL match the location pin icon color (`text-slate-400 dark:text-slate-500`, and `text-indigo-600 dark:text-indigo-400` when the location row is selected) instead of sky blue. Inside the inline `Create Freezer` action and `Freezer` pill badges, the snowflake icon SHALL inherit the surrounding control's font color (`currentColor`).

#### Scenario: Freezer snowflake icons in location lists match the location icon color
- **WHEN** a user views a location marked `is_freezer: true` in the sidebar Locations tree, `HierarchySelect` option list, `/locations` management list, or `/go/l/:id` sub-location chips
- **THEN** the freezer snowflake icon uses the muted location icon color (`text-slate-400 dark:text-slate-500`, or `text-indigo-600 dark:text-indigo-400` when that location row is selected) rather than sky blue (`text-sky-400`)

#### Scenario: Inline Create Freezer and Freezer badge icons match the label font color
- **WHEN** a user views the inline `Create Freezer` action in `HierarchySelect` or the `Freezer` badge on `/go/l/:id`
- **THEN** the snowflake icon inherits the control's text color (`currentColor`) without a separate icon color override

### Requirement: Desktop table column header hover contrast
All sortable column header buttons in the desktop Products table (`Product`, `Category`, `Location`, `Stock`, `Next Due`, and `Shopping List`) SHALL maintain legible foreground contrast against the table surface on hover in both light mode and dark mode, using a dark foreground hover color in light mode (`hover:text-slate-900`) and a light foreground hover color in dark mode (`dark:hover:text-white`) rather than a light-only `hover:text-white` class.

#### Scenario: Hovering a sortable table column header in light mode keeps the header visible
- **WHEN** a user views an inventory list page on a desktop viewport in light mode and hovers over any sortable column header button (`Product`, `Category`, `Location`, `Stock`, `Next Due`, or `Shopping List`)
- **THEN** the column header label and sort icon transition to a dark high-contrast hover color (`hover:text-slate-900`) against the light table background instead of turning white and disappearing

#### Scenario: Hovering a sortable table column header in dark mode preserves light hover contrast
- **WHEN** a user views an inventory list page on a desktop viewport in dark mode and hovers over any sortable column header button (`Product`, `Category`, `Location`, `Stock`, `Next Due`, or `Shopping List`)
- **THEN** the column header label and sort icon transition to white (`dark:hover:text-white`) against the dark table background

### Requirement: Quick inline actions with undo toast on list views
When `quick_actions_enabled` is enabled (default `true`), list views SHALL render one-tap inline quick actions on mobile cards (footer row) and in a trailing desktop action column:
- On inventory lists: **`Open`** (`PackageOpen` icon, calling `POST /api/products/{id}/open-next`) to the left of **`Consume`** whenever `unopened_count > 0` (even when `default_due_days_on_open` is unset), omitted when `unopened_count === 0` so **`Consume`** stays vertically aligned across desktop rows; and **`Consume`** when `in_stock_count > 0` (calling `POST /api/products/{id}/consume-next`). When a `location_id` filter is active on `ProductsPage`, both actions SHALL include `{ "location_id": <active location_id> }` in the request body so only items in the filtered location subtree are targeted. On mobile cards, the inline quick-action group SHALL remain right-aligned even when the card footer wraps onto a second line on narrow viewports. Both buttons for a product SHALL be disabled while either inline action for that product is in flight.
- On the unified Shopping `List` tab: **`Add to Cart`** (staging the needed quantity into `In Cart` with `details_confirmed = false`).

Clicking **`Open`** on an inventory list SHALL keep the user on the list, open any returned `pdf_urls` for browser PDF printing, surface any `print_warnings` without dismissing the Undo toast, refresh inventory queries and sidebar counts, and display an 8-second Undo toast whose **`Undo`** button calls `PATCH /api/items/{id}` restoring `opened_on_date` and `due_on_date` from `previous`. Clicking **`Consume`** SHALL continue to show an 8-second Undo toast backed by `PATCH /api/items/{id}` with `{"consumed_on_date": null}`.

#### Scenario: Quick consuming a product from mobile card or desktop row
- **WHEN** a user with `quick_actions_enabled: true` clicks `Consume` on an in-stock product in an inventory list
- **THEN** the browser remains on the inventory list (does not navigate to `/products/:id`), calls `POST /api/products/{id}/consume-next` (with `{ "location_id": <active> }` when filtered by location), refreshes the product list and sidebar counts, and displays a toast naming the consumed product (and location when present) with an `Undo` button

#### Scenario: Undoing a quick consume restores the item
- **WHEN** a user clicks `Undo` on the quick-consume toast
- **THEN** the application calls `PATCH /api/items/{id}` with `{"consumed_on_date": null}`, refreshes the product list and sidebar counts, and dismisses the toast

#### Scenario: Quick opening an unopened product from mobile card or desktop row
- **WHEN** a user with `quick_actions_enabled: true` clicks `Open` on a product with `unopened_count > 0` in an inventory list (whether or not `default_due_days_on_open` is set)
- **THEN** the browser remains on the inventory list (does not navigate to `/products/:id`), calls `POST /api/products/{id}/open-next` (with `{ "location_id": <active> }` when filtered by location), refreshes the product list and sidebar counts, and displays an 8-second toast naming the opened product (and location when present) with an `Undo` button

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

### Requirement: Bulk Mark Spoiled action on inventory lists
Inventory list views SHALL keep row quick-consume defaulting to `"used"` with a clean `Undo`-only toast, and SHALL provide **Mark Spoiled** inside the `ProductsBulkBar` `More` overflow menu when at least one selected product has `in_stock_count > 0`, consuming each selected product's next-due item with `{"reason": "spoiled"}` (plus `"location_id": <active>` when a `location_id` filter is active) and showing the standard `Undo` toast.

#### Scenario: Marking selected inventory products spoiled from the bulk More menu
- **WHEN** a user selects one or more in-stock products on an inventory list (such as `Overdue` or a location-filtered list), opens the `More` menu on the bulk action bar (or mobile bottom dock sheet), and selects **Mark Spoiled**
- **THEN** the UI calls `POST /api/products/{id}/consume-next` with `{"reason": "spoiled"}` (plus `"location_id": <active>` when filtered by location) for each selected in-stock product, refreshes the list and sidebar counts, and displays a toast with `Undo`

#### Scenario: Mark Spoiled is hidden in bulk More menu when no selected products are in stock
- **WHEN** a user selects only out-of-stock products (`in_stock_count === 0`) on `All Items` and opens `More`
- **THEN** **Mark Spoiled** is not rendered in the `More` menu

### Requirement: Bulk Consume All action on product list views
Product list views (`In Stock`, `Due Soon`, `Overdue`, `All Items`, and filtered category/location product lists) SHALL provide a **Consume All** action inside the bulk action bar's `More` overflow menu on desktop (`>= 896px`) and upward `More` sheet on mobile/tablet (`< 896px`) whenever at least one selected product has `in_stock_count > 0`. Activating **Consume All** SHALL open the shared `ConfirmModal` with `variant="primary"` (indigo styling) and busy label `Consuming...` summarizing the selected in-stock product count, total in-stock units to consume, and the active location filter name when one is applied (instead of a native browser dialog); canceling SHALL perform no API requests and preserve the current selection. Confirming SHALL keep `ConfirmModal` in a busy state (`Consuming...`) while requests are in flight, mark matching unconsumed items for each selected in-stock product as consumed via `POST /api/products/{id}/consume-all` (passing `{ "location_id": <active> }` when a `location_id` filter is active so items in other locations are left untouched), leave already-consumed items untouched, close `ConfirmModal` once the requests settle (on both full success and partial failure), clear the selection on full success (or retain only failed product IDs with an error notice on partial failure), refresh inventory and product queries, and display an 8-second `Undo` toast containing all consumed item IDs so the batch can be restored via `PATCH /api/items/{id}` with `{"consumed_on_date": null}`. **Consume All** SHALL be hidden when no selected products have in-stock units, and SHALL NOT be rendered on product detail item bulk bars (`/products/:id`) or non-product-list views (`/search`, `/shopping`).

#### Scenario: Consuming all items for a selected product from the desktop More menu with Undo
- **WHEN** a user selects a product with 3 in-stock items on an inventory product list view, opens `More` in the floating bulk bar, clicks `Consume All`, and confirms in the primary `ConfirmModal` showing the selected product and 3 units
- **THEN** the application calls `POST /api/products/{id}/consume-all`, closes `ConfirmModal` once the request settles, clears the selection, refreshes the product list and sidebar counts, and displays a toast (`Consumed all 3 <product name>`) with an `Undo` action
- **AND** clicking `Undo` sends `PATCH /api/items/{id}` with `{"consumed_on_date": null}` for all 3 consumed items and restores them to active stock

#### Scenario: Bulk consuming all items while filtered by location scopes confirmation and request
- **WHEN** a user filters by `Guest Room` (where `Thai Basil` has 2 scoped units out of 8 globally), selects `Thai Basil`, clicks `Consume All`, and confirms in `ConfirmModal`
- **THEN** the confirmation modal reflects the 2 units in `Guest Room` and confirming calls `POST /api/products/{id}/consume-all` with `{ "location_id": <Guest Room> }`, leaving items outside `Guest Room` untouched, and closes `ConfirmModal` once the request settles

#### Scenario: Canceling Consume All confirmation leaves stock and selection unchanged
- **WHEN** a user selects one or more in-stock products, clicks `Consume All` in the desktop `More` menu or mobile `More` sheet, and cancels the `ConfirmModal` (via Cancel, backdrop click, or `Escape`)
- **THEN** zero `POST /api/products/{id}/consume-all` requests are sent, stock counts remain unchanged, and the current selection remains intact

#### Scenario: Consuming all items across multiple products from the mobile bottom dock More sheet
- **WHEN** a user selects both an in-stock product and an out-of-stock product on `All Items` in a mobile viewport (`< 896px`), opens `More` on the bottom bulk dock, taps `Consume All`, and confirms in `ConfirmModal`
- **THEN** the application calls `POST /api/products/{id}/consume-all` only for the selected product(s) with `in_stock_count > 0`, leaves out-of-stock products untouched, closes `ConfirmModal` once the requests settle, clears the selection on full success, and displays a batch `Undo` toast covering every consumed item ID

#### Scenario: Partial failure when consuming all items retains failed product IDs
- **WHEN** a user selects two in-stock products, clicks `Consume All`, confirms in `ConfirmModal`, and one product's `POST /api/products/{id}/consume-all` request succeeds while the other fails
- **THEN** `ConfirmModal` closes once the requests settle, the failed product ID remains selected, an error message is shown, inventory queries refresh, and the `Undo` toast remains available for the succeeded product's consumed items

#### Scenario: Consume All is hidden when no selected products are in stock
- **WHEN** a user selects only out-of-stock products (`in_stock_count === 0`) on `All Items` and opens `More`
- **THEN** `Consume All` is not rendered in the `More` menu or mobile sheet

#### Scenario: Consume All is exclusive to product list pages
- **WHEN** a user selects one or more in-stock items on `/products/:id` and opens `More` in the item bulk bar or mobile sheet
- **THEN** `Consume All` is not rendered

### Requirement: Bulk Open action on product list views
Product list views (`In Stock`, `Due Soon`, `Overdue`, `All Items`, and filtered category/location product lists) SHALL provide an **`Open`** action (`PackageOpen` icon) at the top of the Stock group inside `ProductsBulkBar`'s `More` overflow menu (desktop popover and mobile upward sheet) whenever at least one selected product has `unopened_count > 0`. Activating **`Open`** SHALL call `POST /api/products/{id}/open-next` (passing `{ "location_id": <active> }` when a `location_id` filter is active) for each selected product with `unopened_count > 0` (skipping products with `unopened_count === 0`), open any returned `pdf_urls` for printing, surface any `print_warnings`, clear the selection on full success (or retain only failed product IDs and show a dismissible floating bottom error toast on partial failure), refresh inventory and product queries, and display an 8-second batch `Undo` toast that restores each opened item's previous `opened_on_date` and `due_on_date` via `PATCH /api/items/{id}`. **`Open`** SHALL be hidden in the `More` menu and mobile sheet when no selected products have `unopened_count > 0`, and SHALL remain accessible on product lists even when `quick_actions_enabled` is `false`.

#### Scenario: Bulk opening multiple selected products with batch Undo
- **WHEN** a user selects two products with `unopened_count > 0` and one already-opened or out-of-stock product (`unopened_count === 0`), opens `More`, and selects `Open`
- **THEN** the UI calls `POST /api/products/{id}/open-next` (with `{ "location_id": <active> }` when filtered by location) only for the two products with `unopened_count > 0`, clears the selection on success, refreshes inventory queries, and displays an 8-second Undo toast covering both opened items
- **AND** clicking `Undo` sends `PATCH /api/items/{id}` with each item's previous `opened_on_date` and `due_on_date`

#### Scenario: Partial failure when bulk opening retains failed product IDs
- **WHEN** a user selects two products with `unopened_count > 0`, activates `Open` in `More`, and one `POST /api/products/{id}/open-next` request succeeds while the other fails
- **THEN** the failed product ID remains selected, a dismissible floating bottom error toast (`role="alert"`) displays the failure count, inventory queries refresh, and the Undo toast remains available for the succeeded item

#### Scenario: Bulk Open is hidden when no selected products have unopened stock
- **WHEN** a user selects only products with `unopened_count === 0` (all opened or out of stock) and opens `More`
- **THEN** `Open` is not rendered in the `More` menu or mobile sheet

### Requirement: Consistent bulk action bar and overflow menu system
The web application SHALL provide a shared, reusable `ActionMenu` overflow component used consistently across both bulk action bars (`ProductsBulkBar`, `ItemsBulkBar` via `BulkActionBar`) and single-entity header/row/card overflow menus (Product Detail header, items, and variants; Location detail header; Locations and Categories tree rows; Stores cards). On desktop (`>= 896px`), `ActionMenu` SHALL render a `w-48` adaptive popover (rendered outside scroll-container clipping bounds such as `overflow-x-auto` tables) that opens upward or downward based on available space inside `#main-content` (constraining height with internal scrolling on very short viewports) and closes on `Escape` or outside click. On mobile/tablet (`< 896px`), `ActionMenu` SHALL render an upward bottom sheet with a clear title header and close button, dismissing on backdrop click or `Escape`.

Product list bulk actions (`ProductsBulkBar`) and product detail bulk item actions (`ItemsBulkBar`) SHALL share a unified bulk action bar shell: a sticky floating bar with uniform `h-8` controls and the shared `w-48` adaptive `More` popover on desktop (`>= 896px`) that opens upward (`bottom-full`) when sufficient space exists above the trigger inside `#main-content`, flips downward (`top-full`) when space above is insufficient and more space exists below (preventing clipping by the top header on short lists), plus a 4-slot bottom dock takeover (`Clear (N)`, primary tiles, `More`) with an upward `More` action sheet (`Select all` / `Deselect all` plus grouped overflow actions) on mobile/tablet (`< 896px`). The desktop `More` popover SHALL also include `Select all` / `Deselect all` above a plain hairline divider at the top of the menu (matching the mobile sheet) so bulk selection remains complete when desktop card views hide the table header checkbox.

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

#### Scenario: Desktop More popover includes Select all and Deselect all
- **WHEN** a user selects one or more products or items on a desktop viewport (`>= 896px`, including the `896px–1199px` card view with no table header checkbox) and opens `More` in the floating bulk bar
- **THEN** the top of the `More` popover displays `Select all (N)` (or `Deselect all` when all visible entries are selected) above a plain hairline divider separating it from the domain-grouped actions

#### Scenario: Neutral overflow icon styling reserves color for primary controls and destructive Delete
- **WHEN** a user opens `More` or a `...` `ActionMenu` in either the desktop popover or mobile upward sheet
- **THEN** every non-destructive menu item renders a muted neutral slate icon (`text-slate-500 dark:text-slate-400`) while `Delete` actions render in destructive rose styling

#### Scenario: Consume All is hidden when all selected products have at most 1 unit in stock
- **WHEN** a user selects one product with `in_stock_count: 1`, or multiple products that each have `in_stock_count: 1`, on an inventory product list and opens `More`
- **THEN** `Consume All` is not rendered in the `More` menu or mobile sheet while `Mark Spoiled` remains visible
- **AND** when at least one selected product has `in_stock_count > 1`, `Consume All` renders in the Stock group with a `PackageMinus` icon

#### Scenario: Entity-accurate mobile sheet header and consistent Add to List label
- **WHEN** a user selects 2 products on an inventory list in a mobile viewport (`< 896px`) and opens `More`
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

### Requirement: Personal API Tokens management card in Settings
The Settings page (for all authenticated roles) SHALL provide an **API Tokens** card with a contextual Help link (`settings/api-tokens`), a create form (name + optional expiration preset), a one-time reveal box with a `Copy` button for new tokens, and a token list showing name, masked prefix, timestamps, and a `Revoke` button. Token creation and revocation SHALL be disabled in demo mode.

#### Scenario: Creating and copying a new Personal API Token in Settings
- **WHEN** an authenticated user enters `"Home Assistant"` and submits the **API Tokens** form in Settings
- **THEN** the application calls `POST /api/auth/tokens`, displays the returned plaintext `itm_...` token once with a `Copy` button and a one-time warning, and appends the token's metadata to the list

#### Scenario: Revoking an existing Personal API Token in Settings
- **WHEN** a user clicks `Revoke` on a token in the **API Tokens** card
- **THEN** the application calls `DELETE /api/auth/tokens/{id}` and removes the token from the list

#### Scenario: API Tokens card is disabled in demo mode
- **WHEN** a visitor views Settings while `demoMode` is active
- **THEN** the **API Tokens** creation inputs and button are disabled and a `"Disabled in demo mode"` indicator is shown

### Requirement: Resilient bulk reclassification chunking and retry
The Reclassify Products modal SHALL request name suggestions in small chunks (5 products per request), continue processing remaining chunks when an individual chunk request fails by recording per-row error entries for the failed chunk, and provide a retry action that re-requests suggestions only for failed rows while preserving already-fetched rows.

#### Scenario: Continuing remaining chunks when one chunk request fails
- **WHEN** a user starts bulk reclassification for a selection spanning multiple chunks and one chunk request to `POST /api/products/reclassify/suggest` fails (for example, due to an upstream timeout or HTTP 502 error)
- **THEN** the modal records unchecked error rows for the products in the failed chunk, continues fetching suggestions for the remaining chunks until all selected products have been attempted, and displays the progress and summary including both succeeded and failed rows

#### Scenario: Retrying failed rows preserves existing suggestions
- **WHEN** the Reclassify Products modal finishes loading with one or more rows in an error state and the user activates `Retry Failed`
- **THEN** the modal re-requests `POST /api/products/reclassify/suggest` only for the failed product IDs (in chunks of 5), updates those rows in place with any newly returned suggestions (auto-checking changed rows that succeed), and leaves previously succeeded rows and user edits intact

### Requirement: Browser pairing approval view
The web application SHALL provide `/pair/:code` (and `/pair` fallback) routes for authenticated users to review a pending pairing request's client name and verification code and click **Approve** or **Deny**, displaying clear completion, denial, or expired/invalid status without exposing the generated token in the browser.

#### Scenario: Authenticated user approves a pairing request from the panel or browser
- **WHEN** an authenticated user navigates to `/pair/ABCD-1234` (directly or via `/app/<slug>/pair/ABCD-1234`), sees `"Home Assistant"` and code `ABCD-1234`, and clicks **Approve**
- **THEN** the application calls `POST /api/auth/pairing/ABCD-1234/approve` and displays a confirmation instructing the user to return to their client setup

#### Scenario: Authenticated user denies or visits an expired pairing code
- **WHEN** an authenticated user clicks **Deny** on `/pair/ABCD-1234` or opens an unknown/expired pairing code
- **THEN** the application calls `POST /api/auth/pairing/ABCD-1234/deny` (for active codes) or displays an actionable expired/not-found message with no approval option

#### Scenario: Unauthenticated user visits a pairing link in local mode
- **WHEN** an unauthenticated user visits `/pair/ABCD-1234` in `local` auth mode
- **THEN** the application presents the sign-in screen and returns to `/pair/ABCD-1234` once authentication completes

### Requirement: Home Assistant integration helper on API Tokens settings
When `GET /api/auth/status` reports `auth_mode: "home_assistant"` and a non-empty `ha_app_slug`, the **API Tokens** panel in Settings SHALL display a Home Assistant connection card showing the internal Docker URL (`http://<slug-with-dashes>:8080`) with a copy button and a direct link to install the `itemized-hass` integration via HACS.

#### Scenario: HA App user opens API Tokens settings
- **WHEN** `auth_mode` is `"home_assistant"` and `ha_app_slug` is `"727c692a_itemized"` and a user opens **Settings -> API Tokens**
- **THEN** the panel displays `http://727c692a-itemized:8080` as a copyable server URL alongside a link to add `itemizedapp/itemized-hass` in HACS

#### Scenario: Non-HA deployments do not show the HA App helper
- **WHEN** `auth_mode` is `"local"` or `ha_app_slug` is empty
- **THEN** the **API Tokens** panel omits the internal App URL helper card

### Requirement: Home Assistant guidance on Notifications settings
When `auth_mode` is `"home_assistant"`, **Settings -> Notifications** SHALL display an informational notice explaining that browser Web Push is unreliable inside Home Assistant Ingress and Companion App WebViews and recommending Home Assistant Companion notifications via `itemized-hass`.

#### Scenario: HA App user opens Notifications settings
- **WHEN** `auth_mode` is `"home_assistant"` and a user opens **Settings -> Notifications**
- **THEN** an informational callout is shown above the Web Push controls explaining why Home Assistant notifications via `itemized-hass` are recommended

### Requirement: Home Assistant panel dark-mode synchronization for system theme
When the user's theme preference is `"system"` and the embedded Home Assistant panel supplies a `darkMode` boolean via validated `home-assistant/properties` updates, the web application SHALL resolve `"system"` using Home Assistant's dark-mode setting instead of OS `prefers-color-scheme`, while continuing to honor explicit `"light"` and `"dark"` user preferences.

#### Scenario: System theme follows Home Assistant dark-mode toggle
- **WHEN** a user has theme `"system"` inside a Home Assistant panel whose validated `home-assistant/properties` message reports `darkMode: true` while the OS prefers light mode
- **THEN** the web application renders in dark mode and switches back to light mode if Home Assistant posts `darkMode: false`

#### Scenario: Explicit Light or Dark preference overrides Home Assistant dark mode
- **WHEN** a user explicitly selects `"light"` or `"dark"` in Settings while running inside a Home Assistant panel
- **THEN** the application keeps the user's explicit choice regardless of Home Assistant's `darkMode` property

### Requirement: Item naming toggle on product form and item name display on location detail
`/products/new` and `/products/:id/edit` SHALL provide a **Name individual items** (`use_item_names`) toggle (omitted from `Scan → Purchase` inline product creation), `/locations/:id` SHALL display `item.name` alongside `product_name` when present, and Inventory list views (`In Stock`, `Due Soon`, `Overdue`, `All`) SHALL preserve one clean row per product without per-item subtitle clutter.

#### Scenario: Configuring use_item_names on New and Edit Product pages
- **WHEN** a user creates or edits a product on `/products/new` or `/products/:id/edit`, enables **Name individual items**, and saves
- **THEN** the UI sends `use_item_names: true` to `POST /api/products` or `PATCH /api/products/:id` and persists the setting

#### Scenario: Location detail displays named items
- **WHEN** a user views `/locations/:id` containing `"Leftovers"` items with `name = "Chicken Tortilla Soup"`
- **THEN** each item row displays `"Chicken Tortilla Soup"` alongside `"Leftovers"`

#### Scenario: Inventory list stays uncluttered while search surfaces named items
- **WHEN** `"Leftovers"` has 4 named items in stock and a user views `In Stock` / `Due Soon` / `Overdue`
- **THEN** `"Leftovers"` renders as a single clean product row with stock count `4` and soonest due date (without per-item subtitles)
- **AND** typing `"tortilla"` in the Inventory search box filters to `"Leftovers"`

### Requirement: Guided AI & Classification presets and connection testing in Settings
In **Settings → AI & Classification**, the panel SHALL render visible field labels and helper text for Provider, Product Classification Model, Receipt Matching Model (noting that leaving it blank disables receipt matching), Base URL, and API Key. When editable (not Demo Mode and not `llm_managed`), the panel SHALL provide quick-setup preset buttons that populate editable form fields without auto-saving:
- **Google Gemini (Recommended · Free tier)**: sets Provider to `gemini`, Product Classification Model to `gemini-flash-lite-latest`, Receipt Matching Model to `gemini-flash-lite-latest`, clears Base URL, displays a direct link (`https://aistudio.google.com/apikey`) to create a free API key with no credit card required, and displays a concise free-tier privacy notice stating that free-tier requests may be used by Google to improve its models.
- **Groq (Free tier · Fast naming)**: sets Provider to `openai-compatible`, Base URL to `https://api.groq.com/openai/v1`, pre-fills an editable default classification model, leaves Receipt Matching Model blank with a note that Groq's free tier is recommended for text classification, and displays a direct link (`https://console.groq.com/keys`) to create a free API key.
- **Ollama (Local · Private)**: sets Provider to `openai-compatible`, Base URL to `http://ollama:11434/v1`, clears or leaves API key optional, and indicates no API key is required for local endpoints.

The panel SHALL also provide a **Test Connection** button (disabled in Demo Mode, when `llm_managed` is `true`, or when no provider or neither model is populated) that posts the current form configuration (omitting `llm_api_key` when blank) to `POST /api/settings/llm/test` and renders clear per-feature pass/fail feedback for classification and receipt vision.

#### Scenario: Selecting Google Gemini preset populates free-tier classification and vision models
- **WHEN** an administrator opens **Settings → AI & Classification** (outside Demo Mode and unmanaged) and clicks the **Google Gemini** preset
- **THEN** the form populates `gemini` and `gemini-flash-lite-latest` (for both classification and receipt vision) with an empty Base URL, displays the Google AI Studio API key link and free-tier privacy note, and leaves the values unsaved until the administrator tests or clicks **Save AI Settings**

#### Scenario: Selecting Groq or Ollama preset populates OpenAI-compatible fields
- **WHEN** an administrator clicks the **Groq** or **Ollama** preset
- **THEN** **Groq** sets `openai-compatible`, `https://api.groq.com/openai/v1`, an editable text classification model, blank receipt model, and a Groq Console key link; **Ollama** sets `openai-compatible`, `http://ollama:11434/v1`, and notes that no API key is required

#### Scenario: Testing unsaved AI settings displays per-feature status
- **WHEN** an administrator enters a provider, model(s), and API key and clicks **Test Connection** before saving
- **THEN** the UI sends the draft values to `POST /api/settings/llm/test` and displays whether product classification and (if configured) receipt vision succeeded or failed without mutating saved settings

#### Scenario: Read-only notice and disabled controls in Demo Mode or operator-managed mode
- **WHEN** `demoMode` is active or `settings.llm_managed` is `true`
- **THEN** preset buttons, inputs, **Test Connection**, and **Save AI Settings** are disabled and the existing read-only status notice is shown

### Requirement: Category custom field management UI on Categories page
Users SHALL be able to open a `ModalBackdrop` dialog via `Custom Fields` inside any category row's `...` `ActionMenu` on `/categories` to view inherited fields (read-only, non-draggable) and add, edit, reorder, and delete direct custom fields (name with default placeholder `"Field name (e.g. Serial Number)"`, `product` or `item` scope, `Text`/`Number`/`Yes/No`/`Image` type labels backed by `text`/`number`/`boolean`/`image`, `required` flag defaulting to off, and `sensitive` flag). Direct fields SHALL support both left-side drag-and-drop reordering and Up/Down buttons (with dragging disabled while a row is open for inline edit), calling `PUT /api/categories/{id}/fields/reorder` with optimistic reordering and rollback plus an inline error alert on failure.

#### Scenario: Adding a custom field from the Categories page
- **WHEN** a user opens a category row's `...` `ActionMenu` on `/categories`, selects `Custom Fields`, enters `"Serial Number"` with scope `Item`, type `Text`, and `Sensitive` checked (leaving `Required` unchecked or checking it) inside the custom fields modal, and saves
- **THEN** the UI sends `POST /api/categories/{id}/fields`, displays the new field under that category inside the modal (with `Yes/No` shown for boolean types, `Image` shown for image types, and a `Required` badge when enabled), and renders inherited parent fields read-only
- **AND** closing the modal via `Done`, the close button, backdrop click, or `Escape` returns cleanly to the category tree

#### Scenario: Adding an image custom field from the Categories page
- **WHEN** a user opens the custom fields modal on `/categories` and adds `"Cooking Instructions"` with scope `Product` and type `Image`
- **THEN** the UI sends `POST /api/categories/{id}/fields` with `field_type: "image"` and displays `Image` as the field type label

#### Scenario: Reordering direct custom fields via drag-and-drop uses atomic bulk reorder
- **WHEN** a user drags a direct custom field across multiple positions in the custom fields modal (or clicks Up/Down)
- **THEN** the UI optimistically updates the direct field order, sends `PUT /api/categories/{id}/fields/reorder` with the full reordered direct `field_ids`, and keeps inherited fields read-only and non-draggable above direct fields

#### Scenario: Failed custom field reorder rolls back optimistically updated order
- **WHEN** `PUT /api/categories/{id}/fields/reorder` responds with an error (such as HTTP 422 after a concurrent change)
- **THEN** the UI restores the previous field order, displays an inline `role="alert"` error message, and refetches the category fields

#### Scenario: Dragging is disabled while editing a custom field inline
- **WHEN** a user clicks Edit on a direct custom field row inside the custom fields modal
- **THEN** drag handles are disabled across direct fields until the inline edit is saved or cancelled

#### Scenario: Deleting a category custom field requires confirmation
- **WHEN** a user clicks delete on a custom field inside the custom fields modal on `/categories`
- **THEN** a destructive `ConfirmModal` opens above the custom fields modal explaining that all stored values for the field will also be deleted
- **AND** canceling or pressing `Escape` closes only the confirmation modal while leaving the custom fields modal open and the field untouched
- **AND** confirming sends `DELETE /api/categories/{id}/fields/{fieldId}`, removes the field from the category view on success, or displays an inline `role="alert"` error inside the confirmation modal on failure

### Requirement: Editing product-scoped and item-scoped custom fields across inventory views
Product create/edit/detail views and the Variant modal SHALL render `product`-scoped custom fields (with Variant inputs showing inherited Product values as placeholders—or an inherited thumbnail indicator for `image` fields—and allowing clear-to-inherit), while Add Item, Item Edit, Purchase, and Product detail item rows SHALL render `item`-scoped custom fields. When Purchase, Add Item, or Cart Review is creating a new Product or attaching a new Variant (`variantId == null`), the form SHALL also expose `product`-scoped custom fields inside the New Product section and/or Variant & Barcode Details section (showing inherited Product defaults as placeholders when attaching a new Variant to an existing Product). Required fields SHALL display a required indicator, hide clear controls when no inherited fallback exists, and enforce validation matching Product, Variant (inheritable from Product), and Item rules.

For `image`-typed fields, forms SHALL provide a mobile-friendly photo picker (`accept="image/*"`), automatically downscale selected images client-side (longest edge `1600px`, JPEG quality `0.82`) to bake EXIF orientation and strip metadata before uploading via `POST /api/custom-field-images`, validate against `media_max_file_size` from `GET /api/auth/status`, display a thumbnail preview with Replace/Clear (or Inherit on variants) controls, and disable upload controls with a clear notice when `media_uploads_enabled` is `false` (such as in Demo Mode).

#### Scenario: Editing a variant custom field override on Product detail
- **WHEN** a user opens the Variant modal for a product in a category with `product`-scoped field `calories = 180`
- **THEN** the Variant modal shows `180` as the inherited placeholder, allows saving a variant override or clearing it back to inherit `180`, and refreshes the Product detail view

#### Scenario: Overriding and clearing an inherited product image on a variant
- **WHEN** a product has a `cooking_instructions` image set and the user opens the Variant modal for one of its variants
- **THEN** the modal shows the inherited product thumbnail indicator, lets the user upload a replacement image for that variant only, and offers an **Inherit** button to clear the variant override back to the product's image

#### Scenario: Demo Mode disables image field uploads in forms
- **WHEN** `GET /api/auth/status` returns `media_uploads_enabled: false` and a user views a form with an `image` custom field
- **THEN** the photo picker is disabled and displays a notice that image uploads are disabled in demo mode

#### Scenario: Adding an item shows item-scoped fields only
- **WHEN** a user opens Add Item or Purchase for an existing product without creating a new variant in a category with both `product`-scoped and `item`-scoped custom fields
- **THEN** the form displays only the `item`-scoped fields, requires any marked `required`, and submits entered values with the purchase/item request

#### Scenario: Purchasing and creating a new product exposes product-scoped custom fields
- **WHEN** a user creates a new product during Purchase (`creatingNew`) and selects a category with `product`-scoped custom fields
- **THEN** the New Product section renders those optional `product`-scoped inputs and submits entered values in `new_product.custom_fields`

#### Scenario: Attaching a new variant during Purchase, Add Item, or Cart Review exposes variant custom field overrides
- **WHEN** a user expands Variant & Barcode Details with no existing variant selected (`variantId == null`) in Purchase, Add Item, or Cart Review for a category with `product`-scoped custom fields
- **THEN** the Variant section renders those optional `product`-scoped inputs (showing inherited Product defaults as placeholders for existing products) and submits entered values in `variant_custom_fields`

### Requirement: Masked display and reveal/hide toggle for sensitive custom fields
UI views displaying populated `sensitive` custom fields SHALL render non-image values masked as `••••` by default and render `sensitive` `image` values as a blurred/frosted placeholder tile with a lock indicator (fetching neither the `image_id` nor image bytes until revealed). Both SHALL provide an explicit Reveal/Hide toggle that fetches sensitive values via `?include_sensitive=true` only when Reveal is requested, without a separate Copy button.

#### Scenario: Revealing and hiding a sensitive item custom field
- **WHEN** a user views an item with a populated sensitive `pin` field on Product detail or opens Item Edit
- **THEN** the UI renders `••••` until the user clicks Reveal (fetching `GET /api/products/{id}?include_sensitive=true`), shows plaintext with a Hide toggle and no Copy button, and returns to `••••` when Hide is clicked

#### Scenario: Clicking a blurred sensitive image reveals and allows hiding and zooming
- **WHEN** a user views a product or item with a populated `sensitive: true` image field on `/products/:id`
- **THEN** the UI displays a blurred/frosted placeholder tile without requesting `/api/custom-field-images/{id}` until clicked; clicking it fetches `GET /api/products/{id}?include_sensitive=true`, renders the real image thumbnail with zoom-on-click and a Hide control, and clicking Hide restores the blurred placeholder

### Requirement: Product custom fields integrated in Product detail metadata summary card
Populated `product`-scoped custom fields on `/products/:id` SHALL render inside the Metadata Summary card below a horizontal divider, using the same responsive column grid and label-over-value typography as built-in summary fields (`Label Mode`, `Measurement`), with masked `••••` Reveal/Hide controls for sensitive non-image fields, clickable thumbnails opening a zoom lightbox modal for non-sensitive `image` fields, and blurred/frosted click-to-reveal placeholders for sensitive `image` fields. When no `product`-scoped custom fields are populated, the divider and second row SHALL be omitted.

#### Scenario: Populated product custom fields render in a divided row inside the Metadata Summary card
- **WHEN** a user views `/products/:id` for a product with populated non-sensitive `product`-scoped custom fields (for example `Organic: No` and `Color: Yellow`)
- **THEN** the fields appear inside the Metadata Summary card below a horizontal divider using the same responsive grid columns and muted-label-over-bold-value layout as `Label Mode` and `Measurement`, with no bare custom-field strip floating outside the card

#### Scenario: Non-sensitive image custom field renders a zoomable thumbnail
- **WHEN** a user views `/products/:id` for a product with a populated `cooking_instructions` image field and clicks the thumbnail
- **THEN** a lightbox modal opens displaying the full image (served via subpath-safe `/api/custom-field-images/{id}`) and closes on close button, backdrop click, or `Escape`

#### Scenario: Sensitive product custom fields render masked with Reveal/Hide inside the summary tile
- **WHEN** a product has a populated `sensitive` `product`-scoped custom field on `/products/:id`
- **THEN** its tile inside the Metadata Summary card shows the field label over masked `••••` (or a blurred/frosted placeholder for `image` fields) with the Reveal/Hide toggle (and no Copy button), fetching sensitive values via `?include_sensitive=true` only on Reveal

#### Scenario: Empty product custom fields omit the divider and second row
- **WHEN** a user views `/products/:id` for a product whose category has no `product`-scoped custom fields or no populated values
- **THEN** the Metadata Summary card displays only the top summary row without a divider or empty second row

### Requirement: Admin-only sidebar update indicator with per-version dismissal
When an authenticated administrator views the app shell, Demo Mode is inactive, and `GET /api/auth/status` includes `update_available`, the sidebar footer SHALL render a subtle update indicator/pill displaying the available version and linking to **Settings → General** (or the release page), alongside a dismiss control for that specific version. Dismissing a version SHALL persist that version string in browser `localStorage` (`itemized_dismissed_update_version`) so the indicator stays hidden for that version on reload and automatically reappears when a newer `latest_version` is published. Non-admin users and Demo Mode sessions SHALL NOT see the indicator.

#### Scenario: Admin dismisses sidebar badge for a specific version
- **WHEN** `update_available.latest_version` is `"1.18.0"` and an admin clicks dismiss on the sidebar update indicator
- **THEN** `itemized_dismissed_update_version` is set to `"1.18.0"`, the sidebar indicator hides immediately and stays hidden on reload, and the indicator reappears if `latest_version` later becomes `"1.19.0"`

#### Scenario: Non-admin member never sees sidebar update indicator
- **WHEN** a `member` user loads the app while a newer stable release is cached
- **THEN** no update indicator is rendered in the sidebar

### Requirement: Updates and Version card in Admin General settings
**Settings → Admin → General** SHALL include an **Updates & Version** card showing the running `app_version`, update status (up-to-date or available version with a release notes link—always visible here even when the sidebar badge was dismissed), last-checked timestamp, a manual **Check now** button (disabled when update checks are disabled or locked), an opt-out toggle for automatic update checks, and a link to `PRIVACY.md`. When `update_check_source` is `"env"` or `"managed"`, the toggle SHALL be disabled/locked with explanatory text (`"Managed by DISABLE_UPDATE_CHECK environment variable"` or `"Managed by operator"`).

#### Scenario: Locked toggle displays env-managed explanation
- **WHEN** `GET /api/settings` returns `update_check_enabled: false` and `update_check_source: "env"`
- **THEN** the toggle and **Check now** button are disabled and the card displays `"Managed by DISABLE_UPDATE_CHECK environment variable"`

#### Scenario: Dismissed sidebar badge remains visible in Settings
- **WHEN** an admin has dismissed `"1.18.0"` in the sidebar and opens **Settings → Admin → General**
- **THEN** the **Updates & Version** card still displays that `"1.18.0"` is available with a link to its release notes

### Requirement: Pointer-driven drag-and-drop reordering for sortable entity lists
Manually sortable entity lists SHALL support zero-dependency Pointer Events vertical drag-and-drop via a dedicated left-side drag handle (`touch-action: none`) alongside existing Up/Down buttons. Dragging SHALL activate only after a small vertical movement threshold, show a dimmed source row and indigo insertion line at the target boundary, auto-scroll the nearest scrollable container near its top/bottom edges, and abort cleanly on `Escape` or `pointercancel`.

#### Scenario: Dragging a row by its grip handle reorders it on mouse or touch
- **WHEN** a user presses the left-side drag handle on a sortable row, moves vertically past the activation threshold across other rows, and releases
- **THEN** the row moves directly to the indicated insertion position in a single reorder operation without affecting normal vertical scrolling when touching outside the handle

#### Scenario: Pressing Escape or triggering pointercancel aborts a drag
- **WHEN** a user starts dragging a row and presses `Escape` or the browser fires `pointercancel`
- **THEN** the drag terminates cleanly, visual drag indicators clear, and the original item order remains unchanged

#### Scenario: Existing Up/Down controls remain available alongside drag handles
- **WHEN** a user renders any manually sortable list
- **THEN** each sortable row exposes both the left-side drag handle and the existing accessible Up/Down buttons for single-step and keyboard reordering

### Requirement: Shared custom confirmation modal for destructive and bulk actions
The web application SHALL render all user confirmation prompts for destructive and bulk actions using a single shared `ConfirmModal` component built on `ModalBackdrop`, and SHALL NOT invoke native browser `window.confirm()`, `window.alert()`, or `window.prompt()` dialogs anywhere in the web client.

`ConfirmModal` SHALL:
- Display a mobile bottom-sheet layout (`rounded-t-2xl` with safe-area bottom padding) on narrow viewports and a centered dialog card on `sm+` viewports, with full light and dark mode styling.
- Support `variant="destructive"` (rose primary action button, default) for delete actions and `variant="primary"` (indigo primary action button) for non-delete confirmation actions such as bulk `Consume All`.
- Disable Cancel, Confirm, backdrop click dismissal, and `Escape` dismissal while an async action is `busy`, displaying a contextual busy label (e.g., `Deleting...`, `Consuming...`, or `Working...`).
- Render an inline `role="alert"` error banner inside the dialog when an `error` message is provided, keeping single-target delete dialogs open so the user can retry or cancel.
- Support nested invocation above another open modal (such as Category Custom Fields) so clicking the inner backdrop or pressing `Escape` closes only the confirmation modal without dismissing the underlying dialog.

#### Scenario: Confirming bulk product deletion uses the shared destructive ConfirmModal
- **WHEN** a user selects one or more products in an inventory list view, opens `More` in the bulk action bar or mobile sheet, and clicks `Delete Product`
- **THEN** a destructive `ConfirmModal` dialog opens with the selected product count, warning that the product(s) and their items will be deleted
- **AND** canceling or pressing `Escape` closes the dialog without sending `DELETE` requests and preserves the selection
- **AND** confirming keeps the dialog in a busy state (`Deleting...`) while `DELETE /api/products/{id}` requests execute, then closes the dialog, clears succeeded IDs (retaining only failed IDs with an error notice on partial failure), and refreshes inventory queries

#### Scenario: Deleting a Store or taxonomy entity uses the unified ConfirmModal
- **WHEN** a user triggers `Delete` on a Category, Location, Location Detail, or Store
- **THEN** the shared `ConfirmModal` opens with `Escape` and backdrop dismissal enabled while idle
- **AND** if the `DELETE` request fails, the modal remains open displaying an inline `role="alert"` error message so the user can retry or cancel

#### Scenario: Nested confirmation modal scopes Escape and backdrop clicks
- **WHEN** a user opens `Custom Fields` for a category and clicks delete on a direct custom field
- **THEN** `ConfirmModal` renders cleanly above the Custom Fields dialog without nesting inside its backdrop element
- **AND** pressing `Escape` or clicking Cancel closes only the delete confirmation modal, keeping the Custom Fields dialog open

#### Scenario: Dismissal is blocked while a confirmation action is in flight
- **WHEN** a user confirms an action in `ConfirmModal` and the request is still pending (`busy` is `true`)
- **THEN** the Cancel button, Confirm button, backdrop click handler, and `Escape` key do not dismiss the dialog until the request settles

### Requirement: Device-local scanner camera preference in Account settings
The **Account & Preferences** panel (for all roles, Demo Mode, and `auth_mode: "home_assistant"`) SHALL provide a `Scanner Camera` `radiogroup` (`Auto | On | Off`) noting it applies to **this device only**: `Auto` (on for mobile, off for desktop), `On` (always on), `Off` (always off), with manual `Camera` toggle usable. Changes SHALL persist in `localStorage` (`itemized.scannerCameraDefault`, `"auto" | "on" | "off"`, default `"auto"`) without calling `/api/auth/account`.

#### Scenario: Selecting Off persists locally without an API request
- **WHEN** an authenticated user selects `Off` in the `Scanner Camera` segmented control under **Settings → Account & Preferences**
- **THEN** the preference is saved in browser `localStorage` as `"off"` without calling `PATCH /api/auth/account`, a confirmation notice is shown, and subsequent scanner opens on that browser do not auto-start the camera

#### Scenario: Selecting On persists locally without an API request
- **WHEN** an authenticated user selects `On` in the `Scanner Camera` segmented control under **Settings → Account & Preferences**
- **THEN** the preference is saved in browser `localStorage` as `"on"` without calling `PATCH /api/auth/account`, a confirmation notice is shown, and subsequent scanner opens on that browser auto-start the camera even on desktop

#### Scenario: Preference persists across page reloads and falls back safely when empty or invalid
- **WHEN** a user reloads the browser after selecting `On` or `Off`
- **THEN** `Scanner Camera` remains set to the previously chosen value
- **AND** when `localStorage` is empty, unavailable, or contains an unrecognized value, `Scanner Camera` defaults to `Auto` without errors

#### Scenario: Scanner Camera preference remains editable in Demo Mode and Home Assistant mode
- **WHEN** a user opens **Settings → Account & Preferences** while `demoMode` is active or `auth_mode` is `"home_assistant"`
- **THEN** the `Scanner Camera` segmented control is enabled and updates browser `localStorage` normally

### Requirement: Sticky modal action footer for purchase and item-entry modals
`AddItemModal` and `CartReviewModal` (which share `PurchaseItemForm` with the `Scan` modal) SHALL render their primary submit and queue footer actions (`Add Item` / `Add N Items`, `Save`, or `Skip` + `Save & Next`) in a pinned modal footer outside the scrollable modal body so users can confirm without scrolling on mobile, tablet, and compact desktop viewports.

#### Scenario: AddItemModal pins its submit action outside the scrollable body
- **WHEN** a user opens `AddItemModal` for a product
- **THEN** the `Add Item` / `Add N Items` submit button renders inside a pinned modal footer below the scrollable form body and submits the form when clicked

#### Scenario: CartReviewModal pins single-item and queue actions outside the scrollable body
- **WHEN** a user opens `CartReviewModal` in single-item mode or `Review 1 of N` queue mode
- **THEN** the primary submit button (or `Skip` + `Save & Next` button row in queue mode) renders inside a pinned modal footer below the scrollable form body and submits or advances the queue when clicked

### Requirement: Category default location configuration and product-creation prefill
The web application SHALL allow users to assign, inherit, or clear an optional default location on each category in the Category create/edit modal, display direct default locations subtly on `/categories`, and automatically pre-fill locations from the selected category's `effective_default_location_id` across new-product creation flows without overwriting manual user selections.

On `/categories`:
- Rows for categories with a *direct* `default_location_id` set SHALL display a subtle label showing that category's direct `default_location_name`. Rows that only inherit a default location (or have none) SHALL NOT repeat the inherited location label.
- The Category modal (`CategoryModal`) SHALL include an optional `Default Location` hierarchical selector (`allowEmpty`) whose empty option dynamically reflects live inheritance from the currently selected `Parent` (e.g., `Inherit from Groceries (Kitchen > Pantry)` when an ancestor has an effective default location, or `None` when none applies).
- Changing `Default Location` to the empty option SHALL persist `default_location_id: null` (inheriting from parent or leaving unset). In create mode, `Save & Add Another` SHALL retain the selected `Parent` and reset `Default Location` to empty (inherit) so subsequent siblings inherit cleanly unless overridden.

Across new-product creation flows:
- **`/products/new` (`ProductFormPage`, new product only)**: Initializing or changing `Category` SHALL auto-select the category's `effective_default_location_id` while the user has not manually chosen a location. Editing an existing product (`/products/:id/edit`) SHALL preserve the product's stored `default_location_id` and SHALL NOT overwrite it when changing category.
- **Scanner Purchase workflow (`ScannerDrawer`, when creating a new product in either immediate or cart mode)**: Selecting a category manually OR receiving an LLM-classified `category_id` SHALL auto-fill `newProdLocId`, `purchaseLocId`, and `goingToFreezer` (matching the location's `is_freezer` flag) when the category has an `effective_default_location_id` and the user has not manually chosen a location during that scan session.
- **Shopping List quick-add (`ShoppingPage`, Create & Add to List)**: Selecting a category with an `effective_default_location_id` SHALL auto-fill `newProdLocId` unless the user has manually selected a location for that draft.

#### Scenario: Category modal shows live inherited empty label as parent changes
- **WHEN** a user opens `New Category` (or edits a category) where `Groceries` has default location `Kitchen > Pantry` and selects `Groceries` as `Parent`
- **THEN** the `Default Location` selector's empty option displays `Inherit from Groceries (Kitchen > Pantry)`
- **AND** switching `Parent` to a top-level category with no effective default updates the empty option to `None`

#### Scenario: Categories list displays subtle location label only for direct defaults
- **WHEN** `Groceries` sets direct default `Kitchen > Pantry` and child `Baking Essentials` leaves `default_location_id: null` (inheriting `Kitchen > Pantry`)
- **THEN** `/categories` shows the subtle `Kitchen > Pantry` indicator on the `Groceries` row and omits it on the `Baking Essentials` row

#### Scenario: New product form auto-fills location from category until user manually overrides
- **WHEN** a user opens `/products/new`, selects `Dairy & Eggs` (effective default `Kitchen > Refrigerator`), then switches to `Frozen Foods` (effective default `Kitchen > Freezer`)
- **THEN** `Default Location` updates to `Kitchen > Refrigerator` and then to `Kitchen > Freezer`
- **AND** if the user manually selects `Garage > Chest Freezer` and then changes category to `Produce`, `Default Location` remains `Garage > Chest Freezer`

#### Scenario: Editing an existing product does not overwrite its location on category change
- **WHEN** a user opens `/products/:id/edit` for a product stored in `Garage > Storage` and changes its category to `Dairy & Eggs` (effective default `Kitchen > Refrigerator`)
- **THEN** `Default Location` remains `Garage > Storage`

#### Scenario: Scanner Purchase auto-fills location and freezer toggle after LLM classification
- **WHEN** a user scans an unknown barcode in Purchase mode and LLM classification assigns `Frozen Foods` (whose effective default is `Kitchen > Freezer` with `is_freezer: true`) before the user manually chooses a location
- **THEN** the purchase location, new product default location, and `Going to freezer` toggle are automatically populated from `Kitchen > Freezer`
- **AND** if the user manually picks a different location before a late LLM response arrives, the user's chosen location is preserved

#### Scenario: Shopping List quick-add pre-fills default location from category
- **WHEN** a user opens the quick-add bar on `/shopping`, enters a new product name, and picks `Produce` (effective default `Kitchen > Refrigerator`) without manually editing the location
- **THEN** the quick-add `Default location` field is automatically set to `Kitchen > Refrigerator` and `Create & Add to List` becomes enabled

### Requirement: Mobile bottom-sheet modals respect safe-area bottom insets
All responsive mobile bottom-sheet modals rendered inside `ModalBackdrop` SHALL use a shared `ModalSheet` shell that reserves `env(safe-area-inset-bottom)` padding on `< sm` viewports and resets extra safe-area padding on `sm+` centered dialogs. `ContextualHelpDrawer` SHALL reserve `env(safe-area-inset-bottom)` padding when docked at the bottom on `< nav` (`< 896px`) viewports and reset it on `nav+` (`>= 896px`).

#### Scenario: Sticky-footer purchase and scan modals clear the bottom safe area on mobile
- **WHEN** a user opens `ScannerDrawer` (either with an active sticky action footer such as `Confirm & Add` or in an idle footer-less state), `AddItemModal`, or `CartReviewModal`
- **THEN** the sheet shell applies `pb-[env(safe-area-inset-bottom)] sm:pb-0` so footer controls and idle body content clear the iOS home indicator on `< sm` viewports while keeping standard bottom padding on `sm+` centered dialogs

#### Scenario: Remaining bottom-sheet modals share consistent safe-area clearance and dialog semantics
- **WHEN** a user opens `ItemEditModal`, `VariantModal`, `ReceiptMatchModal`, `StoreLayoutEditorModal`, `BarcodeScanModal`, `CategoryModal`, `LocationModal`, `CategoryCustomFieldsModal`, or the `ShoppingPage` "Review items before finishing" / "Set Location" modals
- **THEN** each sheet shell applies mobile bottom safe-area inset padding (`pb-[env(safe-area-inset-bottom)] sm:pb-0`, or `pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5` on compact `p-5` sheets) and resets cleanly on `sm+`
- **AND** `StoreLayoutEditorModal` uses `rounded-t-2xl sm:rounded-2xl`, `max-h-[92dvh]`, and exposes only a single `role="dialog"` element

#### Scenario: Contextual help drawer clears the bottom safe area while docked on narrow viewports
- **WHEN** a user opens `ContextualHelpDrawer`
- **THEN** the drawer applies `pb-[env(safe-area-inset-bottom)] nav:pb-0` so its bottom footer clears the iOS home indicator on `< nav` (`< 896px`) viewports without adding bottom padding on `nav+` (`>= 896px`) right-rail viewports

### Requirement: Language selector in Account Preferences
**Settings -> Account** SHALL include a **Language** selector with `Default (<resolved>)` and Tier 1 languages labeled in native autonyms (`English`, `Deutsch`, `Français`, `Español`, `Nederlands`). Changes SHALL apply immediately, cache in `localStorage["itemized_language"]`, and persist via `PATCH /api/auth/account` outside Demo Mode (reverting on API failure).

#### Scenario: Authenticated user changes UI language
- **WHEN** an authenticated user selects `Deutsch` in **Settings -> Account**
- **THEN** the UI immediately renders in German, `localStorage["itemized_language"]` is set to `"de"`, and `PATCH /api/auth/account` is called with `{"language": "de"}`

#### Scenario: User resets to Default
- **WHEN** a user with `language: "de"` selects the `Default (...)` option in **Settings -> Account**
- **THEN** `PATCH /api/auth/account` is called with `{"language": ""}`, `localStorage["itemized_language"]` is cleared or updated to reflect auto/default, and the UI resolves via the instance default and browser fallback chain

### Requirement: Default Language selector in Admin General Settings
**Settings -> Admin -> General** SHALL include a **Household Language** selector with `Auto (Browser language)` (`""`) and Tier 1 autonyms. It SHALL be disabled when `default_language_source` is `"env"` (`"Managed by DEFAULT_LANGUAGE environment variable"`) or `"demo"` / Demo Mode without env override (localized notice pointing to Account Preferences). Otherwise saving SHALL persist via `PATCH /api/settings` (`default_language`) and refresh caches.

#### Scenario: Admin configures instance default language
- **WHEN** `default_language_source` is neither `"env"` nor `"demo"` (and `demo_mode` is false) and an admin selects `Français` under **Household Language** and saves General Settings
- **THEN** `PATCH /api/settings` sends `{"default_language": "fr"}` and users with no personal language preference resolve to French

#### Scenario: Env-managed default language locks the selector
- **WHEN** `DEFAULT_LANGUAGE=nl` or `DEFAULT_LANGUAGE=auto` is set and an admin views **Settings -> Admin -> General**
- **THEN** the **Household Language** selector displays `Nederlands` (or `Auto (Browser language)` for `auto`), is disabled/read-only, and displays `"Managed by DEFAULT_LANGUAGE environment variable"`

#### Scenario: Demo mode locks the household language selector
- **WHEN** `demo_mode` is `true` with `default_language_source: "demo"` and a visitor views **Settings -> Admin -> General**
- **THEN** the **Household Language** selector displays `Auto (Browser language)`, is disabled/read-only, omits `default_language` when saving other General Settings, and displays a localized notice directing visitors to Account Preferences for local language preview

### Requirement: Localized React UI chrome and accessible labels
All user-visible React UI text—navigation links, headers, page content, modals, buttons, status badges, flash/error banners, unit labels, empty states, form labels, placeholders, tooltips, and `aria-label` attributes—SHALL be sourced from the translation catalogs rather than hardcoded English literals, with English loaded synchronously by default so existing unit tests and initial renders remain stable.

#### Scenario: Pre-auth and authenticated chrome render in active locale
- **WHEN** the active locale is Spanish (`es`)
- **THEN** the Login/Setup screens, sidebar/mobile navigation, page headings, buttons, modals, and accessible labels render from the Spanish catalog

### Requirement: Label printing defaults in Settings
**Settings → Admin → Label Printing** SHALL include a compact **Label Printing Defaults** card (auto-saving via `PATCH /api/settings` and invalidating `["settings"]` and `["auth-status"]`) containing:
- A **Default Label Print Mode** selector (always visible) using the localized mode labels (`One label per item`, `Single product label`, `No label`).
- A **Household Default Printer** selector (shown only when 2 or more enabled, policy-allowed printers exist), alongside a subtle `Default` badge on the effective household default printer row in the configured printers list.

**Settings → Account** SHALL include a **Default Printer** selector (shown only when `available_printers.length >= 2`) offering `Household default (<printer name>)` (`null`) followed by each available printer. Changing it SHALL persist via `PATCH /api/auth/account` and update cached `["auth-status"]` (reverting on API failure, or updating local React Query state with a demo notice in Demo Mode). All new labels, options, badges, descriptions, and feedback notices SHALL be localized across `en`, `de`, `es`, `fr`, and `nl`.

#### Scenario: Admin configures household defaults in Label Printing settings
- **WHEN** an administrator changes **Default Label Print Mode** to `No label` or changes **Household Default Printer** in **Settings → Label Printing**
- **THEN** the change saves immediately via `PATCH /api/settings`, invalidates `["settings"]` and `["auth-status"]`, displays a confirmation notice, and moves the `Default` badge to the selected printer row

#### Scenario: Single-printer household hides printer default selectors
- **WHEN** zero or one enabled, policy-allowed printer exists
- **THEN** **Default Label Print Mode** remains visible in **Settings → Label Printing**, while **Household Default Printer** (and the `Default` badge) and **Settings → Account → Default Printer** are hidden

#### Scenario: Multi-printer user selects a personal default printer in Account Preferences
- **WHEN** 2 or more enabled, policy-allowed printers exist and a user (`admin` or `member`) opens **Settings → Account** and selects a printer in **Default Printer**
- **THEN** the UI saves `{ "default_printer_id": <id> }` via `PATCH /api/auth/account`, updates cached `["auth-status"]`, displays a confirmation notice, and reverts the selector with an error message if the request fails

#### Scenario: Adding or deleting a printer updates Settings defaults immediately
- **WHEN** an administrator adds a second printer or deletes a printer in **Settings → Label Printing**
- **THEN** cached `["settings"]` and `["auth-status"]` queries invalidate so the Household Default Printer selector, `Default` badge, and Account Default Printer options stay accurate without a page reload

### Requirement: Partial stock tracking settings on product form
The Product create and edit form (`/products/new` and `/products/:id/edit`) SHALL group **Minimum Stock**, the opt-in **Track partial stock** (`track_partial_stock`) toggle (right-aligned in the card header, OFF by default on new products), and **Replenish lead days** (`replenish_lead_days`) into a single **Stock & Replenishment** card matching the **Due Date Tracking** card layout. When **Track partial stock** is OFF, the card SHALL show **Minimum Stock** with its *Shopping List threshold* hint and omit **Replenish lead days**. When **Track partial stock** is ON, the card SHALL display a concise partial-stock description under the heading and arrange **Minimum Stock** and **Replenish lead days** side by side in a 2-column responsive grid, where **Replenish lead days** is enabled when `minimum_value >= 1` (showing *"Days before est. empty to add"*) and disabled when `minimum_value` is blank or `0` (showing helper text explaining that minimum stock must be at least 1 and submitting `null` on save). When printers are enabled, **Label Print Mode** SHALL render on its own row below the **Stock & Replenishment** card. Inline new-product creation in `Scan -> Purchase` (`Create Product & Add Items`) SHALL also provide a compact flex-wrap row leading with the `Track partial stock` checkbox on the left (vertically aligned with `Track due dates` and `Variable measurement per item`), followed by an always-editable `Min stock` input and a conditional `Lead days` input revealed when checked and disabled until `Min stock >= 1`, submitting `minimum_value`, `track_partial_stock`, and gated `replenish_lead_days` inside `new_product` on both `POST /api/workflows/purchase` and `POST /api/shopping/cart`. All UI labels and helper text SHALL be localized across all 18 supported locale files under `web/src/locales/`.

#### Scenario: Creating a new product defaults Track partial stock OFF inside the unified card
- **WHEN** a user opens `/products/new`
- **THEN** the **Stock & Replenishment** card renders with `Track partial stock` unchecked in the card header, `Minimum Stock` visible with its *Shopping List threshold* hint, and `Replenish lead days` omitted
- **AND** when printers are enabled, `Label Print Mode` renders below the **Stock & Replenishment** card rather than sharing a row with `Minimum Stock`

#### Scenario: Enabling Track partial stock with minimum stock 1 unlocks side-by-side Replenish lead days
- **WHEN** a user sets `Minimum Stock` to `1`, enables `Track partial stock`, enters `7` for `Replenish lead days` in the right column of the **Stock & Replenishment** card, and saves
- **THEN** the card displays the partial-stock description under the heading and renders `Minimum Stock` and `Replenish lead days` side by side with *"Days before est. empty to add"*
- **AND** the form submits `track_partial_stock: true`, `minimum_value: 1`, and `replenish_lead_days: 7`

#### Scenario: Clearing minimum stock clears and disables Replenish lead days
- **WHEN** a user edits a product with `track_partial_stock: true`, `minimum_value: 1`, and `replenish_lead_days: 7`, clears `Minimum Stock` (or sets it to `0`), and saves
- **THEN** `Replenish lead days` becomes disabled in the right column with helper text explaining the prerequisite and the save payload sends `replenish_lead_days: null`

#### Scenario: Inline new-product creation in Scan -> Purchase supports Min stock, Track partial stock, and gated Lead days
- **WHEN** a user creates a new product inline inside `Scan -> Purchase` (`Create Product & Add Items`)
- **THEN** `Track partial stock` renders first on the left (aligning the checkbox column with `Track due dates` and `Variable measurement per item`), followed by `Min stock` editable even when `Track partial stock` is unchecked (submitting `minimum_value` with `track_partial_stock: false` and `replenish_lead_days: null`)
- **AND** checking `Track partial stock` reveals `Lead days` disabled until `Min stock >= 1`, and submitting sends `minimum_value`, `track_partial_stock`, and `replenish_lead_days` inside `new_product` for both `POST /api/workflows/purchase` and `POST /api/shopping/cart`

### Requirement: Compact partial stock level indicator on products list
On `/`, tracked products (`track_partial_stock = true`) with a non-null `effective_stock_count` SHALL display that fractional count formatted via `Intl.NumberFormat` (up to 2 decimal places, trailing zeros stripped; e.g., `1.5 in stock`, `0.75 in stock`, or `~0 in stock` with a tooltip showing physical count when estimated stock has decayed to `0` while units remain unconsumed) directly inside the existing stock pill on mobile cards and desktop table rows, without rendering a separate blue percentage/days badge next to the stock pill. The **Shopping List** status filter SHALL include products triggered by forecasted depletion (`on_shopping_list = true`). Untracked products SHALL remain unchanged.

#### Scenario: Tracked product displays fractional stock inside existing stock pill on ProductsPage
- **WHEN** a product has `track_partial_stock = true`, `in_stock_count = 2`, and `effective_stock_count = 1.5`
- **THEN** mobile cards show `1.5 in stock` and desktop table rows show `1.5` inside the existing stock pill without an extra blue percentage/days pill next to it
- **AND** when `in_stock_count = 1` and `effective_stock_count = 0` (decayed past projected empty), the stock pill renders `~0 in stock` (or `~0` on desktop) with a tooltip describing the physical unit count

#### Scenario: Shopping List filter on ProductsPage includes depleting tracked products
- **WHEN** a user selects the `Shopping List` filter on `/` and a tracked product is auto-added via projected-stock depletion
- **THEN** the product appears in the filtered list and count badge

### Requirement: Bulk product editing from the Products bulk action bar
When one or more products are selected on an inventory list view, the Products bulk action bar SHALL display **`Edit`** (pencil icon) at the top of the **`Catalog`** group inside the **`More`** overflow menu (desktop) and upward sheet (mobile/tablet), immediately above `Merge` and `Reclassify`, without altering the two primary action slots.

Activating **`Edit`** for either a single selected product (`N = 1`) or multiple selected products (`N > 1`) SHALL open a modal dialog (`ProductBulkEditModal`) on the Products list without navigating to `/products/:id/edit`. The modal SHALL support editing:
- `Category` and `Default Location` (with inline create support; changing `Category` SHALL NOT silently overwrite `Default Location`)
- `Due Date Tracking` policy (`"Varies"` when selected products disagree, `Rolling average`, `Fixed days` with a positive days input, `Manual only`, or `Don't track due dates`) and collapsible `Lifecycle rules` (`On open`, `On freeze`, `On thaw`, hidden when due dates are disabled)
- `Stock & Replenishment`: `Track partial stock` (`"Varies"` when disagreeing, `Enabled`, `Disabled`), `Minimum stock`, and `Replenish lead days` (enabled only when the effective selection state guarantees `track_partial_stock` enabled and `minimum_value >= 1`)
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

### Requirement: Dimmed parent prefixes on hierarchical paths across high-impact views
Whenever a `" > "`-delimited category or location hierarchy path is rendered in `ProductsPage` (desktop table and mobile cards), `QuickSearch` (modal and `/search`), `ProductDetailPage`, `ShoppingPage`, `ScannerDrawer`, `StoreLayoutEditorModal`, or the `CategoriesPage` default location badge, the leaf segment SHALL preserve the container's existing text color without brightening de-emphasized text, and the ancestor prefix including the trailing `" > "` separator SHALL be visually dimmed relative to the leaf while preserving the full `"Parent > Child"` text content for accessibility, tooltips, and copying. Single-segment names containing no `" > "` separator SHALL render without a dimmed prefix. Excluded (strikethrough) category rows in `StoreLayoutEditorModal` SHALL remain uniformly muted without brightening the leaf or stacking extra dimming on already-excluded text.

#### Scenario: Leaf inherits container color on muted metadata and primary surfaces
- **WHEN** a user views a nested path such as `Kitchen > Fridge > Top Shelf` on a muted metadata surface (`ProductDetailPage` category subtitle or item location, `ProductsPage` mobile card metadata, or `QuickSearch` result metadata) or a brighter primary surface (`ProductsPage` desktop table)
- **THEN** the leaf segment (`Top Shelf`) retains the container's existing text color without brightening de-emphasized metadata
- **AND** the ancestor prefix (`Kitchen > Fridge > `) is visually dimmed relative to the leaf
- **AND** the element's accessible text content remains `Kitchen > Fridge > Top Shelf`

#### Scenario: Quick Search styles single-location, fallback, and category paths consistently with multi-location breakdowns
- **WHEN** `QuickSearch` (in modal mode or on `/search`) displays matching products with nested categories and either single, fallback (`default_location_name`), or multi-location breakdowns
- **THEN** the category path, single/fallback location path, and every entry in the multi-location breakdown dim ancestor prefixes relative to each leaf segment while keeping the metadata row's existing text color on each leaf

#### Scenario: Shopping Mode dims parent prefixes across List, Hidden, In Cart, and Put Away
- **WHEN** a user views `/shopping` with nested categories or locations
- **THEN** category section headers on the List tab, category names on Hidden/Dismissed rows, default locations on List and In Cart cards, and item/default locations on Put Away (single items, collapsed groups sharing one location, and expanded group rows) all dim ancestor prefixes relative to each leaf segment while preserving each row's existing text color

#### Scenario: Scanner Drawer dims parent prefixes on search matches, staged transfers, and candidates
- **WHEN** a user views matching products (Purchase, Consume, Open, or Transfer), staged transfer items, or action candidate items in `ScannerDrawer` with nested categories or locations
- **THEN** each displayed category or location path dims its ancestor prefix relative to its leaf segment while preserving the row's existing text color

#### Scenario: Store Layout Editor dims parents on active rows and leaves excluded rows uniformly muted
- **WHEN** a user opens `StoreLayoutEditorModal` with nested categories where some rows are active and others are excluded (directly or inherited from an excluded parent)
- **THEN** active rows render their ancestor prefix dimmed relative to the leaf segment
- **AND** excluded strikethrough rows render uniformly muted without stacking extra dimming on the ancestor prefix or brightening the leaf segment

#### Scenario: Categories page dims parent prefixes in default location badges
- **WHEN** `CategoriesPage` displays a category row whose default location badge is a nested path (e.g., `Kitchen > Refrigerator`)
- **THEN** `Kitchen > ` is dimmed relative to `Refrigerator` while preserving the badge's existing text color on `Refrigerator`

#### Scenario: Single-level names render without a dimmed parent prefix
- **WHEN** any high-impact surface renders a category or location name with no `" > "` separator (such as `Pantry`)
- **THEN** the name renders with no dimmed parent span and preserves the container's existing text color
