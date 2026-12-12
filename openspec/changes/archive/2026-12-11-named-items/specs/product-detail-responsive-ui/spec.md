# Spec Delta

## ADDED Requirements

### Requirement: Item Name entry and display on product detail
`/products/:id` SHALL display an optional `Item Name` input in **Add Item** when `product.use_item_names` is `true`, show `Item Name` in **Edit Item** when `product.use_item_names` is `true` or the item already has a saved `name`, hide it on normal products without named items, and display `item.name` prominently in `Items in Stock` (desktop table and mobile cards) and `Consumed History`.

#### Scenario: Add Item shows optional Item Name only when use_item_names is enabled
- **WHEN** a user opens **Add Item** on `/products/:id` for a product with `use_item_names: true`
- **THEN** an optional `Item Name` input is shown and submitting with or without a value succeeds
- **AND** when `use_item_names: false`, **Add Item** omits `Item Name`

#### Scenario: Edit Item supports editing or clearing existing item names
- **WHEN** an item has `name = "Beef Chili"` (even if `product.use_item_names` was later turned off) and the user opens **Edit Item**
- **THEN** `Item Name` is shown pre-filled with `"Beef Chili"`, allowing the user to update or clear it via `PATCH /api/items/:id`

#### Scenario: Items in Stock and Consumed History display item names
- **WHEN** a product has active or recently consumed items with `name` set
- **THEN** `Items in Stock` (mobile cards and desktop table) and `Consumed History` render each item's `name`
