# Spec Delta

## MODIFIED Requirements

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
The Product detail view SHALL display product metadata (default measurement when set, `~X` rolling-average due days or fixed `default_due_days` omitted when `product.disable_due_date` is `true`, and human-readable `Label Mode` when a printer is configured), a header showing the wrapping product name and wrapping category subtitle (omitting location from the header), header actions (`Add to List` / `On List`, neutral secondary `Edit`, and a `[...]` `ActionMenu` with `Print Label` when a printer is configured and divider-separated rose `Delete Product`), variants and barcodes (with collapsible inline Add Barcode forms behind `+ Add barcode` and variant `Edit`/`Delete` inside each card's `ActionMenu`), a primary solid-indigo **`Add Item`** button in the `Items in Stock` header, and a list of `Item` records (5-column desktop table—or 4 data columns omitting `Due` when `product.disable_due_date` is `true`—and compact mobile cards; Variant then Location, omitting `#id`) with a quiet neutral inline **`Consume`** button and a grouped `[...]` `ActionMenu` (`Open` when unopened, `Edit`, `Mark Spoiled` | `Print Label` when a printer is configured | destructive rose `Delete Item`). Clicking **`Add Item`** SHALL open a product-scoped purchase modal reusing the shared purchase form (without a top barcode scanner strip, pre-mapped to the current product with variant selection readily accessible, hiding `Due Date` when `product.disable_due_date` is `true`, and labeling price entry as `Item Price` / `Total Price`) that submits via `POST /api/workflows/purchase` and closes immediately on save. Inside `Add Item`, when the product has `use_item_measurements = true` and the user has not manually edited `Item Measurement`, selecting an existing variant with a positive measurement (or entering a positive measurement for a new inline variant) SHALL pre-fill `Item Measurement` with that measurement, switching to an unmeasured variant or clearing variant selection SHALL revert `Item Measurement` to the product's default unit, manual edits to `Item Measurement` SHALL be preserved across subsequent variant changes, and the resulting `Item Measurement` SHALL remain editable and be persisted on submit. When `use_item_measurements = false`, selecting a measured variant SHALL NOT populate `Item Measurement` or reveal per-item measurement inputs. Selecting one or more items SHALL display a sticky floating bottom bulk bar on desktop (`>= 896px`) and replace the mobile bottom navigation dock (`< 896px`) with **`Clear (N)`**, primary **`Consume`** (`amber`), primary **`Edit`** (`indigo`), and **`More`** (`Select all` / `Deselect all` above a hairline divider in both the desktop `More` popover and mobile `More` sheet, `Mark Spoiled`, `Open` when any selected item is unopened, `Reprint Labels` when a printer is configured, followed by a horizontal divider and destructive rose **`Delete Item`**). Clicking **`Edit`** on one item (via its `ActionMenu`) or on a multi-item selection (via the bulk bar) SHALL open a unified item edit modal supporting item fields (`Variant`, `Location`, `Purchased Date`, `Opened Date`, `Due Date` omitted when `product.disable_due_date` is `true`, `Store`, `Item Price` in single/each mode and `Total Price` in bulk `Total` mode, and `Notes`), leaving untouched fields unchanged when editing multiple items and closing on `Escape` without navigating away from the page, while reserving `Unit Price` strictly for normalized measurement pricing in Price History.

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
