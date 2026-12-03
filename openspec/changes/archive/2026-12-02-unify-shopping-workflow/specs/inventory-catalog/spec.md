# Spec Delta

## MODIFIED Requirements

### Requirement: Household-shared pending shopping-list purchases
The system SHALL store household-shared cart/pending purchases in the unified `shopping_cart_items` table (`product_id`, optional `variant_id`, positive `quantity`, optional `purchased_on_date`, optional `due_on_date`, `going_to_freezer`, `notes`, `label_print_mode`, `details_confirmed`, nullable `added_by_user_id`, timestamps). Multiple rows MAY exist per product; `/api/shopping-list` SHALL sum `pending_quantity` across a product's rows. Check-off via `/api/shopping-list` sets `details_confirmed = 0` without creating inventory items.

#### Scenario: Checked-off purchase is shared pending state only
- **WHEN** one household user or integration checks off a product via `PUT /api/shopping-list/{id}` and another household user reads `/api/shopping-list` or `/shopping`
- **THEN** both users see the same pending/in-cart quantity (`details_confirmed = false`) and checked state, while no inventory items or guessed due dates have been created

#### Scenario: Multiple cart rows for a product aggregate into pending_quantity
- **WHEN** a product has two `shopping_cart_items` rows with quantities `1` and `2`
- **THEN** `GET /api/shopping-list` reports `pending_quantity: 3` and `checked: true` for that product

#### Scenario: Pending state follows product and user lifecycles
- **WHEN** a product with `shopping_cart_items` rows is deleted, or its adding user is deleted
- **THEN** the cart rows are deleted with the product, or retained with a null `added_by_user_id` when only the user is deleted

### Requirement: Idempotent shopping-list check-off
`PUT /api/shopping-list/{id}` SHALL require boolean `checked`. For `true` without existing cart rows, it SHALL insert a `details_confirmed = 0` row using supplied quantity (or `max(base_need, 1)`), supplied purchase date (or today UTC), and product defaults. With existing row(s), it SHALL update only supplied fields without incrementing on retries and no-op when neither is supplied. Quantity SHALL be 1–500 and dates `YYYY-MM-DD`. Successful mutations SHALL broadcast on `/api/shopping/events`.

#### Scenario: Low-stock check-off defaults to full needed quantity
- **WHEN** a non-manual product has minimum 5, stock 2, no cart rows, and receives `{"checked":true}`
- **THEN** the server records a `details_confirmed = 0` cart row with quantity 3 and today's UTC purchase date without creating inventory

#### Scenario: Repeated Home Assistant retries do not inflate pending quantity
- **WHEN** the same check-off request is retried after cart state exists, with or without an explicit quantity or purchase date
- **THEN** only supplied fields are updated to the requested values, quantity is never incremented by the retry, and an empty update leaves existing row(s) unchanged

#### Scenario: Explicit partial purchase quantity and date
- **WHEN** a client checks off with `{"checked":true,"quantity":2,"purchased_on_date":"2026-11-30"}`
- **THEN** the response reports pending quantity 2 and that purchase date, regardless of a larger full needed quantity

#### Scenario: Invalid check-off input is rejected
- **WHEN** the product does not exist, `checked` is absent or non-boolean, quantity is outside 1–500 or non-integral, or the purchase date is malformed
- **THEN** the server returns respectively HTTP 404 or 422 and does not create or modify cart state

### Requirement: Shopping-list uncheck preserves derived membership
A `PUT /api/shopping-list/{id}` request with `checked:false` SHALL delete all `shopping_cart_items` rows for that product without clearing the manual flag, broadcast on `/api/shopping/events`, and return the refreshed item. Unchecking SHALL be idempotent and recompute on-list state from the remaining manual and low-stock conditions.

#### Scenario: Pending-only item leaves the list on uncheck
- **WHEN** a cart-only product is unchecked
- **THEN** its cart rows are removed and the returned item has `on_shopping_list:false`, `checked:false`, zero pending quantity, and null reason

#### Scenario: Manual or low-stock item remains listed on uncheck
- **WHEN** a manual or low-stock product with cart rows is unchecked
- **THEN** only cart state is removed, and the response remains on the list with the applicable manual or low-stock reason

### Requirement: Idempotent shopping-list removal
`DELETE /api/shopping-list/{id}` SHALL atomically delete all `shopping_cart_items` rows for that product and clear the manual flag, broadcast on `/api/shopping/events`, and return HTTP 200 with `ok:true` even when neither existed. It SHALL return `still_on_list` recomputed afterward and `reason:"low_stock"` or null; an unknown product SHALL return 404.

#### Scenario: Removing manual-only or pending-only membership
- **WHEN** a product with no low-stock shortage is removed, whether its membership was manual, in cart, or both
- **THEN** manual and cart state are cleared and the response has `still_on_list:false` and `reason:null`

#### Scenario: Low stock survives removal
- **WHEN** a manually pinned low-stock product is removed
- **THEN** its manual flag and cart rows are cleared but the response has `still_on_list:true` and `reason:"low_stock"`

#### Scenario: Removal retries and unknown products
- **WHEN** removal is repeated for an existing product, or requested for an unknown product ID
- **THEN** the retry returns the same successful derived result without error, while the unknown ID returns HTTP 404

### Requirement: Non-idempotent pending purchase put-away
`POST /api/shopping-list/{id}/put-away` SHALL require positive total `shopping_cart_items` quantity for that product or return HTTP 409 with `{"error":"no pending quantity to put away"}`. Quantity SHALL default to total cart units and be within 1–total. One transaction SHALL create those real items, decrement/delete the product's cart rows (`details_confirmed ASC, id ASC`), clear the manual flag, and broadcast on `/api/shopping/events`.

#### Scenario: Full put-away creates inventory once
- **WHEN** a product has cart quantity 2 and a client puts away the default quantity
- **THEN** exactly 2 real items are created, its cart rows are deleted, the manual flag is cleared, and the response reports zero remaining pending quantity

#### Scenario: Repeated put-away cannot duplicate inventory
- **WHEN** a client retries put-away after cart rows were fully consumed, or calls it for a product with no cart rows
- **THEN** the server returns HTTP 409 with the specified error and creates no additional items

#### Scenario: Partial put-away leaves a precise remainder
- **WHEN** total cart quantity is 2 and the client puts away quantity 1
- **THEN** one item is created, remaining cart quantity is 1, the manual flag is cleared, and `remaining_pending_quantity` is 1
