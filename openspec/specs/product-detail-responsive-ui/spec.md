# product-detail-responsive-ui Specification

## Purpose

Ensures the `/products/:id` detail page renders cleanly across mobile and desktop viewports with single-row header actions and zero horizontal table overflow for items in stock.

## Requirements

### Requirement: Single-row responsive product header actions
On `/products/:id`, the header title and category subtitle SHALL wrap cleanly onto additional lines when long instead of truncating with ellipses, and the header subtitle SHALL display only the category (omitting product location). The top action controls (`Add to List` / `On List`, `Print Label` when a printer is configured, `Edit`, `Delete`) SHALL stay right-aligned on a single horizontal row (icon-only on mobile, icon + text on wider viewports), sharing the title line when space permits and wrapping right-aligned onto a second row otherwise. `Print Label` SHALL be omitted when `printers_enabled` is `false`.

#### Scenario: Narrow mobile viewport keeps actions on one row
- **WHEN** a user opens `/products/:id` on a mobile viewport
- **THEN** all visible header actions render as compact, right-aligned icon buttons on one row without wrapping amongst themselves, and each button has an accessible label describing its action

#### Scenario: Narrow mobile viewport with short title fits header actions on the same line
- **WHEN** a user opens `/products/:id` on a mobile viewport and the back button, product title/category subtitle, and compact icon action buttons fit within the available header width
- **THEN** all visible action buttons render on the same horizontal line as the title, aligned to the right edge of the header

#### Scenario: Narrow mobile viewport with long title wraps header actions right-aligned
- **WHEN** a user opens `/products/:id` on a mobile viewport and the product title or category subtitle is too wide to share a line with the header action buttons
- **THEN** the product title and category subtitle wrap cleanly onto additional lines without truncation ellipses, location is omitted from the subtitle, and the visible action buttons wrap together onto a single right-aligned row below the title without horizontal overflow

#### Scenario: Header omits Print Label button when no printers are configured
- **WHEN** `printers_enabled` is `false` and a user opens `/products/:id`
- **THEN** the `Print Product Label` button is not rendered while `Add to List` / `On List`, `Edit`, and `Delete` remain right-aligned on a single row

### Requirement: Responsive Items in Stock presentation without horizontal scrolling
The `Items in Stock` section on `/products/:id` SHALL render each item as a self-contained vertical card on mobile viewports (displaying a padded selection checkbox, item variant/location, optional store name and formatted price when set, purchased/opened/due dates, item notes when present in a subtle contrasting surface, primary single-row action buttons `Open` only when `opened_on_date` is unset, `Consume`, `Edit`, and—when a printer is configured—`Print`) with zero horizontal scrolling, and SHALL render the full multi-column table with read-only item store/price, notes, and non-wrapping action buttons (omitting `Open` when `opened_on_date` is set and omitting `Print` when no printers are configured, plus `Edit`) on desktop viewports. Neither mobile cards nor desktop rows SHALL include a per-item `Mark Spoiled` action; spoiling is available only from the bulk `More` menu after selecting one or more items. Selected rows and mobile cards SHALL display an indigo selection highlight, and per-item `Edit` SHALL open the unified item edit modal pre-populated with that item's fields instead of inline store/price or note micro-editors. When items are selected, bulk actions SHALL appear in a sticky bottom floating bar on desktop (`>= 1024px`) and replace the mobile bottom navigation dock on smaller viewports (`< 1024px`) with an upward `More` sheet (`"Actions for N selected item(s)"`), where both the `w-48` desktop `More` popover (adaptively opening upward when room permits and flipping downward when near the top header on short item lists) and mobile `More` sheet group actions with plain horizontal hairline dividers between non-empty domains: Stock (`Open` when at least one selected item is unopened, above `Mark Spoiled`), Labels (`Reprint Labels` when printers are configured), and—separated below a divider in destructive rose styling—`Delete Item` (plus `Select all` / `Deselect all` at the top of the mobile `More` sheet), using muted neutral slate icons for all non-destructive overflow actions. Status, error, and 8-second Consume Undo feedback SHALL render as floating bottom toasts matching the inventory list views (without adding a Mark Spoiled control to the toast).

#### Scenario: Viewing and acting on items on mobile
- **WHEN** `printers_enabled` is `true` and a user views `Items in Stock` on a mobile viewport for an unopened item
- **THEN** the item renders in a stacked card with all metadata, a padded selection checkbox, and primary `Open`, `Consume`, `Edit`, and `Print` buttons fitting cleanly within the viewport width without horizontal overflow, with no per-item `Mark Spoiled` action
- **AND** selecting item checkboxes highlights the selected card and replaces the mobile bottom dock with the bulk item action dock

#### Scenario: Marking selected items spoiled on product detail
- **WHEN** a user selects one or more in-stock items on `/products/:id` and chooses `Mark Spoiled` from the bulk `More` menu
- **THEN** the UI calls `POST /api/items/bulk` (`action: "consume"`, `reason: "spoiled"`), refreshes stock and Consumed History, and displays the standard 8-second `Undo` toast
- **AND** no per-item row/card `Mark Spoiled` button is rendered

#### Scenario: Viewing items on mobile and desktop without a printer configured
- **WHEN** `printers_enabled` is `false` and a user views `Items in Stock` on `/products/:id` for an unopened item
- **THEN** per-item `Print` buttons are omitted from both mobile item cards and desktop table rows while `Open`, `Consume`, and `Edit` remain cleanly balanced

#### Scenario: Already-opened item omits Open button on mobile and desktop
- **WHEN** an item in `Items in Stock` on `/products/:id` already has `opened_on_date` set
- **THEN** the per-item `Open` button is not rendered in either the desktop table row or the mobile item card
- **AND** on mobile, the remaining primary action buttons (`Consume`, `Edit`, and—when `printers_enabled` is `true`—`Print`) adjust into a balanced row without an empty button slot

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
- **AND** clicking `Delete Item` presents a confirmation prompt (`Delete N selected item(s)?` in the same style as `Delete Product`); canceling leaves the selection and items unchanged without sending `DELETE` requests, whereas confirming sends `DELETE /api/items/:id` for each selected item, clears the selection, refreshes product stock and Price History, and displays a floating status toast

#### Scenario: Partial failure when bulk deleting items
- **WHEN** a user confirms `Delete Item` for multiple selected items and one or more `DELETE /api/items/:id` requests fail
- **THEN** only the failed item IDs remain selected, product detail refreshes to reflect any deleted items, and a floating error toast reports how many items failed to delete

#### Scenario: Viewing and editing item notes on product detail
- **WHEN** an item on `/products/:id` has `notes` (for example from a legacy import)
- **THEN** the note text is displayed for that item in both mobile card and desktop table views (using a subtle contrasting surface on mobile cards)
- **AND** clicking the item's `Edit` button opens the unified item edit modal pre-filled with the current note and all other item fields, allowing the user to save updated text or clear the note via `PATCH /api/items/:id` and see the refreshed value

#### Scenario: Adding a note to an item with no existing note
- **WHEN** an item on `/products/:id` has `notes: null` and a user clicks the item's `Edit` button, enters text in `Notes`, and saves
- **THEN** the UI sends `PATCH /api/items/:id` with the trimmed note text and displays the saved note on the item

#### Scenario: Viewing and editing item store and price on product detail
- **WHEN** an item in `Items in Stock` on `/products/:id` has `store_name` and `price_cents` (or neither set)
- **THEN** both mobile card and desktop table views display the store and formatted price when present and provide an `Edit` button that opens the unified item edit modal, saving updated `store_id` and `price_cents` (or `null` to clear) via `PATCH /api/items/:id` and refreshing both the item list and Price History section

#### Scenario: Inline item price supports arithmetic expressions
- **WHEN** a user edits an item's price in the unified edit modal on `/products/:id` (mobile or desktop) and enters `"9.99 / 3"`
- **THEN** blurring or pressing `Enter` resolves the input to `"3.33"` and saving sends `price_cents: 333` via `PATCH /api/items/:id`

#### Scenario: Consuming an item shows an Undo toast
- **WHEN** a user consumes an item (single or bulk) on `/products/:id`
- **THEN** a floating toast appears with an `Undo` button for 8 seconds that reverts `consumed_on_date` and `consumed_reason` to `null` via `PATCH /api/items/:id` and restores the item to stock

### Requirement: Resilient variant barcode rendering
The `Variants & Barcodes` section on `/products/:id` SHALL render variants safely when a variant has zero barcodes or when `barcodes` is omitted/null in the API response, without throwing a runtime error.

#### Scenario: Product with a zero-barcode variant loads cleanly
- **WHEN** a user opens `/products/:id` for a product whose variant has no barcodes (or whose API payload omits `barcodes`)
- **THEN** the page renders the product, its items, and its variant card (including the Add Barcode form) without runtime errors

### Requirement: Compact Price History section on product detail
`/products/:id` SHALL render a **Price History** section with `3M | 1Y | All` range controls (default `All`), a `Unit Price | Item Price` chart toggle, mode-aware **Last Price** and **Lowest Price** cards (unit-anchored trend/deal badges and **Lowest Price**), an interactive light/dark store-colored price chart (hidden on 0 or 1 priced entries), compact per-store comparison cards, and grouped purchase rows without mobile horizontal overflow.

#### Scenario: Displaying Last Price, Lowest Price, and unit price on product detail
- **WHEN** a product with a `16 oz` variant has purchases at `"Whole Foods"` for `$5.99` on `"2026-12-01"` and `"Aldi"` for `$3.99` on `"2026-11-15"`
- **THEN** the Price History section defaults to `Unit Price` mode and shows **Last Price** `$0.37 / oz` (`16 oz`, meta `Whole Foods • 2026-12-01 • $5.99`) and **Lowest Price** `$0.25 / oz` (`16 oz`, meta `Aldi • 2026-11-15 • $3.99`), plus per-store cards, chart, and both purchase entries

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
