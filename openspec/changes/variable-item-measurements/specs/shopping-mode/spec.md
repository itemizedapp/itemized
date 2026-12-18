## MODIFIED Requirements

### Requirement: Checkout commit propagates store and price to created items
`POST /api/shopping/cart/commit` SHALL copy each cart entry's `store_id`, `item_price_cents`, and per-item measurement fields (`volume_value`/`volume_unit`, `weight_value`/`weight_unit`, `length_value`/`length_unit`, `count_value`/`count_unit`) onto every physical `items` row created for that entry (`store_id`, `price_cents`, and item measurement fields).

#### Scenario: Multi-unit cart entry commits individual items with store and unit price
- **WHEN** a cart entry has `quantity = 3`, `store_id = 3`, `item_price_cents = 249`, and `weight_value = 1.5, weight_unit = "lb"`, and the user runs `POST /api/shopping/cart/commit`
- **THEN** all 3 created `items` rows have `store_id = 3`, `price_cents = 249`, `weight_value = 1.5`, and `weight_unit = "lb"`

### Requirement: Optional store and unit price staging in Shopping Mode
Each `shopping_cart_items` entry SHALL support optional `store_id`, `item_price_cents` (persisting the per-item price), and optional single per-item measurement (`volume_value`/`volume_unit`, `weight_value`/`weight_unit`, `length_value`/`length_unit`, `count_value`/`count_unit`). Selecting a Store in the `/shopping` store bar SHALL pre-fill `store_id` on `Quick +N` and `Add to Cart` actions, while `All Stores` leaves it unset. `Add to Cart`, `Add Details`, and `Edit` forms SHALL label per-item entry as **`Item Price`** (`Each`) and multi-quantity entry as **`Total Price`** (`Total`), provide **`Unit`** (`Unit Price`) alongside them when `use_item_measurements` is enabled (or when editing a cart entry with a measurement, defaulting new variable-measurement cart additions to `Unit` with the unit pre-filled from the product's default unit and opening existing priced entries in `Each`), support selecting or quick-creating a Store, editing or clearing price using arithmetic expressions, dividing `Total Price` by `quantity` when `Total` is selected, and multiplying `Unit` price by the entered measurement when `Unit` is selected, while `In Cart` and `Put Away` cards SHALL display recorded store, item price, and per-item measurement metadata.

#### Scenario: Quick +N inherits active store from Shopping bar
- **WHEN** `"Trader Joe's"` (`id = 3`) is selected in the `/shopping` store bar and a user clicks **`Quick +1`** on a `List` item
- **THEN** the client sends `POST /api/shopping/cart` with `store_id: 3`, and the resulting `In Cart` card displays `"Trader Joe's"`

#### Scenario: Staging or enriching cart item with store and unit price
- **WHEN** a user edits a cart item in `Add Details` or `Add to Cart`, selects store `"Costco"`, enters `"6.99"` in `Item Price`, and saves
- **THEN** `PATCH /api/shopping/cart/{cartItemId}` (or `POST /api/shopping/cart`) persists `store_id` and `item_price_cents = 699` and broadcasts the update via `/api/shopping/events`

#### Scenario: Staging a variable-measurement cart item using Unit price mode
- **WHEN** a user adds or enriches a `use_item_measurements = true` product (`default weight_unit = "lb"`) in `Add to Cart` or `Add Details`, enters `1.44` in the pre-filled `lb` measurement field, enters `"1.99"` in `Unit` mode, and saves
- **THEN** `POST /api/shopping/cart` (or `PATCH /api/shopping/cart/{cartItemId}`) persists `weight_value = 1.44`, `weight_unit = "lb"`, and `item_price_cents = 287`, and the `In Cart` (and post-commit `Put Away`) card displays `1.44 lb` alongside `$2.87`

#### Scenario: Staging multi-pack cart item using Total price mode
- **WHEN** a user sets `quantity = 3` in `Add to Cart` or `Add Details`, toggles price mode from `Each` to `Total` (updating the field label to `Total Price`), enters `"9.99"`, and saves
- **THEN** the form displays `"= $3.33 each (÷ 3)"` and persists `item_price_cents = 333` via `POST /api/shopping/cart` or `PATCH /api/shopping/cart/{cartItemId}`

#### Scenario: Inline store quick-create from purchase or cart form
- **WHEN** a user types a new store name (e.g., `"Aldi"`) via the inline store creation option inside `Add to Cart` or `Add Details`
- **THEN** the application creates the store via `POST /api/store-layouts` and immediately selects it on the form without discarding entered item fields
