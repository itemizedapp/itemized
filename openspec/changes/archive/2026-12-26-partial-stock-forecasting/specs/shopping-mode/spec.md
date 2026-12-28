# Spec Delta

## ADDED Requirements

### Requirement: Forecasted depletion replenishment badge on Shopping List cards
When a `/shopping` `List` item includes a `depletion_forecast` (and `reason` is `"depleting"`, or a tracked opened item is forecasted to run out within `replenish_lead_days`), `GET /api/shopping` SHALL return `depletion_forecast` (`estimated_remaining_percent`, `estimated_depletion_date`, `days_until_depletion`) and `List` cards SHALL render a concise replenishment indicator (e.g., `"Est. empty in 5d · ~20% left"`, or `"Est. empty today · ~0% left"` when `days_until_depletion <= 0`) alongside existing status badges. When a `depleting` item is cleared by an upward `remaining_percent` update (and is neither manual, quantity-overridden, nor physically low stock), connected `/shopping` clients SHALL remove it from `List` automatically upon receiving the SSE update.

#### Scenario: Depleting product displays forecast indicator on /shopping List card
- **WHEN** a tracked product is auto-added to `/shopping` because its opened item is forecasted to deplete in `5` days with `~20%` remaining
- **THEN** the `List` card renders the depletion indicator (`"Est. empty in 5d · ~20% left"`) and enforces `min_needed_quantity` equal to `projected_shortage`

#### Scenario: Raising remaining percentage removes depleting item from /shopping via SSE
- **WHEN** a user on `/products/:id` increases `remaining_percent` so the opened item's `estimated_depletion_date` moves past `today + replenish_lead_days`
- **THEN** the server broadcasts `shopping_updated` on `/api/shopping/events` and connected `/shopping` views immediately remove the product from `List` and decrement the `List` badge count

## MODIFIED Requirements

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
