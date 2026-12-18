# Tasks

## 1. Demo Seed Helpers, Stores, and Canonical Unit Fixes

- [x] 1.1 Update `internal/demo/seed.go` to seed `Corner Co-op` alongside `Neighborhood Market` (retaining its aisle layout rules) and `Valley Bulk Club`, extend `productSeed`, `insertProduct`, and `insertVariant` to persist `count_value` and `count_unit`, add a consumed-history batch seeding helper (`name = NULL`, `purchased_on_date <= consumed_on_date < today`), and fix `"fl oz"` to `"fl_oz"` on `Stock, Chicken`, `Water, Sparkling`, and `Soap, Dish`. Verify `go test ./internal/demo/...` compiles and all seeded stores and valid measurement columns are persisted cleanly.

## 2. Multi-Variant & 16–18 Month Demo Price History

- [x] 2.1 Enrich the dairy, produce, and frozen/protein staples (`Milk, Whole`, `Spinach, Baby`, `Yogurt, Greek`, `Beef, Ground`, `Berries, Mixed`) in `internal/demo/seed.go` with multi-size variants, 3-store pricing across `All` (`-520d..-380d`), `1Y` (`-350d..-100d`), and `3M` (`-85d..-2d`), Unit vs. Item price flips, `Yogurt, Greek` shrinkflation (`32 oz` -> `24 oz`), `Beef, Ground` upward inflation, `Berries, Mixed` seasonal dips/`Near lowest` badge, and preserved active states and `Milk, Whole` rolling-average due dates. Verify via `go test ./internal/demo/...` that `Milk, Whole` rolling-average intervals and active inventory states remain intact.
- [x] 2.2 Enrich the pantry, beverage, and household products (`Stock, Chicken`, `Salsa, Fresh`, `Pasta, Whole Grain`, `Oil, Olive, Extra Virgin`, `Beans, Black`, `Paper Towels`, `Water, Sparkling`, `Coffee, Whole Bean`, `Soap, Dish`) in `internal/demo/seed.go` with multi-size variants (keeping `Salsa, Fresh` variantless with `16 oz` product fallback and `Leftovers` unchanged), imperial <-> metric (`16 oz` + `500 g`) on `Pasta, Whole Grain`, `ct` roll packs (`6 ct`, `12 ct`) on `Paper Towels`, grouped multi-quantity batches (`Beans, Black`, `Water, Sparkling`), slower-cadence `3M` single-purchase windows (`Oil, Olive, Extra Virgin`, `Soap, Dish`), and `Valley Bulk Club` >=10% unit-price savings over `Neighborhood Market` on Shopping List items (`Coffee, Whole Bean`, `Paper Towels`, `Water, Sparkling`). Verify via `go test ./internal/demo/...` that all 14 store-bought products have valid canonical measurements and `> 365` days of priced history.

## 3. Demo & API Price Analytics Verification Tests

- [x] 3.1 Expand `internal/demo/demo_test.go` to verify all 3 seeded stores (`Neighborhood Market`, `Valley Bulk Club`, `Corner Co-op`) and reset restoration, zero invalid `"fl oz"` units with `domain.ValidateMeasurement` passing on every product and variant, 13 multi-variant products (`>= 2` variants), variantless `Salsa, Fresh`, unpriced `Leftovers`, `> 365`-day span on all 14 store-bought products, and preserved inventory/Leftovers invariants. Verify `go test -v ./internal/demo/...` passes.
- [x] 3.2 Add API-level demo price-history and shopping-hint tests in `internal/api/demo_test.go` verifying `GET /api/products/{id}/price-history` across `range=all|1y|3m` (confirming `comparison_basis: "unit_price"` on all 14 store-bought products, `Pasta, Whole Grain` `oz` <-> `100g` conversion, `Yogurt, Greek` upward shrinkflation trend, `Paper Towels` `"ct"` units, `Oil, Olive, Extra Virgin` & `Soap, Dish` single-entry `3m` vs multi-entry `1y`/`all`, and `Salsa, Fresh` fallback), plus `GET /api/shopping?store=<Neighborhood Market>` emitting `cheaper_store` (`Valley Bulk Club`, >=10% savings) on `Coffee, Whole Bean`, `Paper Towels`, and `Water, Sparkling`. Verify `go test -v ./internal/api -run Demo` passes.

## 4. Documentation

- [x] 4.1 Update `docs/get-started/demo-mode.md` to mention the three sample stores, multi-size variants, and multi-year price history included in demo mode. Verify the markdown frontmatter and links match existing docs style and `make docs-build` renders `dist/docs/get-started/demo-mode.html` cleanly.

## 5. Full Verification & Build

- [x] 5.1 Run full integration verification: `go test ./...`, `go vet ./...`, `gopls check` on modified Go files, `make docs-build` (rebuilding generated docs, in-app help, and `README.md` without running `make docs-screenshots`), and `make build` (rebuilding `web/dist` and the `./itemized` binary), fixing any reported issues.

## 6. Changelog

- [x] 6.1 Add `changelog.d/Changed/enrich-demo-price-history.md` following `.agents/rules/changelog.md` summarizing the enriched multi-store demo pricing, multi-size variants, and unit-price tracking showcase, and verify `make release-check` passes.
