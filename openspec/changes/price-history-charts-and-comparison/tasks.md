# Tasks

## 1. Domain Unit-Price Conversion

- [ ] 1.1 Add `UnitDimension`, `EffectiveMeasurementValueAndUnit` (or measurement value/unit extraction), and `ConvertUnitPrice` in `internal/domain/price.go` supporting exact same-dimension conversions (`oz` <-> `100g`, `fl_oz` <-> `100ml`, `ft` <-> `m`, and `ct` identity) while returning `false` for nil or cross-dimension inputs; verify with unit tests in `internal/domain/domain_test.go` covering `oz` <-> `100g`, `fl_oz` <-> `100ml`, `ft` <-> `m`, `ct`, and cross-dimension rejection (`go test ./internal/domain/...`).

## 2. Backend Price History Analytics & API

- [ ] 2.1 Update `compareShoppingPricePoints` in `internal/api/store_price.go` to use `domain.ConvertUnitPrice` when two stores' latest purchases share a measurement dimension across imperial/metric systems, and add/verify cross-store tests in `internal/api/store_price_test.go`.
- [ ] 2.2 Extract and implement the Unified Comparison Basis analytics helper in `internal/api/store_price.go` (grouped priced entries, unit-aligned `lowest_price`, effective measurement fields, `comparable_unit_price_cents`/`comparable_unit_price_unit`, `comparison_basis`, `comparison_unit`, `unit_trend_status`, Latest-vs-Prior-Average `trend`, `"lowest"` / `"near_lowest"` `deal`, and `store_summaries`), and align `buildProductPriceHistory` (`GET /api/products/{id}`) `lowest_price` to use the same basis while preserving the 50-entry cap on `entries`.
- [ ] 2.3 Register and implement `GET /api/products/{id}/price-history` (`range=all|1y|3m`, defaulting to `all`, HTTP 422 on invalid `range`, HTTP 404 on unknown product, uncapped grouped entries) in `internal/api/server.go` and `internal/api/store_price.go`.
- [ ] 2.4 Add comprehensive Go API tests in `internal/api/store_price_test.go` covering: oats shrinkflation across multiple stores (`$4.15`/`$4.00`/`$3.85` at `500 g` -> `$3.80` at `400 g`, `+18.8%` unit trend, `lowest_price` at `Trader Joe's`, `deal: null`), missing-weight fallback (`item_price`, `-5.0%`, `partial_or_incomparable`), isolated unmeasured older entry ignored when unit history exists, unmeasured product (`no_measurements`), `oz` <-> `100g` cross-system conversion, 50+ entries uncapped + `3m`/`1y`/`all` filtering, per-store summaries, and invalid `range` / unknown product errors (`go test ./internal/api/...`).

## 3. Frontend API Types & Query Invalidation

- [ ] 3.1 Add `PriceHistoryRange`, `PriceHistoryTrend`, `PriceHistoryStoreSummary`, and `ProductPriceHistoryResponse` types plus `fetchProductPriceHistory(productId, range)` in `web/src/api.ts`, and update `invalidateInventoryQueries` to invalidate `["product-price-history"]`; verify TypeScript compilation (`cd web && npm run build`).

## 4. Frontend Price History Chart & Comparison UI

- [ ] 4.1 Create `web/src/components/products/PriceHistoryChart.tsx` rendering an accessible, responsive light/dark SVG line chart color-coded by store with horizontal gridlines, dashed average reference line, keyboard-focusable/pointer-hoverable data points with edge-clamped tooltips (date, store, variant/measurement, item price, unit price), and clean handling when points are omitted in `Unit Price` mode or fewer than 2 points exist.
- [ ] 4.2 Create `web/src/components/products/PriceHistorySection.tsx` (or refactor the Price History block in `web/src/pages/ProductDetailPage.tsx`) conforming to Itemized's existing Tailwind patterns: `3M | 1Y | All` and `Unit Price | Item Price` segmented controls, mode-aware `Last Price` / `Lowest Price` summary cards (`$0.95 / 100 g (400 g)` with register price in meta line in `Unit Price` mode; `$3.80 (400 g)` with unit price in meta line and unit-anchored `Lowest Price · By Unit` in `Item Price` mode), two-line unit-anchored trend/deal pills, compact `grid-cols-2` per-store comparison cards, empty-range reset prompt, and aligned desktop/mobile purchase rows (fixing the orphaned `Item` table header in `ProductDetailPage.tsx`).
- [ ] 4.3 Add frontend Vitest tests in `web/src/pages/ProductDetailPage.test.tsx` (and/or chart component tests) covering multi-store shrinkflation across `Unit Price` and `Item Price` toggles, missing-weight fallback (`Item price down 5%` + `Unit trend unavailable`), unmeasured product without unavailable warning, `3M | 1Y | All` range switching and empty-range reset prompt, 0/1 priced entry chart hiding, and per-store comparison cards (`cd web && npm test`).

## 5. Verification & Release Readiness

- [ ] 5.1 Run full verification: `go test ./...`, `go vet ./...`, `gopls check` on modified/all Go files, `cd web && npm test`, `make docs-build` (rebuilding generated docs, in-app help, and `README.md` without regenerating screenshots), and `make build` (rebuilding `web/dist` and the `./itemized` binary), fixing any diagnostics or failures.
- [ ] 5.2 Add changelog fragment at `changelog.d/Added/price-history-charts-and-comparison.md` following `.agents/rules/changelog.md` and verify formatting with `make release-check`.

## Workflow follow-up

- Wait for any additional feedback from GitHub issue #59 before applying; fold updates in via `openspec-update-change` if needed.
- Archive the change with `openspec-archive-change` once implementation and verification are complete.
