## MODIFIED Requirements

### Requirement: Unified Put Away queue with freeze-baseline protection and Done
On the `/shopping` **`Put Away`** tab, the system SHALL list unplaced committed items from `shopping_put_away_items` ordered by `pa.item_id ASC` (matching first-printed-first label printout order) unchecked by default with default location hints. When multiple items share the same `product_id`, `Put Away` SHALL group them inside a collapsible group container at that product's first appearance (collapsed by default, with an expand/collapse chevron positioned to the right of the product name and count/selection badges so titles left-align flush with single-item cards) featuring a **`Select all`** parent checkbox (supporting indeterminate state on partial child selection) and selectable `#1`, `#2` child rows when expanded. Desktop action bars (top-right, hidden on mobile) and mobile bottom docks SHALL provide **`Set Location`** (opening a `max-w-2xl` modal combining QR scanning via `/api/scan/resolve` `{"input": "<code>"}` with inline modal errors and `<HierarchySelect>` + `Move N Item(s)`) alongside a dynamic right-hand action button labeled **`Done`** when zero items are checked and **`Default Location`** when one or more items are checked. `POST /api/shopping/put-away/done` SHALL accept an optional `{ "item_ids": [...] }` payload (omitted or empty clears all remaining entries; non-empty clears only the specified items). Activating **`Default Location`** with checked items SHALL place only those items at their `default_location_id`, display a confirmation toast (`Placed N item(s) in default location.`), surface any `print_warnings` and open any `pdf_urls`, and stay on the `Put Away` tab (showing the Put Away empty state if all remaining items were cleared). Activating **`Done`** with zero items checked SHALL place all remaining entries at their `default_location_id`, surface any `print_warnings` and open any `pdf_urls`, and return to the `List` tab. Both `Set Location` (`POST /api/shopping/put-away/transfer`) and `Default Location` / `Done` (`POST /api/shopping/put-away/done`) SHALL reconcile each placed item's staged `going_to_freezer` baseline against its destination location's `is_freezer`: `!wasFreezer && dest.is_freezer` SHALL apply `default_due_days_on_freeze`, while `wasFreezer && !dest.is_freezer` SHALL restore `non_freezer_due_on_date` (clearing `due_on_date` to `NULL` when `non_freezer_due_on_date` is `NULL`); whenever an item's `due_on_date` changes and `product.label_print_mode == "per_item"`, the server SHALL update `items.due_on_date`, reprint the updated label(s), and return `print_warnings` and `pdf_urls`. Users MAY add new items to `In Cart` independently while items remain in `Put Away`.

#### Scenario: Put Away queue matches first-printed-first label printout order
- **WHEN** a cart is committed with `"Zucchini"` (`item_id = 101`) followed by `"Apples"` (`item_id = 102`)
- **THEN** `GET /api/shopping` returns `put_away_items` ordered by `item_id ASC` (`"Zucchini"` before `"Apples"`) matching the first-printed-first barcode printout order
- **AND** duplicate items for `"Zucchini"` bundle into a single collapsible group at `"Zucchini"`'s first occurrence while preserving overall first-printed-first order

#### Scenario: Unchecked default and Set Location QR or hierarchy transfer removes items from Put Away
- **WHEN** a user opens `Put Away`, checks one or more items, opens **`Set Location`**, and either scans a location QR (`{"input": "..."}`) or selects a location from the hierarchy tree and activates `Move N Item(s)`
- **THEN** items start unchecked by default, selected items move to the destination location and are removed from `shopping_put_away_items`, and any invalid location scan error is displayed inline inside the `Set Location` modal

#### Scenario: Collapsible grouping for duplicate products on Put Away
- **WHEN** `Put Away` contains 2 committed items for `"Water, Sparkling"` alongside a single `"Coffee, Whole Bean"` item
- **THEN** `"Water, Sparkling"` renders inside a collapsed group container showing `2 items` with its chevron to the right of the badges so its title left-aligns with `"Coffee, Whole Bean"`
- **AND** toggling the parent checkbox selects or deselects both child items, while expanding the group reveals `#1` and `#2` child cards whose partial selection marks the parent checkbox indeterminate

#### Scenario: Freeze baseline prevents spurious thaw or freeze reprints
- **WHEN** a freezer-default product had `going_to_freezer = false` in `In Cart` and is transferred to a non-freezer location in `Put Away`
- **THEN** the system does not apply `default_due_days_on_thaw` and does not trigger a label reprint

#### Scenario: Checking a subset of items switches Done to Default Location and stays on Put Away
- **WHEN** `Put Away` has 3 items, the user checks 1 item, and clicks **`Default Location`** (on either the desktop toolbar or mobile bottom dock)
- **THEN** the button changes from **`Done`** to **`Default Location`** while items are checked
- **AND** clicking **`Default Location`** sends `POST /api/shopping/put-away/done` with `{ "item_ids": [<checkedId>] }`, removes only that item from `shopping_put_away_items`, keeps the remaining 2 items in `Put Away`, displays a confirmation toast, and stays on the `Put Away` tab

#### Scenario: Checking all remaining items and clicking Default Location shows Put Away empty state
- **WHEN** the user checks every remaining item on `Put Away` and clicks **`Default Location`**
- **THEN** `POST /api/shopping/put-away/done` receives all checked `item_ids`, clears `shopping_put_away_items`, and stays on the `Put Away` tab displaying the `"All purchased items have been put away."` empty state

#### Scenario: Clicking Done clears Put Away and keeps remaining items in default locations
- **WHEN** a user clicks **`Done`** with zero items checked while items remain in `Put Away`
- **THEN** `POST /api/shopping/put-away/done` clears `shopping_put_away_items`, keeps remaining items at their `default_location_id`, and returns to the `List` tab

#### Scenario: Freezer mismatch on Default Location, Done, or Set Location updates due date and reprints label
- **WHEN** a `per_item` item with a pantry default (`is_freezer = false`) was staged with `going_to_freezer = true` (and `non_freezer_due_on_date = NULL` or a non-freezer date) and is placed into its default pantry location via **`Default Location`** or **`Done`** (or transferred to a non-freezer location via **`Set Location`**)
- **THEN** the server restores `non_freezer_due_on_date` (clearing `due_on_date` to `NULL` when `non_freezer_due_on_date` is `NULL`), reprints the updated `per_item` label, returns `print_warnings` and `pdf_urls`, and the frontend surfaces any warnings and opens any returned PDF URLs
- **AND** when an item staged with `going_to_freezer = false` is placed into a freezer location (`is_freezer = true`) via **`Default Location`**, **`Done`**, or **`Set Location`**, the server applies `default_due_days_on_freeze` and reprints its `per_item` label if `due_on_date` changed

### Requirement: Unified Shopping navigation and context-aware mobile dock
The web application SHALL expose one **`Shopping`** sidebar/drawer link (`/shopping` with `Store` icon) showing the to-buy count badge and `In Cart` / `Put Away` indicator, expose `Inventory` | `Shopping` underline tabs in the mobile top header on `/` and `/shopping`, redirect `/?status=shopping_list` and `/shopping/:id` (except `/shopping/stores`) to `/shopping`, preserve uninterrupted tab and sidebar navigation, hide duplicate desktop primary actions on mobile viewports, and replace the mobile bottom dock while on `/shopping` with a 50/50 icon-over-label action dock (`grid-cols-2`) featuring the flush `indigo` -> `emerald` action pair (`List`: `Scan` [opening `Scan` defaulted to `Add to Cart`] | `In Cart` [showing an overlaid count badge `N` on the `ShoppingCart` icon when `N > 0`, omitted when `0`, instead of `In Cart (N)`]; `In Cart`: `Scan` [defaulted to `Add to Cart`] | `Finish & Print` [or `Finish Shopping`]; `Put Away`: `Set Location` | `Done` when zero items are checked, switching to `Default Location` when one or more items are checked), restoring the default pure-action dock when leaving `/shopping`. Both `GET /api/shopping` `counts.in_cart` (used by the sidebar `Shopping` badge as `to_buy + in_cart`) and the `List` tab mobile bottom dock `In Cart` icon badge SHALL count staged cart entries (`len(cart_items)`, matching the sum of the top `In Cart` tab header badges `Needs Details + Ready`) rather than summing unit quantities, while per-product `in_cart_quantity` and `captured` progress on `List` remain unit-based.

#### Scenario: Unified Shopping link and legacy redirects
- **WHEN** a user views the sidebar or navigates to `/?status=shopping_list` or `/shopping/42`
- **THEN** the sidebar shows one `Shopping` link with live counts and legacy URLs redirect cleanly to `/shopping`

#### Scenario: Mobile bottom dock adapts to the active Shopping tab without blocking navigation
- **WHEN** a user switches between `List`, `In Cart`, and `Put Away` on `/shopping` on a mobile viewport
- **THEN** the mobile bottom dock renders a 50/50 2-button grid (`grid-cols-2`) with indigo left (`Scan` opening `Add to Cart` on `List`/`In Cart`, `Set Location` on `Put Away`) and emerald/secondary right (`In Cart` with an overlaid `ShoppingCart` icon count badge when `N > 0` on `List`, `Finish & Print` on `In Cart`, `Done` on `Put Away` when zero items are checked or `Default Location` when one or more items are checked), hides duplicate top-right desktop `Scan to Cart` / `Set Location` / `Done` / `Default Location` buttons on mobile, restores the default dock when navigating away, and never freezes tab or sidebar navigation
- **AND** tapping `Inventory` in the mobile top header returns to the user's last visited Inventory list URL with scroll position restored

#### Scenario: In Cart mobile bottom dock and sidebar counts match top In Cart header for multi-unit entries
- **WHEN** `In Cart` contains 1 staged entry with `quantity = 2` alongside 2 uncaptured items on `List`
- **THEN** `GET /api/shopping` reports `counts.in_cart = 1`, the mobile bottom dock `In Cart` tile on `List` renders label `"In Cart"` (without `(1)`) with `1` in its overlaid `ShoppingCart` icon badge matching the top `In Cart` tab header badge `1`, the sidebar `Shopping` badge shows `3` (`to_buy + in_cart`), and the `List` card continues displaying `2 in cart`
- **AND** when `In Cart` contains 1 `Needs Details` entry (`quantity = 2`) and 2 `Ready` entries (`quantity = 3` and `1`), the mobile bottom dock `In Cart` icon badge displays `3` matching the top `In Cart` split tab header (`1` | `2`) rather than summing unit quantities to `6`
