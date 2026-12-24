# Spec Delta

## MODIFIED Requirements

### Requirement: Product QR quick actions
When viewing a product on `/go/p/:id`, the screen SHALL display the product's name, category, in-stock count, and shopping list status, and SHALL list all in-stock items ordered by soonest `due_on_date` (FIFO, or strictly FIFO when `product.disable_due_date` is `true`). When `product.disable_due_date` is `true`, item rows and the **Consume Next** preview SHALL suppress due-date text and badges. The screen SHALL provide:
- When at least one in-stock item exists: a prominent **Consume Next** one-tap action (`amber` solid styling) targeting the soonest-due item (`reason: "used"`, with **Undo**), plus per-item **Consume** (`amber` solid), **Mark Spoiled** (secondary action), **Open** (`amber` tinted/outlined, when unopened), and **Transfer** (via location picker) actions with inline **Undo** for consume/spoil/open
- A **Quick Add (+1)** restock action (`POST /api/items` with quantity `1`, the product's default location, and calculated/default due date when `product.disable_due_date` is `false`, or omitting `due_on_date` when `true`) so household members can quickly log a newly bought unit (especially when stock is `0`)
- A **Shopping List** toggle (`POST /api/products/:id/toggle-shopping-list`)
- A link to the full product detail page (`/products/:id`)

#### Scenario: One-tap Consume Next on a product with multiple in-stock items
- **WHEN** a user opens `/go/p/5` for a product with two in-stock items due `2026-12-01` and `2026-12-15` and taps **Consume Next** (styled in solid `amber`)
- **THEN** the system consumes the `2026-12-01` item (`reason: "used"`), decrements the displayed in-stock count, and displays an **Undo** button that restores the consumed item

#### Scenario: Marking a specific item spoiled on a product QR screen
- **WHEN** a user opens `/go/p/5` and taps **Mark Spoiled** on an in-stock item row
- **THEN** the system marks that item consumed with `reason: "spoiled"`, removes it from the active list, and shows an inline **Undo** button

#### Scenario: Transferring a specific item from a product QR screen
- **WHEN** a user opens `/go/p/5`, taps **Transfer** on an in-stock item row, picks a destination location, and confirms
- **THEN** the item is transferred via `POST /api/items/:id/transfer` and the list updates with its new location and due date

#### Scenario: Restocking an out-of-stock product from its QR screen
- **WHEN** a user opens `/go/p/5` for a product with `0` in-stock items and `disable_due_date = false`, and taps **Quick Add (+1)**
- **THEN** the system creates one new item in the product's default location with its calculated/default due date and displays it in the in-stock list

#### Scenario: Quick Add and item rows suppress due dates for disabled products
- **WHEN** a user opens `/go/p/5` for a product with `disable_due_date = true`
- **THEN** item rows and the **Consume Next** summary suppress due-date badges and due-date text
- **AND** tapping **Quick Add (+1)** submits `POST /api/items` without `due_on_date`, creating the item with `due_on_date = null`
