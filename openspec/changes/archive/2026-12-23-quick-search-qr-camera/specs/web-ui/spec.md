# Spec Delta

## MODIFIED Requirements

### Requirement: Products list, sorting, and quick search
The Products view SHALL display matching inventory list views (`In Stock`, `Due Soon`, `Overdue`, `All Items`, and filtered category/location views) with stock counts, next-due item location, next due date, and status badges in a responsive table (desktop) / card layout (mobile with a padded checkbox tap target) with selection checkboxes, a mobile-only segmented status strip (`In Stock | Due Soon | Overdue | All`, using proportional tab widths without label truncation, matching Shopping Mode's tab height, and displaying responsive amber/rose indicator dots on narrow phones that upgrade to numeric count pills on wider mobile/tablet containers when counts `> 0`) and named removable Location/Category filter chips, bulk `Delete Product`, `Merge`, `Reclassify`, `Consume` (`amber`), `Consume All`, `Mark Spoiled`, `Add to List` (`indigo`), `Add to Cart` (`emerald`), and `Remove from List`, column/mobile sorting, filter/scroll/selection restoration across `/products/:id` drill-in, and a unified global Quick Search shared by the desktop/mobile modal and `/search`. `/?status=shopping_list` SHALL redirect to `/shopping`.

The unified Quick Search presentation SHALL use modal/sheet chrome matching the application's dialogs (top-anchored with top safe-area spacing on mobile so results remain above soft keyboards, centered command-palette sizing on desktop with a keyboard hint footer), query `GET /api/products?status=all&q=...` as the user types, omit the results divider and empty-results message while the query is empty, render `"No products match this search."` when a non-empty query returns zero matches, preserve `>= 16px` mobile input font sizing, reflect products, variants, named items, barcodes, and QR codes in prompt/footer copy, and support `ArrowDown`, `ArrowUp`, `Enter` (opening the active result), and `Escape` (closing the modal even when focus is inside the search input). In modal mode, the header SHALL render a compact camera toggle button and a single trailing `X` button in a fixed slot that clears the input and retains input focus (`Clear search`) whenever the input is non-empty (`query.length > 0`) and dismisses the modal (`Close Quick Search`) when the input is empty, while `Escape` and backdrop clicks continue to dismiss the modal immediately. In `/search` page mode, the header SHALL also render the camera toggle button alongside the clear button when non-empty. Each product result row SHALL display the product name, matched variant names and/or matched active custom item names (`Product · Match Name`, combining `matched_variant_names` and `matched_item_names` with variants first, case-insensitively deduplicated, and summarizing additional matches when more than two match), category and location context (`next_location_name` falling back to `default_location_name`), stock count pill (`N in stock`), and `Overdue`, `Due`, and `Shopping List` / `Need N` status badges matching the inventory views, without selection checkboxes or merge controls. `/search` SHALL delegate to the same shared Quick Search presentation while keeping `?q=` URL syncing, deep-linking, and scroll/back-navigation restoration across `/products/:id`.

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
