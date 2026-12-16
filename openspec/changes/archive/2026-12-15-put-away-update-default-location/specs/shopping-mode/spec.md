# Spec Delta

## MODIFIED Requirements

### Requirement: Unified Put Away queue with freeze-baseline protection and Done
On the `/shopping` **`Put Away`** tab, the system SHALL list unplaced committed items from `shopping_put_away_items` ordered by `pa.item_id ASC` (matching first-printed-first label printout order) unchecked by default with default location hints. When multiple items share the same `product_id`, `Put Away` SHALL group them inside a collapsible group container at that product's first appearance (collapsed by default, with an expand/collapse chevron positioned to the right of the product name and count/selection badges so titles left-align flush with single-item cards) featuring a **`Select all`** parent checkbox (supporting indeterminate state on partial child selection) and selectable `#1`, `#2` child rows when expanded. Desktop action bars (top-right, hidden on mobile) and mobile bottom docks SHALL provide **`Set Location`** (opening a `max-w-2xl` modal combining QR scanning via `/api/scan/resolve` `{"input": "<code>"}` with inline modal errors and `<HierarchySelect>` + `Move N Item(s)`) alongside a dynamic right-hand action button labeled **`Done`** when zero items are checked and **`Default Location`** when one or more items are checked.

`POST /api/shopping/put-away/transfer` SHALL accept an optional boolean `set_as_default_location` (default `false`); when `true`, it SHALL atomically update `products.default_location_id` to `location_id` for each distinct product whose item(s) were transferred in the same database transaction as moving items and removing them from `shopping_put_away_items`, returning `default_location_updated` and publishing both `put_away_updated` and inventory change events.

`POST /api/shopping/put-away/done` SHALL accept an optional `{ "item_ids": [...] }` payload (omitted or empty clears all remaining entries; non-empty clears only the specified items), execute atomically in a transaction, and update `items.location_id` to `products.default_location_id` whenever a remaining put-away item's `location_id` differs from its product's current `default_location_id`. Activating **`Default Location`** with checked items SHALL place only those items at their `default_location_id`, display a confirmation toast (`Placed N item(s) in default location.`), surface any `print_warnings` and open any `pdf_urls`, and stay on the `Put Away` tab (showing the Put Away empty state if all remaining items were cleared). Activating **`Done`** with zero items checked SHALL place all remaining entries at their `default_location_id`, surface any `print_warnings` and open any `pdf_urls`, and return to the `List` tab.

In the `Set Location` modal, once a destination selected in `<HierarchySelect>` differs from at least one selected item's `default_location_id`, the UI SHALL reveal an unchecked opt-in checkbox labeled `"Also set as default location for <Product>"` (when all selected items share one product) or `"Set as default location"` (when multiple products are selected), hiding and resetting it when no location is selected or when all selected items already default to that location. Submitting with the toggle enabled SHALL send `set_as_default_location: true`, refresh shopping and product/inventory query caches, and show a confirmation toast; submitting with it disabled (or via location QR auto-transfer) SHALL leave `products.default_location_id` unchanged.

Both `Set Location` (`POST /api/shopping/put-away/transfer`) and `Default Location` / `Done` (`POST /api/shopping/put-away/done`) SHALL reconcile each placed item's staged `going_to_freezer` baseline against its destination location's `is_freezer`: `!wasFreezer && dest.is_freezer` SHALL apply `default_due_days_on_freeze`, while `wasFreezer && !dest.is_freezer` SHALL restore `non_freezer_due_on_date` (clearing `due_on_date` to `NULL` when `non_freezer_due_on_date` is `NULL`); whenever an item's `due_on_date` changes and `product.label_print_mode == "per_item"`, the server SHALL update `items.due_on_date`, reprint the updated label(s), and return `print_warnings` and `pdf_urls`. Users MAY add new items to `In Cart` independently while items remain in `Put Away`.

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

#### Scenario: Toggled-on single-product Put Away transfer updates product default location
- **WHEN** a user selects one or more items for `"Whole Milk"` (whose `default_location_id` is `"Fridge"`) in `Put Away`, opens **`Set Location`**, chooses `"Chest Freezer"`, enables the unchecked `"Also set as default location for Whole Milk"` toggle, and submits `Move N Item(s)`
- **THEN** `POST /api/shopping/put-away/transfer` receives `set_as_default_location: true`, atomically moves the item(s) to `"Chest Freezer"`, removes them from `shopping_put_away_items`, updates `"Whole Milk"`'s `default_location_id` to `"Chest Freezer"`, returns `default_location_updated: 1`, refreshes cached shopping and product/inventory queries, and shows a confirmation toast

#### Scenario: Matching default hides toggle and toggled-off transfer leaves default unchanged
- **WHEN** a user opens **`Set Location`** in `Put Away` and selects a location that matches every selected item's `default_location_id`
- **THEN** the default-location toggle is hidden
- **AND** when the user selects a non-default location, leaves the toggle unchecked (or scans a location QR), and submits, `products.default_location_id` remains unchanged

#### Scenario: Multi-item multi-product Put Away transfer updates every distinct transferred product
- **WHEN** a user selects items across two products (`"Whole Milk"` defaulting to `"Fridge"` and `"Frozen Peas"` defaulting to `"Chest Freezer"`) in `Put Away`, opens **`Set Location`**, chooses `"Pantry"`, enables the `"Set as default location"` toggle, and submits
- **THEN** `POST /api/shopping/put-away/transfer` receives all selected `item_ids` with `set_as_default_location: true`, moves all selected items to `"Pantry"`, updates `default_location_id` to `"Pantry"` for both `"Whole Milk"` and `"Frozen Peas"`, and returns `default_location_updated: 2`

#### Scenario: Partial Put Away default update applies to remaining units on Default Location or Done
- **WHEN** `"Water, Sparkling"` has 2 items in `Put Away` initially created at `"Pantry"`, the user transfers item #1 to `"Garage"` with `set_as_default_location: true`, and then runs **`Default Location`** or **`Done`** for item #2
- **THEN** item #2 is updated to `"Water, Sparkling"`'s new `default_location_id` (`"Garage"`) and removed from `shopping_put_away_items`
