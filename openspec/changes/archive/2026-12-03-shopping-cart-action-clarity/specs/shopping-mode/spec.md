# Spec Delta

## MODIFIED Requirements

### Requirement: Unified Shopping workspace with Store Layout view organizer
The system SHALL provide a single `/shopping` workspace organized into three independent, household-shared tabs (**`List`**, **`In Cart`**, **`Put Away`**) without requiring shopping sessions or trip creation. The top store bar SHALL display `All Stores` (default zero-setup view) plus saved Store Layouts with **`Edit Store`** (when a store is selected) and **`New Store`** controls using consistent solid secondary button styling (matching `Edit Store`, without dashed borders, `Manage Stores`, or `Live` header clutter), persisted via URL/`localStorage`. On `List`, users SHALL be able to add products via inline `+ Add to list`, stage remaining needed units with defaults (`details_confirmed = false`) via an outlined secondary **`Quick +N`** button (where `N = max(1, needed_quantity - in_cart_quantity)`) calling `POST /api/shopping/cart`, open the upfront **`Add to Cart`** modal (`details_confirmed = true`) via the primary solid-indigo **`Add to Cart`** button on the right, temporarily hide items via an icon-only `Hide for now` button (`EyeOff`) in the card's top-right header with undo in a collapsible `Hidden for now` section, or permanently remove manually added non-low-stock items via an adjacent icon-only `Remove from list` button (`Trash2`, styled consistently with the `In Cart` card delete icon) that calls `DELETE /api/shopping-list/{id}`; purely low-stock items and manually added items whose stock is below `minimum_value` SHALL omit the `Remove from list` button. Once an item's cart quantity meets its `needed_quantity`, `List` SHALL keep it visible crossed off (`line-through`, muted emerald styling, omitted `Need N` badge), omit the `Quick +N` button, and demote `Add to Cart` to secondary outlined styling. Across all three tabs, cards SHALL use consistent two-tier `rounded-2xl` bottom-aligned layouts, top-left secondary buttons (`Add to list`, `Clear Cart`, `Reprint Labels`) SHALL share uniform `h-9` sizing/placement, status/error notifications SHALL use app-consistent floating bottom toasts, and empty states SHALL use dashed transparent placeholders (`border-dashed`, no card background) with **`Scan Item to Cart`** as the leftmost button on `List` and `In Cart`.

#### Scenario: Zero-setup All Stores view and Store Layout switching
- **WHEN** a user opens `/shopping` with `All Stores` selected (or no Store Layout configured)
- **THEN** all non-hidden shopping list products appear grouped by category without starting a session
- **AND** selecting a saved Store Layout reorders categories by aisle and hides excluded categories while preserving the same `In Cart` and `Put Away` queues

#### Scenario: Store bar New Store button uses solid secondary styling
- **WHEN** a user views the top store bar on `/shopping`
- **THEN** the **`New Store`** button renders with a solid secondary border (`border` without `border-dashed`) and secondary text contrast matching **`Edit Store`**

#### Scenario: Partial and met quantity progress on List
- **WHEN** a product has `minimum_value = 4` and `in_stock_count = 1` (needed = 3), and `quantity = 1` is in `In Cart`
- **THEN** the `List` tab displays progress (`Need 3` and `1 in cart`), keeps the product active, shows outlined **`Quick +2`** on the left and solid-indigo **`Add to Cart`** on the right
- **AND** clicking **`Quick +2`** sends `POST /api/shopping/cart` for `quantity = 2` with `details_confirmed = false` without overwriting existing cart entries
- **AND** once `in_cart_quantity` reaches `3`, the product's title is crossed off (`line-through`) with muted emerald card styling, no `Need 3` badge, no `Quick +N` button, and a secondary outlined `Add to Cart` action while decrementing the `List` tab badge count

#### Scenario: Primary Add to Cart on List opens upfront details modal
- **WHEN** a user clicks the primary **`Add to Cart`** button on an uncaptured `List` card with `Need 2` and `0 in cart`
- **THEN** the upfront `Add <Item> to Cart` modal opens with `Quantity` pre-filled to `2` (or `max(1, needed_quantity - in_cart_quantity)` when partially staged, or `1` when already captured) and submitting stages a `details_confirmed = true` entry directly in `Ready`

#### Scenario: Hiding and restoring an item for now
- **WHEN** a user clicks the icon-only `Hide for now` button on a product in `List`
- **THEN** it moves into a collapsible `Hidden for now` section without altering `manually_added_to_shopping_list`, and clicking `Restore` returns it to `List`

#### Scenario: Removing a manually added item from List
- **WHEN** a product on `List` has `manually_added_to_shopping_list = true` and is not low stock (`minimum_value` is null or `in_stock_count >= minimum_value`)
- **THEN** the card's top-right header renders the icon-only `Hide for now` and `Remove from list` buttons side by side using compact `p-1` icon styling matching `In Cart` card delete controls
- **AND** clicking `Remove from list` sends `DELETE /api/shopping-list/{id}`, clears the manual pin and any staged `In Cart` entries for that product, updates connected devices via SSE, and displays a confirmation toast

#### Scenario: Low-stock items omit the remove icon on List
- **WHEN** a product on `List` is low stock (`minimum_value != null && in_stock_count < minimum_value`), whether or not `manually_added_to_shopping_list` is true
- **THEN** the card displays only the `Hide for now` icon in its top-right header and omits the `Remove from list` button
- **AND** if a concurrent stock drop causes `DELETE /api/shopping-list/{id}` to return `still_on_list = true`, the UI displays a notice that the item remained on the list because stock is below its minimum

#### Scenario: Deleting a Store Layout falls back to All Stores
- **WHEN** a user deletes a Store Layout while another device has it selected on `/shopping`
- **THEN** `DELETE /api/store-layouts/{id}` succeeds with HTTP 200 and connected clients fall back to `All Stores` without losing `In Cart` or `Put Away` items

#### Scenario: Empty-state placeholders match inventory empty views with Scan Item to Cart leftmost
- **WHEN** the `List`, `In Cart`, or `Put Away` tab has no items to display
- **THEN** the placeholder container uses a dashed border (`border-dashed`) with no opaque background color
- **AND** `List` and `In Cart` place **`Scan Item to Cart`** as the leftmost action button (ahead of `Add to list` and `Browse List`, respectively)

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

### Requirement: Mobile auto-started live camera in Shopping Mode scanners
Matching `Scan / Action`, opening `Scan to Cart` (`Purchase` -> `Add to Cart`) from `/shopping` or opening `Put Away` **`Set Location`** SHALL auto-start the live camera on mobile/coarse-pointer devices and keep it hidden by default on desktop. Opening the enrichment/details modal from **`Add Details`** or **`Add to Cart`** SHALL provide the integrated barcode scanner with its camera collapsed by default until toggled on.

#### Scenario: Scan / Add Item auto-starts live camera on mobile devices
- **WHEN** a user opens **Scan to Cart** (or **Scan Item to Cart**) on `/shopping` on a mobile viewport or coarse-pointer touch device
- **THEN** the live camera viewfinder is enabled by default without requiring an extra tap on the Camera button, and the user can still toggle the camera off or type to search

#### Scenario: Scan / Add Item keeps camera hidden by default on desktop
- **WHEN** a user opens **Scan to Cart** (or **Scan Item to Cart**) on `/shopping` on a non-mobile desktop viewport
- **THEN** the live camera viewfinder remains hidden by default until the user clicks the Camera button

#### Scenario: Scan Location auto-starts live camera on mobile devices
- **WHEN** a user checks one or more items and opens **Set Location** in `Put Away` (from the mobile bottom dock or desktop action bar) on a mobile viewport or coarse-pointer touch device
- **THEN** the live camera viewfinder is enabled by default without requiring an extra tap on the Camera button, and the user can still toggle the camera off, enter a QR code manually, or pick a destination from the hierarchy selector

#### Scenario: Scan Location keeps camera hidden by default on desktop
- **WHEN** a user checks one or more items and opens **Set Location** in `Put Away` on a non-mobile desktop viewport
- **THEN** the live camera viewfinder remains hidden by default until the user clicks the Camera button
