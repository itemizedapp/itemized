# Tasks

## 1. Database Migration

- [x] 1.1 Add `internal/db/migrations/024_category_default_location.sql` adding nullable `default_location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL` and `idx_categories_default_location_id` to `categories`. Add migration tests in `internal/db/db_test.go` covering fresh open, upgrade from an existing database, and `ON DELETE SET NULL` behavior when a referenced location is deleted; verify with `go test ./internal/db/...`.

## 2. Category Default Locations & Inheritance API

- [x] 2.1 Extend `Category` in `internal/api/catalog.go` with `DefaultLocationID`, `DefaultLocationName`, `EffectiveDefaultLocationID`, `EffectiveDefaultLocationName`, `DefaultLocationInherited`, `DefaultLocationSourceCategoryID`, and `DefaultLocationSourceCategoryName`, and update `listAllCategoriesWith` to load location paths once and resolve nearest-ancestor inheritance via `categoryAncestorChain`. Add a transactional helper `resolveCategoryEffectiveDefaultLocationTx` for fallback resolution.
- [x] 2.2 Update `handleCreateCategory` and `handleUpdateCategory` in `internal/api/catalog.go` to accept optional nullable `default_location_id`, validate non-null location IDs against `locations` (HTTP 422 on unknown/non-positive), and use presence-aware `json.RawMessage` decoding on `PATCH` so omitting the key preserves the current value while explicit `null` clears it. Add API tests covering create, direct/inherited resolution, reparenting recomputation, omit vs `null` PATCH semantics, 422 on invalid location ID, location delete clearing references, and non-retroactivity on existing products; verify with `go test ./internal/api -run Category`.

## 3. Product Creation API Fallback

- [x] 3.1 Add `resolveProductDefaultLocationTx` and wire fallback resolution (when `default_location_id` is omitted/`0`/`null`) across all four product-creation endpoints: `handleCreateProduct` (`internal/api/catalog.go`), `handlePurchaseWorkflow` (`internal/api/workflows.go`, `new_product` branch), `handleAddCartItem` (`internal/api/shopping.go`, `new_product` branch), and `handleShoppingListAdd` (`internal/api/shopping_list.go`, new product by `name` branch). Keep `products.default_location_id` `NOT NULL`, allow explicit IDs to override category defaults, and return HTTP 422 when neither the request nor category ancestry provides a valid location.
- [x] 3.2 Add API tests covering fallback inheritance, explicit override, and 422 when no default exists across all four product-creation endpoints; verify with `go test ./internal/api -run "CreateProduct|Purchase|Cart|ShoppingList"`.

## 4. Starter Taxonomy & Demo Data

- [x] 4.1 Update `internal/api/onboarding.go` (`handleStarterTaxonomy`) to seed locations before categories when both are requested, resolve location IDs by hierarchy path, and attach the curated `default_location_id` mapping from `design.md` only to newly created starter categories whose target location exists (never overwriting existing categories). Update `internal/api/onboarding_test.go` to verify fresh seeding, idempotent re-runs preserving customized/cleared defaults, and categories-only seeding when starter locations already exist; verify with `go test ./internal/api -run StarterTaxonomy`.
- [x] 4.2 Update `internal/demo/seed.go` to assign realistic category default locations matching the demo locations and add/update assertions in `internal/demo/demo_test.go`; verify with `go test ./internal/demo/...`.

## 5. Documentation for API & Feature Usage

- [x] 5.1 Document the new `Category` default location fields, presence-aware `PATCH` behavior, product-creation fallback, and starter taxonomy defaults in `docs/api.md` and `docs/use/locations-and-categories.md`. Verify doc checks pass with `go test ./internal/docsverify/...`.

## 6. Categories UI & Product-Creation Prefill

- [x] 6.1 Extend `Category` in `web/src/api.ts` with `default_location_id`, `default_location_name`, `effective_default_location_id`, `effective_default_location_name`, `default_location_inherited`, `default_location_source_category_id`, and `default_location_source_category_name`.
- [x] 6.2 Update `CategoryModal` (`web/src/components/taxonomy/CategoryModal.tsx`) to accept `locations: Location[]`, render an optional `Default Location` `HierarchySelect` (`allowEmpty`) with a live inherited `emptyLabel` (`Inherit from <source> (<location>)` or `None`) derived from the currently selected `Parent`, send `default_location_id` on create/update, and reset `defaultLocationId` to `null` on `Save & Add Another` while keeping `parentId`. Update `CategoriesPage` (`web/src/pages/TaxonomyPages.tsx`) to pass `locations` to `CategoryModal` and display a subtle muted location label only on categories with a direct `default_location_id`. Update and expand `web/src/pages/TaxonomyPages.test.tsx`; verify with `cd web && npm test -- TaxonomyPages`.
- [x] 6.3 Add category-driven location prefill with manual-override guards to:
  - `web/src/pages/ProductFormPage.tsx` (new product mode only; editing preserves stored `default_location_id`).
  - `web/src/components/ScannerDrawer.tsx` (Purchase mode, `creatingNew === true`; both manual category changes and LLM `clsCatId` assignment auto-fill `newProdLocId`, `purchaseLocId`, and `goingToFreezer`, guarded by `userEditedLocRef` reset in `resetSubState`).
  - `web/src/pages/ShoppingPage.tsx` (quick-add "Create & Add to List"; manual location selection stops auto-fill until reset).
  Add Vitest coverage in `ProductFormPage.test.tsx`, `Scanner.test.tsx`, and `ShoppingPage.test.tsx` (including late LLM response preservation and edit-mode non-overwrite); verify with `cd web && npm test -- ProductFormPage Scanner ShoppingPage`.

## 7. Verification

- [x] 7.1 Run full verification: `cd web && npm test && npm run build`, `go test ./...`, `go vet ./...`, `gopls check` on Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), `make docs-build` (rebuilding generated docs, in-app help, and `README.md` without regenerating screenshots — do not run `make docs-screenshots`), and `make build` (rebuilding `web/dist` and the `./itemized` binary), confirming all checks pass cleanly.

## 8. Changelog

- [x] 8.1 Add a changelog fragment at `changelog.d/Added/category-default-locations.md` following `.agents/rules/changelog.md` summarizing optional per-category default locations with ancestor inheritance, API fallback, starter taxonomy defaults, and UI prefill, including an indented `Upgrade note:` line for SQLite migration `024_category_default_location.sql`, and verify with `make release-check`.

## Workflow follow-up

- Implement this change via `/openspec-apply-change category-default-locations`.
- Review and archive `category-default-locations` after implementation and verification complete.
