## ADDED Requirements

### Requirement: Product search matches variant names
`GET /api/products?q=...` SHALL match non-barcode text queries against all defined `variants.name` values (regardless of stock status), both standalone and cross-field with the product name for multi-word queries when at least one keyword matches each. Matching products SHALL keep `name` unchanged and return distinct trimmed matches in `matched_variant_names` (case-insensitively deduplicated, relevance-ordered), omitting it otherwise.

#### Scenario: Searching by standalone variant name returns its parent product
- **WHEN** product `"Pasta"` has a variant `"Spaghetti 16 oz Box"` (even if that variant has zero unconsumed items) and a user requests `GET /api/products?status=all&q=spaghetti`
- **THEN** the response includes `"Pasta"` with its `name` unchanged and `matched_variant_names` equal to `["Spaghetti 16 oz Box"]`

#### Scenario: Product-level status filters continue to apply
- **WHEN** product `"Pasta"` has zero unconsumed items overall and a variant `"Spaghetti 16 oz Box"`
- **THEN** `GET /api/products?status=in_stock&q=spaghetti` omits `"Pasta"` while `GET /api/products?status=all&q=spaghetti` includes it

#### Scenario: Multi-word cross-field product and variant search
- **WHEN** product `"Sparkling Water"` has variants `"Lime 12-Pack"` and `"Grapefruit 16 fl_oz Can"` and a user requests `GET /api/products?status=all&q=lime+water`
- **THEN** the response includes `"Sparkling Water"` with `matched_variant_names` equal to `["Lime 12-Pack"]`
- **AND** when a user requests `GET /api/products?status=all&q=water` (matching only the product name), `matched_variant_names` is omitted

#### Scenario: Multiple and duplicate variant name matches are deduplicated and relevance-ordered
- **WHEN** `"Pasta"` has two variants named `"Spaghetti 16 oz Box"` and `"spaghetti 16 oz box"` plus a variant `"Organic Spaghetti 12 oz"` and a user requests `GET /api/products?status=all&q=spaghetti`
- **THEN** `"Pasta"` includes `matched_variant_names` with the duplicate collapsed case-insensitively and all matches ordered by match tier descending, trigram similarity descending, and case-insensitive name ascending

#### Scenario: Empty, product-only, and barcode queries omit matched_variant_names
- **WHEN** `GET /api/products` is called with an empty `q`, a query matching only the product name, or a numeric barcode query
- **THEN** `matched_variant_names` is omitted from the JSON response

## MODIFIED Requirements

### Requirement: Product search matches active named items
`GET /api/products?q=...` SHALL match non-barcode text queries against unconsumed in-stock items' `name` values in addition to product names (both standalone and cross-field with the product name for multi-word queries when at least one keyword matches the product name and at least one matches the active item name), returning the parent product without mutating its `name` while ignoring consumed items' `name` values. For non-barcode text queries with matching active item names on a returned product, that `Product` SHALL include `matched_item_names` with distinct matched trimmed item names deduplicated case-insensitively and ordered by match relevance; otherwise it SHALL be omitted.

#### Scenario: Searching by active item name returns its parent product
- **WHEN** product `"Leftovers"` has an unconsumed item named `"Chicken Tortilla Soup"` and a user requests `GET /api/products?q=tortilla`
- **THEN** the response includes `"Leftovers"` with its `name` unchanged and `matched_item_names` equal to `["Chicken Tortilla Soup"]`

#### Scenario: Multi-word cross-field product and active item search
- **WHEN** product `"Leftovers"` has an unconsumed item named `"Chicken Tortilla Soup"` and a user requests `GET /api/products?q=leftovers+soup`
- **THEN** the response includes `"Leftovers"` with `matched_item_names` equal to `["Chicken Tortilla Soup"]`
- **AND** when a user requests `GET /api/products?q=leftovers`, `matched_item_names` is omitted

#### Scenario: Multiple and duplicate active item name matches are deduplicated and relevance-ordered
- **WHEN** `"Leftovers"` has two unconsumed items named `"Chicken Tortilla Soup"` and one unconsumed item named `"Tortilla Espanola"` and a user requests `GET /api/products?q=tortilla`
- **THEN** `"Leftovers"` includes `matched_item_names` with `"Chicken Tortilla Soup"` listed only once alongside `"Tortilla Espanola"` ordered by match tier descending, trigram similarity descending, and case-insensitive name ascending

#### Scenario: Consumed named items do not match active product search
- **WHEN** `"Leftovers"` has only consumed items named `"Beef Chili"` and no unconsumed items matching `"chili"`
- **THEN** `GET /api/products?q=chili` does not match `"Leftovers"`
- **AND** when `GET /api/products` is called with an empty `q` or a query matching only the product name (or barcode), `matched_item_names` is omitted
