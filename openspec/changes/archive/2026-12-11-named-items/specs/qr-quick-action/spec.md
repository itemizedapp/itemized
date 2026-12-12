# Spec Delta

## ADDED Requirements

### Requirement: Display item name on QR quick-action screens
When an item has a non-empty `name`, `/go/i/:id`, `/go/p/:id`, and `/go/l/:id` SHALL display `item.name` alongside `product_name` so household members can distinguish individual containers at a glance.

#### Scenario: Item QR quick action shows item name alongside product name
- **WHEN** a user opens `/go/i/42` for an item of `"Leftovers"` with `name = "Chicken Tortilla Soup"`
- **THEN** the quick-action view displays `"Chicken Tortilla Soup"` prominently alongside `"Leftovers"`

#### Scenario: Product and Location QR lists show item names on rows
- **WHEN** a user opens `/go/p/:productId` or `/go/l/:locationId` containing `"Leftovers"` items named `"Beef Chili"` and `"Chicken Tortilla Soup"`
- **THEN** each item row displays its `name` alongside the product/location metadata
