# Spec Delta

## ADDED Requirements

### Requirement: Item-level receipt discount and rebate folding
Receipt parsing SHALL capture item-level discounts, coupons, and instant savings in a positive minor-unit `discount_cents` field on the purchased item line (using pre-discount printed prices from the receipt and omitting separate item-level discount/rebate lines, while ignoring basket-level discounts). If the LLM emits a stray Costco-style `<promo> /<sku>` rebate line separately, the backend SHALL fold it into the nearest preceding line carrying `<sku>` without double-subtracting when that line already has `discount_cents > 0`, and drop the stray line. The backend SHALL deterministically subtract `discount_cents` from the line's gross price (clamped at zero), recompute `item_price_cents` when a printed `quantity` or explicit `item_price_cents` is present while preserving `item_price_cents: null` for quantity-absent single-price lines, and recompute `unmatched_line_indices` over the resulting lines.

#### Scenario: Costco instant savings rebate folded into parent line net price
- **WHEN** a receipt shows `1726089 KS HOUSE 17.99` followed by `0000406416 /1726089 5.00-` and the LLM returns one line for `1726089 KS HOUSE` with `total_price_cents: 1799`, `discount_cents: 500`, `quantity: null`, and `item_price_cents: null`
- **THEN** the returned preview contains one line with `total_price_cents: 1299`, `item_price_cents: null`, `discount_cents: 500`, and `unmatched_line_indices: []`

#### Scenario: Stray Costco SKU rebate line folded deterministically without double-subtraction
- **WHEN** the LLM emits `1726089 KS HOUSE` followed by a separate line `0000406416 /1726089` with `-500` or `500`
- **THEN** the backend folds `500` into `discount_cents` on `1726089 KS HOUSE`, nets its `total_price_cents` to `1299`, and removes the stray `/1726089` line (or drops a duplicate stray `/1726089` line without subtracting twice if the parent line already had `discount_cents: 500`)

#### Scenario: Multi-quantity line with item-level discount updates net total and item price
- **WHEN** a receipt line has `quantity: 2`, `item_price_cents: 499`, `total_price_cents: 998`, and `discount_cents: 100`
- **THEN** the backend sets `total_price_cents: 898`, `item_price_cents: 449`, and `discount_cents: 100`

#### Scenario: Discount exceeding line price clamps net price to zero
- **WHEN** a receipt line has `total_price_cents: 400` and `discount_cents: 500`
- **THEN** the backend clamps `total_price_cents` to `0` and `discount_cents` to `400`

#### Scenario: Basket-level discounts and non-rebate negative prices are not folded into arbitrary items
- **WHEN** a non-rebate line carries a negative price (such as `-5` on `BANANAS`) or an unassociated discount line has no matching item SKU
- **THEN** existing negative-price sanitization clears the negative price to `null` without subtracting from unrelated item lines

## MODIFIED Requirements

### Requirement: Reviewable receipt-to-cart assignment UI
The `ReceiptMatchModal` workflow SHALL let users attach or capture 1–4 downscaled receipt photos, inspect the parsed store (pre-matched `StoreSelect` with inline quick-create), review matched cart items with selection checkboxes, confidence badges, line reassignment, and arithmetic-enabled `Each` | `Total` price inputs, and expand unmatched lines to assign missed matches manually. Price mode SHALL default to **Total** when the parsed line has no printed quantity and to **Each** when a printed quantity or explicit item price is present. When a receipt line carries `discount_cents > 0`, the matched review row SHALL display an `Includes -<formatted amount> discount` indicator alongside the pre-filled net price and unmatched lines SHALL display `(-<formatted amount> discount)`. The modal title SHALL display a visible **Beta** badge.

#### Scenario: Reviewing and editing parsed prices and reassigning an unmatched line
- **WHEN** receipt parsing returns a matched store, matched cart rows, and one unmatched receipt line item
- **THEN** the review table pre-selects valid matches, allows editing prices with math expressions and `Each` | `Total` mode, and allows assigning the unmatched receipt line to a cart item before clicking **Apply Prices**

#### Scenario: Discounted receipt lines display applied discount during review
- **WHEN** receipt parsing returns a matched line with `total_price_cents: 1299`, `discount_cents: 500`, and `quantity: null` (and/or an unmatched discounted line)
- **THEN** the matched row pre-fills `12.99` in **Total** mode and displays `Includes -$5.00 discount`, and any unmatched discounted line displays `(-$5.00 discount)`

#### Scenario: Applying selected prices updates In Cart without leaving modal artifacts
- **WHEN** the user reviews assignments and clicks **Apply Prices**
- **THEN** the client calls `POST /api/shopping/cart/apply-receipt`, refreshes `/shopping` `In Cart` cards with the assigned store and item prices, and closes the modal
