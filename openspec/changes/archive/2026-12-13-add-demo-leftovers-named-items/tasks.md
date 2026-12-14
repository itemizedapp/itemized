# Tasks

## 1. Demo Seeder (`internal/demo/seed.go`)

- [x] 1.1 Extend `productSeed` with `useItemNames bool` and update `insertProduct` to persist `products.use_item_names` (`0`/`1`), verifying `go test ./internal/demo/...` passes after updating the schema insert.
- [x] 1.2 Extend `itemSeed` with `name string` and update `insertItem` to trim whitespace and persist `items.name` as `NULL` when empty or the trimmed string when non-empty.
- [x] 1.3 Seed the `Leftovers` product (`name: "Leftovers"`, `categoryID: foodID`, `defaultLocID: fridgeID`, `dueDays: intPtr(4)`, `dueDaysFreeze: intPtr(90)`, `useItemNames: true`, `labelPrintMode: "per_item"`) and its three named items: `"Chicken Tortilla Soup"` in `Refrigerator` (`purchased: -2d`, `due: +2d`), `"Beef Chili"` in `Freezer` (`purchased: -10d`, `due: +80d`), and `"Roasted Vegetable Lasagna"` in `Refrigerator` (`purchased: -8d`, `due: -4d`, `consumed: -5d`).

## 2. Tests (`internal/demo/demo_test.go`, `internal/api/demo_test.go`)

- [x] 2.1 Update `TestSeedPopulatesExpectedStatesAndFTS` in `internal/demo/demo_test.go`: add `"Leftovers"` to `wantProducts`, assert `Leftovers` fields (`use_item_names = 1`, `Food`, `Refrigerator`, `default_due_days = 4`, `default_due_days_on_freeze = 90`, `label_print_mode = 'per_item'`), assert the three seeded named items across due-soon (`Refrigerator`), frozen (`Freezer`), and consumed states with relative dates, assert zero empty-string `items.name` rows, verify active item-name search matching (`"Tortilla Soup"` matches `Leftovers`, `"Lasagna"` does not) using `internal/domain`, and verify `Leftovers` and its named items survive `mgr.Reset(...)` (`go test ./internal/demo/...` passes).
- [x] 2.2 Verify `TestManagerLazyResetAndConcurrency` (or an added reset check in `internal/demo/demo_test.go`) confirms clock rollover to a later date recomputes `Leftovers` item dates relative to the new UTC date (`go test ./internal/demo/...` passes).
- [x] 2.3 Add `TestDemoModeLeftoversNamedItemsSearchAndDetail` in `internal/api/demo_test.go` verifying `GET /api/products?q=Tortilla+Soup&status=all` returns `Leftovers` (`use_item_names: true`, unchanged `name`), `GET /api/products?q=Lasagna&status=all` returns no match, `GET /api/products/{id}` returns active named items and `recent_consumed` containing `"Roasted Vegetable Lasagna"`, and `GET /api/items` exposes `product_name: "Leftovers"` with populated `name` (`go test ./internal/api -run TestDemoMode` passes).

## 3. Verification & Docs

- [x] 3.1 Run `go test ./...`, `go vet ./...`, `gopls check` on Go files, and `make build` (rebuilding `web/dist` and `./itemized`), followed by `make docs-screenshots && make docs-build` (regenerating light/dark screenshots and rebuilding docs), fixing any diagnostics or failures.

## 4. Changelog

- [x] 4.1 Add a changelog fragment at `changelog.d/Added/add-demo-leftovers-named-items.md` following `.agents/rules/changelog.md` describing the new `Leftovers` custom-named-items example in Demo Mode, and verify with `make release-check`.
