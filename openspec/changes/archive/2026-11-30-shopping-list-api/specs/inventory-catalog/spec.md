# Spec Delta

## ADDED Requirements

### Requirement: Household-shared pending shopping-list purchases
The system SHALL store at most one `shopping_list_pending` row per product, keyed by `product_id`, with a positive integer quantity, optional purchase date, nullable creator, and timestamps. Product deletion SHALL cascade to pending state; creator deletion SHALL set it null. Check-off SHALL NOT create inventory items or assign due dates.

#### Scenario: Checked-off purchase is shared pending state only
- **WHEN** one household user checks off a product and another household user reads the shopping list
- **THEN** both users see the same pending quantity and checked state, while no inventory items or guessed due dates have been created

#### Scenario: Pending state follows product and user lifecycles
- **WHEN** a product with pending state is deleted, or its creating user is deleted
- **THEN** the pending row is deleted with the product, or retained with a null creator when only the user is deleted

### Requirement: Derived shopping-list item state
Every `ShoppingListItem` SHALL embed its product and expose reason, needed and pending quantities, pending purchase date, and checked state. For shortage `s` and base need `b=max(s,manual?1:0)`, it SHALL derive `needed=max(0,b-pending)`, `checked=pending>0`, and `on_shopping_list=manual||s>0||pending>0`, including on the embedded product. Reason priority SHALL be manual, low_stock, pending, then null.

#### Scenario: Manual, low-stock, and combined reasons
- **WHEN** items are built for a manual-only product, a low-stock-only product, and a product that is both manual and low stock
- **THEN** their reasons are respectively `manual`, `low_stock`, and `manual`, and needed quantity subtracts pending quantity from `max(low_stock_shortage, 1 when manual otherwise 0)` without becoming negative

#### Scenario: Pending-only product is checked and on the list
- **WHEN** a product is neither manual nor low stock but has pending quantity 2
- **THEN** its item has `pending_quantity: 2`, `needed_quantity: 0`, `checked: true`, `reason: "pending"`, and `on_shopping_list: true`

#### Scenario: Single-item response can be off the list
- **WHEN** a mutation returns a product with no manual flag, low-stock shortage, or pending quantity
- **THEN** both the item and embedded product have `on_shopping_list: false`, `checked: false`, and `reason: null` rather than inheriting a pre-mutation value

### Requirement: Pending-aware shopping-list listing
`GET /api/shopping-list` SHALL return an `items` array containing products that are manual, low stock, or pending. It SHALL sort unchecked items before checked items, then by case-insensitive name and product ID, and SHALL return `[]` rather than null. Every listed item SHALL have `on_shopping_list: true`.

#### Scenario: List includes every membership source and excludes unrelated products
- **WHEN** the catalog contains manual, low-stock, pending-only, and unrelated products
- **THEN** the response includes the first three with complete derived fields and current product stock/category/location data, excludes the unrelated product, and uses deterministic unchecked/name/ID ordering

#### Scenario: Empty shopping list has a stable shape
- **WHEN** no product is manual, low stock, or pending
- **THEN** the endpoint returns HTTP 200 with `{"items":[]}`

### Requirement: Idempotent shopping-list check-off
`PUT /api/shopping-list/{id}` SHALL require boolean `checked`. For `true` without pending state, it SHALL insert the supplied quantity or `max(base_need,1)` and the supplied purchase date or today in UTC. With pending state, it SHALL update only supplied fields and no-op when neither is supplied. Quantity SHALL be 1–500 and dates exact `YYYY-MM-DD`.

#### Scenario: Low-stock check-off defaults to full needed quantity
- **WHEN** a non-manual product has minimum 5, stock 2, no pending row, and receives `{"checked":true}`
- **THEN** the server records pending quantity 3 and today's UTC purchase date, completing the todo item without creating inventory

#### Scenario: Repeated Home Assistant retries do not inflate pending quantity
- **WHEN** the same check-off request is retried after pending state exists, with or without an explicit quantity or purchase date
- **THEN** only supplied fields are updated to the requested values, quantity is never incremented by the retry, and an empty update leaves the row unchanged

#### Scenario: Explicit partial purchase quantity and date
- **WHEN** a client checks off with `{"checked":true,"quantity":2,"purchased_on_date":"2026-11-30"}`
- **THEN** the response reports pending quantity 2 and that purchase date, regardless of a larger full needed quantity

#### Scenario: Invalid check-off input is rejected
- **WHEN** the product does not exist, `checked` is absent or non-boolean, quantity is outside 1–500 or non-integral, or the purchase date is malformed
- **THEN** the server returns respectively HTTP 404 or 422 and does not create or modify pending state

### Requirement: Shopping-list uncheck preserves derived membership
A `PUT /api/shopping-list/{id}` request with `checked:false` SHALL delete the pending row if present without clearing the manual flag, then return the refreshed item. Unchecking SHALL be idempotent and recompute on-list state from the remaining manual and low-stock conditions.

#### Scenario: Pending-only item leaves the list on uncheck
- **WHEN** a pending-only product is unchecked
- **THEN** its pending row is removed and the returned item has `on_shopping_list:false`, `checked:false`, zero pending quantity, and null reason

#### Scenario: Manual or low-stock item remains listed on uncheck
- **WHEN** a manual or low-stock product with pending state is unchecked
- **THEN** only pending state is removed, and the response remains on the list with the applicable manual or low-stock reason

### Requirement: Idempotent shopping-list add and find-or-create
`POST /api/shopping-list` SHALL accept exactly one of `product_id` or trimmed `name`. Existing IDs and case-insensitive exact name matches SHALL be pinned manually and return HTTP 200 with `created:false`. A new name SHALL require valid category and default location IDs, create a per-item-label manual product with optional minimum, and return HTTP 201 with `created:true`.

#### Scenario: Adding by product ID is idempotent
- **WHEN** a client adds an existing product by ID more than once
- **THEN** every call returns HTTP 200 with the same refreshed item and `created:false`, the manual flag remains true, and no duplicate product or pending row is created

#### Scenario: Add-by-name pins an existing product case-insensitively
- **WHEN** `Oat Milk` exists and a client posts the trimmed name `oat milk`
- **THEN** the existing product is pinned and returned with HTTP 200 and `created:false`, without requiring category or location fields or creating a duplicate

#### Scenario: Add-by-name creates with caller-supplied taxonomy
- **WHEN** no exact name match exists and the client supplies a new name, valid category and default location IDs, and optional minimum value
- **THEN** one manually pinned product is created atomically with `label_print_mode:"per_item"`, and the endpoint returns HTTP 201 with `created:true` and an on-list item

#### Scenario: Creation requirements and request mode are validated
- **WHEN** a new name lacks a positive/existing category or default location, the name is blank, both request modes are supplied, neither is supplied, or a product ID does not exist
- **THEN** the server returns HTTP 422 for invalid input or 404 for the missing product and creates nothing

### Requirement: Idempotent shopping-list removal
`DELETE /api/shopping-list/{id}` SHALL atomically delete pending state and clear the manual flag, returning HTTP 200 with `ok:true` even when neither existed. It SHALL return `still_on_list` recomputed afterward and `reason:"low_stock"` or null; an unknown product SHALL return 404.

#### Scenario: Removing manual-only or pending-only membership
- **WHEN** a product with no low-stock shortage is removed, whether its membership was manual, pending, or both
- **THEN** manual and pending state are cleared and the response has `still_on_list:false` and `reason:null`

#### Scenario: Low stock survives removal
- **WHEN** a manually pinned low-stock product is removed
- **THEN** its manual flag and pending row are cleared but the response has `still_on_list:true` and `reason:"low_stock"`

#### Scenario: Removal retries and unknown products
- **WHEN** removal is repeated for an existing product, or requested for an unknown product ID
- **THEN** the retry returns the same successful derived result without error, while the unknown ID returns HTTP 404

### Requirement: Non-idempotent pending purchase put-away
`POST /api/shopping-list/{id}/put-away` SHALL require pending state or return HTTP 409 with `{"error":"no pending quantity to put away"}`. Quantity SHALL default to all pending units and be within 1–pending. One transaction SHALL create those real items, decrement or delete pending state, and clear the manual flag.

#### Scenario: Full put-away creates inventory once
- **WHEN** a product has pending quantity 2 and a client puts away the default quantity
- **THEN** exactly 2 real items are created, pending state is deleted, the manual flag is cleared, and the response reports zero remaining pending quantity

#### Scenario: Repeated put-away cannot duplicate inventory
- **WHEN** a client retries put-away after the pending row was fully consumed, or calls it for a product with no pending row
- **THEN** the server returns HTTP 409 with the specified error and creates no additional items

#### Scenario: Partial put-away leaves a precise remainder
- **WHEN** pending quantity is 2 and the client puts away quantity 1
- **THEN** one item is created, the pending row remains with quantity 1, the manual flag is cleared, and `remaining_pending_quantity` is 1

### Requirement: Put-away dates, locations, notes, and labels
Put-away SHALL default location to the product default, purchase date to pending then today UTC, due date to the normal product calculation from effective purchase date, and label mode to the product mode. Empty due date means omitted. It SHALL honor valid overrides, print after commit through the normal batch path, and return items, print warnings, PDF URLs, and remaining pending quantity.

#### Scenario: Put-away uses recorded purchase and product defaults
- **WHEN** quantity, location, due date, and label mode are omitted and pending state contains a purchase date
- **THEN** created items use the product's default location, pending purchase date, normally calculated due date, supplied notes if any, and product label mode

#### Scenario: Explicit put-away choices are respected
- **WHEN** a client supplies quantity, location, purchase date, due date, notes, and `none`, `single`, or `per_item` label mode
- **THEN** all created items use those choices and the response contains the created items plus the same batch-print warnings and PDF URL behavior as normal item creation

#### Scenario: Invalid put-away choices leave state unchanged
- **WHEN** quantity exceeds pending or is non-positive, a date or label mode is invalid, or the selected location cannot be used
- **THEN** the server returns HTTP 422 without creating items, printing labels, clearing the manual flag, or changing pending quantity

### Requirement: Shopping-list API uses existing household authentication
All five `/api/shopping-list` endpoints SHALL use the existing session-cookie and Personal API Token authentication path and SHALL NOT require an administrator role or a separate credential. Requests without valid authentication SHALL return HTTP 401.

#### Scenario: Unauthenticated shopping-list operations are rejected
- **WHEN** an unauthenticated client calls list, check, add, remove, or put-away
- **THEN** every endpoint returns HTTP 401 without changing products, pending state, items, or labels

#### Scenario: Household members can use shopping-list operations
- **WHEN** an authenticated non-admin household member uses a valid shopping-list operation
- **THEN** the request is authorized under the same household-shared inventory semantics as other product and item operations

### Requirement: Summary remains independent of todo check-off state
`GET /api/summary` SHALL retain its existing product-level response, counts, array membership, and ordering without exposing pending or checked fields. Integrations needing todo completion state SHALL use `/api/shopping-list`; adding pending state SHALL NOT redefine the existing summary contract.

#### Scenario: Existing blueprint summary remains stable
- **WHEN** a product acquires, changes, or loses pending state without a manual-flag or stock change
- **THEN** existing summary fields and behavior remain unchanged, while the shopping-list resource reflects the new checked and pending values
