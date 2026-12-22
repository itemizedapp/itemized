# Spec Delta

## ADDED Requirements

### Requirement: Category default locations and inheritance
Categories SHALL support an optional `default_location_id` referencing `locations(id)` with `ON DELETE SET NULL`. An unset (`null`) `default_location_id` SHALL inherit from the nearest ancestor category with a non-null `default_location_id` (two-state inheritance with no explicit "block inheritance" state). Updating a category's `default_location_id` SHALL affect only future product-creation suggestions and fallbacks and SHALL NOT retroactively modify existing products.

`POST /api/categories` SHALL accept an optional nullable `default_location_id`, rejecting unknown or non-positive location IDs with HTTP 422 Unprocessable Entity. `PATCH /api/categories/{id}` SHALL treat `default_location_id` as presence-aware: omitting the key SHALL preserve the stored value, explicit `null` SHALL clear it, and a non-null ID SHALL be validated against `locations` (returning HTTP 422 on unknown or non-positive IDs). Category responses (`GET /api/categories`, `GET /api/categories/{id}`, `POST /api/categories`, and `PATCH /api/categories/{id}`) SHALL include:
- `default_location_id` (`integer | null`, direct setting)
- `default_location_name` (`string`, omitted when unset; full location `hierarchy_name` when directly set)
- `effective_default_location_id` (`integer | null`, resolved from self or nearest ancestor)
- `effective_default_location_name` (`string`, omitted when unresolved; full location `hierarchy_name` when resolved)
- `default_location_inherited` (`boolean`, `true` when resolved from an ancestor rather than directly set)
- `default_location_source_category_id` (`integer`, omitted unless inherited; ID of the ancestor providing the effective default)
- `default_location_source_category_name` (`string`, omitted unless inherited; short `name` of the ancestor providing the effective default)

#### Scenario: Creating a category with a direct default location
- **WHEN** an authenticated user sends `POST /api/categories` with `name: "Dairy & Eggs"` and `default_location_id` pointing to `Kitchen > Refrigerator`
- **THEN** the system persists `default_location_id` and returns HTTP 201 with `default_location_id`, `default_location_name: "Kitchen > Refrigerator"`, `effective_default_location_id`, `effective_default_location_name: "Kitchen > Refrigerator"`, and `default_location_inherited: false`

#### Scenario: Child category inherits nearest ancestor default location
- **WHEN** `Groceries` has `default_location_id` set to `Kitchen > Pantry`, child `Dairy & Eggs` has `default_location_id` set to `Kitchen > Refrigerator`, and grandchild `Cheese` has `default_location_id: null`
- **THEN** `GET /api/categories` returns `Cheese` with `default_location_id: null`, `effective_default_location_id` matching `Kitchen > Refrigerator`, `effective_default_location_name: "Kitchen > Refrigerator"`, `default_location_inherited: true`, `default_location_source_category_id` matching `Dairy & Eggs`, and `default_location_source_category_name: "Dairy & Eggs"`

#### Scenario: Omitting default_location_id on PATCH preserves it while null clears it
- **WHEN** a category has a direct `default_location_id` and a client sends `PATCH /api/categories/{id}` with `{"name": "Renamed", "parent_id": null}` (omitting `default_location_id`)
- **THEN** the stored `default_location_id` is preserved unchanged
- **AND** when the client subsequently sends `PATCH /api/categories/{id}` with `{"name": "Renamed", "parent_id": null, "default_location_id": null}`, the direct `default_location_id` is cleared and inheritance from any ancestor resumes

#### Scenario: Rejecting unknown default_location_id on category create or update
- **WHEN** a client sends `POST /api/categories` or `PATCH /api/categories/{id}` with a non-existent or non-positive `default_location_id`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity without modifying categories

#### Scenario: Deleting a location clears category default references without blocking deletion
- **WHEN** a location is referenced only by a category's `default_location_id` (and by no products) and a client sends `DELETE /api/locations/{id}`
- **THEN** the location is deleted with HTTP 200 and the category's `default_location_id` becomes `null` (falling back to any ancestor default location or none)

#### Scenario: Changing a category default location does not modify existing products
- **WHEN** product `Milk` already has `default_location_id` set to `Garage > Fridge` and a user changes `Dairy & Eggs`'s `default_location_id` to `Kitchen > Refrigerator`
- **THEN** `Milk`'s stored `default_location_id` remains `Garage > Fridge`

### Requirement: Category default location fallback on product creation
Product creation endpoints (`POST /api/products`, `POST /api/workflows/purchase` with `new_product`, `POST /api/shopping/cart` with `new_product`, and `POST /api/shopping-list` creating a product by `name`) SHALL keep `products.default_location_id` non-null and SHALL fall back to the specified category's `effective_default_location_id` when `default_location_id` is omitted or `0`/`null`. An explicitly provided `default_location_id` SHALL always take precedence (and unknown or non-positive values other than omitted/`0`/`null` SHALL be rejected with HTTP 422). When neither the request nor the category's ancestry provides a location, the system SHALL reject the request with HTTP 422 Unprocessable Entity.

#### Scenario: Creating a product without default_location_id inherits from category ancestry
- **WHEN** `Groceries` has `default_location_id` set to `Kitchen > Pantry`, child `Baking` has `default_location_id: null`, and a client sends `POST /api/products` with `name: "Flour"`, `category_id` for `Baking`, and omits `default_location_id`
- **THEN** the system resolves `default_location_id` to `Kitchen > Pantry`, persists the product with `default_location_id` pointing to `Kitchen > Pantry`, and returns HTTP 201

#### Scenario: Explicit default_location_id overrides category default
- **WHEN** `Dairy & Eggs` has `default_location_id` set to `Kitchen > Refrigerator` and a client sends `POST /api/products` with `category_id` for `Dairy & Eggs` and `default_location_id` pointing to `Garage > Fridge`
- **THEN** the product is saved with `default_location_id` pointing to `Garage > Fridge`

#### Scenario: Omitting default_location_id when category ancestry has no default fails with 422
- **WHEN** a category and all of its ancestors have `default_location_id: null` and a client sends `POST /api/products`, `POST /api/workflows/purchase` (`new_product`), `POST /api/shopping/cart` (`new_product`), or `POST /api/shopping-list` (`name`) without `default_location_id`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity without creating a product

#### Scenario: Fallback applies across purchase, cart, and shopping-list product creation
- **WHEN** `Frozen Foods` has `effective_default_location_id` set to `Kitchen > Freezer` and a client creates a new product via `POST /api/workflows/purchase` (`new_product`), `POST /api/shopping/cart` (`new_product`), or `POST /api/shopping-list` (`name`) omitting `default_location_id`
- **THEN** the newly created product persists `default_location_id` pointing to `Kitchen > Freezer`

## MODIFIED Requirements

### Requirement: Idempotent starter taxonomy seeding
The system SHALL provide `POST /api/onboarding/starter-taxonomy` for authenticated users to atomically seed curated grocery-store categories (`Groceries`, `Household`) and universal household locations (`Kitchen`, `Garage`, `Bathroom`, `Laundry` with freezer flags). It SHALL accept optional `categories` and `locations` booleans (defaulting to `true`), skip existing case-insensitive trimmed names under the same parent, seed locations before categories when both are requested, attach curated default locations only to newly created starter categories whose target starter location exists (never overwriting `default_location_id` on existing categories), and return HTTP 200 with created counts.

#### Scenario: Loading full starter taxonomy on a fresh instance
- **WHEN** an authenticated user sends `POST /api/onboarding/starter-taxonomy` with an empty body `{}` on an instance with zero categories and zero locations
- **THEN** the system inserts the curated `Kitchen`, `Garage`, `Bathroom`, and `Laundry` location trees (with `Kitchen > Freezer` and `Garage > Chest Freezer` marked `is_freezer = true`) and the `Groceries` and `Household` category trees in a single transaction, setting curated `default_location_id` values on newly created starter categories whose target locations exist (e.g., `Groceries` to `Kitchen > Pantry`, `Dairy & Eggs` and `Produce` to `Kitchen > Refrigerator`, `Frozen Foods` to `Kitchen > Freezer`, `Beauty & Personal Care` and `Medical Supplies` to `Bathroom > Cabinet`, `Cleaning Supplies` to `Laundry`)
- **AND** returns HTTP 200 with `categories_created > 0` and `locations_created > 0`

#### Scenario: Re-running starter taxonomy is idempotent
- **WHEN** an authenticated user sends `POST /api/onboarding/starter-taxonomy` after starter taxonomy (or a subset of matching category/location names) already exists
- **THEN** existing categories and locations matching by case-insensitive trimmed name under the same parent are preserved without creating duplicates
- **AND** only missing starter nodes are inserted, returning HTTP 200 with accurate created counts (including `0` when all starter nodes already exist)

#### Scenario: Re-running starter taxonomy preserves customized category defaults
- **WHEN** an existing starter category has a customized or cleared `default_location_id` and a user re-runs `POST /api/onboarding/starter-taxonomy`
- **THEN** the existing category's `default_location_id` is left unchanged

#### Scenario: Loading only categories or only locations
- **WHEN** an authenticated user sends `POST /api/onboarding/starter-taxonomy` with `{ "categories": true, "locations": false }` (or vice versa)
- **THEN** the system seeds only the requested taxonomy type and leaves the other table untouched
- **AND** when seeding only categories while matching starter locations already exist, newly created starter categories still receive their curated `default_location_id`

#### Scenario: Unauthenticated request is rejected
- **WHEN** an unauthenticated client sends `POST /api/onboarding/starter-taxonomy`
- **THEN** the system rejects the request with HTTP 401 Unauthorized
