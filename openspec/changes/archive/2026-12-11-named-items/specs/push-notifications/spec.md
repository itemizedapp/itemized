# Spec Delta

## ADDED Requirements

### Requirement: Expiration digest includes expiring item names
When building the daily expiration digest, expiring items with a non-empty `items.name` SHALL be formatted as `<Product Name> (<Item Name>)` inside the notification text only, while unnamed items retain the plain product name and `product_name` remains unchanged across API responses.

#### Scenario: Expiring named item includes dish name in push digest
- **WHEN** `"Leftovers"` has an expiring item named `"Chicken Tortilla Soup"` and the daily expiration digest runs
- **THEN** the expiration notification preview includes `"Leftovers (Chicken Tortilla Soup)"`

#### Scenario: Multiple expiring named items under one product are listed individually
- **WHEN** `"Leftovers"` has expiring items named `"Chicken Tortilla Soup"` and `"Beef Chili"` alongside an unnamed product `"Milk, Whole"`
- **THEN** the expiration digest lists `"Leftovers (Chicken Tortilla Soup)"`, `"Leftovers (Beef Chili)"`, and `"Milk, Whole"`
