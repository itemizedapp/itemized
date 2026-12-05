# Spec Delta

## MODIFIED Requirements

### Requirement: Unified Shopping workspace with Store Layout view organizer
The system SHALL provide a single `/shopping` workspace organized into three independent, household-shared tabs (**`List`**, **`In Cart`**, **`Put Away`**) without requiring shopping sessions or trip creation. The top store bar SHALL display `All Stores` (default zero-setup view) plus saved **Stores** with **`Edit Store`** (when a store is selected) and **`New Store`** controls using consistent solid secondary button styling (matching `Edit Store`, without dashed borders, `Manage Stores`, or `Live` header clutter), persisted via URL/`localStorage`. On `List`, users SHALL be able to add products via inline `+ Add to list`, stage remaining needed units with defaults (`details_confirmed = false`) via an outlined secondary **`Quick +N`** button (where `N = max(1, needed_quantity - in_cart_quantity)`) calling `POST /api/shopping/cart`, open the upfront **`Add to Cart`** modal (`details_confirmed = true`) via the primary solid-indigo **`Add to Cart`** button on the right, temporarily hide items via an icon-only `Hide for now` button (`EyeOff`) in the card's top-right header with undo in a collapsible `Hidden for now` section, or permanently remove manually added non-low-stock items via an adjacent icon-only `Remove from list` button (`Trash2`, styled consistently with the `In Cart` card delete icon) that calls `DELETE /api/shopping-list/{id}`; purely low-stock items and manually added items whose stock is below `minimum_value` SHALL omit the `Remove from list` button. Once an item's cart quantity meets its `needed_quantity`, `List` SHALL keep it visible crossed off (`line-through`, muted emerald styling, omitted `Need N` badge), omit the `Quick +N` button, and demote `Add to Cart` to secondary outlined styling. Across all three tabs, cards SHALL use consistent two-tier `rounded-2xl` bottom-aligned layouts, top-left secondary buttons (`Add to list`, `Clear Cart`, `Reprint Labels`) SHALL share uniform `h-9` sizing/placement, status/error notifications SHALL use app-consistent floating bottom toasts, and empty states SHALL use dashed transparent placeholders (`border-dashed`, no card background) with **`Scan Item to Cart`** as the leftmost button on `List` and `In Cart`.

#### Scenario: Zero-setup All Stores view and Store Layout switching
- **WHEN** a user opens `/shopping` with `All Stores` selected (or no Store configured)
- **THEN** all non-hidden shopping list products appear grouped by category without starting a session
- **AND** selecting a saved Store reorders categories by aisle and hides excluded categories (when configured on that Store) while preserving the same `In Cart` and `Put Away` queues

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
- **WHEN** a user deletes a Store while another device has it selected on `/shopping`
- **THEN** `DELETE /api/store-layouts/{id}` succeeds with HTTP 200 and connected clients fall back to `All Stores` without losing `In Cart` or `Put Away` items

#### Scenario: Empty-state placeholders match inventory empty views with Scan Item to Cart leftmost
- **WHEN** the `List`, `In Cart`, or `Put Away` tab has no items to display
- **THEN** the placeholder container uses a dashed border (`border-dashed`) with no opaque background color
- **AND** `List` and `In Cart` place **`Scan Item to Cart`** as the leftmost action button (ahead of `Add to list` and `Browse List`, respectively)

### Requirement: Responsive Edit Store and New Store bar controls
The `/shopping` top store bar SHALL keep the store selector, **`Edit Store`** (when a store is selected), and **`New Store`** on a single horizontal row without wrapping **`New Store`** onto a second line. **`Edit Store`** SHALL use a pencil icon matching other edit actions in the app, SHALL provide accessible `Edit Store` labeling (`aria-label` and `title`), and SHALL collapse its text label (`hidden sm:inline`) to an icon-only button on smaller viewports while **`New Store`** always remains spelled out.

#### Scenario: Edit Store uses pencil icon and stays labeled on wider screens
- **WHEN** a user selects a saved Store in the `/shopping` store bar
- **THEN** the **`Edit Store`** button renders a `Pencil` icon (not `Settings2`) with accessible label and tooltip `"Edit Store"` and its visible `"Edit Store"` label wrapped in `hidden sm:inline`

#### Scenario: Narrow viewports keep New Store spelled out on one line
- **WHEN** the `/shopping` store bar renders with a selected Store on a smaller-width viewport (`< sm`)
- **THEN** the store bar stays on a single row (`min-w-0 flex-1` truncating the store selector as needed), **`Edit Store`** collapses to an icon-only pencil button, and **`New Store`** stays spelled out (`whitespace-nowrap`) on the same line

### Requirement: Demo mode reset and sample store layout
When Demo Mode resets the database, the system SHALL clear `shopping_put_away_items`, `shopping_cart_items`, `shopping_dismissals`, `store_layout_categories`, and `store_layouts`, and SHALL re-seed sample Stores and sample purchase prices.

#### Scenario: Demo reset wipes custom store layouts and active shopping sessions
- **WHEN** a user creates a custom Store and adds items to `In Cart` or `Put Away` in Demo Mode, and a demo reset occurs
- **THEN** the custom Store, dismissals, cart items, and put-away items are removed and only the freshly seeded sample Store data remains

## ADDED Requirements

### Requirement: Optional store and unit price staging in Shopping Mode
Each `shopping_cart_items` entry SHALL support optional `store_id` and `unit_price_cents`. Selecting a Store in the `/shopping` store bar SHALL pre-fill `store_id` on `Quick +N` and `Add to Cart` actions, while `All Stores` leaves it unset. `Add to Cart`, `Add Details`, and `Edit` forms SHALL support selecting or quick-creating a Store, editing or clearing price using arithmetic expressions, and choosing `Each` vs. `Total` price entry (dividing by `quantity` when `Total` is selected), and `In Cart` cards SHALL display recorded store and price metadata.

#### Scenario: Quick +N inherits active store from Shopping bar
- **WHEN** `"Trader Joe's"` (`id = 3`) is selected in the `/shopping` store bar and a user clicks **`Quick +1`** on a `List` item
- **THEN** the client sends `POST /api/shopping/cart` with `store_id: 3`, and the resulting `In Cart` card displays `"Trader Joe's"`

#### Scenario: Staging or enriching cart item with store and unit price
- **WHEN** a user edits a cart item in `Add Details` or `Add to Cart`, selects store `"Costco"`, enters unit price `"6.99"`, and saves
- **THEN** `PATCH /api/shopping/cart/{cartItemId}` (or `POST /api/shopping/cart`) persists `store_id` and `unit_price_cents = 699` and broadcasts the update via `/api/shopping/events`

#### Scenario: Staging multi-pack cart item using Total price mode
- **WHEN** a user sets `quantity = 3` in `Add to Cart` or `Add Details`, toggles price mode from `Each` to `Total`, enters `"9.99"`, and saves
- **THEN** the form displays `"= $3.33 each (÷ 3)"` and persists `unit_price_cents = 333` via `POST /api/shopping/cart` or `PATCH /api/shopping/cart/{cartItemId}`

#### Scenario: Inline store quick-create from purchase or cart form
- **WHEN** a user types a new store name (e.g., `"Aldi"`) via the inline store creation option inside `Add to Cart` or `Add Details`
- **THEN** the application creates the store via `POST /api/store-layouts` and immediately selects it on the form without discarding entered item fields

### Requirement: Checkout commit propagates store and price to created items
`POST /api/shopping/cart/commit` SHALL copy each cart entry's `store_id` and `unit_price_cents` onto every physical `items` row created for that entry (`store_id` and `price_cents`).

#### Scenario: Multi-unit cart entry commits individual items with store and unit price
- **WHEN** a cart entry has `quantity = 3`, `store_id = 3`, and `unit_price_cents = 249` and the user runs `POST /api/shopping/cart/commit`
- **THEN** all 3 created `items` rows have `store_id = 3` and `price_cents = 249`
