## MODIFIED Requirements

### Requirement: Quantity-aware receipt price extraction
Receipt parsing SHALL supply each cart item's `use_item_measurements` flag, product default unit, and staged measurement in the LLM context, SHALL copy `quantity` only when explicitly printed as a discrete unit count, and SHALL NOT infer `quantity` from the cart or from decimal weight/volume/length/count measurements. For weighed or measured receipt lines (such as `ROMA TOMATOES 1.44 LB @ 1.99/LB 2.87`), receipt parsing SHALL extract optional `measurement_value` (positive float) and `measurement_unit` (normalized to a supported measurement unit), keeping `quantity: null` and `total_price_cents: 287` (`item_price_cents: null`). With no printed quantity, a single price SHALL be treated as `total_price_cents` with null `quantity` and `item_price_cents`; only explicit per-item prices populate `item_price_cents`. The review UI SHALL default quantity-absent rows to **Total** and rows with a printed discrete quantity or explicit item price to **Each**.

#### Scenario: Single price with no printed quantity defaults to line total
- **WHEN** a receipt line reads `571542 LEMON JUICE 9.99` with no printed quantity and the matching cart row has quantity 2
- **THEN** the parsed line has `quantity: null`, `total_price_cents: 999`, and `item_price_cents: null`, the review row defaults to **Total** showing `9.99`, and applying it stores `500` as the cart row's per-item price

#### Scenario: Weighed receipt line extracts measurement without setting quantity
- **WHEN** a receipt line reads `ROMA TOMATOES 1.44 LB @ 1.99/LB 2.87` for a cart item with `use_item_measurements: true`
- **THEN** the parsed line carries `measurement_value: 1.44`, `measurement_unit: "lb"`, `quantity: null`, `total_price_cents: 287`, and `item_price_cents: null`, and the review row pre-fills `1.44 lb` alongside `2.87` in **Total** mode

#### Scenario: Explicit receipt quantity supports each pricing
- **WHEN** a receipt line prints a quantity, such as `2x LEMON JUICE 4.99 9.98`
- **THEN** the parsed line carries that printed quantity and may include the explicit per-item price so the review row can default to **Each**

### Requirement: Strict validation and unmatched receipt line preservation
The backend SHALL validate extracted receipt fields against household data before returning the preview: clearing invalid `matched_store_id` or `cart_item_id` values to `null`, ignoring negative minor-unit prices, validating or clearing non-positive or unknown `measurement_value` / `measurement_unit` pairs (normalizing common aliases such as `LB`/`lbs` -> `lb` and `OZ` -> `oz`), validating `YYYY-MM-DD` `receipt_date`, and computing deterministic `unmatched_line_indices` without auto-creating products, variants, or inventory items.

#### Scenario: Hallucinated store or cart item IDs are discarded safely
- **WHEN** the LLM returns a `matched_store_id` or line-item `cart_item_id` that does not belong to the household's Stores or current `In Cart` rows
- **THEN** the server resets that invalid ID to `null` (and marks the line index as unmatched) instead of propagating an invalid reference or creating new catalog records

#### Scenario: Invalid or unknown extracted receipt measurement is cleared safely
- **WHEN** the LLM returns `measurement_value: -2` or `measurement_unit: "bushel"` on a receipt line
- **THEN** the server clears both `measurement_value` and `measurement_unit` to `null` on that preview line without failing the response

#### Scenario: Unmatched receipt lines are preserved for manual reassignment
- **WHEN** the LLM extracts a receipt line item whose `cart_item_id` is `null` or invalid
- **THEN** the response includes that line in `lines` and lists its index in `unmatched_line_indices` so the user can assign it manually in the UI

### Requirement: Atomic batch application of reviewed receipt prices
`POST /api/shopping/cart/apply-receipt` SHALL atomically update `store_id`, `item_price_cents`, and optional per-item measurement fields on the reviewed `shopping_cart_items` rows in a single database transaction, rejecting negative prices, invalid/incomplete/non-positive measurements, or unknown `store_id` values with HTTP 422, preserving `details_confirmed`, broadcasting one `/api/shopping/events` refresh, and returning the updated shopping state.

#### Scenario: Applying reviewed store and per-unit prices to cart items
- **WHEN** a client submits `store_id = 3` and two cart item updates (`item_price_cents = 499` and `item_price_cents = 249`) to `POST /api/shopping/cart/apply-receipt`
- **THEN** all listed cart rows persist `store_id = 3` and their reviewed `item_price_cents` in one transaction without changing `details_confirmed`, one SSE update is broadcast, and HTTP 200 returns the updated `ShoppingState`

#### Scenario: Applying reviewed per-item measurements alongside receipt prices
- **WHEN** a client submits `store_id = 3` and a cart item update (`item_price_cents = 287, weight_value = 1.44, weight_unit = "lb"`) alongside an update omitting measurement fields to `POST /api/shopping/cart/apply-receipt`
- **THEN** the measured cart row persists `weight_value = 1.44, weight_unit = "lb"`, and `item_price_cents = 287`, while the other row retains its existing measurement fields in the same atomic transaction

#### Scenario: Invalid store or negative price rolls back atomically
- **WHEN** a `POST /api/shopping/cart/apply-receipt` payload includes an unknown `store_id`, an invalid measurement, or a negative `item_price_cents`
- **THEN** the server rejects the request with HTTP 422 Unprocessable Entity and leaves all `shopping_cart_items` rows unchanged

### Requirement: Reviewable receipt-to-cart assignment UI
The `ReceiptMatchModal` workflow SHALL let users attach or capture 1–4 downscaled receipt photos, inspect the parsed store (pre-matched `StoreSelect` with inline quick-create), review matched cart items with selection checkboxes, confidence badges, line reassignment, arithmetic-enabled `Each` | `Total` price inputs (adding `Unit` when `use_item_measurements` is enabled or a measurement is present), and editable per-item measurement fields (pre-filled from extracted `measurement_value` / `measurement_unit` or defaulted to the product's default unit for `use_item_measurements` items), and expand unmatched lines to assign missed matches manually. Price mode SHALL default to **Total** when the parsed line has no printed quantity and to **Each** when a printed quantity or explicit item price is present. When a receipt line carries `discount_cents > 0`, the matched review row SHALL display an `Includes -<formatted amount> discount` indicator alongside the pre-filled net price and unmatched lines SHALL display `(-<formatted amount> discount)`. The modal title SHALL display a visible **Beta** badge.

#### Scenario: Reviewing and editing parsed prices and reassigning an unmatched line
- **WHEN** receipt parsing returns a matched store, matched cart rows, and one unmatched receipt line item
- **THEN** the review table pre-selects valid matches, allows editing prices with math expressions and `Each` | `Total` mode, and allows assigning the unmatched receipt line to a cart item before clicking **Apply Prices**

#### Scenario: Reviewing and editing extracted measurements and Unit price on weighed lines
- **WHEN** receipt parsing returns a weighed line (`1.44 lb`, `total_price_cents: 287`) matched to a `"Tomatoes, Roma"` cart item
- **THEN** the review row pre-fills `1.44 lb` alongside `2.87` in **Total** mode and allows editing the measurement or switching to **Unit** mode (`USD / lb`)

#### Scenario: Discounted receipt lines display applied discount during review
- **WHEN** receipt parsing returns a matched line with `total_price_cents: 1299`, `discount_cents: 500`, and `quantity: null` (and/or an unmatched discounted line)
- **THEN** the matched row pre-fills `12.99` in **Total** mode and displays `Includes -$5.00 discount`, and any unmatched discounted line displays `(-$5.00 discount)`

#### Scenario: Applying selected prices updates In Cart without leaving modal artifacts
- **WHEN** the user reviews assignments and clicks **Apply Prices**
- **THEN** the client calls `POST /api/shopping/cart/apply-receipt` (including any reviewed measurements), refreshes `/shopping` `In Cart` cards with the assigned store, item prices, and measurements, and closes the modal
