# Spec Delta

## ADDED Requirements

### Requirement: Bulk Mark Spoiled action on inventory lists
Inventory list views SHALL keep row quick-consume defaulting to `"used"` with a clean `Undo`-only toast, and SHALL provide **Mark Spoiled** inside the `ProductsBulkBar` `More` overflow menu when at least one selected product has `in_stock_count > 0`, consuming each selected product's next-due item with `{"reason": "spoiled"}` and showing the standard `Undo` toast.

#### Scenario: Marking selected inventory products spoiled from the bulk More menu
- **WHEN** a user selects one or more in-stock products on an inventory list (such as `Overdue`), opens the `More` menu on the bulk action bar (or mobile bottom dock sheet), and selects **Mark Spoiled**
- **THEN** the UI calls `POST /api/products/{id}/consume-next` with `{"reason": "spoiled"}` for each selected in-stock product, refreshes the list and sidebar counts, and displays a toast with `Undo`

#### Scenario: Mark Spoiled is hidden in bulk More menu when no selected products are in stock
- **WHEN** a user selects only out-of-stock products (`in_stock_count === 0`) on `All Items` and opens `More`
- **THEN** **Mark Spoiled** is not rendered in the `More` menu
