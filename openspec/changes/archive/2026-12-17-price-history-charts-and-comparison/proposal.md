# Proposal

## Why

`ProductDetailPage` currently shows only **Last Price**, **Lowest Price** (computed strictly on raw `price_cents`), and a table of up to 50 recent entries. Users cannot visualize price trends over longer periods, compare stores side by side, or catch shrinkflation when an item's shelf price drops while its normalized unit price rises (for example, oats moving from `$4.00 / 500 g` to `$3.80 / 400 g`: `-5%` item price vs. `+18.8%` unit price). This change locks in the requirements and design discussed on GitHub issue #59 (with revised multi-store mockups posted for feedback).

## What Changes

- **Same-dimension imperial <-> metric unit-price conversion**: Extend normalized unit-price utilities to convert across imperial and metric units within weight (`oz` <-> `100g`), volume (`fl_oz` <-> `100ml`), and length (`ft` <-> `m`), reused across product price history and cross-store shopping hints.
- **Range-scoped price history & analytics endpoint**: Add `GET /api/products/{id}/price-history?range=all|1y|3m` (default `all`) that lifts the 50-entry cutoff and returns grouped entries, a Unified Comparison Basis (`"unit_price"` or `"item_price"`), Latest-vs-Prior-Average trend metadata, `"lowest"` / `"near_lowest"` deal status, unit-aligned `lowest_price`, effective measurements, and per-store summary cards.
- **Unified `lowest_price` alignment on `GET /api/products/{id}`**: Align the embedded `price_history.lowest_price` calculation with the Unified Comparison Basis while keeping the default product detail payload fast (50-entry cap).
- **Interactive Price History chart & store comparison UI**: Enhance the `Price History` section on `ProductDetailPage` (strictly conforming to Itemized's existing Tailwind design system) with `3M | 1Y | All` range controls, `Unit Price | Item Price` chart toggle, mode-aware `Last Price` / `Lowest Price` summary cards with measurements and register/unit prices, two-line trend/deal badges anchored to the Unified Comparison Basis, an accessible responsive light/dark SVG multi-store chart, and compact per-store comparison cards.

## Capabilities

### New Capabilities
- None (extends existing capabilities)

### Modified Capabilities
- `store-and-price-tracking`: Add exact same-dimension imperial <-> metric unit-price conversion; align `lowest_price` and cross-store shopping hints to converted unit prices; add the range-scoped `GET /api/products/{id}/price-history` analytics contract (trend baseline, partial/missing measurement fallback, deal status, and per-store summaries).
- `product-detail-responsive-ui`: Expand the `Price History` section requirement on `/products/:id` to include range filters (`3M | 1Y | All`), `Unit Price | Item Price` toggle, mode-aware summary cards, unit-anchored two-line trend/deal badges, interactive SVG chart with hover/tap tooltips and 0/1-entry handling, and per-store comparison cards.

## Impact

- **Backend (Go)**: `internal/domain/price.go`, `internal/domain/domain_test.go`, `internal/api/store_price.go`, `internal/api/server.go`, `internal/api/store_price_test.go`
- **Database**: No SQLite schema migration required; reuses `idx_items_product_price_history`.
- **Frontend (React/TypeScript)**: `web/src/api.ts`, `web/src/components/products/PriceHistoryChart.tsx` (new), `web/src/components/products/PriceHistorySection.tsx` (new or extracted), `web/src/pages/ProductDetailPage.tsx`, `web/src/pages/ProductDetailPage.test.tsx`, plus chart/helper Vitest tests.
- **External dependencies**: None (custom responsive SVG chart with zero third-party charting packages).
