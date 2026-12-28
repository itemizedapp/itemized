---
title: HTTP API reference
summary: Authenticate with session cookies and automate inventory, scanning, label printing, and settings over JSON HTTP endpoints.
audience: developer
entry_point: reference
order: 1
capabilities:
  - inventory-catalog
  - integration-discovery
  - barcode-scanning
  - label-printing
  - user-auth
screens: []
---

Itemized exposes a JSON HTTP API under `/api/*` using either browser session cookies (`itemized_session`) or Personal API Tokens via `Authorization: Bearer itm_...` headers (created in **Settings → API Tokens**). All request and response bodies use `application/json`.

## MCP server

In addition to the REST API, itemized includes an **MCP (Model Context Protocol) server** at `/mcp` using streamable HTTP transport. AI assistants (Claude Desktop, Vibe, etc.) can connect using the same `Authorization: Bearer itm_...` Personal API Tokens. See [MCP server](configure/mcp-server.md) for setup instructions and the available tool list.

## Error responses

Every error response returns a JSON object `{"error": "<message>"}` with one of the following HTTP status codes:

| Status | Canonical code | Meaning |
| --- | --- | --- |
| `400` | `invalid json` | Malformed JSON body, invalid path ID, or invalid request parameters. |
| `401` | `unauthorized` | Missing, expired, or invalid session cookie or login credentials. |
| `403` | `forbidden` | Action requires administrator role, setup is already complete, or action is disabled in demo mode. |
| `404` | `not found` | Requested route or resource (product, item, category, location, user, printer) does not exist. |
| `409` | `conflict` | Uniqueness or referential integrity conflict (duplicate product name, email in use, or resource in use). |
| `413` | `request body too large` | JSON request body exceeded the 1 MiB limit. |
| `422` | `validation error` | Request JSON was valid but failed domain validation (missing required fields, invalid hierarchy, or invalid template). |
| `429` | `rate limited` | Too many login attempts, demo-mode UPC lookups, or demo-mode LLM requests in the rate-limit window. |
| `500` | `internal server error` | Unexpected server or database error. |
| `502` | `upstream unavailable` | External OIDC, OpenFoodFacts, LLM, or LAN printer endpoint failed or could not be reached. |

## Verified API examples

The examples below are executed automatically against an in-process itemized server by `go test ./internal/docsverify/...`.

### Authentication (unauthenticated check)

```http run unauthenticated
GET /api/auth/me

# expect-status: 401
# expect-keys: error
```

### Authentication (current user)

```http run
GET /api/auth/me

# expect-status: 200
# expect-keys: user
```

### Integration discovery

`GET /api/integrations` lets integrations check compatibility without parsing application versions. It returns `api_version` (`"1"` for the current contract), `app_version` (the release version without a `v` prefix, or `"dev"` when unavailable), and a `capabilities` object mapping stable feature keys to booleans.

| Capability | Meaning |
| --- | --- |
| `items.list` | `GET /api/items` is available. |
| `items.custom_fields` | `GET /api/items` includes resolved non-sensitive `custom_fields`. |
| `items.notes` | `GET /api/items` includes nullable `notes`. |
| `items.consumed_filters` | `GET /api/items` supports inclusive `consumed_after` and `consumed_before` filters. |
| `summary.read` | `GET /api/summary` is available. |
| `summary.next_item_id` | Summary products include `next_item_id`. |
| `shopping_list.read` | `GET /api/shopping-list` is available. |
| `shopping_list.check` | `PUT /api/shopping-list/{id}` can check or uncheck a product. |
| `shopping_list.add` | `POST /api/shopping-list` can pin an existing product or create one by name. |
| `shopping_list.remove` | `DELETE /api/shopping-list/{id}` clears manual and pending membership. |
| `shopping_list.put_away` | `POST /api/shopping-list/{id}/put-away` converts pending purchases into inventory. |
| `products.resolve` | `GET /api/resolve` resolves a product name into ranked candidates. |

Look up the capability you need directly. A missing key or `false` value means the feature is unavailable, and integrations should degrade gracefully rather than infer support from `app_version`. Session cookies and Personal API Tokens both authenticate this endpoint; an unauthenticated request returns `401`.

```http run
GET /api/integrations

# expect-status: 200
# expect-keys: api_version, app_version, capabilities
```

### Invalid JSON input

```http run
POST /api/categories
Content-Type: application/json

{invalid-json

# expect-status: 400
# expect-keys: error
```

### Categories

Categories support an optional nullable `default_location_id` referencing `locations(id)` (`ON DELETE SET NULL`). Unset (`null`) values inherit from the nearest ancestor category that defines a default location. Updating a category's default location affects only future product-creation suggestions/fallbacks and never modifies existing products.

- `POST /api/categories` accepts optional `default_location_id` (validated against `locations`; unknown or non-positive values return HTTP `422`).
- `PATCH /api/categories/{id}` handles `default_location_id` with presence awareness: omitting the key preserves the current value, explicit `null` clears it (resuming inheritance), and a non-null integer is validated against `locations` (HTTP `422` otherwise).
- Every `Category` object returns direct fields (`default_location_id`, `default_location_name`) and resolved inheritance fields (`effective_default_location_id`, `effective_default_location_name`, `default_location_inherited`, `default_location_source_category_id`, `default_location_source_category_name`).

```http run
POST /api/categories
Content-Type: application/json

{"name": "API Snacks"}

# expect-status: 201
# expect-keys: category
# capture: category_id=category.id
```

#### Category custom fields

Categories can define inherited custom fields scoped to `product` (with optional variant overrides) or `item`. Each definition has a `name`, snake_case `key` (`^[a-z][a-z0-9_]{0,63}$`, derived from `name` when omitted), immutable `scope` (`"product"` or `"item"`), immutable `field_type` (`"text"`, `"number"`, `"boolean"`, or `"image"`, labeled **Yes/No** and **Image** in the web UI), `required` flag (default `false`), `sensitive` flag, and `sort_order`. Duplicate keys anywhere along an ancestor-descendant branch are rejected with HTTP `409 Conflict` (including on category reparenting via `PATCH /api/categories/{id}`).

- `GET /api/categories/{id}/fields` returns inherited (root-to-leaf) and direct definitions in `fields`.
- `POST /api/categories/{id}/fields` creates a direct definition (HTTP `201`).
- `PUT /api/categories/{id}/fields/reorder` atomically reorders a category's direct definitions in one transaction (interactive sessions only; Personal API Tokens receive HTTP `403`). Accepts `{"field_ids": [...]}` matching the exact set of direct field IDs without duplicates (returning HTTP `422` on mismatch or HTTP `404` if the category does not exist) and returns HTTP `200` with the updated resolved `fields`.
- `PATCH /api/categories/{id}/fields/{fieldId}` updates `name`, `required`, `sensitive`, or `sort_order` (attempts to change `scope`, `field_type`, or `key` return HTTP `422`).
- `DELETE /api/categories/{id}/fields/{fieldId}` deletes the definition and cascades all stored values.

For `image`-typed fields, writes accept an opaque `image_id` string returned by `POST /api/custom-field-images` (or `null`/`""` to clear). Unknown or non-string image IDs are rejected with HTTP `422`. Multiple value rows (for example a multi-quantity purchase) may reference the same image ID, and unreferenced image metadata/blobs are reclaimed on replace, clear, delete, and via a periodic 24-hour orphan sweep. Image bytes are stored outside SQLite under `MEDIA_PATH`; back up `MEDIA_PATH` alongside `itemized.db`.

- `POST /api/custom-field-images` accepts `multipart/form-data` with field `file` (JPEG, PNG, or WebP detected by magic bytes; SVG and spoofed files are rejected with HTTP `422`), enforces `MEDIA_MAX_FILE_SIZE`, returns HTTP `201` with `{"image": {"id", "mime_type", "size_bytes"}}`, and returns HTTP `403` in Demo Mode.
- `GET /api/custom-field-images/{id}` returns the stored image with `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'`. Non-sensitive images use `Cache-Control: private, max-age=86400, immutable`; images referenced by a `sensitive` field require an interactive session (Personal API Tokens receive HTTP `403`) and use `Cache-Control: private, no-store`.
- `GET /api/auth/status` includes `media_uploads_enabled` and `media_max_file_size` so clients can disable uploads in Demo Mode and validate sizes.

When `required: true`, missing or cleared values return HTTP `422`: `product`-scoped fields are required on product create and on edit when the product has no existing value, and on variant create/edit only when the parent product lacks a stored value; `item`-scoped fields are required on `POST /api/items`, `POST /api/workflows/purchase`, and `PATCH /api/items/{id}` when the item has no existing value (lifecycle-only patches containing only `consumed_on_date`, `consumed_reason`, `opened_on_date`, `remaining_percent`, or `remaining_updated_at` remain allowed on older items).

Fields marked `sensitive: true` are never returned by `GET /api/items` or `GET /api/products`, and default `GET /api/products/{id}` responses omit sensitive plaintext while reporting `sensitive_fields_set`. Pass `?include_sensitive=true` on `GET /api/products/{id}` to retrieve sensitive plaintext from interactive sessions (browser cookies, trusted Home Assistant Ingress, or Demo Mode); `itm_...` Personal API Tokens receive HTTP `403 Forbidden`.

```http run
POST /api/categories/{{category_id}}/fields
Content-Type: application/json

{"name": "Calories", "scope": "product", "field_type": "number"}

# expect-status: 201
# expect-keys: field
# capture: custom_field_id=field.id
```

```http run
GET /api/categories/{{category_id}}/fields

# expect-status: 200
# expect-keys: fields
```

```http run
PATCH /api/categories/{{category_id}}/fields/{{custom_field_id}}
Content-Type: application/json

{"name": "Calories (kcal)", "sort_order": 1}

# expect-status: 200
# expect-keys: field
```

```http run
DELETE /api/categories/{{category_id}}/fields/{{custom_field_id}}

# expect-status: 200
# expect-keys: ok
```

### Locations

```http run
POST /api/locations
Content-Type: application/json

{"name": "API Pantry", "is_freezer": false}

# expect-status: 201
# expect-keys: location
# capture: location_id=location.id
```

Every `Location` object (`GET /api/locations`, `GET /api/locations/{id}`, and create/update responses) includes `last_audited_at` and `item_count` alongside the existing fields:

- `last_audited_at` is `null` until the location has been audited, otherwise the RFC3339 UTC timestamp of its most recent completed Inventory Audit (stamped by `POST /api/workflows/inventory/apply`, including zero-change clean audits).
- `item_count` is the number of unconsumed items whose `location_id` is exactly this location (child locations are counted separately).

### Products, variants, and barcodes

When creating a new product via `POST /api/products`, `POST /api/workflows/purchase` (`new_product`), `POST /api/shopping/cart` (`new_product`), or `POST /api/shopping-list` (creating by `name`), `default_location_id` may be omitted (or `0`/`null`) when the chosen `category_id` has an `effective_default_location_id`. An explicit `default_location_id` always takes precedence; if neither the request nor the category ancestry supplies a location, the server returns HTTP `422`.

Products support optional boolean flags `use_item_names`, `use_item_measurements`, and `disable_due_date` (all default `false`). `disable_due_date` opts a product out of due-date tracking non-destructively: stored due-day defaults (`default_due_days`, `default_due_days_on_open`, `default_due_days_on_freeze`, `default_due_days_on_thaw`, `use_average_for_due_date`) and any existing `items.due_on_date` values remain preserved in SQLite so toggling it back to `false` restores them, while `true` the API suppresses `next_due_on_date`, `due_soon`, `overdue`, and `calculated_due_days` across catalog, resolve, summary, and shopping responses (using FIFO entry order for `next_item_id` / `next_location_name`), skips auto-calculation and due-date-change label reprints on purchase/open/transfer/cart commit/put-away, emits `due_on_date: null` and excludes the product from `due_after`/`due_before` filters on `GET /api/items`, omits due dates on printed item labels, and excludes the product from expiration push digests. `use_item_names` indicates that individual units of that product (such as `Leftovers`) prompt for an optional per-item `name` when added. `GET /api/products?q=...` matches non-barcode text queries against active unconsumed items' `name` values in addition to product names while keeping each product's `name` unchanged. `use_item_measurements` enables per-item measurements; when enabled, a product may store a unit-only default measurement (`unit` set with `value: null`) in addition to a valued measurement or no measurement, and the default unit is used to pre-fill per-item measurement entry and anchor normalized unit prices. When `use_item_measurements` is toggled from `false` to `true` on an existing product with a fixed measurement (for example `1 lb`), `PATCH /api/products/{id}` atomically preserves the product unit, clears the product value to `null`, and backfills the prior measurement onto existing items of that product that have no item measurement and no positive variant measurement.

Products also support opt-in partial stock tracking via `track_partial_stock` (boolean, default `false`) and optional positive integer `replenish_lead_days` (default `null`). Setting a non-null `replenish_lead_days` on `POST /api/products`, `PATCH /api/products/{id}`, or inline `new_product` payloads requires `track_partial_stock: true`, `minimum_value >= 1`, and `replenish_lead_days >= 1`, otherwise the API returns HTTP `422`. Tracked product responses include a nullable `depletion_forecast` object (`estimated_remaining_percent`, `estimated_depletion_date`, `days_until_depletion`) summarizing the soonest-depleting opened unit.

Products and variants accept an optional single package measurement: `volume_value`/`volume_unit`, `weight_value`/`weight_unit`, `length_value`/`length_unit`, or `count_value`/`count_unit` (count accepts only the unit `"ct"`). Provide both a positive value and a valid unit for at most one dimension; incomplete pairs, non-positive values, and multiple simultaneous dimensions return HTTP `422`. Unit-only measurements (`unit` with `value: null`) are accepted on products only when `use_item_measurements` is `true`. Purchase (`POST /api/workflows/purchase`) and shopping cart (`POST /api/shopping/cart`, `PATCH /api/shopping/cart/{cartItemId}`) payloads accept the variant equivalent, including `variant_count_value` and `variant_count_unit`. Items, purchases, and cart entries also accept per-item measurements (`volume_value`/`volume_unit`, `weight_value`/`weight_unit`, `length_value`/`length_unit`, `count_value`/`count_unit`) requiring a positive value and valid unit in at most one dimension; purchase `quantity > 1` replicates that measurement to every created item, and cart checkout commits each entry's measurement onto every created item.

```http run
POST /api/products
Content-Type: application/json

{"name": "Crackers, Sea Salt", "category_id": {{category_id}}, "default_location_id": {{location_id}}, "default_due_days": 90, "use_average_for_due_date": false}

# expect-status: 201
# expect-keys: product
# capture: product_id=product.id
```

`POST /api/products/bulk` with `action: "update"` applies an atomic partial patch across multiple deduplicated products in a single SQLite transaction, returning HTTP `200` with `{"processed": N}` and broadcasting inventory and shopping updates once when `processed > 0`. Supported keys inside `fields` are `category_id`, `default_location_id`, `disable_due_date`, `use_average_for_due_date`, `default_due_days`, `default_due_days_on_open`, `default_due_days_on_freeze`, `default_due_days_on_thaw`, `minimum_value`, `track_partial_stock`, `replenish_lead_days`, and `label_print_mode`. Omitted keys remain unchanged on each product; `disable_due_date: true` is non-destructive (preserving untouched due-day defaults and existing items' due dates). An explicit non-null `replenish_lead_days` requires every updated product's effective post-patch state to have `track_partial_stock: true` and `minimum_value >= 1` (otherwise HTTP `422` rolls back the batch), while omitting `replenish_lead_days` (or sending `null`) automatically clears it to `null` for any product whose effective state no longer satisfies both prerequisites. Mirroring `POST /api/items/bulk`, bulk product updates skip required category custom-field enforcement while preserving all existing stored product, variant, and item custom field values across category moves. Empty `product_ids`, unsupported `action` values, empty/non-object `fields`, unsupported keys (such as `name`, measurements, or `custom_fields`), invalid types, unknown `category_id`/`default_location_id`, invalid `label_print_mode`, non-positive day counts, or negative `minimum_value` return HTTP `422` without mutating any product.

```http run
POST /api/products/bulk
Content-Type: application/json

{"action": "update", "product_ids": [{{product_id}}], "fields": {"default_due_days": 90, "label_print_mode": "per_item"}}

# expect-status: 200
# expect-keys: processed
```

```http run
POST /api/products/{{product_id}}/variants
Content-Type: application/json

{"name": "Brand A 8 oz"}

# expect-status: 201
# expect-keys: variant
# capture: variant_id=variant.id
```

```http run
POST /api/variants/{{variant_id}}/barcodes
Content-Type: application/json

{"barcode": "012345678905"}

# expect-status: 201
# expect-keys: barcode
```

### Product name resolution

`GET /api/resolve?q=...` turns a spoken or typed product name into ranked, current-product candidates in a single read-only request. It never consumes items, changes stock counts, edits shopping-list flags, or prints labels. Matching uses the same normalized tiers as product search: `exact`, `prefix`, `whole_word`, `substring`, then `fuzzy`.

Candidates are ordered by tier descending, then trigram similarity descending, then case-insensitive name ascending, then `product_id` ascending. Each candidate includes `product_id`, `name`, `match_type`, `in_stock_count`, `next_item_id`, `next_due_on_date`, `on_shopping_list`, `manually_added_to_shopping_list`, `low_stock`, `low_stock_amount`, `minimum_value`, `category_id`, `category_name`, `default_location_id`, and `default_location_name`. The category and default-location IDs and names are always present; names may be empty strings but are never `null`.

`exact_match` is `true` only when the top candidate is an exact match. `ambiguous` is `true` when the top two candidates share the top match tier, and it is computed before `limit` is applied, so `limit=1` can still report ambiguity. Treat `ambiguous` as an advisory signal and require `match_type == "exact"` before destructive actions.

`next_item_id` and `next_due_on_date` use the same soonest-due unconsumed item as `GET /api/summary`: due date ascending, undated units last, lowest item ID on ties. Matching considers product names only—not variants, aliases, category names, or location names. Numeric input is a product name, not a barcode; use `POST /api/scan/resolve` for barcode and QR resolution.

`limit` defaults to 10 and accepts 1 through 50. A missing or blank `q`, a punctuation-only `q`, or an invalid `limit` returns `400` with an `error` field. Requests without valid authentication return `401`. A query with no matches returns `200` with `candidates: []`, `exact_match: false`, and `ambiguous: false`.

```http run
GET /api/resolve?q=crackers

# expect-status: 200
# expect-keys: query, exact_match, ambiguous, candidates
```

```http run
GET /api/resolve?q=zzzzzzzz

# expect-status: 200
# expect-keys: query, exact_match, ambiguous, candidates
```

```http run
GET /api/resolve?q=milk&limit=0

# expect-status: 400
# expect-keys: error
```

```http run unauthenticated
GET /api/resolve?q=milk

# expect-status: 401
# expect-keys: error
```

### Items

`GET /api/items` returns individual inventory units for authenticated clients. Each entry in `items` has:

| Field | Type | Notes |
| --- | --- | --- |
| `id` | integer | Item ID. |
| `product_id` | integer | Product ID. |
| `product_name` | string | Product name (always the catalog product's name). |
| `name` | string or null | Optional item-specific name (for example `"Chicken Tortilla Soup"`), or `null` when unset. |
| `variant_id` | integer or null | Assigned variant ID, or `null` when unset. |
| `variant_name` | string or null | Assigned variant name, or `null` when unset. |
| `location_id` | integer or null | Current location ID, or `null` when the unit has no location. |
| `location_name` | string or null | Hierarchy-aware location path (for example `Kitchen > Fridge`), or `null` when the unit has no location. |
| `status` | string | `in_stock` (consumption state only, including opened units) or `consumed`. |
| `due_on_date` | `YYYY-MM-DD` or null | Date-only due date. Unset and blank values are `null`. |
| `opened_on_date` | `YYYY-MM-DD` or null | Date-only open date. Unset values are `null`. |
| `consumed_on_date` | `YYYY-MM-DD` or null | Date-only consumption date, or `null` while the unit is in stock. |
| `consumed_reason` | `used`, `spoiled`, `missing`, or null | Why the unit left stock. `null` while in stock; legacy consumed rows (no stored reason) report `used`. |
| `notes` | string or null | Optional free-text item notes, or `null` when unset. |
| `volume_value` / `volume_unit`, `weight_value` / `weight_unit`, `length_value` / `length_unit`, `count_value` / `count_unit` | number/string or null | Optional single per-item measurement; all measurement fields are `null` when unset. |
| `custom_fields` | object | Resolved non-sensitive custom field values (product defaults overlaid by variant overrides plus item-scoped values); always `{}` when empty. Sensitive fields are always omitted. |
| `created_at` | string | RFC3339 timestamp recording when the unit was created. |

Results are ordered by `due_on_date` ascending, with undated units last and remaining ties broken by `id` ascending. When no units match, the response is `{"items": []}` rather than `null`.

Query parameters are all optional and combine with `AND`:

| Parameter | Values | Behavior |
| --- | --- | --- |
| `status` | `in_stock` (default), `consumed`, `all` | Consumption filter. `in_stock` includes opened units. |
| `product_id` | positive integer | Restrict to one product. |
| `location_id` | positive integer | Restrict to one location. |
| `due_after` | `YYYY-MM-DD` | Inclusive lower due-date bound. Excludes undated units. |
| `due_before` | `YYYY-MM-DD` | Inclusive upper due-date bound. Excludes undated units. |
| `consumed_after` | `YYYY-MM-DD` | Inclusive lower consumed-date bound. Excludes unconsumed units. |
| `consumed_before` | `YYYY-MM-DD` | Inclusive upper consumed-date bound. Excludes unconsumed units. |

Date bounds are exact calendar dates compared directly with the date-only `due_on_date` or `consumed_on_date` field; no client or server timezone is applied. For example, `due_after=2026-12-01&due_before=2026-12-07` includes units due on both `2026-12-01` and `2026-12-07`. This differs from `created_at`, which is an RFC3339 timestamp with a time component. A malformed filter, an unknown `status`, a non-positive ID, a `due_after` later than `due_before`, or a `consumed_after` later than `consumed_before` returns `400`; a request without valid authentication returns `401`.

```http run
POST /api/items
Content-Type: application/json

{"product_id": {{product_id}}, "variant_id": {{variant_id}}, "location_id": {{location_id}}, "quantity": 3}

# expect-status: 201
# expect-keys: items
```

```http run
GET /api/items

# expect-status: 200
# expect-keys: items
```

```http run
GET /api/items?status=in_stock&product_id={{product_id}}&location_id={{location_id}}

# expect-status: 200
# expect-keys: items
```

```http run
GET /api/items?due_after=2000-01-01&due_before=2999-12-31

# expect-status: 200
# expect-keys: items
```

```http run
GET /api/items?status=all&consumed_after=2000-01-01&consumed_before=2999-12-31

# expect-status: 200
# expect-keys: items
```

```http run
GET /api/items?status=bogus

# expect-status: 400
# expect-keys: error
```

`POST /api/items`, `PATCH /api/items/{id}`, `POST /api/items/bulk` (`action: "update"`), and `POST /api/workflows/purchase` also accept an optional `name` string (trimmed on write; empty strings or `null` clear it to `null`), without requiring it even when `use_item_names` is `true`. They also accept optional per-item measurement fields (`volume_value`/`volume_unit`, `weight_value`/`weight_unit`, `length_value`/`length_unit`, `count_value`/`count_unit`); a positive value paired with a valid unit in at most one dimension is required when present, invalid or incomplete measurements return HTTP `422` without mutating records, `PATCH` and bulk update leave omitted measurement keys unchanged while explicit `null` pairs clear them, and `quantity > 1` replicates the measurement onto each created item. Purchase (`POST /api/workflows/purchase`) and shopping cart (`POST /api/shopping/cart`, `PATCH /api/shopping/cart/{cartItemId}`) payloads also accept optional `new_product.custom_fields` (on create) and `variant_custom_fields` for `product`-scoped custom fields (rejecting scope or type mismatches with HTTP `422`).

`POST /api/items/{id}/consume`, `POST /api/products/{id}/consume-next`, `POST /api/products/{id}/consume-all`, and `POST /api/items/bulk` with `action: "consume"` accept an optional `reason` body of `used` or `spoiled` (an empty body or omitted `reason` defaults to `used`). Any other value, including the reserved `missing` disposition, returns HTTP `422` without changing item state. `PATCH /api/items/{id}` accepts `consumed_reason` of `used`, `spoiled`, or `missing` while `consumed_on_date` is set, and clears `consumed_reason` automatically whenever `consumed_on_date` is cleared to `null`. Inventory Audit reconciliation records `missing` for units it consumes.

`PATCH /api/items/{id}` also accepts `remaining_percent` (integer `1..100` or `null`; `0` and out-of-range values return HTTP `422`) and `remaining_updated_at` (`YYYY-MM-DD` or `null`). Setting a non-null `remaining_percent` stamps `remaining_updated_at` to today's date when omitted, auto-opens unopened items today (applying `default_due_days_on_open` when `disable_due_date` is `false` and returning any resulting `print_warnings`/`pdf_urls`), and broadcasts both inventory and `/api/shopping/events` updates. Clearing `remaining_percent` to `null` clears `remaining_updated_at` as well. Consuming an item leaves stored `remaining_*` values intact so restoring recovers them losslessly. Opened items of tracked products expose `depletion_forecast` computed from up to 10 recent `used` items (cross-size normalized within the same measurement dimension, falling back to `%/day`, excluding `spoiled`/`missing`) blended with observed usage via Option A (`w = (100 - remaining_percent) / 100`, with cold-start support once `elapsed_days >= 1`).

```http run
POST /api/products/{{product_id}}/consume-next
Content-Type: application/json

{"reason": "spoiled"}

# expect-status: 200
# expect-keys: item, previous
```

`POST /api/products/{id}/open-next` opens the soonest-due unopened, unconsumed item (`consumed_on_date IS NULL` and `opened_on_date` unset) for the specified product using the same FEFO order (FIFO by lowest `id` when `disable_due_date` is `true` or due dates are unset). It sets `opened_on_date` to today's UTC date, recalculates `due_on_date` from `default_due_days_on_open` when applicable, triggers due-date-change label reprints, and returns HTTP `200` with `item`, `previous`, `print_warnings`, and `pdf_urls` (or HTTP `400` for an invalid ID, HTTP `401` when unauthenticated outside demo mode, HTTP `404` when the product does not exist, and HTTP `409` when no unopened in-stock items remain). Product objects returned by `GET /api/products` and `GET /api/products/{id}` include `unopened_count` alongside `in_stock_count`.

```http run
POST /api/products/{{product_id}}/open-next

# expect-status: 200
# expect-keys: item, previous, print_warnings, pdf_urls
```

`POST /api/products/{id}/consume-all` atomically marks every unconsumed item (`consumed_on_date IS NULL`) for the specified product as consumed while leaving already-consumed items untouched. It returns HTTP `200` with `items` (in FEFO order) and `consumed_count`, HTTP `404` when the product does not exist, HTTP `409` when no unconsumed items remain, and HTTP `422` for an unsupported `reason`.

```http run
POST /api/products/{{product_id}}/consume-all
Content-Type: application/json

{"reason": "used"}

# expect-status: 200
# expect-keys: items, consumed_count
```

### Shopping list

`GET /api/shopping-list` is the pending-aware shopping-list read model backed by the household's unified `shopping_cart_items` table and used by todo-style integrations. It returns `items` (always `[]` rather than `null`) for products that are manually pinned, low stock, depleting within `replenish_lead_days`, or currently in the cart (`pending_quantity`). Each item embeds the normal product fields (including `depletion_forecast`) and adds `reason`, `needed_quantity`, `pending_quantity`, `pending_purchased_on_date`, and `checked`. The embedded `on_shopping_list` is recomputed from manual, stock, projected-depletion, and cart state, so every listed item has `on_shopping_list: true`; single-item responses after a mutation can return `on_shopping_list: false`.

Derivation uses the product's current `minimum_value`, `in_stock_count`, optional `shopping_list_quantity`, manual flag, and (when `track_partial_stock: true` with `replenish_lead_days >= 1` and `minimum_value >= 1`) projected stock at `today + replenish_lead_days`:

```text
physical_shortage  = max(0, minimum_value - in_stock_count)   (0 when no minimum or stock is sufficient)
projected_shortage = max(0, minimum_value - projected_stock)  (equals physical_shortage when partial auto-replenish is inactive)
base_need          = max(projected_shortage, shopping_list_quantity, 1 when manually pinned, otherwise 0)
needed_quantity    = max(0, base_need - pending_quantity)
checked            = pending_quantity > 0
reason             = manual, else low_stock, else depleting, else pending, else null
```

Items are ordered unchecked first, then by case-insensitive name, then by product ID. `reason` priority is `manual`, `low_stock`, `depleting`, `pending`, then `null`. Physical `low_stock` and `low_stock_amount` continue to reflect `in_stock_count < minimum_value`, while `/api/shopping`, `/api/shopping-list`, `/api/products?status=shopping_list`, `/api/summary`, and daily shopping-list push digests share the same projected-stock rule (so `DELETE /api/shopping-list/{id}` returns `still_on_list: true, reason: "depleting"` when a depleting trigger survives removal, and raising `remaining_percent` beyond the lead window reversibly clears the item).

| Endpoint | Behavior |
| --- | --- |
| `GET /api/shopping-list` | Returns the pending-aware `items` array. |
| `PUT /api/shopping-list/{id}` | Requires boolean `checked`. `true` creates a pending row using the supplied quantity or `max(base_need, 1)` and the supplied date or today in UTC; repeating the request updates only supplied fields and never inflates quantity. `false` deletes pending state without changing the manual flag. Quantity is 1–500 and dates are exact `YYYY-MM-DD`; empty `purchased_on_date` values are rejected with `422`. |
| `POST /api/shopping-list` | Accepts exactly one of `product_id` or a trimmed `name`, plus an optional `quantity` (1–500) that persists `shopping_list_quantity`. Existing IDs and case-insensitive exact name matches are pinned and return `200` with `created: false`; an existing name match ignores creation fields. A new name requires a positive, existing `category_id` (and `default_location_id` unless the category tree supplies an `effective_default_location_id`), creates a per-item-label manual product with an optional `minimum_value`, and returns `201` with `created: true`. |
| `DELETE /api/shopping-list/{id}` | Atomically clears the manual flag, `shopping_list_quantity`, and pending row and is idempotent. Returns `still_on_list` recomputed afterward with `reason` `"low_stock"` or `null`, so a low-stock product can survive removal. |
| `POST /api/shopping-list/{id}/put-away` | Non-idempotent: creates real inventory items from pending state, then decrements or deletes it and clears the manual flag and `shopping_list_quantity`. Quantity defaults to all pending units and must be 1 through the authoritative pending quantity. Location defaults to the product location, purchase date to the pending date or today UTC, due date to the normal product calculation, and label mode to the product mode. Empty `due_on_date` means omitted. Returns `items`, `print_warnings`, `pdf_urls`, and `remaining_pending_quantity`. A product with no pending row returns `409 {"error":"no pending quantity to put away"}` without creating items. |

Both unauthenticated reads and mutations return `401`; household members use the same session-cookie or Personal API Token authentication as other inventory endpoints. `GET /api/summary` keeps its existing product-level fields, counts, membership, and ordering without exposing pending or checked state, so existing blueprints continue to work. Todo-style clients should map the HACS entity `uid` to `id`, `summary` to `name`, completed `status` to `checked`, and `description` to `reason` plus `needed_quantity`.

```http run
POST /api/shopping-list
Content-Type: application/json

{"product_id": {{product_id}}}

# expect-status: 200
# expect-keys: item, created
```

```http run
GET /api/shopping-list

# expect-status: 200
# expect-keys: items
```

```http run
PUT /api/shopping-list/{{product_id}}
Content-Type: application/json

{"checked": true, "quantity": 2}

# expect-status: 200
# expect-keys: item
```

```http run
POST /api/shopping-list/{{product_id}}/put-away
Content-Type: application/json

{"quantity": 1, "location_id": {{location_id}}, "label_print_mode": "none"}

# expect-status: 200
# expect-keys: items, print_warnings, pdf_urls, remaining_pending_quantity
```

```http run
PUT /api/shopping-list/{{product_id}}
Content-Type: application/json

{"checked": false}

# expect-status: 200
# expect-keys: item
```

```http run
POST /api/shopping-list
Content-Type: application/json

{"name": "API Oat Milk", "category_id": {{category_id}}, "default_location_id": {{location_id}}}

# expect-status: 201
# expect-keys: item, created
# capture: shopping_product_id=item.id
```

```http run
DELETE /api/shopping-list/{{shopping_product_id}}

# expect-status: 200
# expect-keys: ok, still_on_list, reason
```

### Scan and workflows

`POST /api/shopping-list/{id}/put-away`, `POST /api/workflows/purchase` (for existing products), and `POST /api/items` also accept an optional boolean `set_as_default_location` (default `false`). When `true` alongside an explicit valid `location_id` differing from the product's current `default_location_id`, `products.default_location_id` is updated atomically in the same transaction.

```http run
POST /api/scan/resolve
Content-Type: application/json

{"input": "012345678905"}

# expect-status: 200
# expect-keys: kind, product
```

`GET /api/workflows/purchase/shortcuts` returns `{ "products": [...] }` containing hydrated `Product` records that have zero barcodes across all of their variants, ordered by recent and frequent purchase activity (falling back to `use_item_names` and recently created barcode-less products). Pass an optional `limit` query parameter (`1`–`20`, default `8`; invalid values return HTTP `400`).

```http run
GET /api/workflows/purchase/shortcuts?limit=8

# expect-status: 200
# expect-keys: products
```

### Label printers and templates

```http run
GET /api/label-templates

# expect-status: 200
# expect-keys: templates
```

### Settings

```http run
GET /api/settings

# expect-status: 200
# expect-keys: base_url, due_date_average_count, currency_code, default_language, default_language_source, default_language_configured, audit_interval_days, timezone, timezone_configured, app_version, update_check_enabled, update_check_source
```

`default_language`, `default_language_source` (`"env"`, `"demo"`, `"db"`, or `"auto"`), and `default_language_configured` control the instance default UI and household language across the 18 supported locales (`en`, `de`, `fr`, `es`, `nl`, `it`, `pt-BR`, `pl`, `sv`, `nb`, `da`, `fi`, `cs`, `ja`, `zh-CN`, `zh-TW`, `ko`, `tr`). `PATCH /api/settings` accepts `default_language` (normalizing BCP-47 tags, scripts, and aliases—such as `de-DE` → `de`, `zh-Hant-HK` / `zh-HK` / `zh-MO` → `zh-TW`, `zh` / `zh-Hans-SG` → `zh-CN`, `pt` / `pt-PT` → `pt-BR`, and `no-NO` / `nn-NO` → `nb`—or `""` for auto/browser detection), returns HTTP `422` for unsupported values, returns HTTP `409` if attempting to change it to a value that conflicts with an authoritative `DEFAULT_LANGUAGE` environment variable (including `DEFAULT_LANGUAGE=auto`), and returns HTTP `403` if attempting to change it in Demo Mode when unlocked by env. For OpenFoodFacts lookups, regional codes map to primary ISO 639-1 fields (`pt-BR` → `pt`, `zh-CN`/`zh-TW` → `zh`), and `nb` checks `product_name_nb`/`generic_name_nb` before falling back to `product_name_no`/`generic_name_no`. `GET /api/auth/status` includes the effective `default_language` (`""` when auto) so Login and Setup screens localize before sign-in. Individual users can override the default via `PATCH /api/auth/account` with `{"language": "es"}` (or `""` to reset to inherit, omitting the field to leave it unchanged, HTTP `422` for unsupported values; allowed in both local and Home Assistant modes), and every `User` payload includes `language`.

`update_check_enabled` and `update_check_source` (`"managed"`, `"env"`, `"db"`, or `"default"`) control the privacy-respecting update check alongside `app_version`, `update_latest_version`, `update_release_url`, and `update_checked_at`. `PATCH /api/settings` accepts boolean `update_check_enabled` and returns HTTP `409` if attempting to change it while locked by `DISABLE_UPDATE_CHECK=true` (`"env"`) or operator/demo mode (`"managed"`). Administrators can trigger an immediate check via `POST /api/settings/update-check` (returning HTTP `200` with updated settings, HTTP `409` when disabled/locked, or HTTP `502` if the update server is unreachable). `GET /api/auth/status` includes `update_available` (`latest_version`, `release_url`) exclusively for authenticated administrators outside Demo Mode when a newer stable release is cached and checks are enabled.

`audit_interval_days` is the household location audit cadence in days: `90` when unconfigured, an integer `0..3650`, and `0` disables overdue audit reminders. `PATCH /api/settings` persists it (administrators only) and rejects non-integer or out-of-range values with HTTP `422`. `GET /api/auth/status` also returns `audit_interval_days` for every authenticated household user, including Demo Mode, so non-admin members can render audit freshness.

`timezone` is the effective household IANA timezone used to evaluate notification digests, resolved from the persisted `timezone` setting, then the configured instance default, then the container `TZ`. `timezone_configured` is the raw persisted override (`""` when unset). `PATCH /api/settings` accepts `timezone` (validated with Go's `time.LoadLocation`; invalid names and `Local` return HTTP `422`) and clears the override when sent as `""`.

In Demo Mode, `llm_provider`, `llm_model`, and `llm_receipt_model` reflect the operator's `LLM_*` environment variables. `llm_base_url` is always returned as `""`, and `llm_api_key` is never included (`llm_has_api_key` reports whether a key is configured). `PATCH /api/settings` ignores every `llm_*` field in Demo Mode, and `GET /api/auth/status` reports `llm_enabled` / `receipt_scan_enabled` from the environment configuration. When an AI feature is unconfigured in Demo Mode, `POST /api/upc/classify` returns `enabled: false`, reclassification returns HTTP `400`, and receipt endpoints return HTTP `403`.

Administrators can also verify draft or saved AI settings without persisting them via `POST /api/settings/llm/test` (`llm_provider`, `llm_model`, `llm_receipt_model`, `llm_base_url`, and optional `llm_api_key`, reusing a stored key only when both provider and base URL match the saved configuration). The endpoint rejects Demo Mode and operator-managed configurations with HTTP `403`, invalid providers or empty models with HTTP `422`, and otherwise returns HTTP `200` with `ok`, `classification` (`tested`, `ok`, optional sanitized `error`), and `receipt` (`tested`, `ok`, optional sanitized `error`).

### Onboarding

`POST /api/onboarding/starter-taxonomy` seeds curated locations before categories when both are requested, and assigns sensible default locations (for example, `Groceries` → `Kitchen > Pantry`, `Dairy & Eggs` / `Produce` → `Kitchen > Refrigerator`, `Frozen Foods` → `Kitchen > Freezer`, `Beauty & Personal Care` / `Medical Supplies` → `Bathroom > Cabinet`, `Cleaning Supplies` → `Laundry`) only to **newly created** starter categories whose target location exists. Re-running is idempotent and never overwrites customized or cleared `default_location_id` values on existing categories.

```http run
POST /api/onboarding/starter-taxonomy
Content-Type: application/json

{"categories": true, "locations": true}

# expect-status: 200
# expect-keys: categories_created, locations_created, categories, locations
```

### Personal API tokens

```http run
POST /api/auth/tokens
Content-Type: application/json

{"name": "Home Assistant", "expires_in_days": 90}

# expect-status: 201
# expect-keys: token, metadata
# capture: api_token_id=metadata.id
```

```http run
GET /api/auth/tokens

# expect-status: 200
# expect-keys: tokens
```

```http run
DELETE /api/auth/tokens/{{api_token_id}}

# expect-status: 200
# expect-keys: deleted
```

### Inventory summary

`GET /api/summary` returns counts plus the `due_soon_products`, `overdue_products`, and `shopping_list_products` arrays. Each summary product contains `id`, `name`, `in_stock_count`, `next_due_on_date`, `next_location_name`, `low_stock_amount`, `manually_added_to_shopping_list`, and the additive `next_item_id`.

`next_item_id` is an integer item ID or JSON `null` and is present on every summary product. It identifies the same soonest-due unconsumed item used for `next_due_on_date` and `next_location_name`: undated items sort last and equal due dates break by lowest item ID. A product without unconsumed units, such as an out-of-stock shopping-list entry, returns `null`. All pre-existing summary keys, counts, array membership, ordering, and value types are unchanged; `next_item_id` is the only added key.

```http run
POST /api/items
Content-Type: application/json

{"product_id": {{product_id}}, "location_id": {{location_id}}, "quantity": 1, "label_print_mode": "none"}

# expect-status: 201
# expect-keys: items
```

```http run
GET /api/summary

# expect-status: 200
# expect-keys: counts, due_soon_products, overdue_products, shopping_list_products
```

### Stores and Shopping Mode

Stores are managed via `/api/store-layouts` (name-only creation is supported with `"categories": []`, and deleting a store preserves historical `price_cents` on items by setting `store_id` to `null`).

Cart items (`POST /api/shopping/cart`, `PATCH /api/shopping/cart/{cartItemId}`) accept optional `store_id`, minor-unit `item_price_cents`, and optional per-item measurement fields (`volume_value`/`volume_unit`, `weight_value`/`weight_unit`, `length_value`/`length_unit`, `count_value`/`count_unit`), while direct purchases (`POST /api/workflows/purchase`, `POST /api/items`) and item updates (`PATCH /api/items/{id}`) accept optional `store_id` and minor-unit `price_cents` integers. Cart responses expose staged measurement fields plus `use_item_measurements` and the product's default measurement (`product_*` fields), and `POST /api/shopping/cart/commit` copies `store_id`, `item_price_cents`, and measurement fields onto every created item. Normalized unit prices resolve measurements as `item -> variant -> product` and anchor same-dimension normalization to the product default unit, including unit-only product defaults where `value` is `null`. `GET /api/products/{id}` returns a cross-lifecycle `price_history` summary (`last_purchase`, `lowest_price`, and grouped `entries` with normalized `unit_price_cents` and `unit_price_unit`, including per-`ct` prices for count measurements); entries group by effective measurement value and unit so differently weighed purchases on the same day remain separate. The household `currency_code` (default `"USD"`) is configured via `PATCH /api/settings` and returned on both `GET /api/settings` and `GET /api/auth/status`.

Receipt matching is available when `GET /api/auth/status` reports `receipt_scan_enabled: true` (a shared `llm_provider` plus `llm_receipt_model` outside Demo Mode, or `LLM_PROVIDER` + `LLM_RECEIPT_MODEL` in Demo Mode). In Demo Mode without that environment configuration, receipt endpoints return HTTP `403`. LLM-backed requests in Demo Mode share a 5-requests-per-minute per-IP rate limit and return HTTP `429` when exceeded; failures are reported as sanitized generic errors without exposing the API key, base URL, or upstream response body. `POST /api/shopping/cart/match-receipt` accepts `multipart/form-data` with 1–4 `files` (JPEG, PNG, or WebP magic bytes; 5 MiB each, 12 MiB total) and returns `matched_store_id`, `store_name`, `receipt_date`, `lines`, and `unmatched_line_indices` without persisting images. Extracted `lines` report post-discount net `total_price_cents` / `item_price_cents` and include an optional positive `discount_cents` when item-level rebates, coupons, or Costco `/<sku>` instant savings are folded into the line. Weighed or measured lines also carry optional `measurement_value` (positive number) and normalized `measurement_unit` (for example `1.44` and `"lb"` for `ROMA TOMATOES 1.44 LB @ 1.99/LB 2.87`), keeping `quantity: null` rather than treating a decimal weight as a quantity; invalid or non-positive pairs are cleared to `null`. `POST /api/shopping/cart/apply-receipt` accepts `{"store_id": 3, "updates": [{"cart_item_id": 1, "item_price_cents": 499}]}` (or `clear_store: true`), with optional per-item measurement fields on update entries (for example `{"cart_item_id": 2, "item_price_cents": 287, "weight_value": 1.44, "weight_unit": "lb"}`); validates all IDs, non-negative prices, and measurements, atomically updates the reviewed cart rows, leaves measurement keys omitted from an update unchanged, broadcasts one `cart_updated` SSE event, and returns the refreshed `shopping` state. Invalid references, negative prices, or invalid measurements return `422` without changing any cart rows.

`GET /api/shopping` items include `needed_quantity` and `min_needed_quantity`. `needed_quantity` is `max(min_needed_quantity, shopping_list_quantity, 1 when manually pinned)` and `min_needed_quantity` is the live low-stock shortage `max(0, minimum_value - in_stock_count)`. `PATCH /api/shopping/list/{productId}` accepts `{"needed_quantity": N}` (`0..500`) and returns `{"shopping": ..., "removed": bool}`. The server rejects `N` below `min_needed_quantity` (or above `500`) with HTTP `422` without mutating rows. Lowering a low-stock item back to exactly its shortage clears `shopping_list_quantity` to `NULL`; sending `0` for a manual-only item (`min_needed_quantity = 0`) clears the manual pin and `shopping_list_quantity`, deletes staged `shopping_cart_items` for that product, and returns `removed: true`. Successful changes broadcast `shopping_updated` on `/api/shopping/events`. Committing the cart, purchase workflows, direct item creation, put-away, removal, and toggling off all clear `shopping_list_quantity` alongside the manual pin.

Every list and cart item on `GET /api/shopping` also includes an optional `price_hint` (`null` when the product has no priced items). `price_hint` contains `last_price_cents`, `last_store_id`, `last_store_name`, `last_purchased_on_date`, `from_selected_store`, `lowest_price_cents`, `lowest_store_id`, `lowest_store_name`, `lowest_purchased_on_date`, and `cheaper_store`. When `store_layout_id` is supplied, `last_*` prefers that store's most recent priced purchase and otherwise falls back to the most recent purchase anywhere with `from_selected_store: false`. `cheaper_store` is only present when a store is selected and another store's most recent purchase is at least 10% cheaper than the displayed last price; it reports `store_id`, `store_name`, `price_cents`, `purchased_on_date`, normalized `unit_price_cents`/`unit_price_unit`, `compared_by` (`"unit_price"` when both purchases share a canonical unit, `"item_price"` when neither has measurements), and `savings_percent`. Incomparable measurements skip the comparison. Without `store_layout_id`, `cheaper_store` is always `null` and no trip or cart totals are returned.

```http run
POST /api/store-layouts
Content-Type: application/json

{"name": "Neighborhood Market", "categories": []}

# expect-status: 201
# expect-keys: store_layout
# capture: store_layout_id=store_layout.id
```

```http run
GET /api/store-layouts

# expect-status: 200
# expect-keys: store_layouts
```

```http run
GET /api/shopping?store_layout_id={{store_layout_id}}

# expect-status: 200
# expect-keys: shopping
```

```http run
POST /api/shopping/cart
Content-Type: application/json

{"product_id": {{product_id}}, "quantity": 1, "store_id": {{store_layout_id}}, "item_price_cents": 499}

# expect-status: 201
# expect-keys: cart_item_id, shopping
```

`GET /api/products/{id}` also returns `recent_consumed`: up to 20 consumed units for the product ordered by `consumed_on_date` descending and then item `id` descending. Each entry uses the same item shape as `GET /api/items`, including `consumed_reason`.

```http run
GET /api/products/{{product_id}}

# expect-status: 200
# expect-keys: product, variants, items, price_history, recent_consumed, category_custom_fields
```

```http run
DELETE /api/shopping/cart

# expect-status: 200
# expect-keys: shopping
```

`POST /api/shopping/put-away/transfer` accepts `{"item_ids": [...], "location_id": N}` plus an optional boolean `set_as_default_location` (default `false`). When `set_as_default_location` is `true`, the server atomically updates `products.default_location_id` to `location_id` for each distinct transferred product in the same transaction and returns `default_location_updated` alongside `shopping`, `transferred`, `remaining`, `print_warnings`, and `pdf_urls`. Subsequent `POST /api/shopping/put-away/done` calls sync remaining items to their product's current `default_location_id`.

```http run
POST /api/shopping/put-away/done

# expect-status: 200
# expect-keys: shopping
```

```http run
DELETE /api/store-layouts/{{store_layout_id}}

# expect-status: 200
# expect-keys: ok
```
