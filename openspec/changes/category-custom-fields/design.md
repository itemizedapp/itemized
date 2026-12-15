# Design

## Context

See `proposal.md` for motivation and scope. Currently:
- `categories` supports hierarchical nesting (`parent_id`), and `catalog.go` provides descendant/ancestor helpers (`collectDescendantCategoryIDs`), while `products` and `variants` already implement Product-default / Variant-override semantics for `Measurement`.
- `items` stores a nullable free-text `notes` field, and `GET /api/products/{id}` returns `items[].notes` and `variants[].barcodes[]`, whereas `GET /api/items` projects a minimal `integrationItem` struct in `internal/api/items.go` that omits `notes`, `variant_id`, and `variant_name` and lacks `consumed_after` / `consumed_before` filters.
- In `internal/api/ha_auth.go`, `resolveHABearer` validates `itm_...` Personal API Tokens via `s.Auth.ValidateToken` and injects `auth.WithAuth(r.Context(), u, nil)` (leaving `Session` nil), whereas browser sessions populate a `Session` with `Kind: "cookie"` or `Kind: "bearer"`, and trusted HA Ingress requests inject a user without a token.

## Goals / Non-Goals

**Goals:**
- Support category-inherited custom field definitions (`text`, `number`, `boolean`) with explicit Model 1 scoping (`product` vs `item`).
- Persist typed values cleanly in SQLite so leading zeros and long digit strings (e.g., gift card numbers and PINs) are never mangled, labels can be renamed without losing values, and recategorizing a product preserves existing values without silent data loss.
- Enforce display/API hygiene for `sensitive` fields: UI masking with click-to-reveal/copy, total omission from list endpoints, and interactive-session-only plaintext retrieval on `GET /api/products/{id}?include_sensitive=true`.
- Expose `variant_id`, `variant_name`, `notes`, resolved non-sensitive `custom_fields`, and inclusive `consumed_after` / `consumed_before` filters on `GET /api/items` alongside `GET /api/integrations` capability flags.

**Non-Goals (v1):**
- Filtering, searching, or sorting products/items by custom field values.
- Required custom fields that block barcode scanning, quick-add, or purchase workflows.
- Bulk-editing custom field values across multiple items or products.
- Exposing custom field values as label-template variables.
- Application-level at-rest encryption for `sensitive` fields (they remain stored in SQLite alongside `notes`).

## Decisions

### 1. Narrow Typed Relational Tables (`019_category_custom_fields.sql`)
- **Decision**: Add `category_custom_fields` plus three narrow value tables (`product_custom_field_values`, `variant_custom_field_values`, `item_custom_field_values`) keyed by `(entity_id, field_id)` with `ON DELETE CASCADE` on both entity and `field_id`, and separate nullable `value_text`, `value_number`, and `value_bool` columns.
- **Rationale**: Foreign keys automatically clean up values when a field, product, variant, or item is deleted; keying by `field_id` lets users rename a field's display label without breaking stored data; keeping `value_text` separate from `value_number` preserves leading zeros and 16+ digit strings on card numbers/PINs; and keeping rows keyed by `field_id` preserves stored data if a product is temporarily moved to another category.
- **Alternatives considered**: A JSON blob column on `products`, `variants`, and `items` (harder to clean up on field deletion, couples stored data to mutable keys or labels).

### 2. Explicit Scope (`product` vs `item`, Model 1) & Category Inheritance
- **Decision**: Every field definition declares an immutable `scope` (`"product"` or `"item"`) and immutable `field_type` (`"text"`, `"number"`, or `"boolean"`), plus editable `name`, `sensitive`, and `sort_order`.
  - Fields defined on a category inherit down all descendant categories, ordered root-to-leaf by ancestor depth and then `sort_order ASC, id ASC`.
  - Creating/updating a field or reparenting a category rejects duplicate `key` collisions anywhere along an ancestor-descendant branch (HTTP `422` / `409`).
  - `product`-scoped fields live on `Product` with optional overrides on `Variant` and are never shown on Item forms; `item`-scoped fields live on `Item` only and are never shown on Product/Variant forms.
  - Key derivation generates a snake_case slug matching `^[a-z][a-z0-9_]{0,63}$` from `name` when `key` is omitted on create.
- **Rationale**: Avoids noisy forms (card numbers/PINs never appear on Product/Variant; calories never slow down Add Item) while avoiding ambiguous 3-level cascade rules.
- **Alternatives considered**: Full 3-level `Product -> Variant -> Item` cascade for all fields (clutters forms and complicates resolution/clear UX).

### 3. Recategorization & Product Merge Behavior
- **Decision**: Moving a product to another category preserves all existing rows in `product_custom_field_values`, `variant_custom_field_values`, and `item_custom_field_values` rather than deleting unmapped values. Write APIs validate incoming `custom_fields` keys against the product's current effective category fields (allowing explicit `null` to clear a legacy/unmapped value if desired). `POST /api/products/merge` keeps the target product's `product_custom_field_values`, while moved variants and items retain their `variant_custom_field_values` and `item_custom_field_values`.
- **Rationale**: Prevents accidental data loss on temporary category changes or merges while keeping product-level target metadata authoritative on merge.

### 4. Tracking Personal API Token Auth Across Local & HA Modes for `sensitive` Fields
- **Decision**: Track whether a request was authenticated via a Personal API Token (`itm_...`) explicitly in request context (for example via an auth flag/kind helper in `internal/auth` set by `RequireAuth` when `SessionKindBearer` is used AND by `requireAuthMiddleware` / `resolveHABearer` in `internal/api/server.go` and `internal/api/ha_auth.go`).
- **Rationale**: Currently `resolveHABearer` calls `auth.WithAuth(r.Context(), u, nil)` with a nil `Session`, so inspecting `Session.Kind` alone would fail to identify HA-mode `itm_...` Personal API Tokens. Explicit context tagging ensures `GET /api/products/{id}?include_sensitive=true` reliably returns HTTP `403 Forbidden` for `itm_...` tokens in both local and Home Assistant modes, while allowing interactive browser cookie sessions, trusted HA Ingress users, and Demo Mode.
- **Read contract**:
  - `GET /api/items` and `GET /api/products` ALWAYS omit `sensitive` fields.
  - `GET /api/products/{id}` omits `sensitive` plaintext by default and includes `sensitive_fields_set` (keys per product/variant/item that currently have stored values) so the UI renders `••••` placeholders without leaking plaintext on initial load.
  - `GET /api/products/{id}?include_sensitive=true` returns sensitive plaintext for interactive sessions only.

### 5. `GET /api/items` Enrichment & Consumed-Date Filtering
- **Decision**: Extend `integrationItem` with `variant_id`, `variant_name`, `notes`, and `custom_fields` (resolved effective non-sensitive map: product defaults overlaid by variant overrides, merged with item-scoped values, always `{}` when empty). Add inclusive `consumed_after` and `consumed_before` `YYYY-MM-DD` query filters matching `due_after`/`due_before` semantics (rejecting malformed dates or `consumed_after > consumed_before` with HTTP `400`, and excluding unconsumed items whenever either bound is supplied). Advertise `items.custom_fields`, `items.notes`, and `items.consumed_filters` on `GET /api/integrations`.
- **Rationale**: Eliminates N+1 lookups for Home Assistant templates tracking daily consumption or reading notes/custom attributes without changing `GET /api/summary`.

## Risks / Trade-offs

- **Users expecting `sensitive` fields to be encrypted at rest** -> Document clearly in UI help text and `docs/` that `sensitive` prevents accidental exposure in list views, API polling, and Personal API Tokens, and is not encrypted storage like a dedicated password vault.
- **Query performance on `GET /api/items`** -> Batch-load field definitions and values across the returned items' products, variants, and items in 3-4 indexed `IN (...)` queries (matching `locationHierarchyMap`) rather than per-item queries.
- **Category reparenting creating duplicate keys** -> Validate ancestor/descendant field key uniqueness inside `PATCH /api/categories/{id}` before committing a `parent_id` update.

## Migration Plan

- Additive SQLite migration `internal/db/migrations/019_category_custom_fields.sql` creates new tables and indexes only; existing databases upgrade cleanly with zero backfill required.
- Rollback if needed before data entry requires only reverting code and dropping the four new tables (no existing tables altered).
