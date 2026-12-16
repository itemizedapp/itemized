# Spec Delta

## MODIFIED Requirements

### Requirement: Optional store and unit price staging in Shopping Mode
Each `shopping_cart_items` entry SHALL support optional `store_id` and `item_price_cents` (persisting the per-item price). Selecting a Store in the `/shopping` store bar SHALL pre-fill `store_id` on `Quick +N` and `Add to Cart` actions, while `All Stores` leaves it unset. `Add to Cart`, `Add Details`, and `Edit` forms SHALL label per-item entry as **`Item Price`** (`Each`) and multi-quantity entry as **`Total Price`** (`Total`), support selecting or quick-creating a Store, editing or clearing price using arithmetic expressions, and dividing `Total Price` by `quantity` when `Total` is selected, while `In Cart` cards SHALL display recorded store and item price metadata.

#### Scenario: Quick +N inherits active store from Shopping bar
- **WHEN** `"Trader Joe's"` (`id = 3`) is selected in the `/shopping` store bar and a user clicks **`Quick +1`** on a `List` item
- **THEN** the client sends `POST /api/shopping/cart` with `store_id: 3`, and the resulting `In Cart` card displays `"Trader Joe's"`

#### Scenario: Staging or enriching cart item with store and unit price
- **WHEN** a user edits a cart item in `Add Details` or `Add to Cart`, selects store `"Costco"`, enters `"6.99"` in `Item Price`, and saves
- **THEN** `PATCH /api/shopping/cart/{cartItemId}` (or `POST /api/shopping/cart`) persists `store_id` and `item_price_cents = 699` and broadcasts the update via `/api/shopping/events`

#### Scenario: Staging multi-pack cart item using Total price mode
- **WHEN** a user sets `quantity = 3` in `Add to Cart` or `Add Details`, toggles price mode from `Each` to `Total` (updating the field label to `Total Price`), enters `"9.99"`, and saves
- **THEN** the form displays `"= $3.33 each (÷ 3)"` and persists `item_price_cents = 333` via `POST /api/shopping/cart` or `PATCH /api/shopping/cart/{cartItemId}`

#### Scenario: Inline store quick-create from purchase or cart form
- **WHEN** a user types a new store name (e.g., `"Aldi"`) via the inline store creation option inside `Add to Cart` or `Add Details`
- **THEN** the application creates the store via `POST /api/store-layouts` and immediately selects it on the form without discarding entered item fields

### Requirement: Checkout commit propagates store and price to created items
`POST /api/shopping/cart/commit` SHALL copy each cart entry's `store_id` and `item_price_cents` onto every physical `items` row created for that entry (`store_id` and `price_cents`).

#### Scenario: Multi-unit cart entry commits individual items with store and unit price
- **WHEN** a cart entry has `quantity = 3`, `store_id = 3`, and `item_price_cents = 249` and the user runs `POST /api/shopping/cart/commit`
- **THEN** all 3 created `items` rows have `store_id = 3` and `price_cents = 249`
