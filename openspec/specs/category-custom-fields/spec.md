# category-custom-fields Specification

## Purpose

Lets households define category-inherited custom metadata fields (optional or required) scoped to products (with variant overrides) or individual items, with masking and interactive-only reveal controls for sensitive fields.

## Requirements

### Requirement: Category custom field definitions and inheritance
Users SHALL be able to list, create, update, reorder, and delete custom field definitions on categories via `/api/categories/{id}/fields`. Each field SHALL define `name`, stable snake_case `key` (`^[a-z][a-z0-9_]{0,63}$`), immutable `scope` (`"product"` or `"item"`), immutable `field_type` (`"text"`, `"number"`, or `"boolean"`), `required` flag (default `false`), `sensitive` flag, and `sort_order`. Definitions SHALL inherit down descendant categories, ordered root-to-leaf then by `sort_order ASC, id ASC`.

#### Scenario: Creating a category custom field derives key when omitted
- **WHEN** an authenticated household user sends `POST /api/categories/{id}/fields` with `name: "Card Number"`, `scope: "item"`, and `field_type: "text"` (omitting `key`)
- **THEN** the system persists the field with `key: "card_number"`, `required: false`, `sensitive: false`, and returns HTTP 201

#### Scenario: Child categories inherit parent fields
- **WHEN** category `Food` defines `calories` and child category `Food > Pantry` defines `allergens`
- **THEN** `GET /api/categories/{pantry_id}/fields` returns `calories` as inherited followed by `allergens` as direct

#### Scenario: Duplicate keys along an ancestor-descendant branch are rejected
- **WHEN** a user creates a field with key `calories` on `Food > Pantry` while ancestor `Food` (or a descendant) already defines `calories`, or reparents a category creating a branch collision
- **THEN** the system rejects the mutation with HTTP 422 Unprocessable Entity or HTTP 409 Conflict without modifying definitions

#### Scenario: Scope and field_type are immutable after creation
- **WHEN** a user sends `PATCH /api/categories/{id}/fields/{fieldId}` attempting to change `scope` or `field_type`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity while permitting updates to `name`, `required`, `sensitive`, and `sort_order`

#### Scenario: Deleting a category custom field cascades its stored values
- **WHEN** an authenticated user sends `DELETE /api/categories/{id}/fields/{fieldId}`
- **THEN** the system deletes the field definition and all associated product, variant, and item values and returns HTTP 200

### Requirement: Scoped custom field persistence and product-variant resolution
`product`-scoped fields SHALL be stored on `Product` and optionally overridden on `Variant` via `custom_fields` on product and variant endpoints, and via `new_product.custom_fields` and `variant_custom_fields` on `POST /api/workflows/purchase`, `POST /api/shopping/cart`, and `PATCH /api/shopping/cart/{cartItemId}`. `item`-scoped fields SHALL be stored on `Item` only via item and purchase endpoints. When `required: true`, writes SHALL reject missing or cleared values with HTTP 422 according to scope (`Product`: required on create and on edit when no value exists; `Variant`: required on create/edit only when the parent `Product` lacks a stored value; `Item`: required on create/purchase and on edit when no value exists, while permitting lifecycle-only `consumed_on_date`/`consumed_reason`/`opened_on_date` patches on legacy items). All custom fields SHALL reject type or scope mismatches with HTTP 422 and preserve stored values across category changes and product merges.

#### Scenario: Required product field enforced on product create and edit
- **WHEN** a category defines a `product`-scoped field with `required: true`
- **THEN** creating a product without that field (or editing an existing product without a value, or clearing its value) fails with HTTP 422 Unprocessable Entity, while editing an existing product that already has a stored value (including a populated sensitive value) succeeds without re-submitting it

#### Scenario: Required product field on variant falls back to product value
- **WHEN** a category defines a `product`-scoped field with `required: true`
- **THEN** creating or editing a variant without supplying that field succeeds when the parent product has a stored value (and clearing a variant override restores inheritance), whereas creating a variant when the parent product lacks a value fails with HTTP 422 Unprocessable Entity

#### Scenario: Required item field enforced on item create, purchase, and edit
- **WHEN** a category defines an `item`-scoped field with `required: true`
- **THEN** creating an item via `POST /api/items`, purchasing via `POST /api/workflows/purchase`, or editing an existing item without a value (or clearing its value) fails with HTTP 422 Unprocessable Entity, while lifecycle-only patches (`consumed_on_date`, `consumed_reason`, `opened_on_date`) on legacy items continue to succeed

#### Scenario: Creating a product or attaching a new variant during purchase or cart workflows persists product-scoped custom fields
- **WHEN** a client submits `new_product.custom_fields` and/or `variant_custom_fields` to `POST /api/workflows/purchase`, `POST /api/shopping/cart`, or `PATCH /api/shopping/cart/{cartItemId}`
- **THEN** the system persists valid `product`-scoped values on the created `Product` and/or `Variant`, and rejects scope or type mismatches with HTTP 422 Unprocessable Entity without creating or mutating records

#### Scenario: Variant override overlays product default while omitting clears override
- **WHEN** a `product`-scoped number field `calories` is set to `180` on a product, `220` on Variant A, and omitted on Variant B
- **THEN** effective values resolve `calories: 220` for Variant A and `180` for Variant B, and setting `calories: null` on Variant A restores inheritance of `180`

#### Scenario: Scope mismatch is rejected on write
- **WHEN** a client submits an `item`-scoped key in `PATCH /api/products/{id}` or `PATCH /api/variants/{id}`, or a `product`-scoped key in `PATCH /api/items/{id}`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity without mutating values

#### Scenario: Text fields preserve leading zeros and long digit strings
- **WHEN** a client sets a `text` field to `"0042"` or `"6006491234567890"`
- **THEN** the system stores and returns the exact string without numeric coercion or truncation

#### Scenario: Recategorizing or merging preserves existing values
- **WHEN** a product is moved to another category or merged via `POST /api/products/merge`
- **THEN** existing product, variant, and item custom field values remain intact in storage, and merges retain the target product's values plus moved variants' and items' values

### Requirement: Sensitive field masking and interactive-only retrieval
Fields marked `sensitive: true` SHALL NEVER be included in `GET /api/items` or `GET /api/products`. `GET /api/products/{id}` SHALL omit sensitive plaintext by default, returning `sensitive_fields_set` keys per entity so clients know which sensitive fields are populated, and SHALL return sensitive plaintext only when `?include_sensitive=true` is requested by an interactive session rather than a Personal API Token.

#### Scenario: Default product detail omits sensitive plaintext but indicates populated keys
- **WHEN** an item has sensitive field `pin = "0451"` and an authenticated client requests `GET /api/products/{id}` without `include_sensitive=true`
- **THEN** the response omits `pin` from `custom_fields` and includes `"pin"` in the item's `sensitive_fields_set` array

#### Scenario: Interactive session can reveal sensitive values
- **WHEN** a user authenticated with a browser session cookie, trusted Home Assistant Ingress header, or Demo Mode requests `GET /api/products/{id}?include_sensitive=true`
- **THEN** the system returns HTTP 200 including sensitive plaintext in `custom_fields`

#### Scenario: Personal API Tokens are denied sensitive plaintext
- **WHEN** a client authenticated with an `itm_...` Personal API Token requests `GET /api/products/{id}?include_sensitive=true` in either local mode or Home Assistant mode
- **THEN** the system rejects the request with HTTP 403 Forbidden without returning sensitive plaintext

### Requirement: Custom field definition mutations require an interactive session
Creating, updating, or deleting category custom field definitions (`POST /api/categories/{id}/fields`, `PATCH /api/categories/{id}/fields/{fieldId}`, and `DELETE /api/categories/{id}/fields/{fieldId}`) SHALL require an interactive session. Requests authenticated with an `itm_...` Personal API Token SHALL be rejected with HTTP 403 Forbidden without modifying definitions. Listing definitions via `GET /api/categories/{id}/fields` SHALL remain available to Personal API Tokens.

#### Scenario: Personal API Tokens cannot create a field definition
- **WHEN** a client authenticated with an `itm_...` Personal API Token sends `POST /api/categories/{id}/fields` in local or Home Assistant mode
- **THEN** the system rejects the request with HTTP 403 Forbidden and does not create the field definition

#### Scenario: Personal API Tokens cannot toggle sensitive or update a field definition
- **WHEN** a client authenticated with an `itm_...` Personal API Token sends `PATCH /api/categories/{id}/fields/{fieldId}` with `{"sensitive": false}` and then requests `GET /api/products/{id}` or `GET /api/items`
- **THEN** the system rejects the patch with HTTP 403 Forbidden, does not change the definition, and continues to omit the sensitive plaintext from product and item responses

#### Scenario: Personal API Tokens cannot delete a field definition
- **WHEN** a client authenticated with an `itm_...` Personal API Token sends `DELETE /api/categories/{id}/fields/{fieldId}`
- **THEN** the system rejects the request with HTTP 403 Forbidden and does not delete the definition or its stored values

#### Scenario: Interactive sessions can still manage field definitions
- **WHEN** a user authenticated with a browser session cookie, local bearer session, Demo Mode, or trusted Home Assistant Ingress header sends create, patch, or delete requests to category custom field endpoints
- **THEN** the system processes the mutation normally
