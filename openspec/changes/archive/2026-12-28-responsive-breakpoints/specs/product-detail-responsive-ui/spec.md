# Spec Delta

## MODIFIED Requirements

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
