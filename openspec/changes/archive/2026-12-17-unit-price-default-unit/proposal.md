# Proposal

## Why

Currently, `domain.CalculateUnitPrice` collapses every purchase measurement into seven fixed canonical units (`oz`, `100g`, `fl_oz`, `100ml`, `ft`, `m`, `ct`), ignoring the product's default measurement unit. As a result, products like `Beef, Ground` (default `1 lb`) display `$0.47 / oz` instead of `$7.49 / lb`, `Milk, Whole` (default `1 gal`) displays `$0.03 / fl oz` instead of `$4.19 / gal`, and mixed imperial/metric products like `Pasta, Whole Grain` (default `16 oz`, variants `16 oz` and `500 g`) flip their Price History chart Y-axis between `oz` and `100 g` depending on which variant was purchased most recently.

## What Changes

- Introduce a human-scale unit-price target mapping (`PreferredUnitPriceUnit`) that scales tiny units to readable denominators just like today (`mg`/`g` → `100g`, `ml` → `100ml`, `tsp`/`tbsp` → `fl_oz`, `mm`/`cm` → `m`, `in` → `ft`) while preserving human-scale units (`oz`, `lb`, `kg`, `t`, `short_ton`, `fl_oz`, `cup`, `pt`, `qt`, `gal`, `l`, `ft`, `yd`, `mi`, `m`, `km`, `ct`).
- Normalize per-entry unit prices in `domain.CalculateUnitPrice` to the product's default measurement mapped unit whenever the product defines a positive measurement in the same dimension as the entry; otherwise fall back to the entry's own effective measurement mapped unit (so products without a default measurement normalize Price History comparisons to the most recent purchase's mapped unit).
- Generalize `domain.UnitDimension` and `domain.ConvertUnitPrice` to convert between any two units in the same measurement dimension using a base-unit factor table per dimension (grams, milliliters, meters, count) rather than six hardcoded canonical pairs.
- Align `PriceHistorySection` summary cards (`Last Purchase` / `Lowest Price`) to prefer `comparable_unit_price_*` over raw `unit_price_*` so products without a default measurement and mixed-unit variants display matching units across both cards, and unify duplicated unit-label formatting (`fl_oz`, `100g`, `100ml`, `short_ton`) into one shared frontend helper.
- Update user documentation (`docs/use/inventory-and-expiration.md`) and unit/integration tests (`internal/domain/domain_test.go`, API price-history/shopping tests, `internal/demo/demo_test.go`, `web/src/utils/currency.test.ts`, `web/src/pages/ProductDetailPage.test.tsx`).

## Capabilities

### New Capabilities

_(None)_

### Modified Capabilities

- `store-and-price-tracking`: Normalize unit prices to the product's default measurement mapped unit (preserving human-scale units while scaling tiny units, and falling back to the latest purchase's mapped unit when no same-dimension product default exists) and generalize same-dimension unit-price conversion across all supported units.

## Impact

- **Backend**: `internal/domain/price.go`, `internal/api/store_price.go` (inherits behavior via `CalculateUnitPrice`/`ConvertUnitPrice`), and corresponding Go tests (`internal/domain/domain_test.go`, `internal/api/*_test.go`, `internal/demo/demo_test.go`).
- **Frontend**: `web/src/utils/currency.ts`, `web/src/components/products/PriceHistorySection.tsx`, `web/src/components/products/PriceHistoryChart.tsx`, and Vitest tests (`web/src/utils/currency.test.ts`, `web/src/pages/ProductDetailPage.test.tsx`).
- **API & Data**: Non-breaking enhancement to existing JSON fields (`unit_price_cents`, `unit_price_unit`, `comparable_unit_price_cents`, `comparable_unit_price_unit`, `comparison_unit`); unit strings now include preserved human-scale units (`lb`, `kg`, `gal`, `l`, `qt`, `pt`, `cup`, `yd`, etc.). No SQLite schema migration required.
- **Docs**: `docs/use/inventory-and-expiration.md`.
