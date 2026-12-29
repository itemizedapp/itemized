# Spec Delta

## ADDED Requirements

### Requirement: Atomic and concurrency-safe item lifecycle mutations
The system SHALL execute read-modify-write item lifecycle mutations (`consume`, `consume-next`, `open`, `open-next`, `transfer`, `PATCH /api/items/{id}`, and mutating `POST /api/items/bulk` actions) inside single SQLite transactions with conditional state guards and `RowsAffected` checks, keeping printing and event side effects strictly post-commit.

#### Scenario: Concurrent consume-next requests consume distinct items
- **WHEN** a product has two unconsumed items and two clients send `POST /api/products/{id}/consume-next` concurrently
- **THEN** both requests return HTTP `200`, each response identifies a distinct item ID, and zero unconsumed items remain for that product

#### Scenario: Concurrent consume-next on last in-stock item returns one 200 and one 409
- **WHEN** a product has exactly one unconsumed item and two clients send `POST /api/products/{id}/consume-next` concurrently
- **THEN** exactly one request returns HTTP `200` and the other returns HTTP `409 Conflict`

#### Scenario: Concurrent open-next requests open distinct items or return 409 when exhausted
- **WHEN** a product has one unopened in-stock item and two clients send `POST /api/products/{id}/open-next` concurrently
- **THEN** exactly one request returns HTTP `200` (with label reprint handling at most once) and the other returns HTTP `409 Conflict`
- **AND** when two unopened items exist, both return HTTP `200` for distinct item IDs

#### Scenario: Concurrent consume or open on the same item reports one fresh transition
- **WHEN** two clients concurrently send `POST /api/items/{id}/consume` (or `POST /api/items/{id}/open`) for the same eligible item
- **THEN** both return HTTP `200`, exactly one reports `already_consumed: false` (or `already_opened: false`), and the other reports `true` without overwriting the first transition

#### Scenario: Bulk item actions execute atomically and count only affected rows
- **WHEN** a client sends `POST /api/items/bulk` with `action: "consume"` containing one unconsumed item, one already-consumed item, and one non-existent item ID
- **THEN** the action runs in one transaction, updates only the unconsumed item, returns `processed: 1`, and performs label printing and event broadcasts only after commit

#### Scenario: Concurrent transfer and item PATCH serialize read-modify-write without lost updates
- **WHEN** two clients concurrently send `POST /api/items/{id}/transfer` and `PATCH /api/items/{id}` (updating `notes`) for the same item
- **THEN** both requests return HTTP `200` and the committed item retains both the updated `location_id` and the updated `notes`

### Requirement: Transactional purchase due-date calculation and audit reconciliation
The system SHALL compute automatic `due_on_date` values inside the purchase workflow transaction prior to inserting items, and SHALL load locations, items, and products inside the `POST /api/workflows/inventory/apply` transaction before calculating transfer or creation due dates.

#### Scenario: Purchase workflow commits automatic due_on_date inside the initial transaction
- **WHEN** a client sends `POST /api/workflows/purchase` without an explicit `due_on_date` for a product with `default_due_days` (or rolling average) enabled and `disable_due_date = false`
- **THEN** the inserted items receive their computed `due_on_date` inside the same transaction as item creation with no post-commit due-date backfill `UPDATE`

#### Scenario: Inventory audit apply computes transfer due dates inside its transaction
- **WHEN** a client sends `POST /api/workflows/inventory/apply` with `transfer_item_ids` and `create_items`
- **THEN** location lookups, freeze/thaw due-date calculations, and automatic creation due dates execute inside the same transaction as the item updates, and label reprints run only after commit
