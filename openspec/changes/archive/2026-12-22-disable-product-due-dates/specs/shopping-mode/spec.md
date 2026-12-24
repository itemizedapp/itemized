# Spec Delta

## MODIFIED Requirements

### Requirement: Upfront going-to-freezer flag and pre-populated default due date
Each `shopping_cart_items` entry SHALL include a `going_to_freezer` boolean defaulting to `default_location.is_freezer` and overridable by the user. Opening Purchase or Cart Enrichment for a product with `disable_due_date = false` SHALL pre-populate `Due Date` with the computed default due date; when `going_to_freezer` is `true` and `default_due_days_on_freeze` is set, the effective due date SHALL use `default_due_days_on_freeze`. When `disable_due_date` is `true` on the product, Cart Enrichment SHALL hide the `Due Date` input, retain `Going to freezer` for placement with helper text that does not reference freeze due days, and cart commit and put-away SHALL leave `due_on_date` unset and skip freeze/thaw due-date recalculation.

#### Scenario: Purchase form pre-populates computed default due date
- **WHEN** a user scans, selects, or enriches a product with `disable_due_date = false`, `default_due_days = 14` (or a positive rolling average), and `going_to_freezer = false`
- **THEN** the Due Date input in the Purchase or Cart Enrichment form is pre-populated to 14 days from the purchase date so the calendar picker opens near the expected expiration date

#### Scenario: Going-to-freezer overrides manually entered non-freezer due date
- **WHEN** a product has `disable_due_date = false`, `default_due_days_on_freeze = 365`, the user enters a due date 10 days from purchase, and sets `going_to_freezer = true`
- **THEN** the effective due date stored and printed on commit is 365 days from the purchase date rather than 10 days

#### Scenario: Freezer-default product defaults going_to_freezer to true and can be unchecked
- **WHEN** a product's default location has `is_freezer = true` and `disable_due_date = false`
- **THEN** the Purchase / Enrichment form defaults `going_to_freezer` to `true`
- **AND** unchecking `going_to_freezer` computes the effective due date using the non-freezer entered or default due date instead of `default_due_days_on_freeze`

#### Scenario: Disabled due dates hide Due Date in Cart Enrichment and skip commit/put-away calculation
- **WHEN** a user enriches, commits, and puts away a cart item whose product has `disable_due_date = true`
- **THEN** the Cart Enrichment form hides the `Due Date` input and keeps `Going to freezer` with placement-only helper text (without mentioning freeze due days)
- **AND** committing the cart creates items with `effective_due_on_date: null` and `due_on_date: null` (even when `going_to_freezer` is `true` and `default_due_days_on_freeze` is saved)
- **AND** moving the item between freezer and non-freezer locations during put-away does not compute or assign a due date
