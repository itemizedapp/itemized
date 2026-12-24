# Spec Delta

## ADDED Requirements

### Requirement: Product unopened stock count
`GET /api/products` and `GET /api/products/{id}` SHALL include `unopened_count` on each product object, representing the integer count of items for that product where `consumed_on_date IS NULL` and `opened_on_date` is `NULL` or empty (`0` when no unopened in-stock items exist). `unopened_count` SHALL be computed from the same unconsumed-items aggregation used for `in_stock_count`.

#### Scenario: Mixed opened, unopened, and consumed items
- **WHEN** a product has 2 unopened in-stock items, 1 opened in-stock item, and 1 consumed unopened item
- **THEN** `GET /api/products` and `GET /api/products/{id}` return `in_stock_count: 3` and `unopened_count: 2` for that product

#### Scenario: All in-stock items are already opened
- **WHEN** a product has 2 in-stock items and both have `opened_on_date` set
- **THEN** `GET /api/products` and `GET /api/products/{id}` return `in_stock_count: 2` and `unopened_count: 0`

#### Scenario: Product is out of stock
- **WHEN** a product has zero unconsumed items
- **THEN** `GET /api/products` and `GET /api/products/{id}` return `in_stock_count: 0` and `unopened_count: 0`

### Requirement: Quick open next-due unopened item for a product
The system SHALL provide `POST /api/products/{id}/open-next` to open the soonest-due unopened, unconsumed item (`consumed_on_date IS NULL` and `opened_on_date IS NULL OR opened_on_date = ''`) for the specified product using the existing FEFO order (soonest `due_on_date` ascending, unset due dates or items of products with `disable_due_date = true` last, ties broken by lowest `id`). It SHALL set `opened_on_date` to today's UTC date (`YYYY-MM-DD`), recalculate `due_on_date` using `default_due_days_on_open` when earlier than the existing due date (or when unset) unless `disable_due_date` is `true`, trigger due-date-change label reprints and collect `print_warnings` and `pdf_urls`, publish an inventory change event, and return HTTP 200 with `{ "item", "previous", "print_warnings", "pdf_urls" }`. The endpoint SHALL return HTTP 400 for an invalid product ID, HTTP 401 when unauthenticated outside demo mode, HTTP 404 when the product does not exist, and HTTP 409 when the product has no unopened in-stock items (whether out of stock or all in-stock items are already opened).

#### Scenario: Opening the soonest-due unopened item skips already-opened items
- **WHEN** a product has opened item A (due `2026-12-01`), unopened item B (due `2026-12-20`), and unopened item C (due `2026-12-05`), and an authenticated client sends `POST /api/products/{id}/open-next`
- **THEN** the system leaves item A and item B unchanged, sets `opened_on_date` on item C, and returns HTTP 200 with the updated `item` (item C) and its unopened `previous` state

#### Scenario: Tie-breaking with unset due dates or disable_due_date enabled
- **WHEN** a product has two unopened unconsumed items with unset due dates (or `disable_due_date = true`, with item 1 created before item 2) and an authenticated client sends `POST /api/products/{id}/open-next`
- **THEN** the system opens item 1 (the lowest `id`), leaves `due_on_date` unchanged when `disable_due_date = true`, does not trigger due-date-change label reprints, and returns HTTP 200

#### Scenario: Recalculating due date on open returns previous state and label reprint info
- **WHEN** an authenticated client sends `POST /api/products/{id}/open-next` for a product with `default_due_days_on_open: 7` and `disable_due_date = false` whose soonest-due unopened item has a later `due_on_date`
- **THEN** the system sets `opened_on_date` to today's UTC date, updates `due_on_date` to today plus 7 days, triggers label reprint handling when applicable, and returns HTTP 200 with `previous.opened_on_date: null`, the original `previous.due_on_date`, `print_warnings`, and `pdf_urls`

#### Scenario: Opening when default_due_days_on_open is unset
- **WHEN** an authenticated client sends `POST /api/products/{id}/open-next` for a product without `default_due_days_on_open` configured
- **THEN** the system sets `opened_on_date` to today's UTC date, preserves the item's existing `due_on_date`, and returns HTTP 200

#### Scenario: Opening when all in-stock items are already opened or stock is zero
- **WHEN** an authenticated client sends `POST /api/products/{id}/open-next` for an existing product where all in-stock items already have `opened_on_date` set (or where `in_stock_count === 0`)
- **THEN** the system responds with HTTP 409 Conflict without modifying any records

#### Scenario: Missing product or unauthenticated request
- **WHEN** an authenticated client sends `POST /api/products/{id}/open-next` for a non-existent product ID
- **THEN** the system responds with HTTP 404 Not Found
- **AND** when an unauthenticated client sends `POST /api/products/{id}/open-next` outside demo mode, the system responds with HTTP 401 Unauthorized
