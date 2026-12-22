# Spec Delta

## MODIFIED Requirements

### Requirement: Category custom field definitions and inheritance
Users SHALL be able to list, create, update, reorder, and delete custom field definitions on categories via `/api/categories/{id}/fields`. Each field SHALL define `name`, stable snake_case `key` (`^[a-z][a-z0-9_]{0,63}$`), immutable `scope` (`"product"` or `"item"`), immutable `field_type` (`"text"`, `"number"`, `"boolean"`, or `"image"`), `required` flag (default `false`), `sensitive` flag, and `sort_order`. Definitions SHALL inherit down descendant categories, ordered root-to-leaf then by `sort_order ASC, id ASC`. Bulk reordering via `PUT /api/categories/{id}/fields/reorder` SHALL accept `{"field_ids": [...]}` containing the exact set of direct field IDs for that category without duplicates, update all `sort_order` values atomically in a single SQLite transaction, and return HTTP 200 with the updated resolved `fields`.

#### Scenario: Creating a category custom field derives key when omitted
- **WHEN** an authenticated household user sends `POST /api/categories/{id}/fields` with `name: "Card Number"`, `scope: "item"`, and `field_type: "text"` (omitting `key`)
- **THEN** the system persists the field with `key: "card_number"`, `required: false`, `sensitive: false`, and returns HTTP 201

#### Scenario: Creating an image category custom field
- **WHEN** an authenticated household user sends `POST /api/categories/{id}/fields` with `name: "Cooking Instructions"`, `scope: "product"`, and `field_type: "image"`
- **THEN** the system persists the field with `key: "cooking_instructions"`, `field_type: "image"`, `required: false`, `sensitive: false`, and returns HTTP 201

#### Scenario: Child categories inherit parent fields
- **WHEN** category `Food` defines `calories` and child category `Food > Pantry` defines `allergens`
- **THEN** `GET /api/categories/{pantry_id}/fields` returns `calories` as inherited followed by `allergens` as direct

#### Scenario: Duplicate keys along an ancestor-descendant branch are rejected
- **WHEN** a user creates a field with key `calories` on `Food > Pantry` while ancestor `Food` (or a descendant) already defines `calories`, or reparents a category creating a branch collision
- **THEN** the system rejects the mutation with HTTP 422 Unprocessable Entity or HTTP 409 Conflict without modifying definitions

#### Scenario: Scope and field_type are immutable after creation
- **WHEN** a user sends `PATCH /api/categories/{id}/fields/{fieldId}` attempting to change `scope` or `field_type`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity while permitting updates to `name`, `required`, `sensitive`, and `sort_order`

#### Scenario: Atomically reordering direct custom fields across multiple positions
- **WHEN** a category defines direct fields `[A, B, C]` and an interactive user sends `PUT /api/categories/{id}/fields/reorder` with `{"field_ids": [C, A, B]}`
- **THEN** the system updates `sort_order` atomically to `C: 0, A: 1, B: 2` in one SQLite transaction and returns HTTP 200 with resolved `fields` reflecting the new order (with any inherited parent fields remaining ahead of direct fields)

#### Scenario: Rejecting invalid, incomplete, duplicate, or inherited field_ids on reorder
- **WHEN** a user sends `PUT /api/categories/{id}/fields/reorder` with missing direct IDs, duplicate IDs, an inherited parent field ID, or an unknown field ID
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity without modifying any `sort_order` values (and returns HTTP 404 Not Found if the category itself does not exist)

#### Scenario: Deleting a category custom field cascades its stored values
- **WHEN** an authenticated user sends `DELETE /api/categories/{id}/fields/{fieldId}`
- **THEN** the system deletes the field definition and all associated product, variant, and item values (making any now-unreferenced image blobs eligible for cleanup) and returns HTTP 200

### Requirement: Custom field definition mutations require an interactive session
Creating, updating, reordering, or deleting category custom field definitions (`POST /api/categories/{id}/fields`, `PATCH /api/categories/{id}/fields/{fieldId}`, `PUT /api/categories/{id}/fields/reorder`, and `DELETE /api/categories/{id}/fields/{fieldId}`) SHALL require an interactive session. Requests authenticated with an `itm_...` Personal API Token SHALL be rejected with HTTP 403 Forbidden without modifying definitions. Listing definitions via `GET /api/categories/{id}/fields` SHALL remain available to Personal API Tokens.

#### Scenario: Personal API Tokens cannot create a field definition
- **WHEN** a client authenticated with an `itm_...` Personal API Token sends `POST /api/categories/{id}/fields` in local or Home Assistant mode
- **THEN** the system rejects the request with HTTP 403 Forbidden and does not create the field definition

#### Scenario: Personal API Tokens cannot toggle sensitive or update a field definition
- **WHEN** a client authenticated with an `itm_...` Personal API Token sends `PATCH /api/categories/{id}/fields/{fieldId}` with `{"sensitive": false}` and then requests `GET /api/products/{id}` or `GET /api/items`
- **THEN** the system rejects the patch with HTTP 403 Forbidden, does not change the definition, and continues to omit the sensitive plaintext from product and item responses

#### Scenario: Personal API Tokens cannot reorder field definitions
- **WHEN** a client authenticated with an `itm_...` Personal API Token sends `PUT /api/categories/{id}/fields/reorder` with valid `field_ids`
- **THEN** the system rejects the request with HTTP 403 Forbidden without modifying any field `sort_order`

#### Scenario: Personal API Tokens cannot delete a field definition
- **WHEN** a client authenticated with an `itm_...` Personal API Token sends `DELETE /api/categories/{id}/fields/{fieldId}`
- **THEN** the system rejects the request with HTTP 403 Forbidden and does not delete the definition or its stored values

#### Scenario: Interactive sessions can still manage field definitions
- **WHEN** a user authenticated with a browser session cookie, local bearer session, Demo Mode, or trusted Home Assistant Ingress header sends create, patch, reorder, or delete requests to category custom field endpoints
- **THEN** the system processes the mutation normally
