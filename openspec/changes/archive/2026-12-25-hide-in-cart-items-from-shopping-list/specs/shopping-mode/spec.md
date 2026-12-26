# Spec Delta

## MODIFIED Requirements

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
