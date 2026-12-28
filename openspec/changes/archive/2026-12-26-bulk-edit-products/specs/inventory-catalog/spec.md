# Spec Delta

## ADDED Requirements

### Requirement: Bulk product metadata updates
The system SHALL provide `POST /api/products/bulk` accepting `action: "update"`, a non-empty `product_ids` array, and a non-empty `fields` JSON object to update core organization and rule settings across multiple products in a single atomic SQLite transaction, returning HTTP 200 with `{"processed": N}` (where `N` is the number of deduplicated existing products updated) and broadcasting inventory and shopping SSE updates once when `processed > 0`.

Supported keys in `fields` SHALL be: `category_id`, `default_location_id`, `disable_due_date`, `use_average_for_due_date`, `default_due_days`, `default_due_days_on_open`, `default_due_days_on_freeze`, `default_due_days_on_thaw`, `minimum_value`, `track_partial_stock`, `replenish_lead_days`, and `label_print_mode`. Omitted keys SHALL remain unchanged on each product. Unknown keys (including `name`, measurement fields, `use_item_names`, `use_item_measurements`, and `custom_fields`), unsupported `action` values, empty `product_ids`, empty or non-object `fields`, invalid value types, missing or unknown `category_id` or `default_location_id`, invalid `label_print_mode`, non-positive due-day or `replenish_lead_days` values, or negative `minimum_value` values SHALL be rejected atomically with HTTP 422 Unprocessable Entity without mutating any product.

Setting `disable_due_date: true` SHALL be non-destructive, preserving untouched stored `default_due_days`, `default_due_days_on_open`, `default_due_days_on_freeze`, `default_due_days_on_thaw`, `use_average_for_due_date`, and existing `items.due_on_date` values.

When `replenish_lead_days` is explicitly provided as a non-null positive integer, every updated product's effective post-patch state MUST have `track_partial_stock = true` and `minimum_value >= 1`; otherwise the entire request SHALL fail with HTTP 422 Unprocessable Entity without mutating any product. When `replenish_lead_days` is omitted (or `null`) and a product's effective post-patch state has `track_partial_stock = false` or `minimum_value` unset/`< 1`, the system SHALL automatically clear `replenish_lead_days` to `null` for that product.

Mirroring `POST /api/items/bulk`, `POST /api/products/bulk` (`action: "update"`) SHALL skip required category custom-field enforcement while preserving all existing stored product, variant, and item custom field values across category moves.

#### Scenario: Atomically updating selected product fields while preserving omitted keys
- **WHEN** an authenticated client sends `POST /api/products/bulk` with `action: "update"`, `product_ids: [1, 2, 1]`, and `fields: {"category_id": 5, "label_print_mode": "single"}`
- **THEN** products `1` and `2` are updated once each in a single transaction with `category_id = 5` and `label_print_mode = "single"`, omitted fields (`default_location_id`, due-date rules, replenishment fields) remain unchanged on each product, inventory and shopping SSE events are broadcast once, and HTTP 200 returns `{"processed": 2}`

#### Scenario: Disabling due dates in bulk is non-destructive
- **WHEN** products with saved `default_due_days`, lifecycle day defaults, and `use_average_for_due_date = true` are updated via `POST /api/products/bulk` with `fields: {"disable_due_date": true}`
- **THEN** each product persists `disable_due_date = true` while retaining its stored due-day defaults, `use_average_for_due_date`, and existing items' `due_on_date` values

#### Scenario: Auto-clearing replenish_lead_days when prerequisites are removed
- **WHEN** product A has `track_partial_stock = true`, `minimum_value = 2`, and `replenish_lead_days = 7`, and a client sends `POST /api/products/bulk` (`action: "update"`) with `fields: {"track_partial_stock": false}` (or `fields: {"minimum_value": null}` or `fields: {"minimum_value": 0}`) without specifying `replenish_lead_days`
- **THEN** the update succeeds with HTTP 200 and clears product A's `replenish_lead_days` to `null`

#### Scenario: Rejecting explicit replenish_lead_days when a selected product lacks prerequisites
- **WHEN** a client sends `POST /api/products/bulk` (`action: "update"`) for products `[1, 2]` with `fields: {"replenish_lead_days": 5}` where product `1` has `track_partial_stock = true, minimum_value = 2` and product `2` has `track_partial_stock = false` (or `minimum_value = null`)
- **THEN** the request fails with HTTP 422 Unprocessable Entity and neither product is modified

#### Scenario: Recategorizing into a category with required custom fields succeeds and preserves stored values
- **WHEN** a target category defines a `required: true` product-scoped custom field and selected products lack a value for that field (while retaining stored custom field values from their prior category)
- **THEN** `POST /api/products/bulk` (`action: "update"`) with `fields: {"category_id": target_category_id}` succeeds with HTTP 200, updates `category_id`, and preserves all existing stored product, variant, and item custom field values

#### Scenario: Atomic HTTP 422 rejection on invalid keys, references, or numeric bounds
- **WHEN** a client sends `POST /api/products/bulk` (`action: "update"`) containing an unsupported key (such as `name`, `weight_value`, or `custom_fields`), an unknown `category_id` or `default_location_id`, an invalid `label_print_mode`, a non-positive due-day or `replenish_lead_days` value, a negative `minimum_value`, an empty `fields` object, or an empty `product_ids` array
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity and leaves all products unchanged
