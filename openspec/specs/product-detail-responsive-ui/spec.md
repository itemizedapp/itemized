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
The `Items in Stock` section on `/products/:id` SHALL render each item as a self-contained vertical card on mobile viewports (displaying selection checkbox, item variant/location, optional store name and formatted price when set, purchased/opened/due dates, item notes when present, inline controls to edit/clear store, price, and notes, and full-width single-row action buttons: `Open` only when `opened_on_date` is unset, `Consume`, and—when a printer is configured—`Print`) with zero horizontal scrolling, and SHALL render the full multi-column table with item store/price, notes, inline editing, and non-wrapping action buttons (omitting `Open` when `opened_on_date` is set and omitting `Print` when no printers are configured) on desktop viewports. In the bulk item actions bar, `Open` SHALL be omitted when all selected items already have `opened_on_date` set.

#### Scenario: Viewing and acting on items on mobile
- **WHEN** `printers_enabled` is `true` and a user views `Items in Stock` on a mobile viewport for an unopened item
- **THEN** the item renders in a stacked card with all metadata and `Open`, `Consume`, and `Print` buttons fitting cleanly in a 3-column row within the viewport width without horizontal overflow
- **AND** selecting item checkboxes still activates the bulk action bar

#### Scenario: Viewing items on mobile and desktop without a printer configured
- **WHEN** `printers_enabled` is `false` and a user views `Items in Stock` on `/products/:id` for an unopened item
- **THEN** per-item `Print` buttons are omitted from both mobile item cards (rendering `Open` and `Consume` in a balanced 2-column row) and desktop table rows

#### Scenario: Already-opened item omits Open button on mobile and desktop
- **WHEN** an item in `Items in Stock` on `/products/:id` already has `opened_on_date` set
- **THEN** the per-item `Open` button is not rendered in either the desktop table row or the mobile item card
- **AND** on mobile, the remaining action buttons (`Consume` and, when `printers_enabled` is `true`, `Print`) adjust to a balanced 2-column (with printer) or 1-column (without printer) row without an empty button slot

#### Scenario: Bulk actions bar omits Open when all selected items are already opened
- **WHEN** a user selects one or more items on `/products/:id` and every selected item already has `opened_on_date` set
- **THEN** the bulk item actions bar does not render the `Open` button
- **AND** when the selection includes at least one unopened item, the bulk `Open` button is rendered

#### Scenario: Viewing and editing item notes on product detail
- **WHEN** an item on `/products/:id` has `notes` (for example from a legacy import)
- **THEN** the note text is displayed for that item in both mobile card and desktop table views
- **AND** clicking the item's note edit control opens an inline editor pre-filled with the current note, allowing the user to save updated text or clear the note via `PATCH /api/items/:id` and see the refreshed value

#### Scenario: Adding a note to an item with no existing note
- **WHEN** an item on `/products/:id` has `notes: null` and a user clicks the add-note control, enters text, and saves
- **THEN** the UI sends `PATCH /api/items/:id` with the trimmed note text and displays the saved note on the item

#### Scenario: Viewing and editing item store and price on product detail
- **WHEN** an item in `Items in Stock` on `/products/:id` has `store_name` and `price_cents` (or neither set)
- **THEN** both mobile card and desktop table views display the store and formatted price when present and provide an inline edit control that saves updated `store_id` and `price_cents` (or `null` to clear) via `PATCH /api/items/:id` and refreshes both the item list and Price History section

#### Scenario: Inline item price supports arithmetic expressions
- **WHEN** a user edits an item's inline price on `/products/:id` (mobile or desktop) and enters `"9.99 / 3"`
- **THEN** blurring or pressing `Enter` resolves the input to `"3.33"` and saving sends `price_cents: 333` via `PATCH /api/items/:id`

### Requirement: Resilient variant barcode rendering
The `Variants & Barcodes` section on `/products/:id` SHALL render variants safely when a variant has zero barcodes or when `barcodes` is omitted/null in the API response, without throwing a runtime error.

#### Scenario: Product with a zero-barcode variant loads cleanly
- **WHEN** a user opens `/products/:id` for a product whose variant has no barcodes (or whose API payload omits `barcodes`)
- **THEN** the page renders the product, its items, and its variant card (including the Add Barcode form) without runtime errors

### Requirement: Compact Price History section on product detail
`/products/:id` SHALL render a compact **Price History** section summarizing **Last Price** and **Lowest Price** (with store, date, and normalized unit price when measurement is available) alongside a responsive list of recent grouped purchase entries (`Date`, `Store`, `Variant`, `Quantity`, `Price`, and `Unit Price`) without horizontal overflow on mobile.

#### Scenario: Displaying Last Price, Lowest Price, and unit price on product detail
- **WHEN** a product with a `16 oz` variant has purchases at `"Whole Foods"` for `$5.99` on `"2026-12-01"` and `"Aldi"` for `$3.99` on `"2026-11-15"`
- **THEN** the Price History section shows **Last Price** `$5.99` (`Whole Foods`, `$0.37 / oz`) and **Lowest Price** `$3.99` (`Aldi`, `$0.25 / oz`) plus both purchase entries

#### Scenario: Empty price history renders cleanly without clutter
- **WHEN** a product has no items with `store_id` or `price_cents`
- **THEN** `/products/:id` renders cleanly without showing bogus `$0.00` figures or throwing errors
