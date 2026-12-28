# Spec Delta

## MODIFIED Requirements

### Requirement: Products list, sorting, and quick search
The Products view SHALL display matching inventory list views (`In Stock`, `Due Soon`, `Overdue`, `All Items`, and filtered category/location views) with stock counts, next-due item location (or multi-location breakdown when stock spans two or more locations), next due date, and status badges in a responsive table (desktop) / card layout (mobile with a padded checkbox tap target) with selection checkboxes, a mobile-only segmented status strip (`In Stock | Due Soon | Overdue | All`, using proportional tab widths without label truncation, matching Shopping Mode's tab height, and displaying responsive amber/rose indicator dots on narrow phones that upgrade to numeric count pills on wider mobile/tablet containers when counts `> 0`) and named removable Location/Category filter chips, bulk `Delete Product`, `Merge`, `Reclassify`, `Consume` (`amber`), `Consume All`, `Mark Spoiled`, `Add to List` (`indigo`), `Add to Cart` (`emerald`), and `Remove from List`, column/mobile sorting, filter/scroll/selection restoration across `/products/:id` drill-in, and a unified global Quick Search shared by the desktop/mobile modal and `/search`. `/?status=shopping_list` SHALL redirect to `/shopping`.

When a product has `location_counts` spanning a single location, `ProductsPage` and `QuickSearch` SHALL render that location name without a redundant count suffix (matching prior behavior). When a product has `location_counts` spanning two or more locations, `ProductsPage` desktop table rows and mobile cards (placed on a dedicated block below Category) SHALL display stacked rows with a leading tabular count pill and hanging-indent location path (dimming hierarchical parent prefixes so the leaf name stands out), capped at 2 entries plus `+N more` when 3 or more locations exist (with a `title` tooltip listing every location and count). `QuickSearch` (`/search` and modal) SHALL display Category on its own line followed by a compact wrapped inline row of matching leading-count-pill entries capped at 2 plus `+N more` (with the same full-breakdown `title` tooltip). When `location_counts` is empty, `ProductsPage` SHALL render `—` in the desktop table and omit the location segment on mobile cards, while `QuickSearch` SHALL fall back to `default_location_name`.

The unified Quick Search presentation SHALL use modal/sheet chrome matching the application's dialogs (top-anchored with top safe-area spacing on mobile so results remain above soft keyboards, centered command-palette sizing on desktop with a keyboard hint footer), query `GET /api/products?status=all&q=...` as the user types, omit the results divider and empty-results message while the query is empty, render `"No products match this search."` when a non-empty query returns zero matches, preserve `>= 16px` mobile input font sizing, reflect products, variants, named items, barcodes, and QR codes in prompt/footer copy, and support `ArrowDown`, `ArrowUp`, `Enter` (opening the active result), and `Escape` (closing the modal even when focus is inside the search input). In modal mode, the header SHALL render a compact camera toggle button and a single trailing `X` button in a fixed slot that clears the input and retains input focus (`Clear search`) whenever the input is non-empty (`query.length > 0`) and dismisses the modal (`Close Quick Search`) when the input is empty, while `Escape` and backdrop clicks continue to dismiss the modal immediately. In `/search` page mode, the header SHALL also render the camera toggle button alongside the clear button when non-empty. Each product result row SHALL display the product name, matched variant names and/or matched active custom item names (`Product · Match Name`, combining `matched_variant_names` and `matched_item_names` with variants first, case-insensitively deduplicated, and summarizing additional matches when more than two match), category and location context (using the shared `location_counts` breakdown falling back to `next_location_name` or `default_location_name`), stock count pill (`N in stock`), and `Overdue`, `Due`, and `Shopping List` / `Need N` status badges matching the inventory views, without selection checkboxes or merge controls. `/search` SHALL delegate to the same shared Quick Search presentation while keeping `?q=` URL syncing, deep-linking, and scroll/back-navigation restoration across `/products/:id`.

Quick Search SHALL support scanning itemized QR codes, bare legacy UUIDs, and retail/custom barcodes via either hardware HID scanners or an optional live camera viewfinder, while leaving the inline `Filter products...` input on Inventory list views (`/`) unchanged as a plain list filter:
- **Itemized QR URLs**: When the trimmed query matches an itemized QR path (`/go/{i,p,l}/{token}` on any hostname or subpath prefix), Quick Search SHALL skip calling `GET /api/products`, suppress any `"No products match this search."` state, and render a highlighted, keyboard-selectable top option labeling the action for the matched kind (`item`, `product`, or `location`) together with the extracted `/go/{i,p,l}/{token}` path. Pressing `Enter` (including trailing `Enter` from an HID scanner) or activating that option SHALL navigate straight to `/go/{i,p,l}/{token}` (closing Quick Search in modal mode). Typing or pasting a QR URL SHALL NOT auto-redirect on input change so manual edits are not hijacked and navigating back to `/search?q=...` does not trigger a redirect loop.
- **Bare legacy UUIDs**: When the trimmed query is a bare UUID and the user submits via `Enter` (e.g., HID scanner) or camera scan, Quick Search SHALL resolve it via `POST /api/scan/resolve`. If resolved to `item`, `product`, or `location`, Quick Search SHALL navigate straight to `/go/i/{item.id}`, `/go/p/{product.id}`, or `/go/l/{location.id}` (closing Quick Search in modal mode). If resolved as `unknown`, Quick Search SHALL display `"No products match this search."`.
- **Optional live camera (always off by default)**: The Quick Search camera viewfinder SHALL always start **OFF** on all devices (both desktop and mobile), ignoring the `Scan` modal's device-local `Scanner Camera` auto-start preference. Toggling it on SHALL open a shared live barcode/QR viewfinder supporting native `BarcodeDetector` and self-hosted ZXing-WASM decoding, rear-camera default, torch toggle, lens selector, reticle/lock-on overlay, audio/haptic feedback, HTTPS-required error guidance, and leading-zero barcode debouncing. Scanning an itemized QR URL with the camera SHALL hold briefly for lock-on feedback, stop the camera, close the modal (in modal mode), and navigate straight to `/go/{i,p,l}/{token}`. Scanning a retail or custom barcode with the camera SHALL stop the camera and populate the search query with the scanned code so Quick Search displays matching product results for user selection (or `"No products match this search."` with the scanned code visible when unmatched). Toggling the camera off, closing the modal, pressing `Escape`, or unmounting Quick Search SHALL stop and release the active camera stream.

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
- **THEN** the desktop table is hidden and matching products render in the single-column card layout with a selection checkbox (with an expanded touch target) in the top-right corner of each card, displaying product name, stock count pill in the badge row, category, next-due item location (or inline multi-location breakdown), due-date status, and shopping-list indicator, and tapping the card outside interactive controls navigates to `/products/:id`

#### Scenario: Multi-location product renders stacked leading-count-pill breakdown on desktop and mobile
- **WHEN** `Thai Basil` has `location_counts` `[{"location_id": 1, "location_name": "HWR", "count": 7}, {"location_id": 2, "location_name": "Guest Room", "count": 1}]`
- **THEN** the desktop `ProductsPage` table `Location` cell and the mobile `ProductsPage` card (below Category) render stacked rows with leading count pills (`7` `HWR` and `1` `Guest Room`) and hanging indents, with `title="HWR (7), Guest Room (1)"`

#### Scenario: Three or more locations cap at two entries with +N more and full tooltip
- **WHEN** a product has `location_counts` across 4 locations (`HWR`: 5, `Guest Room`: 2, `Garage`: 1, `Cellar`: 1)
- **THEN** the desktop `ProductsPage` table cell, mobile cards, and `QuickSearch` display the first 2 leading-count-pill entries (`5` `HWR`, `2` `Guest Room`) and `+2 more` with a `title` tooltip listing all 4 locations and counts

#### Scenario: Single-location product displays unchanged without count suffix
- **WHEN** a product has `location_counts` `[{"location_id": 1, "location_name": "HWR", "count": 8}]`
- **THEN** `ProductsPage` (desktop and mobile) and `QuickSearch` display `HWR` without `(8)`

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
- **THEN** the product entry (table row on desktop and card on mobile) displays `"Fridge"` instead of `"Pantry"`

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
Product list views (`In Stock`, `Due Soon`, `Overdue`, `All Items`, and filtered category/location product lists) SHALL provide a **Consume All** action inside the bulk action bar's `More` overflow menu on desktop (`>= 1024px`) and upward `More` sheet on mobile/tablet (`< 1024px`) whenever at least one selected product has `in_stock_count > 0`. Activating **Consume All** SHALL open the shared `ConfirmModal` with `variant="primary"` (indigo styling) and busy label `Consuming...` summarizing the selected in-stock product count, total in-stock units to consume, and the active location filter name when one is applied (instead of a native browser dialog); canceling SHALL perform no API requests and preserve the current selection. Confirming SHALL mark matching unconsumed items for each selected in-stock product as consumed via `POST /api/products/{id}/consume-all` (passing `{ "location_id": <active> }` when a `location_id` filter is active so items in other locations are left untouched), leaving already-consumed items untouched, clearing the selection on full success (or retaining only failed product IDs with an error notice on partial failure), refreshing inventory and product queries, and displaying an 8-second `Undo` toast containing all consumed item IDs so the batch can be restored via `PATCH /api/items/{id}` with `{"consumed_on_date": null}`. **Consume All** SHALL be hidden when no selected products have in-stock units, and SHALL NOT be rendered on product detail item bulk bars (`/products/:id`) or non-product-list views (`/search`, `/shopping`).

#### Scenario: Consuming all items for a selected product from the desktop More menu with Undo
- **WHEN** a user selects a product with 3 in-stock items on an inventory product list view, opens `More` in the floating bulk bar, clicks `Consume All`, and confirms in the primary `ConfirmModal` showing the selected product and 3 units
- **THEN** the application calls `POST /api/products/{id}/consume-all`, clears the selection, refreshes the product list and sidebar counts, and displays a toast (`Consumed all 3 <product name>`) with an `Undo` action
- **AND** clicking `Undo` sends `PATCH /api/items/{id}` with `{"consumed_on_date": null}` for all 3 consumed items and restores them to active stock

#### Scenario: Bulk consuming all items while filtered by location scopes confirmation and request
- **WHEN** a user filters by `Guest Room` (where `Thai Basil` has 2 scoped units out of 8 globally), selects `Thai Basil`, clicks `Consume All`, and confirms in `ConfirmModal`
- **THEN** the confirmation modal reflects the 2 units in `Guest Room` and confirming calls `POST /api/products/{id}/consume-all` with `{ "location_id": <Guest Room> }`, leaving items outside `Guest Room` untouched

#### Scenario: Canceling Consume All confirmation leaves stock and selection unchanged
- **WHEN** a user selects one or more in-stock products, clicks `Consume All` in the desktop `More` menu or mobile `More` sheet, and cancels the `ConfirmModal` (via Cancel, backdrop click, or `Escape`)
- **THEN** zero `POST /api/products/{id}/consume-all` requests are sent, stock counts remain unchanged, and the current selection remains intact

#### Scenario: Consuming all items across multiple products from the mobile bottom dock More sheet
- **WHEN** a user selects both an in-stock product and an out-of-stock product on `All Items` in a mobile viewport (`< 1024px`), opens `More` on the bottom bulk dock, taps `Consume All`, and confirms in `ConfirmModal`
- **THEN** the application calls `POST /api/products/{id}/consume-all` only for the selected product(s) with `in_stock_count > 0`, leaves out-of-stock products untouched, clears the selection on full success, and displays a batch `Undo` toast covering every consumed item ID

#### Scenario: Partial failure when consuming all items retains failed product IDs
- **WHEN** a user selects two in-stock products, clicks `Consume All`, confirms in `ConfirmModal`, and one product's `POST /api/products/{id}/consume-all` request succeeds while the other fails
- **THEN** the failed product ID remains selected, an error message is shown, inventory queries refresh, and the `Undo` toast remains available for the succeeded product's consumed items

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
