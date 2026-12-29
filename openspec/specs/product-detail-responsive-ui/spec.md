# product-detail-responsive-ui Specification

## Purpose

Ensures the `/products/:id` detail page renders cleanly across mobile and desktop viewports with single-row header actions and zero horizontal table overflow for items in stock.

## Requirements

### Requirement: Single-row responsive product header actions
On `/products/:id`, the header title and category subtitle SHALL wrap cleanly onto additional lines when long instead of truncating with ellipses, and the header subtitle SHALL display only the category (omitting product location). The top action controls (`Add to List` / `On List`, neutral secondary `Edit`, and a `[...]` overflow action menu containing `Print Label` when a printer is configured and, separated below a plain hairline divider in destructive rose styling, `Delete Product`) SHALL stay right-aligned on a single horizontal row (icon-only for `Add to List` / `On List` and `Edit` alongside the `...` menu trigger on mobile, icon + text on wider viewports), sharing the title line when space permits and wrapping right-aligned onto a second row otherwise. `Print Label` (and any empty divider) SHALL be omitted from the overflow menu when `printers_enabled` is `false`. Leaving `Edit` neutral secondary keeps **`+ Add Item`** in `Items in Stock` as the single solid indigo primary CTA on the page.

#### Scenario: Narrow mobile viewport keeps actions on one row
- **WHEN** a user opens `/products/:id` on a mobile viewport
- **THEN** all visible header actions (`Add to List` / `On List`, `Edit`, and the `...` overflow menu trigger) render as compact, right-aligned controls on one row without wrapping amongst themselves, and each button has an accessible label describing its action
- **AND** opening the `...` menu renders an upward mobile action sheet containing `Print Label` (when `printers_enabled` is `true`) and divider-separated destructive rose `Delete Product`

#### Scenario: Narrow mobile viewport with short title fits header actions on the same line
- **WHEN** a user opens `/products/:id` on a mobile viewport and the back button, product title/category subtitle, and compact header action controls fit within the available header width
- **THEN** all visible action controls render on the same horizontal line as the title, aligned to the right edge of the header

#### Scenario: Narrow mobile viewport with long title wraps header actions right-aligned
- **WHEN** a user opens `/products/:id` on a mobile viewport and the product title or category subtitle is too wide to share a line with the header action controls
- **THEN** the product title and category subtitle wrap cleanly onto additional lines without truncation ellipses, location is omitted from the subtitle, and the visible action controls wrap together onto a single right-aligned row below the title without horizontal overflow

#### Scenario: Header omits Print Label button when no printers are configured
- **WHEN** `printers_enabled` is `false` and a user opens `/products/:id` and opens the header `...` menu
- **THEN** `Print Label` and any empty/leading divider are not rendered inside the menu while destructive rose `Delete Product` remains available, and `Add to List` / `On List`, neutral `Edit`, and the `...` trigger remain right-aligned on a single row

#### Scenario: Add Item is the single primary indigo CTA on product detail
- **WHEN** a user views `/products/:id`
- **THEN** `Edit` in the header renders with neutral secondary styling while `+ Add Item` renders with solid indigo primary styling

#### Scenario: Deleting a product from the header overflow menu uses ConfirmModal
- **WHEN** a user opens the header `...` menu on `/products/:id` and clicks `Delete Product`
- **THEN** a destructive `ConfirmModal` opens explaining that the product and all its items will be deleted
- **AND** canceling or pressing `Escape` closes the modal without calling `DELETE /api/products/:id`
- **AND** if `DELETE /api/products/:id` fails, the modal stays open and displays an inline `role="alert"` error message
- **AND** on success, cached product and inventory queries are updated and the user is navigated to `/`

### Requirement: Responsive Items in Stock presentation without horizontal scrolling
The `Items in Stock` section on `/products/:id` SHALL render each item as a compact, self-contained vertical card on narrow viewports/containers (displaying item name/variant with any per-item measurement pill anchored even when no variant is set and location on the top-left paired with a top-right padded selection checkbox matching inventory list cards, a full-width muted single-line purchase summary combining formatted price, store name, and purchase date when present, full-width item notes when present in a subtle contrasting surface, full-width item custom fields when populated, and a wrap-safe footer row with bottom-left status badges—a neutral `Due YYYY-MM-DD` pill or rose `Overdue YYYY-MM-DD` pill when `due_on_date` is set and `product.disable_due_date` is `false`, omitted with no `—` placeholder when unset or disabled, plus an amber `Opened YYYY-MM-DD` pill only when `opened_on_date` is set—paired with a right-aligned action cluster keeping a single quiet neutral `Consume` button that warms to amber on hover and a `...` overflow menu trigger right-aligned via `ml-auto` even when badges wrap or are absent) with zero horizontal scrolling. On item cards, selection SHALL remain triggered by the padded checkbox control rather than tapping the card body so inline controls do not cause accidental selection. When desktop navigation is active (`>= 896px`, `nav`) AND the local `Items in Stock` container is at least `740px` wide (`nav:@[740px]`, roughly `>= 1060px` viewport with the persistent `256px` desktop sidebar), `Items in Stock` SHALL render a consolidated 5-column table when `product.disable_due_date` is `false` (plus the leading selection checkbox column): `Item / Variant` (item name if set, variant name, per-item measurement pill even when no variant is set, muted notes and item custom fields underneath), `Location`, `Purchase` (formatted price and store on line 1, muted purchase date on line 2), `Due` (overdue/due-soon pill styling matching inventory lists when applicable, plus a compact `Opened YYYY-MM-DD` badge only when `opened_on_date` is set, omitting an always-present `Opened` column), and `Actions` (quiet neutral `Consume` button plus a `...` overflow menu trigger). When `product.disable_due_date` is `true`, the desktop table SHALL omit the `Due` column (4 data columns: `Item / Variant`, `Location`, `Purchase`, `Actions`) and render any `Opened YYYY-MM-DD` badge inline inside `Item / Variant`. Scoping the table threshold with the `nav:` shell breakpoint prevents the layout from rebounding back into a table in mobile-nav mode (`< 896px`) when the sidebar collapses.

Both desktop row and mobile card `...` overflow menus SHALL reuse the shared `ActionMenu` primitive (`w-48` adaptive popover on `>= 896px` / `nav+`, `< nav` upward mobile bottom sheet) and mirror the bulk `More` domain grouping with plain horizontal hairline dividers between non-empty groups and muted neutral slate icons for non-destructive items:
- Stock: `Open` (only when `opened_on_date` is unset), `Edit`, `Mark Spoiled`
- Labels: `Print Label` (only when `printers_enabled` is `true`)
- Destructive: `Delete Item` (rose styling, confirming before calling `DELETE /api/items/:id`)

Selected rows and item cards SHALL display an indigo selection highlight, and per-item `Edit` SHALL open the unified item edit modal pre-populated with that item's fields instead of inline store/price or note micro-editors. When items are selected, bulk actions SHALL appear in a sticky bottom floating bar on desktop (`>= 896px`) and replace the mobile bottom navigation dock on smaller viewports (`< 896px`) with an upward `More` sheet (`"Actions for N selected item(s)"`), where both the `w-48` desktop `More` popover (adaptively opening upward when room permits and flipping downward when near the top header on short item lists) and mobile `More` sheet include `Select all` / `Deselect all` above a hairline divider and group actions with plain horizontal hairline dividers between non-empty domains: Stock (`Open` when at least one selected item is unopened, above `Mark Spoiled`), Labels (`Reprint Labels` when printers are configured), and—separated below a divider in destructive rose styling—`Delete Item`, using muted neutral slate icons for all non-destructive overflow actions. Status, error, and 8-second Consume Undo feedback SHALL render as floating bottom toasts matching the inventory list views (without adding a Mark Spoiled control to the toast).

#### Scenario: Viewing and acting on items on mobile
- **WHEN** `printers_enabled` is `true` and a user views `Items in Stock` on a mobile viewport (`< 896px`) for an unopened item with a due date
- **THEN** the item renders in a compact stacked card with variant/location/measurement on the top-left, a padded selection checkbox in the top-right, full-width muted purchase summary and optional notes/custom fields, and a wrap-safe footer with a bottom-left `Due YYYY-MM-DD` (or rose `Overdue YYYY-MM-DD`) pill (without an empty `Opened —` grid slot) paired with a right-aligned quiet `Consume` button and `...` overflow trigger fitting cleanly within the viewport width without horizontal overflow
- **AND** opening the item's `...` menu opens an upward mobile bottom sheet showing `Open`, `Edit`, `Mark Spoiled`, a divider above `Print Label`, and a divider above destructive rose `Delete Item`
- **AND** selecting item checkboxes highlights the selected card and replaces the mobile bottom dock with the bulk item action dock

#### Scenario: Mobile item card omits due badge when item has no due date
- **WHEN** a user views `Items in Stock` on a mobile viewport for an unopened item with `due_on_date` unset (`null`)
- **THEN** the mobile card renders no due badge and no `—` placeholder in the footer while keeping `Consume` and `...` right-aligned
- **AND** the desktop table continues to render `—` in its `Due` column for that item when `product.disable_due_date` is `false`

#### Scenario: Disabled due dates omit Due column on desktop and due pills on mobile
- **WHEN** a user views `Items in Stock` on `/products/:id` for a product with `disable_due_date = true` (including items that may retain a legacy stored `due_on_date` or have `opened_on_date` set)
- **THEN** the desktop table (`nav:@[740px]`) renders the checkbox column plus 4 data columns (`Item / Variant`, `Location`, `Purchase`, `Actions`) without a `Due` column and shows any `Opened YYYY-MM-DD` badge inline inside `Item / Variant`
- **AND** item cards suppress due/overdue pills while continuing to display any `Opened YYYY-MM-DD` badge

#### Scenario: Desktop table consolidates items into 5 scannable columns
- **WHEN** a user views `Items in Stock` on a desktop viewport (`>= 896px` with local `Items in Stock` container `>= 740px`, roughly `>= 1060px` viewport) for a product with `disable_due_date = false`
- **THEN** the table renders a selection checkbox column followed by 5 data columns (`Item / Variant`, `Location`, `Purchase`, `Due`, `Actions`) without a standalone `Opened` or `Notes` column
- **AND** an item without a variant still displays its per-item measurement pill in `Item / Variant`, notes and item custom fields appear underneath `Item / Variant`, and an `Opened YYYY-MM-DD` badge appears in `Due` only when `opened_on_date` is set

#### Scenario: Medium desktop viewport keeps Items in Stock as stacked cards without rebounding in mobile nav
- **WHEN** a user views `Items in Stock` either at `896px`–`1059px` (desktop sidebar active, container `< 740px`) or below `896px` (mobile nav active even when the sidebar-free content width exceeds `740px`)
- **THEN** `Items in Stock` renders stacked cards instead of the table
- **AND** when items are selected in desktop-sidebar card mode (`896px`–`1059px`), `Select all` / `Deselect all` remains accessible at the top of the desktop bulk bar's `More` popover

#### Scenario: Marking a single item spoiled from its row overflow menu
- **WHEN** a user opens an item's `...` menu on `/products/:id` and chooses `Mark Spoiled`
- **THEN** the UI calls `POST /api/items/bulk` (`action: "consume"`, `reason: "spoiled"`, `item_ids: [item.id]`), refreshes stock and Consumed History, and displays the standard 8-second `Undo` toast

#### Scenario: Deleting a single item from its row overflow menu
- **WHEN** a user opens an item's `...` menu on `/products/:id` and chooses `Delete Item`
- **THEN** a destructive `ConfirmModal` opens (`Delete this item?`); canceling or pressing `Escape` leaves the item unchanged, a failed `DELETE /api/items/:id` keeps the modal open with an inline `role="alert"` error, and confirming on success sends `DELETE /api/items/:id`, removes the item from any active selection, refreshes product stock and Price History, and displays a floating status toast

#### Scenario: Marking selected items spoiled on product detail
- **WHEN** a user selects one or more in-stock items on `/products/:id` and chooses `Mark Spoiled` from the bulk `More` menu
- **THEN** the UI calls `POST /api/items/bulk` (`action: "consume"`, `reason: "spoiled"`), refreshes stock and Consumed History, and displays the standard 8-second `Undo` toast

#### Scenario: Viewing items on mobile and desktop without a printer configured
- **WHEN** `printers_enabled` is `false` and a user opens an item's `...` menu on `/products/:id`
- **THEN** `Print Label` and any empty/duplicate divider are omitted from the item's `...` menu while `Open` (if unopened), `Edit`, `Mark Spoiled`, and divider-separated `Delete Item` remain available

#### Scenario: Already-opened item omits Open button on mobile and desktop
- **WHEN** an item in `Items in Stock` on `/products/:id` already has `opened_on_date` set
- **THEN** an `Opened YYYY-MM-DD` badge renders in the `Due` cell (desktop, or inline under `Item / Variant` when `product.disable_due_date` is `true`) and card status area (mobile)
- **AND** opening that item's `...` menu omits `Open` while retaining `Edit`, `Mark Spoiled`, `Print Label` (when enabled), and `Delete Item`

#### Scenario: Bulk actions bar omits Open when all selected items are already opened
- **WHEN** a user selects one or more items on `/products/:id` and every selected item already has `opened_on_date` set
- **THEN** opening `More` in the floating bulk bar (desktop) or bottom dock sheet (mobile) does not render `Open` while retaining `Mark Spoiled` and the divider-separated `Delete Item`
- **AND** when the selection includes at least one unopened item, `Open` is rendered above `Mark Spoiled` in `More`

#### Scenario: Item bulk More overflow groups domains with plain dividers and neutral icons
- **WHEN** a user selects an unopened item on `/products/:id` with printers enabled and opens `More` on either desktop or mobile
- **THEN** `Open` appears above `Mark Spoiled` in the Stock group, separated by a plain hairline divider from `Reprint Labels`, followed by a plain hairline divider above destructive rose `Delete Item`, with muted neutral slate icons on `Open`, `Mark Spoiled`, and `Reprint Labels`
- **AND** when printers are disabled, no empty or duplicate divider is rendered between `Mark Spoiled` and `Delete Item`

#### Scenario: Deleting selected items from the bulk More overflow on desktop and mobile
- **WHEN** a user selects one or more items on `/products/:id` and opens `More` on either the desktop floating bulk bar or the mobile bottom dock sheet
- **THEN** `Delete Item` renders at the bottom of the overflow below a horizontal divider in destructive rose styling matching `Delete Product`
- **AND** clicking `Delete Item` opens a destructive `ConfirmModal` (`Delete N selected item(s)?`); canceling or pressing `Escape` leaves the selection and items unchanged without sending `DELETE` requests, whereas confirming shows busy state (`Deleting...`), sends `DELETE /api/items/:id` for each selected item, closes the modal, clears the selection, refreshes product stock and Price History, and displays a floating status toast

#### Scenario: Partial failure when bulk deleting items
- **WHEN** a user confirms `Delete Item` for multiple selected items and one or more `DELETE /api/items/:id` requests fail
- **THEN** only the failed item IDs remain selected, product detail refreshes to reflect any deleted items, and a floating error toast reports how many items failed to delete

#### Scenario: Viewing and editing item notes on product detail
- **WHEN** an item on `/products/:id` has `notes` (for example from a legacy import)
- **THEN** the note text is displayed for that item in both card (subtle contrasting surface) and table (`Item / Variant` cell) views
- **AND** choosing `Edit` from the item's `...` menu opens the unified item edit modal pre-filled with the current note and all other item fields, allowing the user to save updated text or clear the note via `PATCH /api/items/:id` and see the refreshed value

#### Scenario: Adding a note to an item with no existing note
- **WHEN** an item on `/products/:id` has `notes: null` and a user chooses `Edit` from the item's `...` menu, enters text in `Notes`, and saves
- **THEN** the UI sends `PATCH /api/items/:id` with the trimmed note text and displays the saved note on the item

#### Scenario: Viewing and editing item store and price on product detail
- **WHEN** an item in `Items in Stock` on `/products/:id` has `store_name` and `price_cents` (or neither set)
- **THEN** both card (muted purchase summary line) and table (`Purchase` column) views display the store and formatted price when present and choosing `Edit` from the item's `...` menu opens the unified item edit modal, saving updated `store_id` and `price_cents` (or `null` to clear) via `PATCH /api/items/:id` and refreshing both the item list and Price History section

#### Scenario: Inline item price supports arithmetic expressions
- **WHEN** a user edits an item's price in the unified edit modal on `/products/:id` (mobile or desktop) and enters `"9.99 / 3"`
- **THEN** blurring or pressing `Enter` resolves the input to `"3.33"` and saving sends `price_cents: 333` via `PATCH /api/items/:id`

#### Scenario: Consuming an item shows an Undo toast
- **WHEN** a user consumes an item (single or bulk) on `/products/:id`
- **THEN** a floating toast appears with an `Undo` button for 8 seconds that reverts `consumed_on_date` and `consumed_reason` to `null` via `PATCH /api/items/:id` and restores the item to stock

#### Scenario: Desktop item overflow menu is not clipped by table scrolling
- **WHEN** a user opens an item's `...` menu inside the desktop `Items in Stock` table (`overflow-x-auto`)
- **THEN** the `w-48` popover renders outside table clipping bounds and remains fully visible within the viewport

### Requirement: Resilient variant barcode rendering
The `Variants & Barcodes` section on `/products/:id` SHALL render variants safely when a variant has zero barcodes or when `barcodes` is omitted/null in the API response, without throwing a runtime error. Each variant card SHALL collapse its paired barcode + scan + pack quantity + `Add` form by default behind a quiet **`+ Add barcode`** trigger (expanding inline on demand) and SHALL place `Edit Variant` and divider-separated destructive rose `Delete Variant` inside the card's `[...]` `ActionMenu`.

#### Scenario: Product with a zero-barcode variant loads cleanly
- **WHEN** a user opens `/products/:id` for a product whose variant has no barcodes (or whose API payload omits `barcodes`)
- **THEN** the page renders the product, its items, and its variant card (with the `+ Add barcode` trigger and `...` action menu) without runtime errors

#### Scenario: Expanding inline barcode form and managing variant via overflow menu
- **WHEN** a user views a variant card on `/products/:id`, clicks `+ Add barcode`, and later opens the variant card's `...` menu
- **THEN** clicking `+ Add barcode` reveals the paired barcode input, scan button, pack quantity input, and `Add` button inline (with barcode submission working as before)
- **AND** opening the variant card's `...` menu renders `Edit Variant` above a divider and destructive rose `Delete Variant`

### Requirement: Compact Price History section on product detail
`/products/:id` SHALL render a **Price History** section with `3M | 1Y | All` range controls (default `All`), a `Unit Price | Item Price` chart toggle, mode-aware **Last Price** and **Lowest Price** cards (unit-anchored trend/deal badges and **Lowest Price**), an interactive light/dark store-colored price chart (hidden on 0 or 1 priced entries), compact per-store comparison cards arranged in a `sm:grid-cols-2 lg:grid-cols-3` grid, and grouped purchase rows without mobile horizontal overflow. Purchase history rows SHALL render stacked cards on narrower viewports/containers and switch to the 6-column table only when desktop navigation is active (`>= 896px`, `nav`) AND the local purchase-history container is at least `680px` wide (`nav:@[680px]`, roughly `>= 1000px` viewport with the persistent `256px` desktop sidebar), preventing the table from rebounding in mobile-nav mode. When a range contains more than 5 purchase history entries, **Price History** SHALL initially display the 5 most recent entries alongside an inline **`Show all N purchases`** toggle (switching to **`Show fewer`** when expanded) on both table and card views; when a range has 5 or fewer entries, all entries render without a toggle.

#### Scenario: Displaying Last Price, Lowest Price, and unit price on product detail
- **WHEN** a product with a `16 oz` variant has purchases at `"Whole Foods"` for `$5.99` on `"2026-12-01"` and `"Aldi"` for `$3.99` on `"2026-11-15"`
- **THEN** the Price History section defaults to `Unit Price` mode and shows **Last Price** `$0.37 / oz` (`16 oz`, meta `Whole Foods • 2026-12-01 • $5.99`) and **Lowest Price** `$0.25 / oz` (`16 oz`, meta `Aldi • 2026-11-15 • $3.99`), plus per-store cards, chart, and both purchase entries

#### Scenario: Capping purchase history ledger at 5 rows with expand/collapse toggle
- **WHEN** a product has 13 purchase entries in the selected range
- **THEN** Price History initially displays the 5 most recent entries and renders a `Show all 13 purchases` toggle
- **AND** clicking `Show all 13 purchases` reveals all 13 entries and changes the button to `Show fewer`, and switching the date range resets the ledger back to collapsed

#### Scenario: Short purchase history omits expand toggle
- **WHEN** a product has 5 or fewer purchase entries in the selected range
- **THEN** all entries are rendered without a `Show all` / `Show fewer` toggle

#### Scenario: Three store comparison cards sit cleanly on one desktop row
- **WHEN** a product has price history across 3 stores on a `lg` (`>= 1024px`) desktop viewport
- **THEN** the store comparison summary grid uses `lg:grid-cols-3` so all 3 cards sit in a single row

#### Scenario: Purchase history ledger switches to table only under desktop nav and wide container
- **WHEN** a user views the **Price History** ledger either below `896px` (mobile nav) or at `>= 896px` with a local container narrower than `680px`
- **THEN** purchase entries render as stacked cards
- **AND** when `>= 896px` AND the local container is `>= 680px` (roughly `>= 1000px` viewport with the desktop sidebar), purchase entries render in the 6-column table

#### Scenario: Toggling Item Price on a shrinkflated product keeps trend and Lowest Price anchored to unit price
- **WHEN** a product has prior `500 g` purchases averaging `$0.80 / 100 g` (`$4.15` at `"Trader Joe's"`, `$4.00` at `"Aldi"`, `$3.85` at `"Trader Joe's"`) and a latest `400 g` purchase at `"Aldi"` for `$3.80` (`$0.95 / 100 g`) and the user switches the chart toggle from `Unit Price` to `Item Price`
- **THEN** the chart switches to plot item prices (`$3.80` at `"Aldi"`, `$3.85` at `"Trader Joe's"`) with average reference line `All 4 avg ($3.95)` (and `All 4 avg ($0.84 / 100 g)` in `Unit Price` mode), **Last Price** displays `$3.80 (400 g)` with `Aldi • 2026-03-15 • $0.95 / 100 g`, **Lowest Price · By Unit** remains `$3.85 (500 g)` at `"Trader Joe's"` (`$0.77 / 100 g`), and the **Last Price** trend badge continues to display `Unit price up 18.8%` with `Prior 3 avg $0.80 → $0.95 / 100 g` underneath

#### Scenario: Missing weight on one purchase falls back to Item Price with explicit label
- **WHEN** a product has a `500 g` purchase (`$4.15`), an unmeasured purchase (`$3.85`), and a latest unmeasured purchase (`$3.80`)
- **THEN** the `Unit Price` toggle is disabled in `Item Price` mode, the **Last Price** badge displays `Item price down 5%` with `Prior 2 avg $4.00 → $3.80 · Unit trend unavailable` underneath, the chart shows `All 3 avg ($3.93)`, and **Lowest Price · By Item** displays `$3.80`

#### Scenario: Unmeasured product hides Unit Price toggle without unavailable warning
- **WHEN** a product has priced purchases and zero measurements across all entries
- **THEN** **Price History** operates in `Item Price` mode without showing a `"Unit trend unavailable"` message

#### Scenario: Switching date-range filters updates chart, summaries, and store cards
- **WHEN** a user switches the range filter from `All` to `3M` or `1Y`
- **THEN** the UI fetches `GET /api/products/:id/price-history?range=3m` (or `1y`) without the 50-entry cutoff and updates the chart, **Last Price**, **Lowest Price**, trend/deal badges, store comparison cards, and history rows; if the filtered window has 0 entries while `All` has entries, an empty-range prompt offers a one-click reset to `All`

#### Scenario: Switching from All to 3M with only one remaining purchase keeps price visible and hides trend and deal badges
- **WHEN** a product has multiple purchases in `All` and the user switches the range filter to `3M` where only the latest purchase remains
- **THEN** **Last Price** remains visible with its price (and unit price when measured), the trend badge, deal badge, and chart are hidden without showing `"Unit trend unavailable"`, a compact prompt offers switching back to `All` to view trends and chart, and switching back to `All` restores the trend badge, deal badge, and chart

#### Scenario: Empty price history renders cleanly without clutter
- **WHEN** a product has no items with `store_id` or `price_cents`
- **THEN** `/products/:id` renders cleanly without showing bogus `$0.00` figures, empty chart axes, or throwing errors

#### Scenario: Single priced entry hides chart chrome cleanly
- **WHEN** a product has only 1 priced entry in the selected range
- **THEN** the multi-point price chart is omitted without empty chart axes/chrome while the summary cards and row still render cleanly

#### Scenario: Mixed measured and unmeasured history notes hidden points in Unit Price mode
- **WHEN** a product has at least 2 comparable measured entries plus an older unmeasured entry in `Unit Price` mode
- **THEN** the chart plots the comparable measured entries and displays a muted note indicating unmeasured entries are visible when switching to `Item Price`

#### Scenario: Responsive mobile chart preserves legible sizing without letterboxing
- **WHEN** a user views `/products/:id` on a narrow mobile viewport (`< 640px`) with at least 2 plottable purchases
- **THEN** the SVG price chart adapts its coordinate width and padding to the container width so axis labels and markers render at full legible size without vertical letterboxing, and selecting a data point displays an inline detail readout beneath the chart without obstructing the plot

### Requirement: Collapsible Consumed History section on product detail
`/products/:id` SHALL render a compact, collapsible **Consumed History** section (collapsed by default) when `recent_consumed` is non-empty, listing up to 20 recently consumed items with date, metadata, `Spoiled`/`Missing` badges, and a one-click **Restore** button (`PATCH /api/items/:id` with `{"consumed_on_date": null}`).

#### Scenario: Restoring an item from Consumed History
- **WHEN** a user opens `/products/:id`, expands **Consumed History**, and clicks **Restore** on a consumed (or spoiled) item entry
- **THEN** the UI sends `PATCH /api/items/:id` with `{"consumed_on_date": null}`, removes the item from **Consumed History**, displays it in **Items in Stock**, and updates stock counts

#### Scenario: Consumed History stays hidden when a product has no consumed items
- **WHEN** a product has zero consumed items (`recent_consumed` is empty)
- **THEN** `/products/:id` omits the **Consumed History** section without cluttering the page

### Requirement: Item Name entry and display on product detail
`/products/:id` SHALL display an optional `Item Name` input in **Add Item** when `product.use_item_names` is `true`, show `Item Name` in **Edit Item** when `product.use_item_names` is `true` or the item already has a saved `name`, hide it on normal products without named items, and display `item.name` prominently in `Items in Stock` (desktop table and mobile cards) and `Consumed History`.

#### Scenario: Add Item shows optional Item Name only when use_item_names is enabled
- **WHEN** a user opens **Add Item** on `/products/:id` for a product with `use_item_names: true`
- **THEN** an optional `Item Name` input is shown and submitting with or without a value succeeds
- **AND** when `use_item_names: false`, **Add Item** omits `Item Name`

#### Scenario: Edit Item supports editing or clearing existing item names
- **WHEN** an item has `name = "Beef Chili"` (even if `product.use_item_names` was later turned off) and the user opens **Edit Item**
- **THEN** `Item Name` is shown pre-filled with `"Beef Chili"`, allowing the user to update or clear it via `PATCH /api/items/:id`

#### Scenario: Items in Stock and Consumed History display item names
- **WHEN** a product has active or recently consumed items with `name` set
- **THEN** `Items in Stock` (mobile cards and desktop table) and `Consumed History` render each item's `name`

### Requirement: Per-item measurement entry, editing, and display on product detail
`/products/:id` SHALL display an item measurement input (unit pre-filled from product default) and `Unit` price mode in **Add Item** when `product.use_item_measurements` is `true`, show them in **Edit Item** when enabled or when an item has a measurement, and display each item's measurement in `Items in Stock` and `Consumed History`.

#### Scenario: Add Item shows per-item measurement defaulted to product unit and Unit price mode
- **WHEN** a user opens **Add Item** on `/products/:id` for a product with `use_item_measurements: true` and default unit `lb`
- **THEN** the per-item measurement input opens with unit `lb`, price mode defaults to `Unit` (`Unit Price (USD / lb)`), entering `1.44` and `1.99` previews `= $2.87`, and submitting sends `weight_value: 1.44`, `weight_unit: "lb"`, and `price_cents: 287`

#### Scenario: Edit Item preserves saved price in Each mode and allows editing or clearing item measurement
- **WHEN** an item has `weight_value = 1.44, weight_unit = "lb"` and `price_cents = 287` and the user opens **Edit Item**
- **THEN** **Edit Item** pre-fills `1.44 lb`, opens price in `Each` mode showing `"2.87"`, offers `Unit` mode to recalculate from a per-unit rate, and allows updating or clearing the measurement via `PATCH /api/items/:id` (or `POST /api/items/bulk`)

#### Scenario: Items in Stock and Consumed History display item measurements
- **WHEN** a product has active or recently consumed items with per-item measurements (e.g., `1.44 lb`)
- **THEN** `Items in Stock` (mobile cards and desktop table) and `Consumed History` display `1.44 lb` on those items

### Requirement: Highlighted item deep-linking from QR links
When `/products/:id` is opened with a positive numeric `?item=<itemId>` query parameter matching an in-stock item, the page SHALL visually highlight that item's desktop table row and mobile card (`data-highlighted="true"`) and scroll it into view. When `<itemId>` is absent from in-stock items and matches an entry in `recent_consumed`, the page SHALL auto-expand **Consumed History**, visually highlight that entry beside its **Restore** button, and scroll it into view (displaying the already-consumed floating status toast when `?notice=item_already_consumed` is present). Unknown or non-numeric `item` query values SHALL be ignored cleanly without throwing errors.

#### Scenario: Highlighting an in-stock item from a QR deep link
- **WHEN** a user opens `/products/10?item=42` where item `42` is currently in stock
- **THEN** item `42`'s desktop row and mobile card render with `data-highlighted="true"` and a visible indigo highlight accent, and the matching element is scrolled into view

#### Scenario: Auto-expanding Consumed History and highlighting a consumed item from a QR deep link
- **WHEN** a user opens `/products/10?item=42&notice=item_already_consumed` where item `42` is in `recent_consumed`
- **THEN** **Consumed History** expands automatically, item `42`'s entry renders with `data-highlighted="true"` and a visible indigo highlight accent beside its **Restore** button, the entry is scrolled into view, and the already-consumed status toast is displayed

#### Scenario: Ignoring an unknown or invalid item query parameter
- **WHEN** a user opens `/products/10?item=999999` or `/products/10?item=abc`
- **THEN** `/products/10` renders normally without highlighting any row, auto-expanding **Consumed History**, or showing an error

### Requirement: Partial stock level display and quick-update controls on product detail
When `product.track_partial_stock` is `true`, `/products/:id` (including QR deep links redirected from `/go/i/:id` to `/products/:productId?item=:itemId`) SHALL display a **single** color-coded interactive remaining-level slider (`1..100`, filled emerald above 45%, amber 21–45%, rose at 20% or below, or neutral when unopened) whose top-left readout (`~X% left` or `Unopened`) updates live while dragging, alongside the estimated depletion date (when forecasted) and `75%`, `50%`, and `25%` preset buttons—without a separate static progress bar or duplicate percentage readout beside the presets—on both opened and unopened in-stock items. Updating `remaining_percent` on an unopened item SHALL auto-open it today via `PATCH /api/items/:id` and display an undo toast restoring prior `opened_on_date`, `due_on_date`, `remaining_percent`, and `remaining_updated_at`. In `ItemEditModal`, when `product.track_partial_stock` is `true`, the modal SHALL provide an optional `remaining_percent` (`1..100`) input that submits via `PATCH /api/items/:id` (auto-opening if unopened when set). In the desktop items table on `/products/:id`, tracked products SHALL render a dedicated `Level` column (positioned before `Actions`) containing a compact, borderless variant of the partial-stock slider and presets matching the 2-line cadence of `Purchase` and `Due` (rather than nesting a bordered card under `Item / Variant`), while mobile cards retain the card layout. Products with `track_partial_stock = false` SHALL omit the `Level` column and all partial-stock level sliders and controls.

#### Scenario: Opened tracked item displays single interactive level slider, depletion estimate, and quick presets
- **WHEN** a user views `/products/:id` for a tracked product with an opened item whose `depletion_forecast` is `~45%` remaining and depleting in `8` days
- **THEN** the item displays a single color-coded `1..100` slider (no separate static progress bar or duplicate percentage readout beside the presets), the live top-left `~45% left` readout, the depletion estimate (`Est. empty in 8d`), and `75%` / `50%` / `25%` preset buttons—borderless inside a dedicated `Level` column on the desktop table and inside the card layout on mobile

#### Scenario: Setting remaining percentage on an unopened item auto-opens it with Undo
- **WHEN** a user clicks the `75%` preset on an unopened item of a tracked product on `/products/:id`
- **THEN** the client sends `PATCH /api/items/:id` with `{"remaining_percent": 75}`, refreshes the product detail view showing the item as opened today at `75%`, and displays a toast with **Undo** restoring its prior unopened state, due date, and remaining fields

#### Scenario: Slider clamps minimum to 1% to prevent accidental consumption
- **WHEN** a user interacts with the partial-stock slider on `/products/:id` or in `ItemEditModal`
- **THEN** the slider enforces `min="1"` and `max="100"` and never sends `0` or triggers consumption

#### Scenario: ItemEditModal allows editing or clearing remaining percentage for tracked products
- **WHEN** a user opens **Edit Item** for an item belonging to a product with `track_partial_stock = true`
- **THEN** the modal displays a `Remaining %` field (`1..100`, optional), sends changes via `PATCH /api/items/:id`, and allows clearing the field to `null`
