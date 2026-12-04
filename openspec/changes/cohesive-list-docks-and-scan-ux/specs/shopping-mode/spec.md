## ADDED Requirements

### Requirement: Dedicated Store Layouts management page
The web application SHALL provide a dedicated **`Store Layouts`** management screen at `/shopping/stores` (accessible via the gear button on the Shopping `List` tab toolbar, with a back link to `/shopping` and the mobile bottom dock hidden), displaying all saved Store Layouts with aisle and excluded-category counts, **`+ New Store`**, per-layout **`Edit`** (opening `StoreLayoutEditorModal`), and per-layout **`Delete`** (confirming before calling `DELETE /api/store-layouts/{id}` and resetting any active selection on `/shopping` to `All Stores`).

#### Scenario: Viewing, creating, editing, and deleting Store Layouts on /shopping/stores
- **WHEN** a user opens `/shopping/stores` from the gear control on `/shopping`
- **THEN** existing Store Layouts render with their category/exclusion summary, creating or editing a layout via `StoreLayoutEditorModal` persists via the store-layouts API and updates the list immediately, deleting a layout prompts for confirmation and removes it, and the mobile bottom dock is omitted on `/shopping/stores`

## MODIFIED Requirements

### Requirement: Unified Shopping workspace with Store Layout view organizer
The system SHALL provide a single `/shopping` workspace organized into three independent, household-shared tabs (**`List`**, **`In Cart`**, **`Put Away`**) using `h-9` segmented tab buttons matching Inventory's mobile status pill height without requiring shopping sessions or trip creation. On the **`List`** tab only (placed directly below the workspace tabs, and hidden on `In Cart` and `Put Away`), a single-row `@container` toolbar matching Inventory's `min-h-[38px] rounded-xl` toolbar SHALL pair the Store selector (`All Stores` default zero-setup view plus saved Store Layouts, persisted via URL/`localStorage`), a gear control (`Manage Store Layouts` linking to `/shopping/stores`, collapsing to icon-only on narrow `< 540px` viewports), and the primary solid-indigo **`+ Add to List`** button (`Plus` icon, collapsing to icon-only on narrow `< 540px` viewports) without a duplicate desktop `Scan to Cart` button on `List`. On `List`, users SHALL be able to add products via inline **`+ Add to List`**, stage remaining needed units with defaults (`details_confirmed = false`) via an outlined secondary **`Quick +N`** button (where `N = max(1, needed_quantity - in_cart_quantity)`) calling `POST /api/shopping/cart`, open the upfront **`Add to Cart`** modal (`details_confirmed = true`) via the primary solid-indigo **`Add to Cart`** button on the right, temporarily hide items via an icon-only `Hide for now` button (`EyeOff`) in the card's top-right header with undo in a collapsible `Hidden for now` section, or permanently remove manually added non-low-stock items via an adjacent icon-only `Remove from list` button (`Trash2`, styled consistently with the `In Cart` card delete icon) that calls `DELETE /api/shopping-list/{id}`; purely low-stock items and manually added items whose stock is below `minimum_value` SHALL omit the `Remove from list` button. Once an item's cart quantity meets its `needed_quantity`, `List` SHALL keep it visible crossed off (`line-through`, muted emerald styling, omitted `Need N` badge), omit the `Quick +N` button, and demote `Add to Cart` to secondary outlined styling. Across all three tabs, cards SHALL use consistent two-tier `rounded-2xl` bottom-aligned layouts, toolbar action buttons (`Add to List`, `Clear Cart`, `Reprint Labels`, and desktop workflow actions) SHALL share cohesive `min-h-[38px] rounded-xl` sizing/placement, status/error notifications SHALL use app-consistent floating bottom toasts, and empty states SHALL use dashed transparent placeholders (`border-dashed`, no card background) with **`Scan Item to Cart`** as the leftmost button on `List` and `In Cart`.

#### Scenario: Zero-setup All Stores view and Store Layout switching
- **WHEN** a user opens `/shopping` with `All Stores` selected (or no Store Layout configured)
- **THEN** all non-hidden shopping list products appear grouped by category without starting a session
- **AND** selecting a saved Store Layout reorders categories by aisle and hides excluded categories while preserving the same `In Cart` and `Put Away` queues

#### Scenario: Store bar New Store button uses solid secondary styling
- **WHEN** a user views the `List` tab toolbar on `/shopping`
- **THEN** the **`Store layout`** selector, gear link to `/shopping/stores`, and solid-indigo **`Add to List`** button render on a single `min-h-[38px] rounded-xl` toolbar row matching Inventory's toolbar height and corner radius

#### Scenario: Store Layout bar appears below workspace tabs only on List
- **WHEN** a user switches between `List`, `In Cart`, and `Put Away` on `/shopping`
- **THEN** the unified store/list toolbar (`All Stores` `<select>`, gear button to `/shopping/stores`, `+ Add to List`) renders below the `List | In Cart | Put Away` tabs on the `List` tab and is omitted on `In Cart` and `Put Away`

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
- **AND** `List` and `In Cart` place **`Scan Item to Cart`** as the leftmost action button (ahead of `Add to List` and `Browse List`, respectively)

### Requirement: Unified Shopping navigation and context-aware mobile dock
The web application SHALL expose one **`Shopping`** sidebar/drawer link (`/shopping` with `Store` icon) showing the to-buy count badge and `In Cart` / `Put Away` indicator, expose `Inventory` | `Shopping` underline tabs in the mobile top header on `/` and `/shopping`, redirect `/?status=shopping_list` and `/shopping/:id` (except `/shopping/stores`) to `/shopping`, preserve uninterrupted tab and sidebar navigation, hide duplicate desktop primary actions on mobile viewports, and replace the mobile bottom dock while on `/shopping` with a 50/50 icon-over-label action dock (`grid-cols-2`) featuring the flush `indigo` -> `emerald` action pair (`List`: `Scan` [opening `Scan` defaulted to `Add to Cart`] | `In Cart` [showing an overlaid count badge `N` on the `ShoppingCart` icon when `N > 0`, omitted when `0`, instead of `In Cart (N)`]; `In Cart`: `Scan` [defaulted to `Add to Cart`] | `Finish & Print` [or `Finish Shopping`]; `Put Away`: `Set Location` | `Done`), restoring the default pure-action dock when leaving `/shopping`. Both `GET /api/shopping` `counts.in_cart` (used by the sidebar `Shopping` badge as `to_buy + in_cart`) and the `List` tab mobile bottom dock `In Cart` icon badge SHALL count staged cart entries (`len(cart_items)`, matching the sum of the top `In Cart` tab header badges `Needs Details + Ready`) rather than summing unit quantities, while per-product `in_cart_quantity` and `captured` progress on `List` remain unit-based.

#### Scenario: Unified Shopping link and legacy redirects
- **WHEN** a user views the sidebar or navigates to `/?status=shopping_list` or `/shopping/42`
- **THEN** the sidebar shows one `Shopping` link with live counts and legacy URLs redirect cleanly to `/shopping`

#### Scenario: Mobile bottom dock adapts to the active Shopping tab without blocking navigation
- **WHEN** a user switches between `List`, `In Cart`, and `Put Away` on `/shopping` on a mobile viewport
- **THEN** the mobile bottom dock renders a 50/50 2-button grid (`grid-cols-2`) with indigo left (`Scan` opening `Add to Cart` on `List`/`In Cart`, `Set Location` on `Put Away`) and emerald/secondary right (`In Cart` with an overlaid `ShoppingCart` icon count badge when `N > 0` on `List`, `Finish & Print` on `In Cart`, `Done` on `Put Away`), hides duplicate top-right desktop `Scan to Cart` / `Set Location` / `Done` buttons on mobile, restores the default dock when navigating away, and never freezes tab or sidebar navigation
- **AND** tapping `Inventory` in the mobile top header returns to the user's last visited Inventory list URL with scroll position restored

#### Scenario: In Cart mobile bottom dock and sidebar counts match top In Cart header for multi-unit entries
- **WHEN** `In Cart` contains 1 staged entry with `quantity = 2` alongside 2 uncaptured items on `List`
- **THEN** `GET /api/shopping` reports `counts.in_cart = 1`, the mobile bottom dock `In Cart` tile on `List` renders label `"In Cart"` (without `(1)`) with `1` in its overlaid `ShoppingCart` icon badge matching the top `In Cart` tab header badge `1`, the sidebar `Shopping` badge shows `3` (`to_buy + in_cart`), and the `List` card continues displaying `2 in cart`
- **AND** when `In Cart` contains 1 `Needs Details` entry (`quantity = 2`) and 2 `Ready` entries (`quantity = 3` and `1`), the mobile bottom dock `In Cart` icon badge displays `3` matching the top `In Cart` split tab header (`1` | `2`) rather than summing unit quantities to `6`

## REMOVED Requirements

### Requirement: Responsive Edit Store and New Store bar controls
**Reason**: Inline `Edit Store` and `New Store` buttons on the Shopping `List` toolbar are replaced by a single compact gear button linking to the dedicated `/shopping/stores` Store Layouts management screen, allowing the `List` toolbar to mirror Inventory's single-row filter + create layout cleanly.
**Migration**: Users manage Store Layouts (create, edit, reorder aisles, exclude categories, delete) from `/shopping/stores` reached via the gear icon next to the Store selector on Shopping's `List` tab.
