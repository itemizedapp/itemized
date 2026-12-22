# Proposal

## Why

Adding products to inventory—especially during initial setup or barcode scanning—requires manually choosing a storage location on every product even when the category already implies where items belong (e.g., *Dairy & Eggs* in *Kitchen > Refrigerator*, *Frozen Foods* in *Kitchen > Freezer*). As requested in GitHub issue #82, allowing each category to configure an optional default location (with inheritance down child categories) speeds up product creation across both the UI and API.

## What Changes

- **Optional category default location with inheritance**: Add a nullable `default_location_id` column on `categories` (`REFERENCES locations(id) ON DELETE SET NULL`, indexed). Unset (`null`) values inherit from the nearest ancestor category that sets a default location. Updating a category's default location affects only future product-creation suggestions and does not retroactively modify existing products.
- **Category API direct and resolved fields**:
  - `POST /api/categories` accepts an optional nullable `default_location_id` (validated when non-null).
  - `PATCH /api/categories/{id}` handles `default_location_id` with presence awareness: omitting the key preserves the current value, explicit `null` clears it, and a non-null ID is validated against `locations`.
  - Category responses (`GET /api/categories`, `GET /api/categories/{id}`, `POST /api/categories`, `PATCH /api/categories/{id}`) include direct fields (`default_location_id`, `default_location_name`) and resolved inheritance fields (`effective_default_location_id`, `effective_default_location_name`, `default_location_inherited`, `default_location_source_category_id`, `default_location_source_category_name`).
- **API fallback on product creation**: Keep `products.default_location_id` `NOT NULL`, while allowing all four product-creation endpoints (`POST /api/products`, `POST /api/workflows/purchase` with `new_product`, `POST /api/shopping/cart` with `new_product`, and `POST /api/shopping-list` creating a product by `name`) to omit `default_location_id` when the chosen `category_id` has an `effective_default_location_id`. Return HTTP 422 if neither the request nor the category ancestry supplies one.
- **Starter taxonomy and demo seed defaults**: Seed locations before categories in `POST /api/onboarding/starter-taxonomy` and attach sensible default locations to newly created starter categories only when the target starter location exists (preserving idempotency without overwriting existing categories). Seed realistic category default locations in demo mode (`internal/demo/seed.go`).
- **Categories UI and product-creation prefill**:
  - Add an optional `Default Location` selector to `CategoryModal` whose empty option dynamically displays the live inherited ancestor location (e.g., `Inherit from Groceries (Kitchen > Pantry)`) or `None`.
  - Show a subtle default location label on `/categories` rows only when a category sets a *direct* default location (avoiding repeated badges on inheriting children).
  - Auto-fill location from the selected category's `effective_default_location_id` on new-product creation in `ProductFormPage`, `ScannerDrawer` (including after LLM classification sets `clsCatId`, also updating `goingToFreezer`), and `ShoppingPage` quick-add—stopping once the user manually chooses a location in that form.

## Capabilities

### New Capabilities

_(None — extends existing catalog and web UI capabilities.)_

### Modified Capabilities

- `inventory-catalog`: Add optional `default_location_id` with ancestor inheritance on categories, API fallback on product creation when `default_location_id` is omitted, and non-destructive starter taxonomy default location seeding.
- `web-ui`: Add optional `Default Location` configuration with live inheritance preview in `CategoryModal`, direct-only default location display on `/categories`, and category-driven location prefill with manual-override protection across new-product creation flows.

## Impact

- **Database**: New SQLite migration `internal/db/migrations/024_category_default_location.sql` adding nullable `default_location_id` and index to `categories` with `ON DELETE SET NULL`.
- **Backend (Go)**: `internal/api/catalog.go`, `internal/api/workflows.go`, `internal/api/shopping.go`, `internal/api/shopping_list.go`, `internal/api/onboarding.go`, `internal/demo/seed.go`, and corresponding tests (plus `internal/db/db_test.go`).
- **Frontend (React/TypeScript)**: `web/src/api.ts`, `web/src/components/taxonomy/CategoryModal.tsx`, `web/src/pages/TaxonomyPages.tsx`, `web/src/pages/ProductFormPage.tsx`, `web/src/components/ScannerDrawer.tsx`, `web/src/pages/ShoppingPage.tsx`, and Vitest tests.
- **Docs**: `docs/api.md` and `docs/use/locations-and-categories.md` (rebuilt via `make docs-build` during apply).
- **Dependencies**: None. No breaking changes to existing API callers (omitting `default_location_id` on `PATCH /api/categories/{id}` preserves the existing value).
