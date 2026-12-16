# Spec Delta

## MODIFIED Requirements

### Requirement: Quantity-aware receipt price extraction
Receipt parsing SHALL copy `quantity` only when explicitly printed and SHALL NOT infer it from the cart. With no printed quantity, a single price SHALL be treated as `total_price_cents` with null `quantity` and `item_price_cents`; only explicit per-item prices populate `item_price_cents`. The review UI SHALL default quantity-absent rows to **Total** and rows with a printed quantity or explicit item price to **Each**.

#### Scenario: Single price with no printed quantity defaults to line total
- **WHEN** a receipt line reads `571542 LEMON JUICE 9.99` with no printed quantity and the matching cart row has quantity 2
- **THEN** the parsed line has `quantity: null`, `total_price_cents: 999`, and `item_price_cents: null`, the review row defaults to **Total** showing `9.99`, and applying it stores `500` as the cart row's per-item price

#### Scenario: Explicit receipt quantity supports each pricing
- **WHEN** a receipt line prints a quantity, such as `2x LEMON JUICE 4.99 9.98`
- **THEN** the parsed line carries that printed quantity and may include the explicit per-item price so the review row can default to **Each**

### Requirement: Atomic batch application of reviewed receipt prices
`POST /api/shopping/cart/apply-receipt` SHALL atomically update `store_id` and `item_price_cents` on the reviewed `shopping_cart_items` rows in a single database transaction, rejecting negative prices or unknown `store_id` values with HTTP 422, preserving `details_confirmed`, broadcasting one `/api/shopping/events` refresh, and returning the updated shopping state.

#### Scenario: Applying reviewed store and per-unit prices to cart items
- **WHEN** a client submits `store_id = 3` and two cart item updates (`item_price_cents = 499` and `item_price_cents = 249`) to `POST /api/shopping/cart/apply-receipt`
- **THEN** all listed cart rows persist `store_id = 3` and their reviewed `item_price_cents` in one transaction without changing `details_confirmed`, one SSE update is broadcast, and HTTP 200 returns the updated `ShoppingState`

#### Scenario: Invalid store or negative price rolls back atomically
- **WHEN** a `POST /api/shopping/cart/apply-receipt` payload includes an unknown `store_id` or a negative `item_price_cents`
- **THEN** the server rejects the request with HTTP 422 Unprocessable Entity and leaves all `shopping_cart_items` rows unchanged

### Requirement: Reviewable receipt-to-cart assignment UI
The `ReceiptMatchModal` workflow SHALL let users attach or capture 1–4 downscaled receipt photos, inspect the parsed store (pre-matched `StoreSelect` with inline quick-create), review matched cart items with selection checkboxes, confidence badges, line reassignment, and arithmetic-enabled `Each` | `Total` price inputs, and expand unmatched lines to assign missed matches manually. Price mode SHALL default to **Total** when the parsed line has no printed quantity and to **Each** when a printed quantity or explicit item price is present. The modal title SHALL display a visible **Beta** badge.

#### Scenario: Reviewing and editing parsed prices and reassigning an unmatched line
- **WHEN** receipt parsing returns a matched store, matched cart rows, and one unmatched receipt line item
- **THEN** the review table pre-selects valid matches, allows editing prices with math expressions and `Each` | `Total` mode, and allows assigning the unmatched receipt line to a cart item before clicking **Apply Prices**

#### Scenario: Applying selected prices updates In Cart without leaving modal artifacts
- **WHEN** the user reviews assignments and clicks **Apply Prices**
- **THEN** the client calls `POST /api/shopping/cart/apply-receipt`, refreshes `/shopping` `In Cart` cards with the assigned store and item prices, and closes the modal
