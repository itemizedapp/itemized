# Tasks

## 1. Database Schema & Auth Context

- [ ] 1.1 Add `internal/db/migrations/019_category_custom_fields.sql` defining `category_custom_fields`, `product_custom_field_values`, `variant_custom_field_values`, and `item_custom_field_values` with typed value columns and cascading foreign keys, and verify migration and FK cascade tests pass via `go test ./internal/db/...`.
- [ ] 1.2 Track Personal API Token authentication in request context across both local bearer sessions and Home Assistant mode (`internal/auth/`, `internal/api/server.go`, `internal/api/ha_auth.go`) so handlers can distinguish interactive sessions from `itm_...` tokens, and verify both modes via `go test ./internal/auth/... ./internal/api/...`.

## 2. Category Custom Field Definitions & Inheritance API

- [ ] 2.1 Implement `GET /api/categories/{id}/fields`, `POST /api/categories/{id}/fields`, `PATCH /api/categories/{id}/fields/{fieldId}`, and `DELETE /api/categories/{id}/fields/{fieldId}` (snake_case key derivation, immutable `scope`/`field_type`, ancestor-descendant inheritance ordering, duplicate-key rejection on field create and category reparenting in `PATCH /api/categories/{id}`), and verify with API tests in `internal/api/`.

## 3. Scoped Values, Sensitive Hygiene & Integration Endpoints

- [ ] 3.1 Support optional `custom_fields` reads/writes and type/scope validation on `POST /api/products`, `PATCH /api/products/{id}`, `POST /api/products/{id}/variants`, `PATCH /api/variants/{id}`, `POST /api/items`, `PATCH /api/items/{id}`, `POST /api/workflows/purchase`, and `POST /api/products/merge`, preserving existing values on recategorization and merge, and verify with API tests.
- [ ] 3.2 Enforce sensitive-field hygiene across `GET /api/products`, `GET /api/products/{id}` (default masking with `sensitive_fields_set`; `?include_sensitive=true` allowed for interactive sessions and rejected with HTTP `403` for `itm_...` Personal API Tokens in local and HA modes), and verify with API tests.
- [ ] 3.3 Extend `GET /api/items` (`variant_id`, `variant_name`, `notes`, resolved non-sensitive `custom_fields`, and inclusive `consumed_after` / `consumed_before` `YYYY-MM-DD` filters) and advertise `items.custom_fields`, `items.notes`, and `items.consumed_filters` in `GET /api/integrations`, verifying via `internal/api/` tests and updated `docs/api.md` verified examples (`go test ./internal/docsverify/...`).

## 4. Web UI & User Documentation

- [ ] 4.1 Update `web/src/api.ts` types/client helpers and add category custom field management (direct + read-only inherited fields, add/edit/reorder/delete with confirmation) to `web/src/pages/TaxonomyPages.tsx`, verifying with Vitest component tests.
- [ ] 4.2 Add `product`-scoped custom field inputs (and inherited placeholder / clear-to-inherit override controls on variants) to `web/src/pages/ProductFormPage.tsx`, `web/src/pages/ProductDetailPage.tsx`, and `web/src/components/products/VariantModal.tsx`, verifying with Vitest specs.
- [ ] 4.3 Add `item`-scoped custom field inputs and masked `••••` / Reveal (`?include_sensitive=true`) / Copy controls to `web/src/components/products/AddItemModal.tsx`, `web/src/components/products/ItemEditModal.tsx`, `web/src/components/shopping/PurchaseItemForm.tsx`, and `web/src/pages/ProductDetailPage.tsx`, verifying with Vitest specs (`cd web && npm test`).
- [ ] 4.4 Document category custom fields, `sensitive` hygiene semantics, and enriched `GET /api/items` parameters/fields in `docs/use/locations-and-categories.md`, `docs/use/inventory-and-expiration.md`, `docs/configure/api-tokens-and-integrations.md`, and `docs/api.md`, verifying with `go test ./internal/docsverify/...`.

## 5. Verification & Changelog

- [ ] 5.1 Run full verification suite: `go test ./...`, `go vet ./...`, `gopls check` on Go files, `cd web && npm test`, `make docs-build` (rebuilding generated docs, in-app help, and `README.md` without regenerating screenshots), and `make build` (rebuilding `web/dist` and `./itemized`).
- [ ] 5.2 Add changelog fragment `changelog.d/Added/category-custom-fields.md` following `.agents/rules/changelog.md` with an indented `Upgrade note:` for migration `019_category_custom_fields.sql`, and verify with `make release-check`.
