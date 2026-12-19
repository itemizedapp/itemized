## ADDED Requirements

### Requirement: Per-item measurement entry, editing, and display on product detail
`/products/:id` SHALL display an item measurement input (unit pre-filled from product default) and `Unit` price mode in **Add Item** when `product.use_item_measurements` is `true`, show them in **Edit Item** when enabled or when an item has a measurement, and display each item's measurement in `Items in Stock` and `Consumed History`.

#### Scenario: Add Item shows per-item measurement defaulted to product unit and Unit price mode
- **WHEN** a user opens **Add Item** on `/products/:id` for a product with `use_item_measurements: true` and default unit `lb`
- **THEN** the per-item measurement input opens with unit `lb`, price mode defaults to `Unit` (`Unit Price (USD / lb)`), entering `1.44` and `1.99` previews `= $2.87`, and submitting sends `weight_value: 1.44`, `weight_unit: "lb"`, and `price_cents: 287`

#### Scenario: Edit Item preserves saved price in Each mode and allows editing or clearing item measurement
- **WHEN** an item has `weight_value = 1.44, weight_unit = "lb"` and `price_cents = 287` and the user opens **Edit Item**
- **THEN** **Edit Item** pre-fills `1.44 lb`, opens price in `Each` mode showing `"2.87"`, offers `Unit` mode to recalculate from a per-unit rate, and allows updating or clearing the measurement via `PATCH /api/items/:id` (or `POST /api/items/bulk`)

#### Scenario: Items in Stock and Consumed History display item measurements
- **WHEN** a product has active or recently consumed items with per-item measurements (e.g., `1.44 lb`)
- **THEN** `Items in Stock` (mobile cards and desktop table) and `Consumed History` display `1.44 lb` on those items
