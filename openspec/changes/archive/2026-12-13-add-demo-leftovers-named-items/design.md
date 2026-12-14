# Design

## Context

See [proposal.md](proposal.md) for motivation and [specs/demo-mode/spec.md](specs/demo-mode/spec.md) for behavioral requirements.

Schema columns `products.use_item_names` and `items.name` already exist (migration `017_named_items.sql`), and `internal/api/catalog.go` (`loadProducts`, `handleGetProduct`) already supports active item-name search via `domain.MatchProductSearch` and `recent_consumed` history. `internal/demo/seed.go` inserts products via `productSeed`/`insertProduct` and items via `itemSeed`/`insertItem`, neither of which currently populates `use_item_names` or `items.name`.

## Goals / Non-Goals

**Goals:**
- Showcase custom per-item names in Demo Mode cleanly with deterministic relative UTC dates and reset fidelity.
- Keep existing unnamed seeded products and items unaffected (`use_item_names = 0` and SQL `NULL` for `items.name`).
- Verify both persistence/reset behavior in `internal/demo` and end-to-end HTTP search/detail behavior in `internal/api`.

**Non-Goals:**
- No database migrations, API contract changes, or frontend UI changes.
- No new categories, locations, or store layout rules.

## Decisions

### 1. Extend `productSeed` with `useItemNames bool` and `itemSeed` with `name string` (`NULL` normalized)
- **Choice**: Add `useItemNames bool` to `productSeed` (converted to `0`/`1` in `insertProduct`, matching `useAvgDue` and `manualShop`) and `name string` to `itemSeed` (trimmed in `insertItem` and bound as `nil` / SQL `NULL` whenever empty).
- **Rationale**: Existing unnamed `itemSeed` literals remain untouched while guaranteeing `items.name` is `NULL` rather than `""`, preserving the `inventory-catalog` spec invariant.
- **Alternative considered**: Using `*string` on `itemSeed` (`strPtr("...")`). Rejected as noisier in seed literals and unnecessary when empty-to-`nil` normalization handles unnamed items cleanly.

### 2. Place `Leftovers` directly under the `Food` category (`foodID`)
- **Choice**: Assign `categoryID: foodID` and `defaultLocID: fridgeID` rather than adding a new subcategory (such as `Prepared Food`).
- **Rationale**: `Food` currently has no direct products, leftovers are not a grocery store aisle (so `Neighborhood Market` `store_layout_categories` stays clean and unmodified), and issue #62 specifies `Food`.
- **Alternative considered**: Adding a `Prepared Food` subcategory under `Food`. Rejected to avoid altering unrelated category/store-layout seeding.

### 3. Deterministic relative date offsets for `Leftovers` items
- **Choice**:
  - `"Chicken Tortilla Soup"` (`locID: fridgeID`): `purchased: dateOffset(-2)`, `due: dateOffset(2)` — falls inside the 5-day Due Soon window (`[today, today+5]`), showcasing expiration digest formatting, item label preview, and search-by-item-name.
  - `"Beef Chili"` (`locID: freezerID`): `purchased: dateOffset(-10)`, `due: dateOffset(80)` — aligns with the 90-day `default_due_days_on_freeze` window and showcases frozen leftover storage in `Freezer`.
  - `"Roasted Vegetable Lasagna"` (`locID: fridgeID`): `purchased: dateOffset(-8)`, `due: dateOffset(-4)`, `consumed: dateOffset(-5)` — populates `recent_consumed` history with custom item names while remaining excluded from active product search.
- **Rationale**: Reuses `dateOffset` in `internal/demo/seed.go` so every `demo.Manager.Reset` recomputes dates relative to the current UTC date.

### 4. Split unit and HTTP tests across `internal/demo` and `internal/api`
- **Choice**: Verify SQLite row state, `wantProducts` ordering, null `items.name` invariant, domain search matching (`domain.NormalizeSearchQuery`, `domain.SearchKeywords`, `domain.MatchProductSearch`), and `Manager.Reset` / clock rollover in `internal/demo/demo_test.go`, and add an HTTP integration test (`TestDemoModeLeftoversNamedItemsSearchAndDetail`) in `internal/api/demo_test.go` covering `GET /api/products?q=Tortilla+Soup&status=all`, `GET /api/products?q=Lasagna&status=all`, `GET /api/products/{id}`, and `GET /api/items`.
- **Rationale**: `internal/api` already imports `internal/demo`, so `internal/demo/demo_test.go` cannot import `internal/api` without introducing an import cycle.

## Risks / Trade-offs

- **Demo screenshots (`docs/assets/`)** → `web/scripts/docs/screenshots.ts` boots the server with `DEMO_MODE=true`, so `inventory.png` and `due-soon.png` will reflect `Leftovers` when regenerated during apply via `make docs-screenshots && make docs-build`; `screenshots.ts` has no hardcoded product IDs or counts.
