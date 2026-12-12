# Spec Delta

## ADDED Requirements

### Requirement: Optional Item Name prompt in Purchase and display across scan workflows
In `Scan → Purchase`, the `use_item_names` toggle SHALL never appear when creating a product inline; when selecting an existing product with `use_item_names: true` in direct put-away mode, `Purchase` SHALL show an optional `Item Name` input without forcing entry. `Consume`, `Open`, `Transfer`, and `Audit` workflows SHALL display `item.name` alongside `product_name` in item candidate lists and confirmations when present.

#### Scenario: Purchase Create New Product omits use_item_names toggle
- **WHEN** a user enters inline Create New Product in `Scan → Purchase`
- **THEN** no `Name individual items` (`use_item_names`) checkbox is displayed

#### Scenario: Selecting an existing use_item_names product in Purchase prompts optional Item Name
- **WHEN** a user types `"Leftovers"` (`use_item_names: true`) in `Scan → Purchase` (`Put Away Immediately`)
- **THEN** an optional `Item Name` input appears on the Purchase form, submitting with `"Beef Chili"` persists `name: "Beef Chili"`, and submitting with it blank succeeds with `name: null`

#### Scenario: Normal products hide Item Name in Purchase
- **WHEN** a user selects a product with `use_item_names: false` in `Scan → Purchase`
- **THEN** no `Item Name` input is displayed

#### Scenario: Consume, Open, Transfer, and Audit display item names
- **WHEN** a user scans a product, barcode, or item QR for `"Leftovers"` items named `"Beef Chili"` and `"Chicken Soup"` in `Consume`, `Open`, `Transfer`, or `Audit` mode
- **THEN** candidate rows and scan confirmation banners display each item's `name` alongside `product_name`
