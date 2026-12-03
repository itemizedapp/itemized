# Spec Delta

## MODIFIED Requirements

### Requirement: Unified Shopping workspace with Store Layout view organizer
The system SHALL provide a single `/shopping` workspace organized into three independent, household-shared tabs (**`List`**, **`In Cart`**, **`Put Away`**) without requiring shopping sessions or trip creation. The top store bar SHALL display `All Stores` (default zero-setup view) plus saved Store Layouts with **`Edit Store`** (when a store is selected) and **`New Store`** controls (without `Manage Stores` or `Live` header clutter), persisted via URL/`localStorage`. On `List`, users SHALL be able to add products via inline `+ Add to list`, 1-tap `Add to Cart`, open `Details` for custom staging, temporarily hide items via an icon-only `Hide for now` button (`EyeOff`) in the card's top-right header with undo in a collapsible `Hidden for now` section, or permanently remove manually added non-low-stock items via an adjacent icon-only `Remove from list` button (`Trash2`, styled consistently with the `In Cart` card delete icon) that calls `DELETE /api/shopping-list/{id}`; purely low-stock items and manually added items whose stock is below `minimum_value` SHALL omit the `Remove from list` button. Once an item's cart quantity meets its `needed_quantity`, `List` SHALL keep it visible crossed off (`line-through`, muted emerald styling, omitted `Need N` badge, and secondary `Add to Cart` button). Across all three tabs, cards SHALL use consistent two-tier `rounded-2xl` bottom-aligned layouts, top-left secondary buttons (`Add to list`, `Clear Cart`, `Reprint Labels`) SHALL share uniform `h-9` sizing/placement, status/error notifications SHALL use app-consistent floating bottom toasts, and empty states SHALL use dashed transparent placeholders (`border-dashed`, no card background) with **`Scan Item to Cart`** as the leftmost button on `List` and `In Cart`.

#### Scenario: Zero-setup All Stores view and Store Layout switching
- **WHEN** a user opens `/shopping` with `All Stores` selected (or no Store Layout configured)
- **THEN** all non-hidden shopping list products appear grouped by category without starting a session
- **AND** selecting a saved Store Layout reorders categories by aisle and hides excluded categories while preserving the same `In Cart` and `Put Away` queues

#### Scenario: Partial and met quantity progress on List
- **WHEN** a product has `minimum_value = 4` and `in_stock_count = 1` (needed = 3), and `quantity = 1` is in `In Cart`
- **THEN** the `List` tab displays progress (`Need 3` and `1 in cart`) and keeps the product active
- **AND** once `in_cart_quantity` reaches `3`, the product's title is crossed off (`line-through`) with muted emerald card styling, no `Need 3` badge, and a secondary `Add to Cart` action while decrementing the `List` tab badge count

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
