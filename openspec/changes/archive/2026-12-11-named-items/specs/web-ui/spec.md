# Spec Delta

## ADDED Requirements

### Requirement: Item naming toggle on product form and item name display on location detail
`/products/new` and `/products/:id/edit` SHALL provide a **Name individual items** (`use_item_names`) toggle (omitted from `Scan → Purchase` inline product creation), `/locations/:id` SHALL display `item.name` alongside `product_name` when present, and Inventory list views (`In Stock`, `Due Soon`, `Overdue`, `All`) SHALL preserve one clean row per product without per-item subtitle clutter.

#### Scenario: Configuring use_item_names on New and Edit Product pages
- **WHEN** a user creates or edits a product on `/products/new` or `/products/:id/edit`, enables **Name individual items**, and saves
- **THEN** the UI sends `use_item_names: true` to `POST /api/products` or `PATCH /api/products/:id` and persists the setting

#### Scenario: Location detail displays named items
- **WHEN** a user views `/locations/:id` containing `"Leftovers"` items with `name = "Chicken Tortilla Soup"`
- **THEN** each item row displays `"Chicken Tortilla Soup"` alongside `"Leftovers"`

#### Scenario: Inventory list stays uncluttered while search surfaces named items
- **WHEN** `"Leftovers"` has 4 named items in stock and a user views `In Stock` / `Due Soon` / `Overdue`
- **THEN** `"Leftovers"` renders as a single clean product row with stock count `4` and soonest due date (without per-item subtitles)
- **AND** typing `"tortilla"` in the Inventory search box filters to `"Leftovers"`
