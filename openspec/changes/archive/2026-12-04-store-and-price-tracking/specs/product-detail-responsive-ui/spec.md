# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

### Requirement: Compact Price History section on product detail
`/products/:id` SHALL render a compact **Price History** section summarizing **Last Price** and **Lowest Price** (with store, date, and normalized unit price when measurement is available) alongside a responsive list of recent grouped purchase entries (`Date`, `Store`, `Variant`, `Quantity`, `Price`, and `Unit Price`) without horizontal overflow on mobile.

#### Scenario: Displaying Last Price, Lowest Price, and unit price on product detail
- **WHEN** a product with a `16 oz` variant has purchases at `"Whole Foods"` for `$5.99` on `"2026-12-01"` and `"Aldi"` for `$3.99` on `"2026-11-15"`
- **THEN** the Price History section shows **Last Price** `$5.99` (`Whole Foods`, `$0.37 / oz`) and **Lowest Price** `$3.99` (`Aldi`, `$0.25 / oz`) plus both purchase entries

#### Scenario: Empty price history renders cleanly without clutter
- **WHEN** a product has no items with `store_id` or `price_cents`
- **THEN** `/products/:id` renders cleanly without showing bogus `$0.00` figures or throwing errors
