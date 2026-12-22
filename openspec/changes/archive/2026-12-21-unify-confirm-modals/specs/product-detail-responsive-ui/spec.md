# product-detail-responsive-ui Delta Spec

## MODIFIED Requirements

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
The `Items in Stock` section on `/products/:id` SHALL render each item as a compact, self-contained vertical card on mobile viewports (displaying item name/variant with any per-item measurement pill anchored even when no variant is set and location on the top-left paired with a top-right padded selection checkbox matching inventory list cards, a full-width muted single-line purchase summary combining formatted price, store name, and purchase date when present, full-width item notes when present in a subtle contrasting surface, full-width item custom fields when populated, and a wrap-safe footer row with bottom-left status badges—a neutral `Due YYYY-MM-DD` pill or rose `Overdue YYYY-MM-DD` pill when `due_on_date` is set, omitted with no `—` placeholder when unset, plus an amber `Opened YYYY-MM-DD` pill only when `opened_on_date` is set—paired with a right-aligned action cluster keeping a single quiet neutral `Consume` button that warms to amber on hover and a `...` overflow menu trigger right-aligned via `ml-auto` even when badges wrap or are absent) with zero horizontal scrolling. On mobile item cards, selection SHALL remain triggered by the padded checkbox control rather than tapping the card body so inline controls do not cause accidental selection. On desktop viewports (`>= 768px`), `Items in Stock` SHALL render a consolidated 5-column table (plus the leading selection checkbox column): `Item / Variant` (item name if set, variant name, per-item measurement pill even when no variant is set, muted notes and item custom fields underneath), `Location`, `Purchase` (formatted price and store on line 1, muted purchase date on line 2), `Due` (overdue/due-soon pill styling matching inventory lists when applicable, plus a compact `Opened YYYY-MM-DD` badge only when `opened_on_date` is set, omitting an always-present `Opened` column), and `Actions` (quiet neutral `Consume` button plus a `...` overflow menu trigger).

Both desktop row and mobile card `...` overflow menus SHALL reuse the shared `ActionMenu` primitive (`w-48` adaptive popover on desktop, `< lg` upward mobile bottom sheet) and mirror the bulk `More` domain grouping with plain horizontal hairline dividers between non-empty groups and muted neutral slate icons for non-destructive items:
- Stock: `Open` (only when `opened_on_date` is unset), `Edit`, `Mark Spoiled`
- Labels: `Print Label` (only when `printers_enabled` is `true`)
- Destructive: `Delete Item` (rose styling, confirming before calling `DELETE /api/items/:id`)

Selected rows and mobile cards SHALL display an indigo selection highlight, and per-item `Edit` SHALL open the unified item edit modal pre-populated with that item's fields instead of inline store/price or note micro-editors. When items are selected, bulk actions SHALL appear in a sticky bottom floating bar on desktop (`>= 1024px`) and replace the mobile bottom navigation dock on smaller viewports (`< 1024px`) with an upward `More` sheet (`"Actions for N selected item(s)"`), where both the `w-48` desktop `More` popover (adaptively opening upward when room permits and flipping downward when near the top header on short item lists) and mobile `More` sheet group actions with plain horizontal hairline dividers between non-empty domains: Stock (`Open` when at least one selected item is unopened, above `Mark Spoiled`), Labels (`Reprint Labels` when printers are configured), and—separated below a divider in destructive rose styling—`Delete Item` (plus `Select all` / `Deselect all` at the top of the mobile `More` sheet), using muted neutral slate icons for all non-destructive overflow actions. Status, error, and 8-second Consume Undo feedback SHALL render as floating bottom toasts matching the inventory list views (without adding a Mark Spoiled control to the toast).

#### Scenario: Viewing and acting on items on mobile
- **WHEN** `printers_enabled` is `true` and a user views `Items in Stock` on a mobile viewport for an unopened item with a due date
- **THEN** the item renders in a compact stacked card with variant/location/measurement on the top-left, a padded selection checkbox in the top-right, full-width muted purchase summary and optional notes/custom fields, and a wrap-safe footer with a bottom-left `Due YYYY-MM-DD` (or rose `Overdue YYYY-MM-DD`) pill (without an empty `Opened —` grid slot) paired with a right-aligned quiet `Consume` button and `...` overflow trigger fitting cleanly within the viewport width without horizontal overflow
- **AND** opening the item's `...` menu opens an upward mobile bottom sheet showing `Open`, `Edit`, `Mark Spoiled`, a divider above `Print Label`, and a divider above destructive rose `Delete Item`
- **AND** selecting item checkboxes highlights the selected card and replaces the mobile bottom dock with the bulk item action dock

#### Scenario: Mobile item card omits due badge when item has no due date
- **WHEN** a user views `Items in Stock` on a mobile viewport for an unopened item with `due_on_date` unset (`null`)
- **THEN** the mobile card renders no due badge and no `—` placeholder in the footer while keeping `Consume` and `...` right-aligned
- **AND** the desktop table continues to render `—` in its `Due` column for that item

#### Scenario: Desktop table consolidates items into 5 scannable columns
- **WHEN** a user views `Items in Stock` on a desktop viewport
- **THEN** the table renders a selection checkbox column followed by 5 data columns (`Item / Variant`, `Location`, `Purchase`, `Due`, `Actions`) without a standalone `Opened` or `Notes` column
- **AND** an item without a variant still displays its per-item measurement pill in `Item / Variant`, notes and item custom fields appear underneath `Item / Variant`, and an `Opened YYYY-MM-DD` badge appears in `Due` only when `opened_on_date` is set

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
- **THEN** an `Opened YYYY-MM-DD` badge renders in the `Due` cell (desktop) and card status area (mobile)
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
- **THEN** the note text is displayed for that item in both mobile card (subtle contrasting surface) and desktop table (`Item / Variant` cell) views
- **AND** choosing `Edit` from the item's `...` menu opens the unified item edit modal pre-filled with the current note and all other item fields, allowing the user to save updated text or clear the note via `PATCH /api/items/:id` and see the refreshed value

#### Scenario: Adding a note to an item with no existing note
- **WHEN** an item on `/products/:id` has `notes: null` and a user chooses `Edit` from the item's `...` menu, enters text in `Notes`, and saves
- **THEN** the UI sends `PATCH /api/items/:id` with the trimmed note text and displays the saved note on the item

#### Scenario: Viewing and editing item store and price on product detail
- **WHEN** an item in `Items in Stock` on `/products/:id` has `store_name` and `price_cents` (or neither set)
- **THEN** both mobile card (muted purchase summary line) and desktop table (`Purchase` column) views display the store and formatted price when present and choosing `Edit` from the item's `...` menu opens the unified item edit modal, saving updated `store_id` and `price_cents` (or `null` to clear) via `PATCH /api/items/:id` and refreshing both the item list and Price History section

#### Scenario: Inline item price supports arithmetic expressions
- **WHEN** a user edits an item's price in the unified edit modal on `/products/:id` (mobile or desktop) and enters `"9.99 / 3"`
- **THEN** blurring or pressing `Enter` resolves the input to `"3.33"` and saving sends `price_cents: 333` via `PATCH /api/items/:id`

#### Scenario: Consuming an item shows an Undo toast
- **WHEN** a user consumes an item (single or bulk) on `/products/:id`
- **THEN** a floating toast appears with an `Undo` button for 8 seconds that reverts `consumed_on_date` and `consumed_reason` to `null` via `PATCH /api/items/:id` and restores the item to stock

#### Scenario: Desktop item overflow menu is not clipped by table scrolling
- **WHEN** a user opens an item's `...` menu inside the desktop `Items in Stock` table (`overflow-x-auto`)
- **THEN** the `w-48` popover renders outside table clipping bounds and remains fully visible within the viewport
