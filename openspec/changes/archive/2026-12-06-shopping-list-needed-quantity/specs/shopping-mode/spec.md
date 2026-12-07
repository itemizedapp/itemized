# Spec Delta

## MODIFIED Requirements

### Requirement: Unified Shopping workspace with Store Layout view organizer
The system SHALL provide a single `/shopping` workspace organized into three independent, household-shared tabs (**`List`**, **`In Cart`**, **`Put Away`**) using `h-9` segmented tab buttons matching Inventory's mobile status pill height without requiring shopping sessions or trip creation. On the **`List`** tab only (placed directly below the workspace tabs, and hidden on `In Cart` and `Put Away`), a single-row `@container` toolbar matching Inventory's `min-h-[38px] rounded-xl` toolbar SHALL pair the Store selector (`All Stores` default zero-setup view plus saved Store Layouts, persisted via URL/`localStorage`), a gear control (`Manage Store Layouts` linking to `/shopping/stores`, collapsing to icon-only on narrow `< 540px` viewports), and the primary solid-indigo **`+ Add to List`** button (`Plus` icon, collapsing to icon-only on narrow `< 540px` viewports) without a duplicate desktop `Scan to Cart` button on `List`. On `List`, users SHALL be able to add products via inline **`+ Add to List`**, stage remaining needed units with defaults (`details_confirmed = false`) via an outlined secondary **`Quick +N`** button (where `N = max(1, needed_quantity - in_cart_quantity)`) calling `POST /api/shopping/cart`, open the upfront **`Add to Cart`** modal (`details_confirmed = true`) via the primary solid-indigo **`Add to Cart`** button on the right, temporarily hide items via an icon-only `Hide for now` button (`EyeOff`) aligned in every card's top-right header (without a separate `Trash2` remove icon) with undo in a collapsible `Hidden for now` section, or adjust each item's `needed_quantity` directly on the card via a cohesive `Need` stepper (`- [qty] +` matching `In Cart`'s `Ready` card stepper). `List` cards SHALL display read-only status/reason badges on the bottom-left—an amber `Min need N` badge (when `min_needed_quantity > 0`, with a tooltip showing `minimum_value` and `in_stock_count`) or a neutral `Manually added` badge (when `min_needed_quantity = 0`) alongside any `X in cart` badge—and place the `Need` stepper in the bottom-right action cluster immediately before `Quick +N` (when uncaptured) and `Add to Cart`, matching the right-aligned quantity stepper placement on `In Cart` `Ready` cards. On narrow mobile viewports (`< sm`), the bottom section SHALL stack into two wrap-safe rows—badges on the left paired with the right-aligned `Need` stepper on the upper row, and `Quick +N` / `Add to Cart` right-aligned on the lower row—so controls never overflow card bounds, while collapsing into a single horizontal bottom row on `sm+` viewports. Users SHALL be able to increase `needed_quantity` on any `List` card (including captured cards) and decrease it down to the low-stock replenishment floor (`max(0, minimum_value - in_stock_count)`), with `-` disabled at a positive floor and stepping a manual-only item (`floor = 0`) from `1` to `0` removing it from the list (clearing its manual flag, `shopping_list_quantity`, and staged `In Cart` entries). Once an item's cart quantity meets its `needed_quantity`, `List` SHALL keep it visible crossed off (`line-through`, muted emerald styling), keep the `Need` stepper visible and adjustable on the right so bumping `needed_quantity` above `in_cart_quantity` un-crosses the card and restores `Quick +N`, omit the `Quick +N` button while captured, and demote `Add to Cart` to secondary outlined styling. Across all three tabs, cards SHALL use consistent two-tier `rounded-2xl` bottom-aligned layouts, toolbar action buttons (`Add to List`, `Clear Cart`, `Reprint Labels`, and desktop workflow actions) SHALL share cohesive `min-h-[38px] rounded-xl` sizing/placement, status/error notifications SHALL use app-consistent floating bottom toasts, and empty states SHALL use dashed transparent placeholders (`border-dashed`, no card background) with **`Scan Item to Cart`** as the leftmost button on `List` and `In Cart`.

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
- **THEN** the `List` tab displays `Min need 3` and `1 in cart` on the bottom-left and the `Need` stepper set to `3` on the bottom-right ahead of outlined **`Quick +2`** and solid-indigo **`Add to Cart`**, keeping the product active
- **AND** clicking **`Quick +2`** sends `POST /api/shopping/cart` for `quantity = 2` with `details_confirmed = false` without overwriting existing cart entries
- **AND** once `in_cart_quantity` reaches `3`, the product's title is crossed off (`line-through`) with muted emerald card styling, keeps `Min need 3` and `3 in cart` on the left and the `Need` stepper visible at `3` on the right ahead of a secondary outlined `Add to Cart` action while hiding `Quick +N` and decrementing the `List` tab badge count

#### Scenario: Bumping needed quantity on a captured card un-crosses it
- **WHEN** a `List` card is captured (`needed_quantity = 2`, `in_cart_quantity = 2`, crossed off) and the user clicks `+` on its `Need` stepper
- **THEN** `needed_quantity` updates to `3`, the card un-crosses and returns to active styling, **`Quick +1`** reappears, and the `List` tab badge count increments by 1

#### Scenario: Primary Add to Cart on List opens upfront details modal
- **WHEN** a user clicks the primary **`Add to Cart`** button on an uncaptured `List` card with `Need 2` and `0 in cart`
- **THEN** the upfront `Add <Item> to Cart` modal opens with `Quantity` pre-filled to `2` (or `max(1, needed_quantity - in_cart_quantity)` when partially staged, or `1` when already captured) and submitting stages a `details_confirmed = true` entry directly in `Ready`

#### Scenario: Hiding and restoring an item for now
- **WHEN** a user clicks the icon-only `Hide for now` button on a product in `List`
- **THEN** it moves into a collapsible `Hidden for now` section without altering `manually_added_to_shopping_list` or `shopping_list_quantity`, and clicking `Restore` returns it to `List`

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
- **WHEN** the `List`, `In Cart`, or `Put Away` tab has no items to display
- **THEN** the placeholder container uses a dashed border (`border-dashed`) with no opaque background color
- **AND** `List` and `In Cart` place **`Scan Item to Cart`** as the leftmost action button (ahead of `Add to List` and `Browse List`, respectively)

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

## ADDED Requirements

### Requirement: Adjustable shopping list needed quantity
The system SHALL persist an optional `shopping_list_quantity` on products and expose `PATCH /api/shopping/list/{productId}` accepting `{ "needed_quantity": N }` (`0..500`), enforcing `N >= max(0, minimum_value - in_stock_count)` and broadcasting updates on `/api/shopping/events`.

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
