# shopping-list-auto-clear Specification

## Purpose

Ensures that purchasing items for a product automatically clears its manual shopping-list flag while keeping the product on the shopping list whenever its current stock remains below its configured minimum quantity.

## Requirements

### Requirement: Clear manual shopping-list flag on purchase
When one or more items are purchased or added for a product via `POST /api/workflows/purchase`, `POST /api/items`, `POST /api/shopping-list/{id}/put-away`, or unified Shopping cart commit (`POST /api/shopping/cart/commit`), the system SHALL clear `manually_added_to_shopping_list` (`false`) and `shopping_list_quantity` (`NULL`) and delete that product's `shopping_cart_items` rows within the same transaction, and SHALL broadcast an update on `/api/shopping/events`.

#### Scenario: Manually added product without minimum quantity leaves shopping list on purchase
- **WHEN** a product has `manually_added_to_shopping_list = true`, `shopping_list_quantity = 4`, and `minimum_value = null`, and 1 or more items are purchased for that product
- **THEN** `manually_added_to_shopping_list` becomes `false`, `shopping_list_quantity` becomes `NULL`, and `on_shopping_list` becomes `false`

#### Scenario: Manually added product with minimum quantity still unmet remains on shopping list
- **WHEN** a product has `manually_added_to_shopping_list = true`, `shopping_list_quantity = 4`, `minimum_value = 3`, and 1 item in stock, and 1 additional item is purchased (bringing stock to 2)
- **THEN** `manually_added_to_shopping_list` becomes `false` and `shopping_list_quantity` becomes `NULL`
- **AND** `on_shopping_list` remains `true` with `needed_quantity = 1` because `in_stock_count (2) < minimum_value (3)`

#### Scenario: Manually added product meeting minimum quantity on purchase leaves shopping list
- **WHEN** a product has `manually_added_to_shopping_list = true`, `shopping_list_quantity = 4`, `minimum_value = 3`, and 1 item in stock, and 2 items are purchased (bringing stock to 3)
- **THEN** `manually_added_to_shopping_list` becomes `false`, `shopping_list_quantity` becomes `NULL`, and `on_shopping_list` becomes `false`

#### Scenario: Bumped low-stock product resets custom quantity on purchase
- **WHEN** a product has `manually_added_to_shopping_list = false`, `minimum_value = 3`, `in_stock_count = 1`, and `shopping_list_quantity = 4`, and 2 items are committed via `POST /api/shopping/cart/commit` (bringing stock to 3)
- **THEN** `shopping_list_quantity` becomes `NULL` and `on_shopping_list` becomes `false`

#### Scenario: Direct item creation clears pending state atomically
- **WHEN** a product has `shopping_cart_items` row(s) and `shopping_list_quantity = 4`, and an authenticated client successfully creates one or more units through `POST /api/items`
- **THEN** the item insertion, manual-flag clear, `shopping_list_quantity` reset (`NULL`), and `shopping_cart_items` deletion commit together, leaving no stale cart or list override quantity

#### Scenario: Purchase workflow clears pending state atomically
- **WHEN** a product has `shopping_cart_items` row(s) and `shopping_list_quantity = 4`, and an authenticated client successfully purchases one or more units through `POST /api/workflows/purchase`
- **THEN** the item insertion, manual-flag clear, `shopping_list_quantity` reset (`NULL`), and `shopping_cart_items` deletion commit together, leaving no stale cart or list override quantity

#### Scenario: Shopping Mode commit clears pending state for every committed product
- **WHEN** `POST /api/shopping/cart/commit` commits one or more units for products in `shopping_cart_items`
- **THEN** each committed product's manual flag, `shopping_list_quantity` (`NULL`), and `shopping_cart_items` rows are cleared in the same transaction as its created items, including products appearing in multiple cart entries
