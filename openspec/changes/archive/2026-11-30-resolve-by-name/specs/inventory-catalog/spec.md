# Spec Delta

## ADDED Requirements

### Requirement: Product name resolution for integrations
The system SHALL provide authenticated, read-only `GET /api/resolve?q=...` to resolve a spoken or typed product name into ranked current-product candidates without mutating inventory. Matching SHALL reuse the existing normalized search tiers: exact, prefix, whole word, substring, and fuzzy. The response SHALL include `query`, `exact_match`, `ambiguous`, and a `candidates` array that is always `[]` when empty.

#### Scenario: Exact product name ranks above weaker matches
- **WHEN** products named `Milk`, `Milk Chocolate`, `Almond Milk`, and `Buttermilk` exist and a client requests `GET /api/resolve?q=milk`
- **THEN** the candidates are ranked `Milk` (exact), `Milk Chocolate` (prefix), `Almond Milk` (whole word), and `Buttermilk` (substring), in that order

#### Scenario: Fuzzy matches are returned with a fuzzy match type
- **WHEN** a product named `Cashews` exists and a client requests `GET /api/resolve?q=cashewz`
- **THEN** the product is returned with `match_type` equal to `"fuzzy"`

#### Scenario: A no-match query returns an empty candidate array
- **WHEN** a client requests `GET /api/resolve?q=zzzzzzzz`
- **THEN** the system returns HTTP 200 with `candidates` equal to `[]`, `exact_match` equal to `false`, and `ambiguous` equal to `false`

### Requirement: Product name resolution candidate fields
Each candidate SHALL include `product_id`, `name`, `match_type`, `in_stock_count`, `next_item_id`, `next_due_on_date`, `on_shopping_list`, `manually_added_to_shopping_list`, `low_stock`, `low_stock_amount`, `minimum_value`, `category_id`, `category_name`, `default_location_id`, and `default_location_name`. `category_id` and `default_location_id` SHALL be non-null integers; `category_name` and `default_location_name` SHALL be non-null strings and SHALL always be present, including when empty.

#### Scenario: An out-of-stock product is still returned
- **WHEN** a matching product has no unconsumed items
- **THEN** the candidate is returned with `in_stock_count` equal to `0` and `next_item_id` equal to `null`

#### Scenario: A resolve request does not mutate inventory
- **WHEN** a client requests `GET /api/resolve` for a product on the shopping list with in-stock items
- **THEN** item consumption, stock counts, shopping-list flags, and label printing remain unchanged

### Requirement: Product name resolution ranking and ambiguity
Candidates SHALL be ordered by tier descending, then trigram similarity descending, then case-insensitive name ascending, then product ID ascending. `exact_match` SHALL be true when the top candidate is an exact match. `ambiguous` SHALL be true when the top two candidates share the top match tier, computed before applying `limit`.

#### Scenario: Two products with the same exact name are both returned and ambiguous
- **WHEN** two products share the same exact name and a client requests `GET /api/resolve` for that name
- **THEN** both candidates are returned, `exact_match` is `true`, and `ambiguous` is `true`

#### Scenario: Ambiguity is computed before the limit
- **WHEN** two equally ranked prefix candidates exist and a client requests `GET /api/resolve?q=...&limit=1`
- **THEN** one candidate is returned and `ambiguous` is `true`

### Requirement: Product name resolution next item and limit
`next_item_id` SHALL use the same soonest-due unconsumed item rule as `GET /api/summary`: due date ascending, undated last, lowest item ID on ties. `limit` SHALL default to 10 and accept values from 1 through 50.

#### Scenario: Next item matches summary and consume-next
- **WHEN** a product has multiple unconsumed items, including undated items and due-date ties
- **THEN** the candidate's `next_item_id` and `next_due_on_date` match the values returned by `GET /api/summary` and the item selected by consume-next

#### Scenario: Numeric barcode input is not resolved
- **WHEN** a client requests `GET /api/resolve?q=012345678905`
- **THEN** the input is treated as a product name, no barcode lookup is performed, and `candidates` is `[]` when no product name matches

#### Scenario: Limit defaults and bounds are applied
- **WHEN** a client omits `limit` or supplies a value from 1 through 50
- **THEN** the system returns at most 10 candidates by default or at most the requested number, up to 50

### Requirement: Product name resolution query validation
Missing, blank, whitespace-only, or normalized-empty `q` SHALL return HTTP 400. Invalid `limit` SHALL return HTTP 400. These query-parameter errors SHALL follow the same 400 convention as `GET /api/items`. No matches SHALL return HTTP 200 with `candidates: []`. Unauthenticated requests SHALL return HTTP 401.

#### Scenario: Missing or blank query is rejected
- **WHEN** a client requests `GET /api/resolve`, `GET /api/resolve?q=%20%20`, or `GET /api/resolve?q=,,,`
- **THEN** the system returns HTTP 400 with an `error` field

#### Scenario: Invalid limit is rejected
- **WHEN** a client requests `GET /api/resolve?q=milk` with `limit` equal to `0`, a negative number, a non-integer, or `51`
- **THEN** the system returns HTTP 400 with an `error` field

#### Scenario: Unauthenticated resolution is rejected
- **WHEN** a client requests `GET /api/resolve` without valid authentication outside demo mode
- **THEN** the system returns HTTP 401 Unauthorized
