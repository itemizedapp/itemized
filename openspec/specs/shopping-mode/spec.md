# shopping-mode Specification

## Purpose

Provides a shared, multi-device synced Shopping Mode that combines store-layout-ordered shopping lists, staged barcode and tap-to-buy purchasing with upfront freezer due-date handling, deferred batch label printing, and post-checkout put-away transfers.

## Requirements

### Requirement: Dedicated Store Layouts management page
The web application SHALL provide a dedicated **`Store Layouts`** management screen at `/shopping/stores` (accessible via the gear button on the Shopping `List` tab toolbar, with a back link to `/shopping` and the mobile bottom dock hidden), displaying all saved Store Layouts with aisle and excluded-category counts, **`+ New Store`**, per-layout **`Edit`** (opening `StoreLayoutEditorModal`), and per-layout **`Delete`** (confirming before calling `DELETE /api/store-layouts/{id}` and resetting any active selection on `/shopping` to `All Stores`). Inside `StoreLayoutEditorModal`, category rows SHALL support drag-and-drop reordering via a left-side drag handle (with a drop-target insertion line and modal edge auto-scrolling) alongside the existing Up/Down buttons, updating local row order before persisting on save.

#### Scenario: Viewing, creating, editing, and deleting Store Layouts on /shopping/stores
- **WHEN** a user opens `/shopping/stores` from the gear control on `/shopping`
- **THEN** existing Store Layouts render with their category/exclusion summary, creating or editing a layout via `StoreLayoutEditorModal` persists via the store-layouts API and updates the list immediately, deleting a layout prompts for confirmation and removes it, and the mobile bottom dock is omitted on `/shopping/stores`

#### Scenario: Dragging categories to reorder aisles in StoreLayoutEditorModal
- **WHEN** a user drags a category row by its left-side drag handle to a new position inside `StoreLayoutEditorModal` and clicks **Save Store** (or **Create Store**)
- **THEN** the category moves to the target position in the list (auto-scrolling the modal when dragged near the top or bottom edge) and saving persists the new `sort_order` sequence in one store-layout API request while keeping existing Up/Down buttons functional

### Requirement: Unified Shopping workspace with Store Layout view organizer
The system SHALL provide a single `/shopping` workspace organized into three independent, household-shared tabs (**`List`**, **`In Cart`**, **`Put Away`**) using `h-9` segmented tab buttons matching Inventory's mobile status pill height without requiring shopping sessions or trip creation. On the **`List`** tab only (placed directly below the workspace tabs, and hidden on `In Cart` and `Put Away`), a single-row `@container` toolbar matching Inventory's `min-h-[38px] rounded-xl` toolbar SHALL pair the Store selector (`All Stores` default zero-setup view plus saved Store Layouts, persisted via URL/`localStorage`), a gear control (`Manage Store Layouts` linking to `/shopping/stores`, collapsing to icon-only on narrow `< 540px` viewports), and the primary solid-indigo **`+ Add to List`** button (`Plus` icon, collapsing to icon-only on narrow `< 540px` viewports) without a duplicate desktop `Scan to Cart` button on `List`. On `List`, users SHALL be able to add products via inline **`+ Add to List`**, stage remaining needed units with defaults (`details_confirmed = false`) via an outlined secondary **`Quick +N`** button (where `N = max(1, needed_quantity - in_cart_quantity)`) calling `POST /api/shopping/cart`, open the upfront **`Add to Cart`** modal (`details_confirmed = true`) via the primary solid-indigo **`Add to Cart`** button on the right, temporarily hide items via an icon-only `Hide for now` button (`EyeOff`) aligned in every card's top-right header (without a separate `Trash2` remove icon) with undo in a collapsible `Hidden for now` section, or adjust each item's `needed_quantity` directly on the card via a cohesive `Need` stepper (`- [qty] +` matching `In Cart`'s `Ready` card stepper). `List` cards SHALL display read-only status/reason badges on the bottom-left—an amber `Min need N` badge (when `min_needed_quantity > 0`, with a tooltip showing `minimum_value` and `in_stock_count`) or a neutral `Manually added` badge (when `min_needed_quantity = 0`) alongside any `X in cart` badge—and place the `Need` stepper in the bottom-right action cluster immediately before `Quick +N` and `Add to Cart`, matching the right-aligned quantity stepper placement on `In Cart` `Ready` cards. On narrow mobile viewports (`< sm`), the bottom section SHALL stack into two wrap-safe rows—badges on the left paired with the right-aligned `Need` stepper on the upper row, and `Quick +N` / `Add to Cart` right-aligned on the lower row—so controls never overflow card bounds, while collapsing into a single horizontal bottom row on `sm+` viewports. Users SHALL be able to increase `needed_quantity` on any active `List` card (including partially-staged cards) and decrease it down to the low-stock replenishment floor (`max(0, minimum_value - in_stock_count)`), with `-` disabled at a positive floor and stepping a manual-only item (`floor = 0`) from `1` to `0` removing it from the list (clearing its manual flag, `shopping_list_quantity`, and staged `In Cart` entries). Once an item's cart quantity meets or exceeds its `needed_quantity` (`in_cart_quantity >= needed_quantity`), `GET /api/shopping` and the `List` tab SHALL omit the item from `List` (and omit its category group when no uncaptured items remain in that category, as well as omitting captured items from `Hidden for now`) and decrement the `List` tab badge count. Items with partial cart progress (`0 < in_cart_quantity < needed_quantity`) SHALL remain visible on `List` with `X in cart`, the `Need` stepper, `Quick +N`, and primary `Add to Cart` until fulfilled. Removing a cart entry or reducing its cart quantity below `needed_quantity` SHALL return the item to `List` across connected devices via SSE. Across all three tabs, cards SHALL use consistent two-tier `rounded-2xl` bottom-aligned layouts, toolbar action buttons (`Add to List`, `Clear Cart`, `Reprint Labels`, and desktop workflow actions) SHALL share cohesive `min-h-[38px] rounded-xl` sizing/placement, status/error notifications SHALL use app-consistent floating bottom toasts, and empty states SHALL use dashed transparent placeholders (`border-dashed`, no card background) with **`Scan Item to Cart`** as the leftmost button on `List` and `In Cart`. When `List` has no uncaptured items while `In Cart` contains one or more entries, `List` SHALL show a cart-aware empty state message with **`Scan Item to Cart`** leftmost alongside **`View In Cart`** (switching to the `In Cart` tab) and **`+ Add to List`**.

#### Scenario: Zero-setup All Stores view and Store Layout switching
- **WHEN** a user opens `/shopping` with `All Stores` selected (or no Store Layout configured)
- **THEN** all non-hidden, uncaptured shopping list products appear grouped by category without starting a session
- **AND** selecting a saved Store Layout reorders categories by aisle and hides excluded categories while preserving the same `In Cart` and `Put Away` queues

#### Scenario: Store bar New Store button uses solid secondary styling
- **WHEN** a user views the `List` tab toolbar on `/shopping`
- **THEN** the **`Store layout`** selector, gear link to `/shopping/stores`, and solid-indigo **`Add to List`** button render on a single `min-h-[38px] rounded-xl` toolbar row matching Inventory's toolbar height and corner radius

#### Scenario: Store Layout bar appears below workspace tabs only on List
- **WHEN** a user switches between `List`, `In Cart`, and `Put Away` on `/shopping`
- **THEN** the unified store/list toolbar (`All Stores` `<select>`, gear button to `/shopping/stores`, `+ Add to List`) renders below the `List | In Cart | Put Away` tabs on the `List` tab and is omitted on `In Cart` and `Put Away`

#### Scenario: Partial and met quantity progress on List
- **WHEN** a product has `minimum_value = 4` and `in_stock_count = 1` (needed = 3), and `quantity = 1` is in `In Cart`
- **THEN** the `List` tab displays `Min need 3` and `1 in cart` on the bottom-left and the `Need` stepper set to `3` on the bottom-right ahead of outlined **`Quick +2`** and solid-indigo **`Add to Cart`**, keeping the product active
- **AND** clicking **`Quick +2`** sends `POST /api/shopping/cart` for `quantity = 2` with `details_confirmed = false` without overwriting existing cart entries
- **AND** once `in_cart_quantity` reaches `3`, the product disappears from `List` (along with its category section if it was the last remaining item in that category) and decrements the `List` tab badge count rather than remaining crossed off in place

#### Scenario: Removing or reducing a cart item returns it to List
- **WHEN** a product is fulfilled in `In Cart` (`needed_quantity = 2`, `in_cart_quantity = 2`, omitted from `List`) and a user removes the cart entry or reduces its quantity to `1` in `In Cart`
- **THEN** the product reappears on `List` (showing `1 in cart` and **`Quick +1`** if partially staged, or its full `needed_quantity` if removed), increments the `List` tab badge count by 1, and propagates to connected devices via SSE

#### Scenario: Bumping needed quantity on a captured card un-crosses it
- **WHEN** a product is fulfilled in `In Cart` (`needed_quantity = 2`, `in_cart_quantity = 2`, omitted from `List`) and `PATCH /api/shopping/list/{productId}` raises `needed_quantity` to `3`
- **THEN** the product reappears on `List` as an active uncaptured card showing `2 in cart` and **`Quick +1`**, and the `List` tab badge count increments by 1

#### Scenario: Primary Add to Cart on List opens upfront details modal
- **WHEN** a user clicks the primary **`Add to Cart`** button on an uncaptured `List` card with `Need 2` and `0 in cart`
- **THEN** the upfront `Add <Item> to Cart` modal opens with `Quantity` pre-filled to `2` (or `max(1, needed_quantity - in_cart_quantity)` when partially staged) and submitting stages a `details_confirmed = true` entry directly in `Ready`

#### Scenario: Hiding and restoring an item for now
- **WHEN** a user clicks the icon-only `Hide for now` button on a product in `List`
- **THEN** it moves into a collapsible `Hidden for now` section without altering `manually_added_to_shopping_list` or `shopping_list_quantity`, and clicking `Restore` returns it to `List`
- **AND** if a hidden item becomes fulfilled in `In Cart` (`in_cart_quantity >= needed_quantity`), it is omitted from `Hidden for now` while captured

#### Scenario: Removing a manually added item from List
- **WHEN** a product on `List` has `manually_added_to_shopping_list = true` and is not low stock (`minimum_value` is null or `in_stock_count >= minimum_value`)
- **THEN** the card's top-right header renders only the icon-only `Hide for now` button (`EyeOff`), aligned identically to low-stock cards without a `Remove from list` trash icon, its bottom-left renders a `Manually added` badge, and its bottom-right renders the `Need` stepper ahead of `Quick +N` / `Add to Cart`
- **AND** when `needed_quantity` is `1` and the user clicks `-` on the `Need` stepper, the client sends `PATCH /api/shopping/list/{productId}` with `{ "needed_quantity": 0 }`, clears the manual pin, `shopping_list_quantity`, and any staged `In Cart` entries for that product, updates connected devices via SSE, and displays a confirmation toast

#### Scenario: Low-stock items omit the remove icon on List
- **WHEN** a product on `List` is low stock (`minimum_value != null && in_stock_count < minimum_value`), whether or not `manually_added_to_shopping_list` is true
- **THEN** the card displays only the `Hide for now` icon in its top-right header (omitting any `Remove from list` trash icon), renders an amber `Min need N` badge on the bottom-left with a tooltip showing the minimum stock and current stock counts, and renders the right-aligned `Need [- N +]` stepper ahead of `Quick +N` / `Add to Cart` with `-` disabled at `min_needed_quantity = minimum_value - in_stock_count`
- **AND** if the user increases `needed_quantity` above `min_needed_quantity` and later clicks `-`, it decreases down to `min_needed_quantity` and stops with `-` disabled
- **AND** if a concurrent stock drop raises `min_needed_quantity` before a decrement completes, `PATCH /api/shopping/list/{productId}` rejects the lower value with HTTP 422 and the UI refreshes and surfaces a notice that the item requires at least its minimum-stock replenishment quantity

#### Scenario: Deleting a Store Layout falls back to All Stores
- **WHEN** a user deletes a Store Layout while another device has it selected on `/shopping`
- **THEN** `DELETE /api/store-layouts/{id}` succeeds with HTTP 200 and connected clients fall back to `All Stores` without losing `In Cart` or `Put Away` items

#### Scenario: Empty-state placeholders match inventory empty views with Scan Item to Cart leftmost
- **WHEN** the `List`, `In Cart`, or `Put Away` tab has no items to display (and for `List`, `In Cart` is also empty)
- **THEN** the placeholder container uses a dashed border (`border-dashed`) with no opaque background color
- **AND** `List` and `In Cart` place **`Scan Item to Cart`** as the leftmost action button (ahead of `Add to List` and `Browse List`, respectively)

#### Scenario: Cart-aware empty state when all list items are in cart
- **WHEN** the `List` tab has no remaining uncaptured items while `In Cart` contains one or more entries
- **THEN** `List` renders the dashed transparent placeholder with a cart-aware message indicating that everything on the shopping list is in the cart, **`Scan Item to Cart`** as the leftmost action button, **`View In Cart`** (which switches to the `In Cart` tab), and **`+ Add to List`**

### Requirement: Real-time household shopping synchronization via SSE
The system SHALL stream household-wide shopping updates over `GET /api/shopping/events` using Go stdlib HTTP streaming so all connected devices stay synchronized across `List` dismissals, `In Cart` mutations, `Put Away` transfers, Store Layout edits, item partial-level (`remaining_percent`) updates, and `/api/shopping-list` integration calls.

#### Scenario: Cart or Home Assistant mutation propagates across devices
- **WHEN** Device A or an external integration mutates `In Cart` or `/api/shopping-list`
- **THEN** the server emits an update event on `/api/shopping/events` and connected devices refresh without a manual reload

#### Scenario: Checkout commit and Put Away transfer propagate across devices
- **WHEN** Device A commits `In Cart` or transfers items in `Put Away`
- **THEN** connected devices receive the SSE event and immediately update their `In Cart` and `Put Away` tabs

#### Scenario: Partial stock level change propagates to Shopping clients
- **WHEN** Device A updates `remaining_percent` on a tracked item causing the product to enter or leave projected-stock replenishment
- **THEN** the server emits `shopping_updated` on `/api/shopping/events` and connected `/shopping` clients refresh automatically

### Requirement: Unified cart staging with auto-merge on scan
Both 1-tap `Quick +N` (`POST /api/shopping/cart` with `details_confirmed = false`) and upfront `Add to Cart` modal or `Scan / Action` `Purchase -> Add to Cart` (`details_confirmed = true`) SHALL write to household-wide `shopping_cart_items` without creating inventory items or printing labels yet. Confirming a scanned/full-form `Add to Cart` submission for a product with unreviewed (`details_confirmed = false`) cart row(s) SHALL auto-merge by replacing or decrementing unreviewed quantity rather than creating duplicates. Users SHALL also be able to remove entries or clear all entries via `Clear Cart`.

#### Scenario: Scanning a barcode adds a confirmed cart entry without committing inventory
- **WHEN** a user scans a known barcode and submits `Add to Cart` in `Scan / Action`
- **THEN** a `details_confirmed = true` entry is added to `shopping_cart_items`, no inventory item or label is created, and the scanner resets for the next scan

#### Scenario: Scanning a barcode auto-merges into an unreviewed cart entry
- **WHEN** `"Milk, Whole"` has `quantity = 2` (`details_confirmed = false`) in `In Cart` and the user scans a `"Milk, Whole"` barcode in `Add to Cart`
- **THEN** the form displays an unreviewed-cart banner and pre-fills `Quantity = 2`
- **AND** submitting `2` replaces the unreviewed entry with the confirmed entry, while submitting `1` decrements the unreviewed entry to `1` alongside the new confirmed entry

#### Scenario: Clearing or removing cart items leaves inventory untouched
- **WHEN** a user removes a cart entry or activates `Clear Cart`
- **THEN** inventory items and `manually_added_to_shopping_list` flags remain unchanged

### Requirement: Cart item enrichment and step-through review
In `In Cart`, unreviewed entries (`details_confirmed = false`) SHALL appear under a minimal **`Needs Details (X)`** heading above **`Ready (Y)`** with a single primary **`Add Details`** action per card (opening the enrichment modal with the integrated barcode scanner and details form, without a cluttered inline menu banner, `Confirm defaults` button, or duplicate `Scan` button), while confirmed entries under `Ready (Y)` provide quantity steppers and `Edit`. The `In Cart` tab badge SHALL count `Needs Details` entries on the amber left and `Ready` entries on the indigo right (omitting whichever side is zero when only one bucket is non-zero, and showing indigo `0` when both are empty) without double-counting unreviewed entries into `Ready` or subtracting entry counts from multi-unit quantities. Triggering `Finish & Print` (or `Finish Shopping`) while unreviewed entries remain SHALL display a soft confirmation prompt offering **`Review items (N)`** (a `Review 1 of N` step-through queue using the cohesive enrichment sheet with `Skip`, `Save & Next`, and `Save & Finish & Print`) or **`Use defaults & Print anyway`**.

#### Scenario: Quick-added or Home Assistant item appears under Needs Details in In Cart
- **WHEN** an item enters `In Cart` via 1-tap `Quick +N` or `PUT /api/shopping-list/{id}`
- **THEN** it appears under the `Needs Details (X)` section in `In Cart` with a single **`Add Details`** action
- **AND** scanning its package barcode in the `Add Details` modal sends `{"input": "<code>"}` to `/api/scan/resolve` and saves with `details_confirmed = true` via `PATCH /api/shopping/cart/{id}`

#### Scenario: In Cart tab badge reflects exact Needs Details and Ready entry counts without zero sides
- **WHEN** `In Cart` contains 2 `Needs Details` entries (e.g., quantities 1 and 2) and 0 `Ready` entries
- **THEN** the `In Cart` tab renders only the amber `Needs Details` pill showing `2` and hides the `Ready` side
- **AND** when `In Cart` contains 1 `Needs Details` entry (`quantity = 2`) and 2 `Ready` entries, the `In Cart` tab renders a split pill (`1` amber left | `2` indigo right) without double-counting or mismatching the section headings

#### Scenario: Soft checkout prompt offers step-through review or immediate print
- **WHEN** a user clicks `Finish & Print` while 2 items have `details_confirmed = false`
- **THEN** a confirmation dialog offers **`Review items (2)`** (stepping through `Review 1 of 2` -> `Review 2 of 2`) and **`Use defaults & Print anyway`**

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

### Requirement: Upfront going-to-freezer flag and pre-populated default due date
Each `shopping_cart_items` entry SHALL include a `going_to_freezer` boolean defaulting to `default_location.is_freezer` and overridable by the user. Opening Purchase or Cart Enrichment for a product with `disable_due_date = false` SHALL pre-populate `Due Date` with the computed default due date; when `going_to_freezer` is `true` and `default_due_days_on_freeze` is set, the effective due date SHALL use `default_due_days_on_freeze`. When `disable_due_date` is `true` on the product, Cart Enrichment SHALL hide the `Due Date` input, retain `Going to freezer` for placement with helper text that does not reference freeze due days, and cart commit and put-away SHALL leave `due_on_date` unset and skip freeze/thaw due-date recalculation.

#### Scenario: Purchase form pre-populates computed default due date
- **WHEN** a user scans, selects, or enriches a product with `disable_due_date = false`, `default_due_days = 14` (or a positive rolling average), and `going_to_freezer = false`
- **THEN** the Due Date input in the Purchase or Cart Enrichment form is pre-populated to 14 days from the purchase date so the calendar picker opens near the expected expiration date

#### Scenario: Going-to-freezer overrides manually entered non-freezer due date
- **WHEN** a product has `disable_due_date = false`, `default_due_days_on_freeze = 365`, the user enters a due date 10 days from purchase, and sets `going_to_freezer = true`
- **THEN** the effective due date stored and printed on commit is 365 days from the purchase date rather than 10 days

#### Scenario: Freezer-default product defaults going_to_freezer to true and can be unchecked
- **WHEN** a product's default location has `is_freezer = true` and `disable_due_date = false`
- **THEN** the Purchase / Enrichment form defaults `going_to_freezer` to `true`
- **AND** unchecking `going_to_freezer` computes the effective due date using the non-freezer entered or default due date instead of `default_due_days_on_freeze`

#### Scenario: Disabled due dates hide Due Date in Cart Enrichment and skip commit/put-away calculation
- **WHEN** a user enriches, commits, and puts away a cart item whose product has `disable_due_date = true`
- **THEN** the Cart Enrichment form hides the `Due Date` input and keeps `Going to freezer` with placement-only helper text (without mentioning freeze due days)
- **AND** committing the cart creates items with `effective_due_on_date: null` and `due_on_date: null` (even when `going_to_freezer` is `true` and `default_due_days_on_freeze` is saved)
- **AND** moving the item between freezer and non-freezer locations during put-away does not compute or assign a due date

### Requirement: Atomic checkout commit and deferred batch label printing
`POST /api/shopping/cart/commit` SHALL atomically create all `items` rows (at each product's `default_location_id`), append them to `shopping_put_away_items`, clear `manually_added_to_shopping_list`, `shopping_list_quantity`, and `shopping_dismissals`, delete committed `shopping_cart_items`, batch-print labels detached from client disconnect, and broadcast on `/api/shopping/events`. Empty/concurrent commits SHALL return HTTP 409.

#### Scenario: Commit creates items, clears manual shopping pins, and prints labels once
- **WHEN** a user finishes checkout on a non-empty cart with an enabled printer
- **THEN** all cart quantities are committed to `items` with their `default_location_id` and effective due dates
- **AND** `manually_added_to_shopping_list` and `shopping_list_quantity` are cleared on all purchased products and `shopping_dismissals` is cleared
- **AND** labels are printed honoring each cart entry's `label_print_mode` (or returned as a consolidated `browser_pdf`)
- **AND** committed items appear in the `Put Away` tab

#### Scenario: Post-commit batch printing survives client disconnect
- **WHEN** a client disconnects or cancels the HTTP request after `POST /api/shopping/cart/commit` has committed the database transaction while network labels are still printing
- **THEN** the server continues printing the remaining committed labels up to its bounded server-side timeout rather than aborting with `context canceled`

#### Scenario: Printers disabled omits label controls and skips printing
- **WHEN** `printers_enabled` is `false`
- **THEN** Shopping hides label print mode controls and labels the checkout button "Finish Shopping" without attempting to print labels

#### Scenario: Duplicate concurrent commit is rejected
- **WHEN** two devices submit commit requests concurrently for the same cart
- **THEN** only one commit succeeds and prints labels, and the second receives HTTP 409

### Requirement: Adjustable shopping list needed quantity
The system SHALL persist an optional `shopping_list_quantity` on products and expose `PATCH /api/shopping/list/{productId}` accepting `{ "needed_quantity": N }` (`0..500`), enforcing `N >= projected_shortage` (where `projected_shortage` equals `max(0, minimum_value - projected_stock)` when partial-stock auto-replenish applies, or `max(0, minimum_value - in_stock_count)` otherwise) and broadcasting updates on `/api/shopping/events`.

#### Scenario: Setting needed quantity above low-stock shortage persists and updates Quick +N
- **WHEN** a product has `minimum_value = 3`, `in_stock_count = 1`, and a client sends `PATCH /api/shopping/list/{productId}` with `{ "needed_quantity": 4 }`
- **THEN** the server persists `shopping_list_quantity = 4`, returns updated `ShoppingState` where the item has `needed_quantity = 4` and `min_needed_quantity = 2`, and broadcasts `shopping_updated` on `/api/shopping/events`
- **AND** `Quick +N` and `Add to Cart` modal quantity pre-fill reflect `needed_quantity - in_cart_quantity`

#### Scenario: Lowering a low-stock item back to its floor clears the override
- **WHEN** a product has `minimum_value = 3`, `in_stock_count = 1`, and `shopping_list_quantity = 4`, and a client sends `PATCH /api/shopping/list/{productId}` with `{ "needed_quantity": 2 }`
- **THEN** the server clears `shopping_list_quantity` to `NULL` without setting `manually_added_to_shopping_list = true`
- **AND** `needed_quantity` remains `2` due to the low-stock shortage

#### Scenario: Rejecting needed quantity below the low-stock floor or above max batch quantity
- **WHEN** a product has `minimum_value = 3`, `in_stock_count = 1` (`min_needed_quantity = 2`), and a client sends `PATCH /api/shopping/list/{productId}` with `{ "needed_quantity": 1 }` (or `0`, or `501`)
- **THEN** the server rejects the request with HTTP 422 without modifying `shopping_list_quantity` or `shopping_cart_items`

#### Scenario: Rejecting needed quantity below a depleting floor
- **WHEN** a tracked product has `minimum_value = 2`, `in_stock_count = 2`, `projected_stock = 0` (`min_needed_quantity = 2` from projected depletion), and a client sends `PATCH /api/shopping/list/{productId}` with `{ "needed_quantity": 1 }`
- **THEN** the server rejects the request with HTTP 422 without modifying `shopping_list_quantity` or `shopping_cart_items`

#### Scenario: Stepping a manual-only item to 0 removes it from the list
- **WHEN** a product has `manually_added_to_shopping_list = true` and `min_needed_quantity = 0`, and a client sends `PATCH /api/shopping/list/{productId}` with `{ "needed_quantity": 0 }`
- **THEN** the server clears `manually_added_to_shopping_list = false`, sets `shopping_list_quantity = NULL`, deletes any staged `shopping_cart_items` for that product, broadcasts `shopping_updated`, and returns `{ "shopping": ..., "removed": true }`

### Requirement: Shopping list quantity parity across integration endpoints
`GET /api/shopping` (including `min_needed_quantity`), `GET /api/shopping-list`, `PUT /api/shopping-list/{id}`, `POST /api/shopping-list` (with optional `quantity`), and `DELETE /api/shopping-list/{id}` SHALL compute effective `needed_quantity` from `max(shortage, shopping_list_quantity)` and clear `shopping_list_quantity` when removing or toggling off an item.

#### Scenario: Adding an item via POST /api/shopping-list with an explicit quantity
- **WHEN** an authenticated client sends `POST /api/shopping-list` with `{ "product_id": 12, "quantity": 4 }` for a product not in low stock
- **THEN** the server sets `manually_added_to_shopping_list = true` and `shopping_list_quantity = 4`
- **AND** both `GET /api/shopping` and `GET /api/shopping-list` report `needed_quantity = 4`

#### Scenario: Existing stock drop raises effective needed quantity without losing custom floor
- **WHEN** a product with `minimum_value = 3` and `in_stock_count = 1` has `shopping_list_quantity = 4` and its stock drops to `0` (`shortage = 3`)
- **THEN** `min_needed_quantity` becomes `3` while `needed_quantity` remains `4` (`max(3, 4)`)
- **AND** if `shopping_list_quantity` had been `2` and stock drops to `0`, `needed_quantity` rises to `3` (`max(3, 2)`)

#### Scenario: Integration check-off and delete honor and clear shopping_list_quantity
- **WHEN** a manual-only product has `shopping_list_quantity = 4` and an integration calls `PUT /api/shopping-list/{id}` with `{ "checked": true }` (omitting `quantity`)
- **THEN** the server stages `quantity = 4` in `shopping_cart_items`
- **AND** calling `DELETE /api/shopping-list/{id}` or toggling off via `POST /api/products/{id}/toggle-shopping-list` clears `shopping_list_quantity = NULL` alongside `manually_added_to_shopping_list = false`

### Requirement: Mobile auto-started live camera in Shopping Mode scanners
Matching `Scan`, `Scan to Cart` (`Purchase` -> `Add to Cart`) and `Put Away` **`Set Location`** SHALL honor `Scanner Camera`: `Auto` (on for mobile, off for desktop), `On` (always on, still toggleable off), and `Off` (always off with input focused and manual `Camera` usable). **`Add Details`** / **`Add to Cart`** enrichment modals SHALL keep their scanner camera collapsed by default.

#### Scenario: Scan / Add Item auto-starts live camera on mobile devices
- **WHEN** a user opens **Scan to Cart** (or **Scan Item to Cart**) on `/shopping` on a mobile viewport or coarse-pointer touch device with the device-local `Scanner Camera` preference set to `Auto`
- **THEN** the live camera viewfinder is enabled by default without requiring an extra tap on the Camera button, and the user can still toggle the camera off or type to search

#### Scenario: Scan / Add Item keeps camera hidden by default on desktop
- **WHEN** a user opens **Scan to Cart** (or **Scan Item to Cart**) on `/shopping` on a non-mobile desktop viewport with the device-local `Scanner Camera` preference set to `Auto`
- **THEN** the live camera viewfinder remains hidden by default until the user clicks the Camera button

#### Scenario: Scan Location auto-starts live camera on mobile devices
- **WHEN** a user checks one or more items and opens **Set Location** in `Put Away` (from the mobile bottom dock or desktop action bar) on a mobile viewport or coarse-pointer touch device with the device-local `Scanner Camera` preference set to `Auto`
- **THEN** the live camera viewfinder is enabled by default without requiring an extra tap on the Camera button, and the user can still toggle the camera off, enter a QR code manually, or pick a destination from the hierarchy selector

#### Scenario: Scan Location keeps camera hidden by default on desktop
- **WHEN** a user checks one or more items and opens **Set Location** in `Put Away` on a non-mobile desktop viewport with the device-local `Scanner Camera` preference set to `Auto`
- **THEN** the live camera viewfinder remains hidden by default until the user clicks the Camera button

#### Scenario: Shopping Mode scanners respect device-local Scanner Camera On on desktop
- **WHEN** a user sets the device-local `Scanner Camera` preference to `On` and opens **Scan to Cart** or `Put Away` **Set Location** on a non-mobile desktop viewport
- **THEN** the live camera viewfinder is enabled by default without requiring an extra tap on the Camera button, and the user can still toggle the camera off

#### Scenario: Shopping Mode scanners respect device-local Scanner Camera Off on mobile
- **WHEN** a user sets the device-local `Scanner Camera` preference to `Off` and opens **Scan to Cart** or `Put Away` **Set Location** on a mobile viewport or coarse-pointer touch device
- **THEN** the live camera viewfinder remains hidden by default, the scanner input receives focus automatically, and the manual `Camera` button remains available

### Requirement: Consistent modal presentation for Shopping Mode scanners
`Scan & Action`, Cart Enrichment / Edit (single and `Review 1 of N`), and **`Set Location`** SHALL share the same cohesive `max-w-2xl` bottom-docked mobile / centered desktop sheet chrome, bordered header typography, close button sizing, inline error presentation, and unified form layout.

#### Scenario: Scan Location modal matches Scan & Add to Cart layout and typography
- **WHEN** a user opens **Set Location** in `Put Away` or **Review / Edit** in `In Cart`
- **THEN** the modal renders as a full-width bottom-docked sheet on mobile (centered `max-w-2xl` on larger viewports), displays a bordered header matching `Scan & Action`, surfaces scan errors inline inside the modal, and uses consistent typography, spacing, and form layout

### Requirement: Transfer Mode label reprint recovery
On the `/shopping` **`Put Away`** tab when `printers_enabled` is `true`, the system SHALL provide a **`Reprint Labels`** action that reprints item labels for selected unplaced items (or all unplaced items when none are selected), surfacing `print_warnings` and opening `pdf_urls`.

#### Scenario: Reprinting labels for selected items in Transfer Mode
- **WHEN** a user in `Put Away` selects 2 unplaced items and clicks **Reprint Labels**
- **THEN** the system triggers label printing for only those 2 item IDs, displays any returned `print_warnings`, and opens any returned `pdf_urls`

#### Scenario: Reprinting all untransferred items when none are selected
- **WHEN** a user in `Put Away` clicks **Reprint Labels** with zero items selected
- **THEN** the system triggers label printing for all unplaced items in `Put Away`, displays any returned `print_warnings`, and opens any returned `pdf_urls`

#### Scenario: Reprint Labels hidden when printers are disabled
- **WHEN** `printers_enabled` is `false` on the `Put Away` tab
- **THEN** the **Reprint Labels** control is not displayed

### Requirement: Demo mode reset and sample store layout
When Demo Mode resets the database, the system SHALL clear `shopping_put_away_items`, `shopping_cart_items`, `shopping_dismissals`, `store_layout_categories`, and `store_layouts`, and SHALL re-seed sample Stores and sample purchase prices.

#### Scenario: Demo reset wipes custom store layouts and active shopping sessions
- **WHEN** a user creates a custom Store and adds items to `In Cart` or `Put Away` in Demo Mode, and a demo reset occurs
- **THEN** the custom Store, dismissals, cart items, and put-away items are removed and only the freshly seeded sample Store data remains

### Requirement: Optional store and unit price staging in Shopping Mode
Each `shopping_cart_items` entry SHALL support optional `store_id`, `item_price_cents` (persisting the per-item price), and optional single per-item measurement (`volume_value`/`volume_unit`, `weight_value`/`weight_unit`, `length_value`/`length_unit`, `count_value`/`count_unit`). Selecting a Store in the `/shopping` store bar SHALL pre-fill `store_id` on `Quick +N` and `Add to Cart` actions, while `All Stores` leaves it unset. `Add to Cart`, `Add Details`, and `Edit` forms SHALL label per-item entry as **`Item Price`** (`Each`) and multi-quantity entry as **`Total Price`** (`Total`), provide **`Unit`** (`Unit Price`) alongside them when `use_item_measurements` is enabled (or when editing a cart entry with a measurement, defaulting new variable-measurement cart additions to `Unit` with the unit pre-filled from the product's default unit and opening existing priced entries in `Each`), support selecting or quick-creating a Store, editing or clearing price using arithmetic expressions, dividing `Total Price` by `quantity` when `Total` is selected, and multiplying `Unit` price by the entered measurement when `Unit` is selected, while `In Cart` and `Put Away` cards SHALL display recorded store, item price, and per-item measurement metadata. Inside `CartReviewModal` (`Add to Cart`, `Add Details`, `Edit`), when `use_item_measurements` is `true` and the cart entry has no staged item measurement and the user has not manually edited `Item Measurement`, selecting or scanning a measured variant, opening a cart entry that already references a measured `variant_id`, or entering/classifying a positive inline variant measurement SHALL pre-fill `Item Measurement` with that measurement (reverting to the product's default unit when switching to an unmeasured variant or clearing selection). Advancing through a multi-item cart review queue from a measured entry to an unmeasured `use_item_measurements = true` entry SHALL reliably pre-fill the new entry's `Item Measurement` with its product's default unit (and `Unit` price mode when unpriced) without retaining or being blocked by the prior entry's measurement state. When `use_item_measurements` is `true` and `variantId` is unset (or cleared), inline `Variant Measurement` in `CartReviewModal` SHALL be seeded with the product's default type and unit (empty numeric value) without falsely triggering inline variant creation or required variant custom-field validation. Already-staged item measurements on existing cart entries and manual edits to `Item Measurement` SHALL be preserved, and products with `use_item_measurements = false` SHALL NOT have `Item Measurement` populated from variants.

#### Scenario: Quick +N inherits active store from Shopping bar
- **WHEN** `"Trader Joe's"` (`id = 3`) is selected in the `/shopping` store bar and a user clicks **`Quick +1`** on a `List` item
- **THEN** the client sends `POST /api/shopping/cart` with `store_id: 3`, and the resulting `In Cart` card displays `"Trader Joe's"`

#### Scenario: Staging or enriching cart item with store and unit price
- **WHEN** a user edits a cart item in `Add Details` or `Add to Cart`, selects store `"Costco"`, enters `"6.99"` in `Item Price`, and saves
- **THEN** `PATCH /api/shopping/cart/{cartItemId}` (or `POST /api/shopping/cart`) persists `store_id` and `item_price_cents = 699` and broadcasts the update via `/api/shopping/events`

#### Scenario: Staging a variable-measurement cart item using Unit price mode
- **WHEN** a user adds or enriches a `use_item_measurements = true` product (`default weight_unit = "lb"`) in `Add to Cart` or `Add Details`, enters `1.44` in the pre-filled `lb` measurement field, enters `"1.99"` in `Unit` mode, and saves
- **THEN** `POST /api/shopping/cart` (or `PATCH /api/shopping/cart/{cartItemId}`) persists `weight_value = 1.44`, `weight_unit = "lb"`, and `item_price_cents = 287`, and the `In Cart` (and post-commit `Put Away`) card displays `1.44 lb` alongside `$2.87`

#### Scenario: Selecting or scanning a measured variant in CartReviewModal pre-fills Item Measurement
- **WHEN** a user adds or enriches a `use_item_measurements = true` product (default unit `ml`) in `Add to Cart` or `Add Details` and selects or scans a variant with measurement `750 ml` (with no staged item measurement)
- **THEN** `Item Measurement` is immediately pre-filled with `750 ml` and supports entering a price in `Unit` mode without re-typing `750`

#### Scenario: Opening Add Details or Edit preserves an already-staged item measurement
- **WHEN** a user opens `Add Details` or `Edit` for a cart entry that references a `750 ml` variant and already has a staged item measurement of `700 ml`
- **THEN** `Item Measurement` keeps `700 ml` and is not overwritten by the variant's `750 ml` measurement

#### Scenario: Opening Add Details for a cart entry with a measured variant and no staged measurement pre-fills from variant
- **WHEN** a user opens `Add Details` for a `use_item_measurements = true` cart entry that has `variant_id` pointing to a `750 ml` variant and no staged item measurement
- **THEN** `Item Measurement` is pre-filled with `750 ml` once variant details are loaded

#### Scenario: Multi-item cart review queue pre-fills default unit after a measured item
- **WHEN** a user steps in `CartReviewModal`'s review queue from a cart entry that has a staged measurement (such as `500 ml`) to a second unpriced, unmeasured cart entry whose product has `use_item_measurements = true` and default unit `Weight / kg`
- **THEN** the second entry's `Item Measurement` is pre-filled with type `weight`, unit `kg`, and an empty numeric value, and its price mode defaults to `Unit`

#### Scenario: Inline Variant Measurement in CartReviewModal pre-fills default unit without falsely creating a variant
- **WHEN** a user opens `CartReviewModal` for a `use_item_measurements = true` product with default unit `Weight / kg` and no selected variant (or clears the variant selector)
- **THEN** inline `Variant Measurement` is pre-filled with type `weight`, unit `kg`, and an empty numeric value
- **AND** saving without entering a variant name, barcode, or positive variant measurement does not trigger inline variant creation or required variant custom-field validation

#### Scenario: Switching to unmeasured variant reverts to product default unit and fixed-measurement products are unaffected
- **WHEN** a user in `CartReviewModal` for a `use_item_measurements = true` product (default unit `ml`) switches from a `750 ml` variant to an unmeasured variant or clears selection without manually editing `Item Measurement`
- **THEN** `Item Measurement` reverts to `ml` with an empty numeric value
- **AND** when `use_item_measurements = false`, selecting or scanning a measured variant does not populate `Item Measurement` or reveal per-item measurement inputs

#### Scenario: Staging multi-pack cart item using Total price mode
- **WHEN** a user sets `quantity = 3` in `Add to Cart` or `Add Details`, toggles price mode from `Each` to `Total` (updating the field label to `Total Price`), enters `"9.99"`, and saves
- **THEN** the form displays `"= $3.33 each (÷ 3)"` and persists `item_price_cents = 333` via `POST /api/shopping/cart` or `PATCH /api/shopping/cart/{cartItemId}`

#### Scenario: Inline store quick-create from purchase or cart form
- **WHEN** a user types a new store name (e.g., `"Aldi"`) via the inline store creation option inside `Add to Cart` or `Add Details`
- **THEN** the application creates the store via `POST /api/store-layouts` and immediately selects it on the form without discarding entered item fields

### Requirement: Checkout commit propagates store and price to created items
`POST /api/shopping/cart/commit` SHALL copy each cart entry's `store_id`, `item_price_cents`, and per-item measurement fields (`volume_value`/`volume_unit`, `weight_value`/`weight_unit`, `length_value`/`length_unit`, `count_value`/`count_unit`) onto every physical `items` row created for that entry (`store_id`, `price_cents`, and item measurement fields).

#### Scenario: Multi-unit cart entry commits individual items with store and unit price
- **WHEN** a cart entry has `quantity = 3`, `store_id = 3`, `item_price_cents = 249`, and `weight_value = 1.5, weight_unit = "lb"`, and the user runs `POST /api/shopping/cart/commit`
- **THEN** all 3 created `items` rows have `store_id = 3`, `price_cents = 249`, `weight_value = 1.5`, and `weight_unit = "lb"`

### Requirement: Receipt matching action in Shopping Mode In Cart
When `receipt_scan_enabled` is `true` and `In Cart` contains at least one item, `/shopping` SHALL display a **`Match Receipt`** action with a visible **Beta** badge in the `In Cart` toolbar (visible on both desktop and mobile viewports without modifying the 2-column mobile bottom dock) that opens the receipt matching modal. When `receipt_scan_enabled` is `false` or the cart is empty, **`Match Receipt`** SHALL be hidden.

#### Scenario: Match Receipt button appears when receipt matching is enabled and cart is non-empty
- **WHEN** `receipt_scan_enabled` is `true` and `/shopping` **`In Cart`** has 1 or more staged cart entries
- **THEN** the `In Cart` toolbar renders **`Match Receipt`** with a **Beta** badge on both mobile and desktop viewports while keeping the mobile bottom dock (`Scan to Cart` | `Finish & Print`) unchanged, and clicking it opens `ReceiptMatchModal`

#### Scenario: Match Receipt button hidden when receipt model is unconfigured or cart is empty
- **WHEN** `receipt_scan_enabled` is `false` (for example, `llm_receipt_model` is blank or Demo Mode is active) OR `In Cart` has zero items
- **THEN** `/shopping` does not display the **`Match Receipt`** button

### Requirement: Shopping list price hints and shelf deal awareness
`GET /api/shopping` SHALL attach an optional `price_hint` to each list and cart item (`null` when unpriced), preferring the selected store's latest price or falling back to the latest price anywhere, and surfacing `cheaper_store` only when a store is selected and another store is `>= 10%` cheaper. `/shopping` SHALL render these hints on `List` cards and in cart price forms without displaying trip or cart totals.

#### Scenario: List card shows store-specific price and cheaper-store nudge when store is selected
- **WHEN** store `"Whole Foods"` is selected on `/shopping` and a list product was most recently bought at `"Whole Foods"` for `$5.99` (`16 oz`) and most recently bought at `"Costco"` for `$6.40` (`32 oz`, `$0.20 / oz` vs `$0.37 / oz`)
- **THEN** `GET /api/shopping?store_layout_id=<wholeFoodsId>` includes `price_hint` with `from_selected_store: true`, `last_price_cents: 599`, and `cheaper_store` naming `"Costco"` with `compared_by: "unit_price"`
- **AND** the `List` card displays `~$5.99` and a subtle `"Cheaper at Costco"` hint (without any trip or cart total)

#### Scenario: List card falls back to another store's last price when never bought at selected store
- **WHEN** store `"Trader Joe's"` is selected on `/shopping` and a list product has never been purchased at `"Trader Joe's"` but was last purchased at `"Aldi"` for `$3.49`
- **THEN** `price_hint` returns `from_selected_store: false`, `last_price_cents: 349`, `last_store_name: "Aldi"`, and the `List` card displays `~$3.49 · Aldi`

#### Scenario: Unfiltered Shopping List shows last price and store without cross-store nudges
- **WHEN** no store is selected on `/shopping` and a list product was last purchased at `"Costco"` for `$3.99`
- **THEN** `price_hint` returns `cheaper_store: null` and the `List` card displays `~$3.99 · Costco` without a `"Cheaper at ..."` nudge

#### Scenario: Product without price history shows no placeholder price
- **WHEN** a product on `/shopping` has no priced `items`
- **THEN** `price_hint` is `null` and the `List` card and cart modals render cleanly without `$0.00` or empty price badges

#### Scenario: Cart modals display historical price reference while editing shelf price
- **WHEN** a user opens **Add to Cart** or **Edit Cart Item** for a product with `last_price_cents: 399` (`"Costco"`) and `lowest_price_cents: 349` (`"Aldi"`)
- **THEN** the price field displays a muted reference line showing the last paid and lowest recorded prices alongside their stores

### Requirement: Forecasted depletion replenishment badge on Shopping List cards
When a `/shopping` `List` item includes a `depletion_forecast` (and `reason` is `"depleting"`, or a tracked opened item is forecasted to run out within `replenish_lead_days`), `GET /api/shopping` SHALL return `depletion_forecast` (`estimated_remaining_percent`, `estimated_depletion_date`, `days_until_depletion`) and `List` cards SHALL render a concise replenishment indicator (e.g., `"Est. empty in 5d · ~20% left"`, or `"Est. empty today · ~0% left"` when `days_until_depletion <= 0`) alongside existing status badges. When a `depleting` item is cleared by an upward `remaining_percent` update (and is neither manual, quantity-overridden, nor physically low stock), connected `/shopping` clients SHALL remove it from `List` automatically upon receiving the SSE update.

#### Scenario: Depleting product displays forecast indicator on /shopping List card
- **WHEN** a tracked product is auto-added to `/shopping` because its opened item is forecasted to deplete in `5` days with `~20%` remaining
- **THEN** the `List` card renders the depletion indicator (`"Est. empty in 5d · ~20% left"`) and enforces `min_needed_quantity` equal to `projected_shortage`

#### Scenario: Raising remaining percentage removes depleting item from /shopping via SSE
- **WHEN** a user on `/products/:id` increases `remaining_percent` so the opened item's `estimated_depletion_date` moves past `today + replenish_lead_days`
- **THEN** the server broadcasts `shopping_updated` on `/api/shopping/events` and connected `/shopping` views immediately remove the product from `List` and decrement the `List` badge count
