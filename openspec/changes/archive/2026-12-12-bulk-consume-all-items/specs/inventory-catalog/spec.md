# Spec Delta

## ADDED Requirements

### Requirement: Consume all unconsumed items for a product
The system SHALL provide `POST /api/products/{id}/consume-all` to atomically mark every unconsumed (`consumed_on_date IS NULL`) item for the specified product as consumed with today's UTC date (`YYYY-MM-DD`) and `consumed_reason` (`"used"` by default, or `"spoiled"` when specified in the optional JSON request body), leaving already-consumed items untouched. The endpoint SHALL publish a single inventory change event and return HTTP 200 with `{ "items", "consumed_count" }` where `items` contains all newly consumed items in deterministic FEFO order (soonest `due_on_date` ascending, unset due dates last, ties broken by lowest `id`). The endpoint SHALL return HTTP 400 for an invalid product ID, HTTP 401 when unauthenticated outside demo mode, HTTP 404 when the product does not exist, HTTP 409 when the product has zero unconsumed items in stock, and HTTP 422 when `reason` is unsupported (leaving all item records unchanged).

#### Scenario: Consuming all unconsumed items while leaving already-consumed items untouched
- **WHEN** a product has 3 unconsumed items (including items with due dates and unset due dates) and 1 previously consumed item with `consumed_on_date = "2026-12-01"` and `consumed_reason = "spoiled"`, and an authenticated user sends `POST /api/products/{id}/consume-all`
- **THEN** the system marks only the 3 unconsumed items as consumed with today's UTC date and `consumed_reason = "used"`, returns HTTP 200 with `consumed_count: 3` and the 3 updated items in FEFO order, and leaves the previously consumed item's `consumed_on_date` and `consumed_reason` unchanged

#### Scenario: Consuming all items accepts spoiled reason and rejects unsupported reasons
- **WHEN** an authenticated client sends `POST /api/products/{id}/consume-all` with `{"reason": "spoiled"}`
- **THEN** the system marks all unconsumed items for that product as consumed with `consumed_reason = "spoiled"` and returns HTTP 200
- **AND** when an authenticated client sends `{"reason": "missing"}` or `{"reason": "donated"}`, the system responds with HTTP 422 Unprocessable Entity and leaves all items unchanged

#### Scenario: Consuming all when product has no unconsumed items
- **WHEN** an authenticated client sends `POST /api/products/{id}/consume-all` for an existing product with zero unconsumed items
- **THEN** the system responds with HTTP 409 Conflict without modifying any records

#### Scenario: Consuming all for missing product or unauthenticated client
- **WHEN** an authenticated client sends `POST /api/products/{id}/consume-all` for a product ID that does not exist
- **THEN** the system responds with HTTP 404 Not Found
- **AND** when an unauthenticated client sends `POST /api/products/{id}/consume-all` outside demo mode, the system responds with HTTP 401 Unauthorized

## MODIFIED Requirements

### Requirement: Item consumption disposition and product consumed history
The system SHALL track an optional `consumed_reason` (`"used"`, `"spoiled"`, or `"missing"`, `null` while in stock) on `Item` records, defaulting standard consume actions to `"used"`, clearing `consumed_reason` when `consumed_on_date` is cleared, and mapping legacy `NULL` consumed rows to `"used"`. `GET /api/products/:id` SHALL include up to 20 `recent_consumed` items ordered by `consumed_on_date DESC, id DESC`.

#### Scenario: Default consumption records used reason
- **WHEN** an authenticated client sends `POST /api/items/:id/consume`, `POST /api/products/:id/consume-next`, or `POST /api/products/:id/consume-all` with no body or `{ "reason": "used" }`
- **THEN** the system sets `consumed_on_date` and `consumed_reason = "used"` and returns HTTP 200 with `"consumed_reason": "used"` on each consumed item

#### Scenario: Marking an item spoiled via consume endpoints
- **WHEN** an authenticated client sends `POST /api/items/:id/consume`, `POST /api/products/:id/consume-next`, `POST /api/products/:id/consume-all`, or `POST /api/items/bulk` (`action: "consume"`) with `{ "reason": "spoiled" }`
- **THEN** the system sets `consumed_on_date` and `consumed_reason = "spoiled"` on each consumed item and returns HTTP 200

#### Scenario: Invalid consume reason is rejected
- **WHEN** an authenticated client submits `reason: "donated"` (or another unsupported value) to `POST /api/items/:id/consume`, `POST /api/products/:id/consume-next`, `POST /api/products/:id/consume-all`, or `POST /api/items/bulk` (`action: "consume"`)
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity and leaves item state unchanged

#### Scenario: Un-consuming an item clears consumed_reason
- **WHEN** an item has `consumed_on_date = "2026-12-10"` and `consumed_reason = "spoiled"` and a client sends `PATCH /api/items/:id` with `{"consumed_on_date": null}`
- **THEN** the system clears both `consumed_on_date` and `consumed_reason` to `null` and returns the item to active stock

#### Scenario: Product detail includes bounded recent consumed history
- **WHEN** a product has 25 consumed items (including items marked `"used"`, `"spoiled"`, and `"missing"`) and a client requests `GET /api/products/:id`
- **THEN** the response includes `recent_consumed` containing the 20 most recently consumed items ordered by `consumed_on_date DESC, id DESC` with their `consumed_reason` and metadata
