# Proposal

## Why

Users want to attach category-specific metadata to inventory—such as nutrition facts under `Food`, card numbers and PINs under `Gift Cards`, MERV ratings under `Filters`, or wattage/Kelvin specs under `Lightbulbs`—and consume non-sensitive item metadata in external tools like Home Assistant without turning Itemized into a dedicated calorie or nutrition tracker. Meanwhile, `GET /api/items` currently omits `notes`, `variant_id`/`variant_name`, and consumed-date filtering, making it awkward for Home Assistant templates to inspect recently consumed items.

## What Changes

- **Category-defined custom fields**: Allow household users to define custom fields on categories (`name`, stable snake_case `key`, `scope` of `product` or `item`, `field_type` of `text`, `number`, or `boolean` — displayed as **Yes/No** in the web UI — `required` flag defaulting to `false`, `sensitive` flag, and display order), inherited down descendant categories with duplicate-key protection along any ancestor-descendant chain.
- **Model 1 explicit scoping for values**:
  - `product`-scoped fields are set on `Product` with optional overrides on `Variant` (mirroring `Measurement` inheritance) and are omitted from plain Item-only forms, except when a Purchase, Add Item, or Shopping Cart workflow is creating a new `Product` or attaching a new `Variant` to an existing product—in which case `product`-scoped fields (with inherited product placeholders for new variants) are exposed inside the New Product / Variant sections (mirroring `Product Measurement` and `Variant Measurement`).
  - `item`-scoped fields are set on individual `Item` records only and omitted from Product/Variant forms.
  - When a field is marked `required: true`, `product`-scoped fields must have a value when creating or editing a `Product` without an existing value, and when creating or editing a `Variant` only if the parent `Product` does not have a value; `item`-scoped fields must have a value on new purchases/items and edits to existing items without an existing value (lifecycle-only undo/restore patches remain allowed on legacy items).
- **Additive SQLite schema**: Add `internal/db/migrations/020_category_custom_fields.sql` introducing `category_custom_fields` and narrow typed value tables (`product_custom_field_values`, `variant_custom_field_values`, `item_custom_field_values`), plus `internal/db/migrations/021_category_custom_field_required.sql` adding `required` (default `0`).
- **Sensitive field hygiene**: Render `sensitive` fields masked (`••••`) in the web UI with a Reveal/Hide toggle (no Copy button), always omit them from `GET /api/items` and `GET /api/products`, omit their plaintext from default `GET /api/products/{id}` responses (reporting `sensitive_fields_set`), and permit `?include_sensitive=true` on `GET /api/products/{id}` strictly for interactive sessions (rejecting `itm_...` Personal API Tokens with HTTP `403`).
- **Richer `GET /api/items` and discovery capabilities**: Expose `variant_id`, `variant_name`, `notes`, and resolved non-sensitive `custom_fields` (`Product` defaults overlaid by `Variant` overrides plus `Item` values) on `GET /api/items`, add inclusive `consumed_after` and `consumed_before` `YYYY-MM-DD` filters, and advertise `items.custom_fields`, `items.notes`, and `items.consumed_filters` on `GET /api/integrations`.
- **Web UI management and editing**: Manage category fields on `/categories`, edit `product`-scoped fields on Product create/edit/detail, Variant modals, and New Product / new-Variant sections during Purchase, Add Item, and Shopping Cart flows (`PurchaseItemForm`, `ScannerDrawer`, `AddItemModal`, `CartReviewModal`), and edit/reveal/hide `item`-scoped fields in Add Item, Edit Item, Purchase, and Product detail views.

## Capabilities

### New Capabilities
- `category-custom-fields`: Category-inherited custom field definitions (`product` vs `item` scope; `text`, `number`, `boolean` types), Product/Variant/Item custom field persistence and resolution, and sensitive-field masking and interactive-only reveal/hide semantics.

### Modified Capabilities
- `inventory-catalog`: Expose `variant_id`, `variant_name`, `notes`, and resolved non-sensitive `custom_fields` on `GET /api/items`, and add inclusive `consumed_after` and `consumed_before` date filters.
- `integration-discovery`: Advertise `items.custom_fields`, `items.notes`, and `items.consumed_filters` capabilities on `GET /api/integrations`.
- `web-ui`: Add category custom field management on `/categories`, `product`-scoped field editing on Product and Variant forms/detail views (plus New Product / new-Variant sections during Purchase, Add Item, and Shopping Cart flows), and `item`-scoped field editing plus masked reveal/hide toggle controls (no Copy button) on Item and Purchase views.

## Impact

- **Database**: Additive migrations `internal/db/migrations/020_category_custom_fields.sql` and `internal/db/migrations/021_category_custom_field_required.sql` and migration tests in `internal/db/db_test.go`.
- **Backend**: `internal/api/catalog.go`, `internal/api/items.go`, `internal/api/workflows.go`, `internal/api/shopping.go`, `internal/api/integrations.go`, `internal/api/server.go`, `internal/api/ha_auth.go` / `internal/auth/` (tracking Personal API Token auth in request context across local and HA modes), plus API integration tests.
- **Frontend**: `web/src/api.ts`, `web/src/pages/TaxonomyPages.tsx`, `web/src/pages/ProductFormPage.tsx`, `web/src/pages/ProductDetailPage.tsx`, `web/src/components/products/VariantModal.tsx`, `web/src/components/products/AddItemModal.tsx`, `web/src/components/products/ItemEditModal.tsx`, `web/src/components/shopping/PurchaseItemForm.tsx`, `web/src/components/shopping/CartReviewModal.tsx`, `web/src/components/ScannerDrawer.tsx`, and accompanying Vitest specs.
- **Docs**: `docs/api.md`, `docs/use/locations-and-categories.md`, `docs/use/inventory-and-expiration.md`, `docs/configure/api-tokens-and-integrations.md`.
