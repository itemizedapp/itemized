# Proposal

## Why

Itemized supports custom per-item names (`products.use_item_names` and `items.name`) for products like leftovers and homemade batches—including label printing, search by active item name, and expiration digest formatting—but `internal/demo/seed.go` currently seeds zero products with `use_item_names = true` and zero named items. Adding a `Leftovers` example (GitHub issue #62) lets Demo Mode visitors experience custom item naming out of the box.

## What Changes

- Extend `productSeed` in `internal/demo/seed.go` with `useItemNames bool` (persisting `products.use_item_names`) and `itemSeed` with `name string` (persisting trimmed non-empty strings to `items.name`, or SQL `NULL` when blank/empty).
- Seed a `Leftovers` product (`use_item_names = true`, category `Food`, default location `Refrigerator`, `default_due_days = 4`, `default_due_days_on_freeze = 90`, `label_print_mode = "per_item"`) conforming to Itemized's standardized Title Case naming convention.
- Seed three sample named items for `Leftovers` using deterministic relative UTC dates:
  - In-stock due-soon dish in `Refrigerator`: `"Chicken Tortilla Soup"` (purchased `-2d`, due `+2d`).
  - In-stock frozen dish in `Freezer`: `"Beef Chili"` (purchased `-10d`, due `+80d`).
  - Recently consumed dish in `Refrigerator`: `"Roasted Vegetable Lasagna"` (purchased `-8d`, due `-4d`, consumed `-5d`).
- Expand tests in `internal/demo/demo_test.go` and `internal/api/demo_test.go` to verify seeded `Leftovers` attributes, active/consumed named items, reset preservation with relative dates, and item-name search returning `Leftovers` (while excluding consumed named items).

## Capabilities

### New Capabilities
<!-- None: showcases existing inventory-catalog custom item naming inside demo-mode. -->

### Modified Capabilities
- `demo-mode`: Require seeding the `Leftovers` custom-named-items product (`use_item_names = true`) and its sample active, frozen, and consumed named items with relative dates preserved across demo resets.

## Impact

- `internal/demo/seed.go`: `productSeed`, `insertProduct`, `itemSeed`, `insertItem`, and new `Leftovers` seed block.
- `internal/demo/demo_test.go`: Update `wantProducts` list to include `"Leftovers"`, assert `use_item_names`, named item states, null `items.name` on unnamed items, active item-name search matching via `internal/domain`, and reset behavior.
- `internal/api/demo_test.go`: Add HTTP test verifying `GET /api/products?q=Tortilla+Soup&status=all`, `GET /api/products?q=Lasagna&status=all`, `GET /api/products/{id}` (`items` + `recent_consumed`), and `GET /api/items` in demo mode.
- `docs/assets/` (via `make docs-screenshots && make docs-build` during apply): Refreshed light/dark screenshots reflecting `Leftovers` in Demo Mode.
- No database migrations, no API schema changes, and no frontend code changes.
