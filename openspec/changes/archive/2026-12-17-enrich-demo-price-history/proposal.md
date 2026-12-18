# Proposal

## Why

With interactive price history charts, range filters (`3M`, `1Y`, `All`), unit-price vs. item-price comparisons, shrinkflation detection, imperial/metric normalization, and per-store comparison strips now shipped, the current demo dataset (`internal/demo/seed.go`) fails to showcase them. Only `Milk, Whole` renders a chart (4 purchases spanning 36 days, making `3M`, `1Y`, and `All` look identical), 10 of the 14 store-bought products have no pricing at all, variants are either absent or identical in size (so toggling Unit Price vs. Item Price shows no difference), `Paper Towels` lacks count measurements, and `Stock, Chicken`, `Water, Sparkling`, and `Soap, Dish` seed `"fl oz"` with a space instead of `"fl_oz"`, causing unit-price calculation to silently return `nil`.

## What Changes

- **Third demo store (`Corner Co-op`)**: Add `Corner Co-op` alongside `Neighborhood Market` (retaining its aisle layout rules) and `Valley Bulk Club` so product charts display up to 3 colored store polylines and richer store comparison cards.
- **16–18 month multi-store price history across all 14 store-bought products**: Enrich every store-bought demo product with realistic relative-date historical purchases (`-520d` to `-2d` relative to UTC reset date) stored as consumed items, preserving all 15 standardized product names, active stock/status distributions (`Due Soon`, `Overdue`, `Opened`, `In Stock`, `Low Stock`), `Milk, Whole` rolling-average due dates, and unpriced homemade `Leftovers`.
- **Multi-size variants and canonical unit fixes**:
  - Add multi-size variants (with barcodes where appropriate) on 13 of the 14 store-bought products (including `Spinach, Baby` with `5 oz Clamshell` and `16 oz Club Tub`), while keeping `Salsa, Fresh` variantless (`16 oz` product-level measurement fallback) and `Leftovers` homemade/variantless.
  - Fix the `"fl oz"` -> `"fl_oz"` canonical unit bug on `Stock, Chicken`, `Water, Sparkling`, and `Soap, Dish`.
  - Extend demo seed helpers (`productSeed`, `insertProduct`, `insertVariant`) to persist `count_value` / `count_unit` (enabling `6 ct` and `12 ct` roll packs on `Paper Towels`).
- **Real-world price analytics stories across the demo**:
  - Distinct `3M`, `1Y`, and `All` chart views on fast-moving staples, plus realistic slower-moving pantry/cleaning cadence (`Oil, Olive, Extra Virgin`, `Soap, Dish`) with 1 purchase in `3M` and multi-point `1Y`/`All` history.
  - Clear Unit Price vs. Item Price flips across standard vs. bulk pack sizes, imperial <-> metric conversion (`Pasta, Whole Grain`: `16 oz` + `500 g`), shrinkflation (`Yogurt, Greek`: `32 oz` -> `24 oz`), mixed trend directions (`up`, `down`, `steady`), `Lowest` / `Near lowest` deal badges, and grouped multi-quantity purchases (`Beans, Black`, `Water, Sparkling`).
  - Cross-store Shopping List `cheaper_store` (>=10% unit-price savings at `Valley Bulk Club` vs. `Neighborhood Market`) hints on all three seeded Shopping List items (`Coffee, Whole Bean`, `Paper Towels`, `Water, Sparkling`).
- **Tests and user documentation**: Expand `internal/demo/demo_test.go` and `internal/api/demo_test.go` to verify multi-store seeding, valid canonical units, multi-range unit-price history, variant/fallback coverage, and Shopping List deal hints, and update `docs/get-started/demo-mode.md`.

## Capabilities

### New Capabilities
- None (extends existing demo mode capability)

### Modified Capabilities
- `demo-mode`: Require 3 seeded stores (`Neighborhood Market`, `Valley Bulk Club`, `Corner Co-op`), valid canonical measurement units across all measured products and variants, multi-size variants on 13 store-bought products (with `Salsa, Fresh` demonstrating product-level measurement fallback and `Leftovers` remaining unpriced), `> 1 year` multi-store price history across all 14 store-bought products using consumed historical records, and cross-store Shopping List deal hints while preserving active inventory states and rolling-average due dates.

## Impact

- **Backend (Go)**: `internal/demo/seed.go`, `internal/demo/demo_test.go`, `internal/api/demo_test.go`
- **Database**: No SQLite schema migration required (uses existing `store_layouts`, `products`, `variants`, `barcodes`, and `items` columns including `count_value` and `count_unit`)
- **Documentation**: `docs/get-started/demo-mode.md` (and rebuilt generated docs via `make docs-build` during implementation)
