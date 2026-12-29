# Spec Delta

## MODIFIED Requirements

### Requirement: Bulk Consume All action on product list views
Product list views (`In Stock`, `Due Soon`, `Overdue`, `All Items`, and filtered category/location product lists) SHALL provide a **Consume All** action inside the bulk action bar's `More` overflow menu on desktop (`>= 1024px`) and upward `More` sheet on mobile/tablet (`< 1024px`) whenever at least one selected product has `in_stock_count > 0`. Activating **Consume All** SHALL open the shared `ConfirmModal` with `variant="primary"` (indigo styling) and busy label `Consuming...` summarizing the selected in-stock product count, total in-stock units to consume, and the active location filter name when one is applied (instead of a native browser dialog); canceling SHALL perform no API requests and preserve the current selection. Confirming SHALL keep `ConfirmModal` in a busy state (`Consuming...`) while requests are in flight, mark matching unconsumed items for each selected in-stock product as consumed via `POST /api/products/{id}/consume-all` (passing `{ "location_id": <active> }` when a `location_id` filter is active so items in other locations are left untouched), leave already-consumed items untouched, close `ConfirmModal` once the requests settle (on both full success and partial failure), clear the selection on full success (or retain only failed product IDs with an error notice on partial failure), refresh inventory and product queries, and display an 8-second `Undo` toast containing all consumed item IDs so the batch can be restored via `PATCH /api/items/{id}` with `{"consumed_on_date": null}`. **Consume All** SHALL be hidden when no selected products have in-stock units, and SHALL NOT be rendered on product detail item bulk bars (`/products/:id`) or non-product-list views (`/search`, `/shopping`).

#### Scenario: Consuming all items for a selected product from the desktop More menu with Undo
- **WHEN** a user selects a product with 3 in-stock items on an inventory product list view, opens `More` in the floating bulk bar, clicks `Consume All`, and confirms in the primary `ConfirmModal` showing the selected product and 3 units
- **THEN** the application calls `POST /api/products/{id}/consume-all`, closes `ConfirmModal` once the request settles, clears the selection, refreshes the product list and sidebar counts, and displays a toast (`Consumed all 3 <product name>`) with an `Undo` action
- **AND** clicking `Undo` sends `PATCH /api/items/{id}` with `{"consumed_on_date": null}` for all 3 consumed items and restores them to active stock

#### Scenario: Bulk consuming all items while filtered by location scopes confirmation and request
- **WHEN** a user filters by `Guest Room` (where `Thai Basil` has 2 scoped units out of 8 globally), selects `Thai Basil`, clicks `Consume All`, and confirms in `ConfirmModal`
- **THEN** the confirmation modal reflects the 2 units in `Guest Room` and confirming calls `POST /api/products/{id}/consume-all` with `{ "location_id": <Guest Room> }`, leaving items outside `Guest Room` untouched, and closes `ConfirmModal` once the request settles

#### Scenario: Canceling Consume All confirmation leaves stock and selection unchanged
- **WHEN** a user selects one or more in-stock products, clicks `Consume All` in the desktop `More` menu or mobile `More` sheet, and cancels the `ConfirmModal` (via Cancel, backdrop click, or `Escape`)
- **THEN** zero `POST /api/products/{id}/consume-all` requests are sent, stock counts remain unchanged, and the current selection remains intact

#### Scenario: Consuming all items across multiple products from the mobile bottom dock More sheet
- **WHEN** a user selects both an in-stock product and an out-of-stock product on `All Items` in a mobile viewport (`< 1024px`), opens `More` on the bottom bulk dock, taps `Consume All`, and confirms in `ConfirmModal`
- **THEN** the application calls `POST /api/products/{id}/consume-all` only for the selected product(s) with `in_stock_count > 0`, leaves out-of-stock products untouched, closes `ConfirmModal` once the requests settle, clears the selection on full success, and displays a batch `Undo` toast covering every consumed item ID

#### Scenario: Partial failure when consuming all items retains failed product IDs
- **WHEN** a user selects two in-stock products, clicks `Consume All`, confirms in `ConfirmModal`, and one product's `POST /api/products/{id}/consume-all` request succeeds while the other fails
- **THEN** `ConfirmModal` closes once the requests settle, the failed product ID remains selected, an error message is shown, inventory queries refresh, and the `Undo` toast remains available for the succeeded product's consumed items

#### Scenario: Consume All is hidden when no selected products are in stock
- **WHEN** a user selects only out-of-stock products (`in_stock_count === 0`) on `All Items` and opens `More`
- **THEN** `Consume All` is not rendered in the `More` menu or mobile sheet

#### Scenario: Consume All is exclusive to product list pages
- **WHEN** a user selects one or more in-stock items on `/products/:id` and opens `More` in the item bulk bar or mobile sheet
- **THEN** `Consume All` is not rendered
