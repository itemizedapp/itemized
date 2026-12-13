# Spec Delta

## MODIFIED Requirements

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
