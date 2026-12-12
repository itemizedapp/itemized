# Spec Delta

## ADDED Requirements

### Requirement: Opt-in item naming on products and items
Each `Product` SHALL store `use_item_names` (default `false`), and each `Item` SHALL store an optional nullable `name` (trimmed on write, empty stored as `null`). `POST /api/items`, `PATCH /api/items/:id`, `POST /api/items/bulk` (`action: "update"`), and `POST /api/workflows/purchase` SHALL accept an optional `name` without ever requiring it, and SHALL keep `product_name` strictly equal to the product's name.

#### Scenario: Enabling use_item_names on a product and creating named items
- **WHEN** an authenticated client creates or updates a product with `use_item_names: true` and creates items via `POST /api/items` or `POST /api/workflows/purchase` with `name: "  Chicken Tortilla Soup  "`
- **THEN** the items persist `"Chicken Tortilla Soup"` as `name`, return `"name": "Chicken Tortilla Soup"` alongside unchanged `product_name`, and leave normal catalog products unaffected

#### Scenario: Omitting item name on a use_item_names product is allowed
- **WHEN** a product has `use_item_names: true` and a client creates or updates an item with `name` omitted, `null`, or whitespace-only
- **THEN** the system persists `name: null` and succeeds with HTTP 200/201 without validation errors

#### Scenario: Clearing an existing item name via update
- **WHEN** an item has `name = "Beef Chili"` and a client sends `PATCH /api/items/:id` (or `POST /api/items/bulk` `action: "update"`) with `{"name": ""}` or `{"name": null}`
- **THEN** the system clears `name` to `null` and returns the updated item

### Requirement: Product search matches active named items
`GET /api/products?q=...` SHALL match non-barcode text queries against unconsumed in-stock items' `name` values in addition to product names, returning the parent product without mutating its `name` while ignoring consumed items' `name` values.

#### Scenario: Searching by active item name returns its parent product
- **WHEN** product `"Leftovers"` has an unconsumed item named `"Chicken Tortilla Soup"` and a user requests `GET /api/products?q=tortilla`
- **THEN** the response includes `"Leftovers"` with its `name` unchanged

#### Scenario: Consumed named items do not match active product search
- **WHEN** `"Leftovers"` has only consumed items named `"Beef Chili"` and no unconsumed items matching `"chili"`
- **THEN** `GET /api/products?q=chili` does not match `"Leftovers"`

## MODIFIED Requirements

### Requirement: Authenticated item listing for integrations
The system SHALL provide `GET /api/items` for authenticated clients, returning an `items` array whose entries contain `id`, `product_id`, `product_name`, `name`, `location_id`, `location_name`, `status`, `due_on_date`, `opened_on_date`, `consumed_on_date`, `consumed_reason`, and `created_at`. Results SHALL use deterministic next-due ordering and SHALL be `[]` when no items match.

#### Scenario: Default item response supports calendar and notification clients
- **WHEN** an authenticated client requests `GET /api/items` and unconsumed items exist
- **THEN** the system returns HTTP 200 with every matching item's integer `id` and `product_id`, string `product_name` (strictly the product's name) and `status`, nullable string `name`, integer-or-null `location_id`, hierarchy-aware string-or-null `location_name`, nullable ISO date strings `due_on_date`, `opened_on_date`, and `consumed_on_date`, nullable `consumed_reason` (`null` while in stock), and an RFC3339 `created_at` timestamp

#### Scenario: Items have deterministic next-due ordering
- **WHEN** multiple items match the request
- **THEN** the system orders them by `due_on_date` ascending, places items without a due date after dated items, and breaks remaining ties by item `id` ascending

#### Scenario: Empty inventory returns an empty array
- **WHEN** an authenticated client requests `GET /api/items` and no items match
- **THEN** the system returns HTTP 200 with `{"items": []}` rather than an error or `null`

#### Scenario: Unauthenticated item request is rejected
- **WHEN** a client requests `GET /api/items` without valid authentication outside demo mode
- **THEN** the system rejects the request with HTTP 401 Unauthorized and the standard JSON error response
