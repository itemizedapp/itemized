# Spec Delta

## MODIFIED Requirements

### Requirement: Responsive application shell and PWA support
The web application SHALL provide a responsive layout with a persistent desktop sidebar, a solid non-blurred top header bar that uses `position: fixed` across the full viewport width at `top: 0` on mobile viewports (with matching top offset on the main column below it so content is unobstructed) to suppress iOS standalone PWA top scroll-edge blur, a mobile drawer and bottom action dock (`Inventory`, `Scan / Action`, `Search`) that highlights the active navigation tab (`Inventory` or `Search`), top and bottom safe-area inset handling, document root (`html` and `body`) backgrounds matching the top header surface (`#ffffff` in light mode, `#0f172a` in dark mode) so the iOS status bar / notch area blends seamlessly with the header in both themes, automatic iOS input-focus zoom prevention without disabling manual pinch-to-zoom, the custom box brand logo in navigation and auth screens, and an installable PWA manifest with iOS full-screen home-screen meta tags (using `apple-mobile-web-app-status-bar-style` set to `default` rather than `black-translucent`), favicons, and Apple Touch Icon assets.

#### Scenario: Mobile viewport displays bottom navigation dock
- **WHEN** a user opens the application on a mobile viewport
- **THEN** the sidebar collapses into a toggleable drawer and a bottom dock provides one-tap access to Inventory, Scan / Action, and Search

#### Scenario: Active tab highlighted in mobile bottom navigation dock
- **WHEN** a user views the Inventory route (`/`) or the Search route (`/search`) on a mobile viewport
- **THEN** the corresponding bottom dock tab (`Inventory` for `/`, `Search` for `/search`) is visually highlighted using a distinct foreground color (without changing its background color) and `aria-current="page"`, while inactive tabs remain in their default muted foreground style

#### Scenario: Non-dock routes leave Inventory and Search tabs unhighlighted
- **WHEN** a user views a route outside Inventory and Search (such as `/settings`, `/categories`, or `/locations`) on a mobile viewport
- **THEN** neither the `Inventory` tab nor the `Search` tab in the mobile bottom dock is highlighted as active

#### Scenario: Top header renders without backdrop blur on iOS
- **WHEN** a user views any page of the application on iOS Safari or in standalone PWA mode
- **THEN** the top `<header>` renders with a solid opaque background matching the active theme (`bg-white` in light mode, `dark:bg-slate-900` in dark mode), no `backdrop-blur` (`backdrop-filter`), and `fixed inset-x-0 top-0` positioning on mobile viewports (with matching top offset on the main content column and z-index below the slide-out drawer) so iOS WebKit registers the opaque top bar and renders the menu icon, page title, and help button crisply without top-edge blur artifacts

#### Scenario: Document root background matches top header in light and dark modes
- **WHEN** a user views the application in standalone iOS PWA mode in either light mode or dark mode
- **THEN** the document root (`:root` / `html` and `body`) uses `#ffffff` (`bg-white`) in light mode and `#0f172a` (`dark:bg-slate-900`) in dark mode so the iOS status bar / notch area matches the top `<header>` seamlessly without a darker band in dark mode, while the page canvas inside the layout retains `bg-slate-50` / `dark:bg-slate-950`

#### Scenario: Desktop viewport displays persistent sidebar
- **WHEN** a user opens the application on a desktop viewport
- **THEN** the navigation sidebar remains visible alongside the main content area and the mobile bottom dock is hidden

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
- **THEN** the mobile bottom navigation dock expands its total height by `env(safe-area-inset-bottom)` (`calc(4rem + env(safe-area-inset-bottom))`) alongside `pb-[env(safe-area-inset-bottom)]` so its `Inventory`, `Scan / Action`, and `Search` buttons retain a full `4rem` height without vertical squishing or clipping, and the mobile navigation drawer footer includes bottom safe-area inset padding so account controls remain clear of the home indicator

### Requirement: Products list, sorting, and quick search
The Products view SHALL display matching products with stock counts, next-due item location when in stock, next due date, and shopping-list/overdue indicators in a compact desktop table with desktop-only selection checkboxes, bulk deletion, bulk product merging (when at least two products are selected), and bulk LLM name reclassification (when at least one product is selected and an LLM provider is configured), and a single-column mobile card layout; provide responsive filter (synced to URL query parameters along with sort), clear-filters, and create controls alongside desktop table column-header sorting across all six data columns (`Product`, `Category`, `Location`, `Stock`, `Next Due`, `Shopping List`) and a mobile-only sort dropdown (hidden on desktop viewports `>= 768px`) whose options appear in the exact order of the table columns; preserve the originating list route, active filters, sort order, and scroll position when navigating to `/products/:id` and returning back; and expose fuzzy search via desktop Quick Search and a dedicated mobile `/search` page whose search input box matches the dimensions and styling of the Inventory filter input box and preserves results and scroll position when navigating back without exposing product merge or reclassification controls.

#### Scenario: Desktop viewports display inventory list pages as a compact table
- **WHEN** a user views an inventory list page (`In Stock`, `Shopping List`, `Due Soon`, `Overdue`, `All Items`, or a filtered category/location view) on a desktop viewport (`>= 768px`)
- **THEN** matching products are rendered in a semantic HTML table with a leading selection checkbox column (including a select-all header checkbox) followed by columns for Product, Category, Location, Stock, Next Due, and Shopping List (showing overdue, due-soon, and shopping-list badges where applicable) instead of a multi-column card grid, and activating a product link or non-checkbox portion of a row navigates to `/products/:id`

#### Scenario: Mobile viewports retain the single-column card view
- **WHEN** a user views an inventory list page on a mobile viewport (`< 768px`)
- **THEN** the desktop table and bulk actions bar are hidden and matching products render in the single-column card layout without selection checkboxes, displaying product name, stock count, category, next-due item location, due-date status, and shopping-list indicator

#### Scenario: Selecting products and bulk deleting from the desktop table
- **WHEN** a user on a desktop viewport selects one or more products using row checkboxes or the header select-all checkbox
- **THEN** toggling checkboxes updates the selection without navigating to `/products/:id`, a desktop-only floating bulk actions bar remains visible while scrolling showing the selected count and a `Delete` action, confirming deletion removes the selected products via `DELETE /api/products/{id}`, clears the selection, and refreshes the product list and sidebar counts (while canceling leaves products unchanged), and changing active filters, status, or search clears the current selection

#### Scenario: Merge bulk action appears only when at least two products are selected on desktop
- **WHEN** a user on a desktop viewport selects 1 product in the inventory list table
- **THEN** the floating bulk actions bar displays `Delete` and does not display `Merge`
- **AND** when the user selects a second product (2 or more selected), a `Merge` action appears alongside `Delete` in the floating bulk actions bar

#### Scenario: Merging selected products via destination selection modal
- **WHEN** a user on a desktop viewport selects two or more products, clicks `Merge` in the floating bulk actions bar, selects which product to keep as the destination in the Merge Products modal, and confirms the merge
- **THEN** the application sends `POST /api/products/merge` with the selected `target_product_id` and remaining `source_product_ids`, closes the modal, clears the selection, and refreshes the product list and sidebar counts (while canceling or dismissing the modal leaves products unchanged, and API errors are displayed inside the modal without losing the user's selection)

#### Scenario: Reclassify bulk action appears on desktop when LLM is configured
- **WHEN** a user on a desktop viewport selects one or more products in the inventory list table while an LLM provider is configured
- **THEN** a `Reclassify` action appears in the floating bulk actions bar alongside `Delete` (and `Merge` when 2+ products are selected)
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

### Requirement: Product detail view and bulk item management
The Product detail view SHALL display product metadata (default measurement when set, `~X` rolling-average due days, and human-readable `Label Mode` when a printer is configured), a header showing the wrapping product name and wrapping category subtitle (omitting location from the header), variants, barcodes, and header actions, and SHALL list `Item` records (Variant then Location, omitting `#id`) with single-item and uniform-height bulk actions (omitting `Reprint Labels` when no printers are configured).

#### Scenario: Bulk transfer of selected items
- **WHEN** a user selects multiple unconsumed items on a Product detail page and applies a bulk Transfer to a target location
- **THEN** all selected items update to the target location and the UI refreshes immediately without a full page reload

#### Scenario: Bulk item action controls render at uniform height
- **WHEN** a user selects one or more unconsumed items on a Product detail page so the bulk item actions bar is displayed
- **THEN** all visible interactive controls in the bulk actions bar (`Consume`, `Open`, `Reprint Labels` when a printer is configured, the `Transfer to...` location selector, the bulk due-date input, the `Set variant...` selector, and any revealed confirmation buttons `Move`, `Set Due`, and `Set Variant`) render with the same uniform control height and aligned vertical centers

#### Scenario: Displaying product default measurement
- **WHEN** a product has a volume, weight, or length measurement configured
- **THEN** the Product detail view metadata summary displays the formatted measurement (e.g., `67.63 fl oz`)

#### Scenario: Displaying and adjusting an item's variant on the Product detail page
- **WHEN** a user views an in-stock item on a Product detail page
- **THEN** item `#id` numbers are omitted, the item displays its attached variant first in larger neutral text followed by its full location path in smaller muted text with no `"Variant:"` or `"Location:"` prefixes (falling back to location on the primary line when no variant is attached), and selecting the item's checkbox allows changing or clearing its variant via the bulk action bar (`POST /api/items/bulk` with `action: "update_variant"`)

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
- **THEN** the `Label Mode` metadata tile is omitted from the metadata summary grid and the `Reprint Labels` button is omitted from the bulk item actions bar
