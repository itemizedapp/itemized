# category-custom-fields Specification

## Purpose

Lets households define category-inherited custom metadata fields (optional or required) scoped to products (with variant overrides) or individual items, with masking and interactive-only reveal controls for sensitive fields.

## Requirements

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

### Requirement: Scoped custom field persistence and product-variant resolution
`product`-scoped fields SHALL be stored on `Product` and optionally overridden on `Variant` via `custom_fields` on product and variant endpoints, and via `new_product.custom_fields` and `variant_custom_fields` on `POST /api/workflows/purchase`, `POST /api/shopping/cart`, and `PATCH /api/shopping/cart/{cartItemId}`. `item`-scoped fields SHALL be stored on `Item` only via item and purchase endpoints. For `image`-typed fields, writes SHALL accept an existing opaque `image_id` string returned by `POST /api/custom-field-images` (allowing multiple value rows, such as multi-quantity purchases, to reference the same `image_id`), reject unknown or non-string `image_id` values with HTTP 422, and clear the reference on `null` or `""`. When `required: true`, writes SHALL reject missing or cleared values with HTTP 422 according to scope (`Product`: required on create and on edit when no value exists; `Variant`: required on create/edit only when the parent `Product` lacks a stored value; `Item`: required on create/purchase and on edit when no value exists, while permitting lifecycle-only `consumed_on_date`/`consumed_reason`/`opened_on_date` patches on legacy items). All custom fields SHALL reject type or scope mismatches with HTTP 422 and preserve stored values across category changes and product merges.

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

#### Scenario: Image field accepts uploaded image ID and supports multi-quantity purchase sharing
- **WHEN** a client uploads an image via `POST /api/custom-field-images` receiving `id` and submits `custom_fields: {"label_photo": "<id>"}` to `POST /api/workflows/purchase` with `quantity: 3`
- **THEN** all 3 created items store a reference to `<id>` without duplicating the image blob, and clearing one item's field removes only that item's reference without deleting the image blob while the other 2 items still reference it

#### Scenario: Image field rejects unknown image ID
- **WHEN** a client submits `custom_fields: {"cooking_instructions": "nonexistent-id"}` to `PATCH /api/products/{id}`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity without modifying existing custom field values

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
Fields marked `sensitive: true` SHALL NEVER be included in `GET /api/items` or `GET /api/products`. `GET /api/products/{id}` SHALL omit sensitive plaintext (and sensitive `image_id` values) by default, returning `sensitive_fields_set` keys per entity so clients know which sensitive fields are populated, and SHALL return sensitive values only when `?include_sensitive=true` is requested by an interactive session rather than a Personal API Token.

#### Scenario: Default product detail omits sensitive plaintext but indicates populated keys
- **WHEN** an item has sensitive field `pin = "0451"` and an authenticated client requests `GET /api/products/{id}` without `include_sensitive=true`
- **THEN** the response omits `pin` from `custom_fields` and includes `"pin"` in the item's `sensitive_fields_set` array

#### Scenario: Default product detail omits sensitive image IDs
- **WHEN** a product or item has a populated `sensitive: true` image field `serial_photo` and an authenticated client requests `GET /api/products/{id}` without `include_sensitive=true`
- **THEN** the response omits `serial_photo` from `custom_fields` and includes `"serial_photo"` in `sensitive_fields_set`

#### Scenario: Interactive session can reveal sensitive values
- **WHEN** a user authenticated with a browser session cookie, trusted Home Assistant Ingress header, or Demo Mode requests `GET /api/products/{id}?include_sensitive=true`
- **THEN** the system returns HTTP 200 including sensitive plaintext and sensitive `image_id` values in `custom_fields`

#### Scenario: Personal API Tokens are denied sensitive plaintext
- **WHEN** a client authenticated with an `itm_...` Personal API Token requests `GET /api/products/{id}?include_sensitive=true` in either local mode or Home Assistant mode
- **THEN** the system rejects the request with HTTP 403 Forbidden without returning sensitive plaintext or image IDs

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

### Requirement: Custom field image upload and retrieval endpoints
Authenticated users (including Personal API Tokens when Demo Mode is inactive) SHALL be able to upload images via `POST /api/custom-field-images` as `multipart/form-data` with field `file`. The server SHALL enforce the configured maximum file size (rejecting oversized uploads with HTTP 413 Request Entity Too Large or HTTP 422 Unprocessable Entity), inspect file magic bytes to allow only `image/jpeg`, `image/png`, and `image/webp` (rejecting SVG, HTML, and all other content types with HTTP 422), store raw bytes outside SQLite behind a blob store using opaque random identifiers (never client filenames or extensions), persist metadata (`id`, `mime_type`, `size_bytes`, `created_at`) in SQLite, and return HTTP 201 with `{"image": {"id", "mime_type", "size_bytes"}}`.

Authenticated clients SHALL be able to fetch stored images via `GET /api/custom-field-images/{id}`. Responses SHALL always set `Content-Type` from the stored sniffed MIME type, `X-Content-Type-Options: nosniff`, and `Content-Security-Policy: default-src 'none'`. When the image is referenced by any `sensitive: true` custom field definition, the server SHALL require an interactive session (rejecting `itm_...` Personal API Tokens with HTTP 403 Forbidden) and send `Cache-Control: private, no-store`; otherwise it SHALL send `Cache-Control: private, max-age=86400, immutable`. Unknown image IDs SHALL return HTTP 404 Not Found.

#### Scenario: Uploading a valid JPEG, PNG, or WebP returns opaque image metadata
- **WHEN** an authenticated user sends `POST /api/custom-field-images` with a valid JPEG, PNG, or WebP file within the configured max file size
- **THEN** the server persists the metadata row and external blob under an opaque random hex ID and responds HTTP 201 with `{"image": {"id": "...", "mime_type": "image/...", "size_bytes": ...}}`

#### Scenario: Rejecting SVG and spoofed file extensions
- **WHEN** a client uploads an SVG document or text file renamed to `.jpg` to `POST /api/custom-field-images`
- **THEN** the server rejects the request with HTTP 422 Unprocessable Entity and stores neither metadata nor blob bytes

#### Scenario: Rejecting uploads exceeding the configured max file size
- **WHEN** the server is configured with a `1MB` max file size and a client uploads a `2MB` PNG to `POST /api/custom-field-images`
- **THEN** the server rejects the request with HTTP 413 Request Entity Too Large (or HTTP 422 Unprocessable Entity) without persisting the image

#### Scenario: Serving a non-sensitive image includes security and private immutable cache headers
- **WHEN** an authenticated client (including a Personal API Token) requests `GET /api/custom-field-images/{id}` for a non-sensitive image
- **THEN** the server responds HTTP 200 with the stored `Content-Type`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'`, `Cache-Control: private, max-age=86400, immutable`, and the raw image bytes

#### Scenario: Personal API Tokens are denied sensitive images
- **WHEN** an image is referenced by a `sensitive: true` custom field and a client authenticated with an `itm_...` Personal API Token requests `GET /api/custom-field-images/{id}`
- **THEN** the server rejects the request with HTTP 403 Forbidden without returning image bytes

#### Scenario: Interactive session fetches a sensitive image without caching
- **WHEN** an image is referenced by a `sensitive: true` custom field and an interactive session requests `GET /api/custom-field-images/{id}`
- **THEN** the server responds HTTP 200 with `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, and `Content-Security-Policy: default-src 'none'`

#### Scenario: Unauthenticated requests cannot upload or fetch images
- **WHEN** an unauthenticated client calls `POST /api/custom-field-images` or `GET /api/custom-field-images/{id}`
- **THEN** the server rejects the request with HTTP 401 Unauthorized

### Requirement: Unreferenced custom field image cleanup
When an image reference is replaced or cleared on a product, variant, or item, or when a parent product/variant/item/field definition is deleted, image rows and stored blobs that have zero remaining references across `product_custom_field_values`, `variant_custom_field_values`, and `item_custom_field_values` SHALL be reclaimed. A startup and periodic garbage-collection sweep SHALL also remove unreferenced image rows and blobs older than a 24-hour grace window so abandoned staged uploads do not leak disk space.

#### Scenario: Replacing an image removes the previous unreferenced blob
- **WHEN** a product's `cooking_instructions` image is updated from `imgA` to `imgB` and no other row references `imgA`
- **THEN** `imgA`'s metadata row and stored blob are removed after the update commits while `imgB` remains accessible

#### Scenario: Shared image survives clearing one reference
- **WHEN** items 1 and 2 both reference `imgA` and item 1 clears `label_photo` to `null`
- **THEN** item 2 continues to serve `imgA` and neither `imgA`'s metadata row nor its blob is deleted

#### Scenario: Orphan sweep removes expired unattached uploads while sparing recent ones
- **WHEN** the garbage-collection sweep runs with unreferenced `oldImg` created more than 24 hours ago and unreferenced `recentImg` created 5 minutes ago
- **THEN** `oldImg` is deleted from both SQLite and the blob store while `recentImg` is preserved
