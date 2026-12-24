# Design

## Context

See `proposal.md` for motivation (GitHub issue #82). Today:
- `categories` stores only `id`, `name`, `parent_id`, `created_at`, `updated_at`.
- `products.default_location_id` is `INTEGER NOT NULL REFERENCES locations(id) ON DELETE RESTRICT`.
- `listAllCategoriesWith` in `internal/api/catalog.go` queries all categories, computes `HierarchyName`, and returns `[]Category` and `map[int64]Category`.
- `categoryAncestorChain(categoryID, catByID)` already exists in `internal/api/custom_fields.go` with cycle protection and returns `[rootID, ..., categoryID]`.
- Product creation happens in four API handlers that all call `insertProduct`:
  1. `handleCreateProduct` (`internal/api/catalog.go`)
  2. `handlePurchaseWorkflow` (`internal/api/workflows.go`)
  3. `handleAddCartItem` (`internal/api/shopping.go`)
  4. `handleShoppingListAdd` (`internal/api/shopping_list.go`)
- `POST /api/onboarding/starter-taxonomy` (`internal/api/onboarding.go`) currently seeds categories first, then locations, with no default location links.

## Goals / Non-Goals

**Goals:**
- Add simple, two-state (`null` = inherit from nearest ancestor) optional `default_location_id` to `categories`.
- Return both direct and resolved effective default location metadata from category endpoints so clients never re-implement inheritance rules.
- Support API fallback across all four product-creation endpoints while keeping `products.default_location_id` `NOT NULL`.
- Provide live inheritance preview in `CategoryModal`, unobtrusive direct-only labels on `/categories`, and safe auto-prefill with manual-override protection across `ProductFormPage`, `ScannerDrawer`, and `ShoppingPage`.
- Seed curated starter defaults idempotently in `onboarding.go` and showcase them in `internal/demo/seed.go`.

**Non-Goals:**
- Three-state inheritance ("explicitly block parent default"). Rejected as unnecessary complexity because a default location is only a suggestion and every product requires a location.
- Retroactively updating existing products when a category's default location changes.
- Adding a default location to `locations` or changing how `PATCH /api/products/{id}` updates an existing product's location.
- Modifying `products.default_location_id` to be nullable.

## Decisions

### 1. Schema & Deletion Semantics (`024_category_default_location.sql`)
```sql
ALTER TABLE categories ADD COLUMN default_location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL;
CREATE INDEX idx_categories_default_location_id ON categories (default_location_id);
```
- **Why `ON DELETE SET NULL`**: Unlike `products.default_location_id` (`ON DELETE RESTRICT`), a category default is a suggestion. Deleting an unused location should not fail just because a category points to it; SQLite clears the pointer so the category falls back to its parent's default or none.
- **Alternative considered**: `ON DELETE RESTRICT` — rejected because users reorganizing locations would hit confusing conflicts even with zero products stored there.
- **Migration note**: SQLite's `ALTER TABLE ... ADD COLUMN` with `REFERENCES` works cleanly with `PRAGMA foreign_keys = ON` and requires no table rebuild.

### 2. Category Struct & Inheritance Resolution
Extend `Category` in `internal/api/catalog.go`:
```go
type Category struct {
	ID                                 int64  `json:"id"`
	Name                               string `json:"name"`
	ParentID                           *int64 `json:"parent_id"`
	HierarchyName                      string `json:"hierarchy_name,omitempty"`
	DefaultLocationID                  *int64 `json:"default_location_id"`
	DefaultLocationName                string `json:"default_location_name,omitempty"`
	EffectiveDefaultLocationID         *int64 `json:"effective_default_location_id"`
	EffectiveDefaultLocationName       string `json:"effective_default_location_name,omitempty"`
	DefaultLocationInherited           bool   `json:"default_location_inherited"`
	DefaultLocationSourceCategoryID    *int64 `json:"default_location_source_category_id,omitempty"`
	DefaultLocationSourceCategoryName  string `json:"default_location_source_category_name,omitempty"`
	CreatedAt                          string `json:"created_at"`
	UpdatedAt                          string `json:"updated_at"`
}
```
- `listAllCategoriesWith(ctx, q)` fetches location `(id, name, parent_id)` rows in one lightweight query to build `locPaths map[int64]string` (no item-count scan needed for category listing).
- For each category, walk `categoryAncestorChain(c.ID, byID)` from leaf (`len-1`) back to root (`0`). The first node with a non-null `DefaultLocationID` becomes the effective default. If that node is `c.ID`, `DefaultLocationInherited = false`; otherwise `DefaultLocationInherited = true` and `SourceCategoryID`/`SourceCategoryName` identify that ancestor (short `name` for readable UI copy).
- Provide a reusable helper `resolveCategoryEffectiveDefaultLocationTx(ctx, q, categoryID)` that loads categories via `listAllCategoriesWith` (or walks parent pointers within the transaction) and returns `(*int64, error)` for transactional product-creation fallback.

### 3. Presence-Aware `PATCH /api/categories/{id}`
`handleUpdateCategory` decodes `default_location_id` using `json.RawMessage` (matching existing patterns in `internal/api/receipt.go` and `internal/api/shopping_list.go`):
- If the field is absent (`len(raw) == 0`): preserve the existing `default_location_id` (omit column from `UPDATE`).
- If `bytes.Equal(bytes.TrimSpace(raw), []byte("null"))`: set `default_location_id = NULL`.
- Otherwise parse as `int64`, require `> 0`, verify the row exists in `locations` (422 otherwise), and include it in `UPDATE`.
- `handleCreateCategory` applies the same validation when `default_location_id` is non-null.
- **Why**: Existing API clients/PAT scripts sending `{"name": "...", "parent_id": ...}` won't silently wipe out a category's configured default location.

### 4. Product Creation API Fallback
Add a shared helper (e.g., `resolveProductDefaultLocationTx(ctx, q, categoryID, requestedLocID)`):
- If `requestedLocID > 0`: verify it exists in `locations` (or preserve existing validation behavior) and return it.
- If `requestedLocID < 0`: return HTTP 422 (`invalid default_location_id`).
- If `requestedLocID == 0`: resolve `categoryID`'s effective default location; if non-null, use it; otherwise return HTTP 422 (`default_location_id is required` / no category default configured).
- Wire this before `product.validate()` (and relax `validate()` or pass the resolved ID into `productInput`) in all four product-creation paths:
  1. `handleCreateProduct` (`internal/api/catalog.go`)
  2. `handlePurchaseWorkflow` (`internal/api/workflows.go`, `new_product` branch)
  3. `handleAddCartItem` (`internal/api/shopping.go`, `new_product` branch)
  4. `handleShoppingListAdd` (`internal/api/shopping_list.go`, new product by `name` branch)
- Note: check `productInput` JSON decoding if a caller passes `default_location_id: null` — Go decodes JSON `null` into `int64` as `0`, which cleanly triggers the fallback path.

### 5. Starter Taxonomy & Demo Seed
- In `internal/api/onboarding.go`:
  - Reorder seeding in `handleStarterTaxonomy` so **locations are seeded before categories** when `seedLocations` is true.
  - Build a lookup map of existing locations by lowercase `hierarchy_name` (from `listAllLocations` or a tx-local helper querying `locations`).
  - Curated starter mapping (applied **only when `wasCreated == true`** for that category row, and **only when the target location exists**):
    - `Groceries` -> `Kitchen > Pantry`
    - `Groceries > Dairy & Eggs` -> `Kitchen > Refrigerator`
    - `Groceries > Delicatessen` -> `Kitchen > Refrigerator`
    - `Groceries > Meat & Seafood` -> `Kitchen > Refrigerator`
    - `Groceries > Prepared Foods` -> `Kitchen > Refrigerator`
    - `Groceries > Produce` -> `Kitchen > Refrigerator`
    - `Groceries > Frozen Foods` -> `Kitchen > Freezer`
    - `Household > Beauty & Personal Care` -> `Bathroom > Cabinet`
    - `Household > Medical Supplies` -> `Bathroom > Cabinet`
    - `Household > Cleaning Supplies` -> `Laundry`
  - All other `Groceries > *` subcategories inherit `Kitchen > Pantry` automatically from `Groceries`.
  - Existing categories matched by case-insensitive trimmed name under the same parent are never updated, guaranteeing idempotency even if the user cleared or changed a default.
- In `internal/demo/seed.go`:
  - Assign realistic defaults matching demo locations (`Food -> Pantry`, `Dairy & Eggs -> Refrigerator`, `Produce -> Refrigerator`, `Frozen -> Freezer`, `Cleaning -> Storage Shelf` or existing demo location) so demo visitors immediately see direct and inherited defaults.

### 6. Frontend UX & Manual-Override Protection
- **`web/src/api.ts`**: Extend `Category` interface with the optional/nullable direct and effective default location fields.
- **`CategoryModal.tsx`**:
  - Accept `locations: Location[]` prop (fetched by `CategoriesPage`).
  - Compute `inheritedPreview` dynamically from the currently selected `parentId` using the `categories` array (`effective_default_location_id`, `effective_default_location_name`, and source category short name — falling back to `parent.name` when the parent itself has a direct default, or `parent.default_location_source_category_name` when the parent inherits).
  - Render `HierarchySelect` with `allowEmpty` and `emptyLabel={inheritedPreview ? "Inherit from " + inheritedPreview.sourceName + " (" + inheritedPreview.locationName + ")" : "None"}`.
  - On `Save & Add Another` (create mode), retain `parentId` and reset `defaultLocationId` to `null` so sibling subcategories inherit cleanly unless explicitly overridden.
  - Note on `CategoryModal` submit payload: always include `default_location_id: defaultLocationId` (which is `number | null`).
- **`TaxonomyPages.tsx` (`CategoriesPage`)**:
  - Query `["locations"]` alongside `["categories"]` and pass `locations` to `CategoryModal`.
  - Render a subtle muted location badge/label (e.g., `text-xs text-slate-500 dark:text-slate-400 truncate`) on category rows only when `c.default_location_id != null && c.default_location_name`.
- **Prefill helper (`resolveEffectiveDefaultLocation`)**: A small helper checking `cat?.effective_default_location_id ?? null` keeps prefill logic concise across all three forms:
  1. **`ProductFormPage.tsx`** (only when `!isEdit`):
     - Track `locationManuallyEditedRef` (or state).
     - When `categoryId` is set on initial load or changed via `HierarchySelect`, if `!locationManuallyEdited` and the category has `effective_default_location_id`, set `locationId` to that ID (otherwise keep initial fallback to first location only when `locationId === 0`).
     - In `HierarchySelect` `onChange` (and inline `onCreate`), mark `locationManuallyEdited = true`.
     - When `isEdit === true`, never overwrite `locationId` on category change.
  2. **`ScannerDrawer.tsx`** (Purchase mode, `creatingNew === true`):
     - Add `userEditedLocRef = useRef(false)`, reset in `resetSubState()` (and when clearing/restarting a scan).
     - Extract helper `applyCategoryDefaultLocation(catId)` used by both manual `onNewProdCatIdChange` and LLM `clsCatId` assignment: if `!userEditedLocRef.current`, look up `cat` in `effectiveCategories`; if `cat?.effective_default_location_id` exists and matches a location in `effectiveLocations`, set `newProdLocId`, `purchaseLocId`, and `goingToFreezer = loc.is_freezer`.
     - Mark `userEditedLocRef.current = true` when the user changes `newProdLocId` or `purchaseLocId` directly.
     - Note: in LLM classification callback (`handleScan`), read latest `categories`/`effectiveCategories` and check `!userEditedLocRef.current` so a slow LLM response never clobbers a user's pick.
  3. **`ShoppingPage.tsx`** (quick-add "Create & Add to List"):
     - Track `newProdLocManuallyEdited` (reset when closing the bar, clearing `addQuery`, or after submitting).
     - When `newProdCatId` changes, if `!newProdLocManuallyEdited` and the category has `effective_default_location_id`, set `newProdLocId` to that ID.
     - Mark `newProdLocManuallyEdited = true` when the user changes the `Default location` selector directly.

## Risks / Trade-offs

- **[Risk] Late LLM response overwrites location during Barcode Scan** -> Mitigation: `userEditedLocRef` guards both `newProdLocId` and `purchaseLocId`, and is checked right when the LLM callback applies `clsCatId`.
- **[Risk] Reparenting a category changes inherited defaults for descendants** -> Mitigation: Resolved dynamically via `listAllCategoriesWith` on every read (and never stored denormalized), so reparenting immediately updates effective defaults without stale data. Existing products remain untouched.
- **[Risk] `CategoriesPage` tests mock `/api/categories` without `/api/locations`** -> Mitigation: Ensure `CategoriesPage` handles an empty/absent locations list gracefully and update/expand Vitest fixtures in `TaxonomyPages.test.tsx`.
- **[Risk] Query cost in `listAllCategoriesWith`** -> Mitigation: Location lookup for path building reads only `(id, name, parent_id)` (no item-count aggregation), keeping single-household category queries sub-millisecond.
- **[Risk] `handleUpdateCategory` breaking callers that omit `default_location_id`** -> Mitigation: Presence-aware `json.RawMessage` decoding preserves the existing column whenever the key is omitted.
