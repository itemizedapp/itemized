# Spec Delta

## MODIFIED Requirements

### Requirement: Hierarchical categories and locations
The system SHALL support nested `Category` and `Location` trees via optional `parent_id`, `is_freezer`, optional `last_audited_at`, and direct in-stock `item_count` on `Location` responses. Updating a `Category` or `Location` SHALL support renaming, changing/clearing `parent_id`, and toggling `is_freezer`, while rejecting blank names and parent cycles with HTTP 422.

#### Scenario: Location hierarchy display and freezer flag
- **WHEN** a location has a parent location and `is_freezer` set to true
- **THEN** the system preserves the hierarchy path and exposes `is_freezer` for transfer due-date calculations

#### Scenario: Location responses include last_audited_at and item_count
- **WHEN** a client requests `GET /api/locations` or `GET /api/locations/{id}`
- **THEN** each `Location` object includes `last_audited_at` (`null` if never audited, or RFC3339 UTC timestamp of its most recent completed audit) and `item_count` (count of unconsumed items directly in that location)

#### Scenario: Updating a category name and parent
- **WHEN** a client sends `PATCH /api/categories/{id}` with a new non-empty `name` and a valid `parent_id` (or `null` for top-level)
- **THEN** the system persists the updated `name` and `parent_id` and returns HTTP 200 with the updated category including its recomputed `hierarchy_name`

#### Scenario: Updating a location name, parent, and freezer flag
- **WHEN** a client sends `PATCH /api/locations/{id}` with a new non-empty `name`, a valid `parent_id` (or `null` for top-level), and an updated `is_freezer` boolean
- **THEN** the system persists all three fields and returns HTTP 200 with the updated location including its recomputed `hierarchy_name` and `is_freezer` value

#### Scenario: Rejecting blank name on category or location update
- **WHEN** a client sends `PATCH /api/categories/{id}` or `PATCH /api/locations/{id}` with an empty or whitespace-only `name`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity and leaves the stored record unchanged

#### Scenario: Rejecting self-parenting or descendant cycle on update
- **WHEN** `Kitchen` contains child `Fridge` which contains grandchild `Top Shelf`, and a client sends `PATCH /api/locations/{kitchen_id}` with `parent_id` set to `kitchen_id`, `fridge_id`, or `top_shelf_id` (or performs the equivalent cycle update on categories)
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity and leaves the hierarchy unchanged

### Requirement: Instance settings
The system SHALL persist instance-wide configuration in `Setting` records, including `base_url`, `due_date_average_count`, `currency_code` (default `"USD"`), `audit_interval_days` (default `90`, `0..3650`), optional LLM settings, and optional OIDC settings. Updating settings (`PATCH /api/settings`) SHALL be restricted to administrators, and `audit_interval_days` SHALL be exposed in `GET /api/settings` and `GET /api/auth/status`.

#### Scenario: Updating due-date average count
- **WHEN** an administrator updates `due_date_average_count` in settings
- **THEN** subsequent average due-date calculations use the updated value

#### Scenario: Updating currency code in instance settings
- **WHEN** an administrator updates `currency_code` in `PATCH /api/settings` to `"CAD"`
- **THEN** `GET /api/settings` and `GET /api/auth/status` return `"currency_code": "CAD"`

#### Scenario: Non-admin attempts to update instance settings
- **WHEN** an authenticated `member` sends `PATCH /api/settings`
- **THEN** the system rejects the request with HTTP 403 Forbidden and leaves stored settings unchanged

#### Scenario: Default and configurable audit_interval_days setting
- **WHEN** `audit_interval_days` has not been configured
- **THEN** `GET /api/settings` and `GET /api/auth/status` return `"audit_interval_days": 90`
- **AND** when an administrator sends `PATCH /api/settings` with `{"audit_interval_days": 30}` (or `0` to disable), the system persists and returns the updated value, while rejecting negative or out-of-range values with HTTP 422
