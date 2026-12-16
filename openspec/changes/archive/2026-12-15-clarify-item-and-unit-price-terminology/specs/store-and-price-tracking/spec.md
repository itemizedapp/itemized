# Spec Delta

## MODIFIED Requirements

### Requirement: Integer minor-unit price storage and validation
The system SHALL store prices as nullable non-negative integers in currency minor units (`item_price_cents` on `shopping_cart_items` and `price_cents` on `items`). Negative values or invalid non-integer inputs SHALL be rejected with HTTP 422 Unprocessable Entity. Explicit `null` SHALL clear an existing store or price field.

#### Scenario: Negative price is rejected
- **WHEN** a client submits `item_price_cents: -100` to `POST /api/shopping/cart` or `price_cents: -50` to `POST /api/items`, `PATCH /api/items/{id}`, or `POST /api/workflows/purchase`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity without mutating state

#### Scenario: Clearing store and price on an existing item
- **WHEN** a client sends `PATCH /api/items/{id}` with `{"store_id": null, "price_cents": null}`
- **THEN** the system clears both `store_id` and `price_cents` to `null` and returns HTTP 200 with the updated item

### Requirement: Price input math expressions and per-item vs. total entry
Frontend price inputs SHALL evaluate non-negative arithmetic expressions (`+`, `-`, `*`, `/`, `×`, `÷`, and parentheses) into integer minor units while continuing to reject negative values, division by zero, malformed expressions, and plain decimal inputs exceeding the currency's minor-unit precision. Purchase, cart, and item edit forms SHALL label per-item (`Each`) entry as **`Item Price`** and multi-quantity (`Total`) entry as **`Total Price`**, reserving **`Unit Price`** strictly for normalized per-measurement prices (`oz`, `100g`, `fl_oz`, `100ml`, `ft`, `m`, `ct`). Multi-quantity purchase and cart forms SHALL provide an `Each` | `Total` entry mode defaulting to `Each`, dividing entered total prices by `quantity` (rounded to the nearest minor unit) to produce per-item `item_price_cents` / `price_cents`.

#### Scenario: Evaluating arithmetic expressions in price input
- **WHEN** a user enters `"9.99 / 3"` or `"2.50 + 1.49"` in a USD `Item Price` or `Total Price` field and commits or blurs the input
- **THEN** the field resolves to `"3.33"` (`333` minor units) or `"3.99"` (`399` minor units), respectively

#### Scenario: Rejecting invalid or negative arithmetic in price input
- **WHEN** a user enters `"10 / 0"`, `"2 - 5"`, or `"1.234"` (USD) into a price field and submits
- **THEN** parsing returns `"invalid"` and form submission blocks with `"Enter a valid non-negative item price."` in `Each` mode or `"Enter a valid non-negative total price."` in `Total` mode rather than saving a negative or corrupted amount

#### Scenario: Entering total pack price and dividing by quantity
- **WHEN** a user sets `quantity = 3`, selects `Total` mode, enters `"9.99"` (or `"10.00"`), and submits
- **THEN** the UI previews the derived per-item price (`"= $3.33 each (÷ 3)"`) and persists `333` minor units as the per-item `item_price_cents` / `price_cents`

#### Scenario: Displaying Item Price and Total Price labels across entry modes
- **WHEN** a user opens a purchase, cart, or item edit form in `Each` mode (or single-item edit)
- **THEN** the price field displays `Item Price` (never `Unit Price`) with accessible name `"Item price"` (or `"Edit item price"` when editing existing items), and switching to `Total` mode updates the label to `Total Price` with accessible name `"Total price"` (or `"Edit total price"`)

### Requirement: Cross-store recent price comparison rules
Cross-store shopping deal hints SHALL compare each store's **most recent** priced `Item` purchase and emit `cheaper_store` only when savings are at least `10%`. Comparisons SHALL use normalized unit prices (`"unit_price"`) when both latest purchases share a canonical unit (including `ct`), raw `price_cents` (`"item_price"`) when neither has measurements, and SHALL be skipped when measurements are incomparable.

#### Scenario: Comparing different package sizes via normalized unit price
- **WHEN** Store A's latest purchase is a `16 oz` variant at `$4.00` (`$0.25 / oz`) and Store B's latest purchase is a `32 oz` variant at `$6.40` (`$0.20 / oz`, `20%` cheaper per `oz`)
- **THEN** the comparison evaluates `"unit_price"` and identifies Store B as `20%` cheaper even though its item price (`$6.40`) is higher

#### Scenario: Comparing different count pack sizes across stores via per-count unit price
- **WHEN** Store A's latest purchase is a `12 ct` variant at `$3.60` (`$0.30 / ct`) and Store B's latest purchase is an `18 ct` variant at `$4.50` (`$0.25 / ct`, `16.7%` cheaper per `ct`)
- **THEN** the comparison evaluates `"unit_price"` with `unit_price_unit: "ct"` and identifies Store B as cheaper even though its item price (`$4.50`) is higher

#### Scenario: Outdated historical sale does not trigger a false cheaper-store hint
- **WHEN** Store B had an older purchase at `$2.00` in January, a newer purchase at `$5.00` in November, and Store A's latest purchase is `$4.80` in December
- **THEN** Store B's latest price (`$5.00`) is compared against Store A (`$4.80`), so no cheaper-store nudge is emitted

#### Scenario: Incomparable measurements skip cross-store comparison
- **WHEN** Store A's latest purchase uses a variant with weight (`16 oz`) or count (`12 ct`) and Store B's latest purchase uses a variant with no measurement or a different dimension (such as `fl_oz` or `oz` vs `ct`)
- **THEN** the system skips cross-store comparison and omits `cheaper_store` instead of producing an inaccurate comparison
