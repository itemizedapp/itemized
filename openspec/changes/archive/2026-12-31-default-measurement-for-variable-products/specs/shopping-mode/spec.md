# Spec Delta

## MODIFIED Requirements

### Requirement: Optional store and unit price staging in Shopping Mode
Each `shopping_cart_items` entry SHALL support optional `store_id`, `item_price_cents` (persisting the per-item price), and optional single per-item measurement (`volume_value`/`volume_unit`, `weight_value`/`weight_unit`, `length_value`/`length_unit`, `count_value`/`count_unit`). Selecting a Store in the `/shopping` store bar SHALL pre-fill `store_id` on `Quick +N` and `Add to Cart` actions, while `All Stores` leaves it unset. `Add to Cart`, `Add Details`, and `Edit` forms SHALL label per-item entry as **`Item Price`** (`Each`) and multi-quantity entry as **`Total Price`** (`Total`), provide **`Unit`** (`Unit Price`) alongside them when `use_item_measurements` is enabled (or when editing a cart entry with a measurement, defaulting new variable-measurement cart additions to `Unit` with the unit pre-filled from the product's default unit and opening existing priced entries in `Each`), support selecting or quick-creating a Store, editing or clearing price using arithmetic expressions, dividing `Total Price` by `quantity` when `Total` is selected, and multiplying `Unit` price by the entered measurement when `Unit` is selected, while `In Cart` and `Put Away` cards SHALL display recorded store, item price, and per-item measurement metadata. Inside `CartReviewModal` (`Add to Cart`, `Add Details`, `Edit`), when `use_item_measurements` is `true` and the cart entry has no staged item measurement and the user has not manually edited `Item Measurement`, selecting or scanning a measured variant, opening a cart entry that already references a measured `variant_id`, or entering/classifying a positive inline variant measurement SHALL pre-fill `Item Measurement` with that measurement (reverting to the product's default unit when switching to an unmeasured variant or clearing selection). Advancing through a multi-item cart review queue from a measured entry to an unmeasured `use_item_measurements = true` entry SHALL reliably pre-fill the new entry's `Item Measurement` with its product's default unit (and `Unit` price mode when unpriced) without retaining or being blocked by the prior entry's measurement state. When `use_item_measurements` is `true` and `variantId` is unset (or cleared), inline `Variant Measurement` in `CartReviewModal` SHALL be seeded with the product's default type and unit (empty numeric value) without falsely triggering inline variant creation or required variant custom-field validation. Already-staged item measurements on existing cart entries and manual edits to `Item Measurement` SHALL be preserved, and products with `use_item_measurements = false` SHALL NOT have `Item Measurement` populated from variants.

#### Scenario: Quick +N inherits active store from Shopping bar
- **WHEN** `"Trader Joe's"` (`id = 3`) is selected in the `/shopping` store bar and a user clicks **`Quick +1`** on a `List` item
- **THEN** the client sends `POST /api/shopping/cart` with `store_id: 3`, and the resulting `In Cart` card displays `"Trader Joe's"`

#### Scenario: Staging or enriching cart item with store and unit price
- **WHEN** a user edits a cart item in `Add Details` or `Add to Cart`, selects store `"Costco"`, enters `"6.99"` in `Item Price`, and saves
- **THEN** `PATCH /api/shopping/cart/{cartItemId}` (or `POST /api/shopping/cart`) persists `store_id` and `item_price_cents = 699` and broadcasts the update via `/api/shopping/events`

#### Scenario: Staging a variable-measurement cart item using Unit price mode
- **WHEN** a user adds or enriches a `use_item_measurements = true` product (`default weight_unit = "lb"`) in `Add to Cart` or `Add Details`, enters `1.44` in the pre-filled `lb` measurement field, enters `"1.99"` in `Unit` mode, and saves
- **THEN** `POST /api/shopping/cart` (or `PATCH /api/shopping/cart/{cartItemId}`) persists `weight_value = 1.44`, `weight_unit = "lb"`, and `item_price_cents = 287`, and the `In Cart` (and post-commit `Put Away`) card displays `1.44 lb` alongside `$2.87`

#### Scenario: Selecting or scanning a measured variant in CartReviewModal pre-fills Item Measurement
- **WHEN** a user adds or enriches a `use_item_measurements = true` product (default unit `ml`) in `Add to Cart` or `Add Details` and selects or scans a variant with measurement `750 ml` (with no staged item measurement)
- **THEN** `Item Measurement` is immediately pre-filled with `750 ml` and supports entering a price in `Unit` mode without re-typing `750`

#### Scenario: Opening Add Details or Edit preserves an already-staged item measurement
- **WHEN** a user opens `Add Details` or `Edit` for a cart entry that references a `750 ml` variant and already has a staged item measurement of `700 ml`
- **THEN** `Item Measurement` keeps `700 ml` and is not overwritten by the variant's `750 ml` measurement

#### Scenario: Opening Add Details for a cart entry with a measured variant and no staged measurement pre-fills from variant
- **WHEN** a user opens `Add Details` for a `use_item_measurements = true` cart entry that has `variant_id` pointing to a `750 ml` variant and no staged item measurement
- **THEN** `Item Measurement` is pre-filled with `750 ml` once variant details are loaded

#### Scenario: Multi-item cart review queue pre-fills default unit after a measured item
- **WHEN** a user steps in `CartReviewModal`'s review queue from a cart entry that has a staged measurement (such as `500 ml`) to a second unpriced, unmeasured cart entry whose product has `use_item_measurements = true` and default unit `Weight / kg`
- **THEN** the second entry's `Item Measurement` is pre-filled with type `weight`, unit `kg`, and an empty numeric value, and its price mode defaults to `Unit`

#### Scenario: Inline Variant Measurement in CartReviewModal pre-fills default unit without falsely creating a variant
- **WHEN** a user opens `CartReviewModal` for a `use_item_measurements = true` product with default unit `Weight / kg` and no selected variant (or clears the variant selector)
- **THEN** inline `Variant Measurement` is pre-filled with type `weight`, unit `kg`, and an empty numeric value
- **AND** saving without entering a variant name, barcode, or positive variant measurement does not trigger inline variant creation or required variant custom-field validation

#### Scenario: Switching to unmeasured variant reverts to product default unit and fixed-measurement products are unaffected
- **WHEN** a user in `CartReviewModal` for a `use_item_measurements = true` product (default unit `ml`) switches from a `750 ml` variant to an unmeasured variant or clears selection without manually editing `Item Measurement`
- **THEN** `Item Measurement` reverts to `ml` with an empty numeric value
- **AND** when `use_item_measurements = false`, selecting or scanning a measured variant does not populate `Item Measurement` or reveal per-item measurement inputs

#### Scenario: Staging multi-pack cart item using Total price mode
- **WHEN** a user sets `quantity = 3` in `Add to Cart` or `Add Details`, toggles price mode from `Each` to `Total` (updating the field label to `Total Price`), enters `"9.99"`, and saves
- **THEN** the form displays `"= $3.33 each (÷ 3)"` and persists `item_price_cents = 333` via `POST /api/shopping/cart` or `PATCH /api/shopping/cart/{cartItemId}`

#### Scenario: Inline store quick-create from purchase or cart form
- **WHEN** a user types a new store name (e.g., `"Aldi"`) via the inline store creation option inside `Add to Cart` or `Add Details`
- **THEN** the application creates the store via `POST /api/store-layouts` and immediately selects it on the form without discarding entered item fields
