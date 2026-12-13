# Spec Delta

## MODIFIED Requirements

### Requirement: Consume all unconsumed items for a product
The system SHALL provide `POST /api/products/{id}/consume-all` to atomically mark every unconsumed (`consumed_on_date IS NULL`) item for the specified product as consumed with today's UTC date (`YYYY-MM-DD`) and `consumed_reason` (`"used"` by default, or `"spoiled"` when specified in the optional JSON request body), leaving already-consumed items untouched. The endpoint SHALL verify product existence, resolve location hierarchy names, capture the FEFO-ordered unconsumed item snapshot, execute the update, and derive `consumed_count` from the update's affected row count all within a single transaction before committing, with zero database queries performed after commit. Any failure prior to commit SHALL roll back the transaction cleanly and return HTTP 500 without modifying any items. Once the transaction commits, the endpoint SHALL publish a single inventory change event and return HTTP 200 with `{ "items", "consumed_count" }` where `items` contains all newly consumed items in deterministic FEFO order (soonest `due_on_date` ascending, unset due dates last, ties broken by lowest `id`), unaffected by subsequent database unavailability, context cancellation, or concurrent item modifications or deletions. The endpoint SHALL return HTTP 400 for an invalid product ID, HTTP 401 when unauthenticated outside demo mode, HTTP 404 when the product does not exist, HTTP 409 when the product has zero unconsumed items in stock, and HTTP 422 when `reason` is unsupported (leaving all item records unchanged).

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

#### Scenario: Pre-commit failure rolls back without consuming items
- **WHEN** a database error occurs before transaction commit while processing `POST /api/products/{id}/consume-all`
- **THEN** the system responds with HTTP 500 Internal Server Error, rolls back the transaction so all unconsumed items remain in stock unchanged, and allows a subsequent retry to succeed with HTTP 200

#### Scenario: Post-commit database unavailability still returns HTTP 200 with undo set
- **WHEN** the database becomes unavailable or the request context is canceled immediately after the `POST /api/products/{id}/consume-all` transaction commits
- **THEN** the system still responds with HTTP 200 containing `consumed_count` and the complete FEFO-ordered `items` undo snapshot captured inside the transaction rather than returning HTTP 500

#### Scenario: Concurrent post-commit item deletion or modification does not alter response snapshot or count
- **WHEN** a concurrent request deletes a newly consumed item or modifies its `consumed_reason` immediately after the `POST /api/products/{id}/consume-all` transaction commits
- **THEN** the response still reports `consumed_count` equal to the number of rows updated by this request and returns the exact in-transaction `items` snapshot (all newly consumed item IDs in FEFO order with the `consumed_reason` written by this request)
