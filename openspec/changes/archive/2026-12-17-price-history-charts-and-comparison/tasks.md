# Tasks

## 1. Domain Unit-Price Conversion

- [x] 1.1 Add `UnitDimension`, `EffectiveMeasurementValueAndUnit` (or measurement value/unit extraction), and `ConvertUnitPrice` in `internal/domain/price.go` supporting exact same-dimension conversions (`oz` <-> `100g`, `fl_oz` <-> `100ml`, `ft` <-> `m`, and `ct` identity) while returning `false` for nil or cross-dimension inputs; verify with unit tests in `internal/domain/domain_test.go` covering `oz` <-> `100g`, `fl_oz` <-> `100ml`, `ft` <-> `m`, `ct`, and cross-dimension rejection (`go test ./internal/domain/...`).

## 2. Backend Price History Analytics & API

- [x] 2.1 Update `compareShoppingPricePoints` in `internal/api/store_price.go` to use `domain.ConvertUnitPrice` when two stores' latest purchases share a measurement dimension across imperial/metric systems, and add/verify cross-store tests in `internal/api/store_price_test.go`.
- [x] 2.2 Extract and implement the Unified Comparison Basis analytics helper in `internal/api/store_price.go` (grouped priced entries, unit-aligned `lowest_price`, effective measurement fields, `comparable_unit_price_cents`/`comparable_unit_price_unit`, `comparison_basis`, `comparison_unit`, `unit_trend_status` including `"insufficient_history"` when `< 2` priced entries exist in range, `total_priced_entries`, Latest-vs-Prior-Average `trend`, `"lowest"` / `"near_lowest"` `deal`, and `store_summaries`), and align `buildProductPriceHistory` (`GET /api/products/{id}`) `lowest_price` to use the same basis while preserving the 50-entry cap on `entries`.
- [x] 2.3 Register and implement `GET /api/products/{id}/price-history` (`range=all|1y|3m`, defaulting to `all`, HTTP 422 on invalid `range`, HTTP 404 on unknown product, uncapped grouped entries) in `internal/api/server.go` and `internal/api/store_price.go`.
- [x] 2.4 Add comprehensive Go API tests in `internal/api/store_price_test.go` covering: oats shrinkflation across multiple stores (`$4.15`/`$4.00`/`$3.85` at `500 g` -> `$3.80` at `400 g`, `+18.8%` unit trend, `lowest_price` at `Trader Joe's`, `deal: null`), missing-weight fallback (`item_price`, `-5.0%`, `partial_or_incomparable`), isolated unmeasured older entry ignored when unit history exists, unmeasured product (`no_measurements`), `oz` <-> `100g` cross-system conversion, 50+ entries uncapped + `3m`/`1y`/`all` filtering (including `range=3m` leaving only 1 measured purchase with `trend: null`, `deal: null`, `unit_trend_status: "insufficient_history"`, and `total_priced_entries` populated), per-store summaries, and invalid `range` / unknown product errors (`go test ./internal/api/...`).

## 3. Frontend API Types & Query Invalidation

- [x] 3.1 Add `PriceHistoryRange`, `PriceHistoryTrend`, `PriceHistoryStoreSummary`, and `ProductPriceHistoryResponse` types plus `fetchProductPriceHistory(productId, range)` in `web/src/api.ts`, and update `invalidateInventoryQueries` to invalidate `["product-price-history"]`; verify TypeScript compilation (`cd web && npm run build`).

## 4. Frontend Price History Chart & Comparison UI

- [x] 4.1 Create `web/src/components/products/PriceHistoryChart.tsx` rendering an accessible, responsive light/dark SVG line chart color-coded by store with horizontal gridlines, dashed average reference line and legend explicitly labeled `All {N} avg (...)`, keyboard-focusable/pointer-hoverable data points with edge-clamped tooltips (date, store, variant/measurement, item price, unit price), and clean handling when points are omitted in `Unit Price` mode or fewer than 2 points exist.
- [x] 4.2 Create `web/src/components/products/PriceHistorySection.tsx` (or refactor the Price History block in `web/src/pages/ProductDetailPage.tsx`) conforming to Itemized's existing Tailwind patterns: `3M | 1Y | All` and `Unit Price | Item Price` segmented controls, mode-aware `Last Price` / `Lowest Price` summary cards (`$0.95 / 100 g (400 g)` with register price in meta line in `Unit Price` mode; `$3.80 (400 g)` with unit price in meta line and unit-anchored `Lowest Price · By Unit` in `Item Price` mode), two-line unit-anchored trend/deal pills (`Prior {N} avg ...` when `prior_count >= 2`), compact `grid-cols-2` per-store comparison cards, empty-range and single-entry-range reset prompts (keeping `Last Price` visible while hiding trend/deal badges and chart when `3M`/`1Y` leaves 1 purchase), and aligned desktop/mobile purchase rows (fixing the orphaned `Item` table header in `ProductDetailPage.tsx`).
- [x] 4.3 Add frontend Vitest tests in `web/src/pages/ProductDetailPage.test.tsx` (and/or chart component tests) covering multi-store shrinkflation across `Unit Price` and `Item Price` toggles (asserting `Prior 3 avg` vs `All 4 avg`), missing-weight fallback (`Item price down 5%`, `Prior 2 avg ... · Unit trend unavailable`, `All 3 avg`), unmeasured product without unavailable warning, `3M | 1Y | All` range switching (including switching `All` -> `3M` with 1 remaining purchase keeping price visible while hiding trend/deal badges and chart, then restoring on `All`, plus empty-range reset prompt), 0/1 priced entry chart hiding, and per-store comparison cards (`cd web && npm test`).
- [x] 4.4 Update `web/src/components/products/PriceHistoryChart.tsx` to use a `ResizeObserver`-driven 1:1 pixel SVG coordinate system (eliminating mobile vertical letterboxing and text/dot shrinking) with compact mobile padding/height and an inline selected-point readout on narrow screens (`< sm`), and add Vitest coverage in `web/src/pages/ProductDetailPage.test.tsx` (`cd web && npm test`).

## 5. Verification & Release Readiness

- [x] 5.1 Run full verification: `go test ./...`, `go vet ./...`, `gopls check` on modified/all Go files, `cd web && npm test`, `make docs-build` (rebuilding generated docs, in-app help, and `README.md` without regenerating screenshots), and `make build` (rebuilding `web/dist` and the `./itemized` binary), fixing any diagnostics or failures.
- [x] 5.2 Add changelog fragment at `changelog.d/Added/price-history-charts-and-comparison.md` following `.agents/rules/changelog.md` and verify formatting with `make release-check`.

## Workflow follow-up

- Wait for any additional feedback from GitHub issue #59 before applying; fold updates in via `openspec-update-change` if needed.
- Archive the change with `openspec-archive-change` once implementation and verification are complete.
