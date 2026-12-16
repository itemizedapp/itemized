## MODIFIED Requirements

### Requirement: Product search matches active named items
`GET /api/products?q=...` SHALL match non-barcode text queries against unconsumed in-stock items' `name` values in addition to product names, returning the parent product without mutating its `name` while ignoring consumed items' `name` values. For non-barcode text queries with matching active item names on a returned product, that `Product` SHALL include `matched_item_names` with distinct matched trimmed item names deduplicated case-insensitively and ordered by match relevance; otherwise it SHALL be omitted.

#### Scenario: Searching by active item name returns its parent product
- **WHEN** product `"Leftovers"` has an unconsumed item named `"Chicken Tortilla Soup"` and a user requests `GET /api/products?q=tortilla`
- **THEN** the response includes `"Leftovers"` with its `name` unchanged and `matched_item_names` equal to `["Chicken Tortilla Soup"]`

#### Scenario: Multiple and duplicate active item name matches are deduplicated and relevance-ordered
- **WHEN** `"Leftovers"` has two unconsumed items named `"Chicken Tortilla Soup"` and one unconsumed item named `"Tortilla Espanola"` and a user requests `GET /api/products?q=tortilla`
- **THEN** `"Leftovers"` includes `matched_item_names` with `"Chicken Tortilla Soup"` listed only once alongside `"Tortilla Espanola"` ordered by match tier descending, trigram similarity descending, and case-insensitive name ascending

#### Scenario: Consumed named items do not match active product search
- **WHEN** `"Leftovers"` has only consumed items named `"Beef Chili"` and no unconsumed items matching `"chili"`
- **THEN** `GET /api/products?q=chili` does not match `"Leftovers"`
- **AND** when `GET /api/products` is called with an empty `q` or a query matching only the product name (or barcode), `matched_item_names` is omitted
