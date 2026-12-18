# Design

## Context

See `proposal.md` for motivation. Today:
- `internal/domain/price.go` normalizes measurements within imperial or metric systems (`oz`, `100g`, `fl_oz`, `100ml`, `ft`, `m`, `ct`) via `CalculateUnitPrice`, but does not convert between imperial and metric units of the same dimension.
- `internal/api/store_price.go` (`buildProductPriceHistory`) caps `entries` at `maxPriceHistoryEntries = 50`, selects `lowest_price` strictly by raw `price_cents`, and does not compute range filters, trend deltas, deal status, or per-store summary cards.
- `web/src/pages/ProductDetailPage.tsx` renders **Last Price**, **Lowest Price**, and the recent rows table from `GET /api/products/:id` without a chart, range selector, unit/item toggle, or store comparison cards.
- Itemized uses Tailwind CSS v4 with light/dark classes (`dark:` custom variant), React Query (`invalidateInventoryQueries` in `web/src/api.ts`), and zero third-party charting dependencies.

## Goals / Non-Goals

**Goals:**
- Provide exact, deterministic same-dimension imperial <-> metric unit-price conversion (`oz` <-> `100g`, `fl_oz` <-> `100ml`, `ft` <-> `m`) in pure Go without external libraries.
- Introduce `GET /api/products/{id}/price-history?range=all|1y|3m` returning range-scoped analytics, uncapped entries, trend/deal badges, and per-store summaries while keeping `GET /api/products/{id}` fast and backwards-compatible.
- Keep `Last Price` trend badges, `Lowest Price`, deal status, and store comparison cards consistent under one Unified Comparison Basis so shrinkflation is never masked by an `Item Price` chart toggle.
- Build a lightweight, accessible, responsive SVG chart (`PriceHistoryChart.tsx`) and `PriceHistorySection` strictly reusing Itemized's existing Tailwind patterns (`PurchaseItemForm` segmented controls, `ProductDetailPage` `grid-cols-2` cards, borderless filled status pills, and flat desktop table).

**Non-Goals:**
- Cross-dimension conversions (e.g., weight `oz` <-> volume `fl_oz` or `ct`), which require product density/count assumptions.
- SQLite schema migrations (existing `idx_items_product_price_history` index on `items` already covers product price queries).
- Third-party charting libraries (`recharts`, `chart.js`, etc.) to keep bundle size small and light/dark theming exact.
- Changing shopping-list cross-store hint skip rules for partially missing measurements (cross-store shopping hints continue skipping when one store lacks a measurement, while gaining imperial <-> metric conversion when both have same-dimension measurements).

## Decisions

### 1. Exact same-dimension unit-price conversion in `internal/domain/price.go`
- Add `UnitDimension(unit string) string` (`"weight"`, `"volume"`, `"length"`, `"count"`, `""`) and `ConvertUnitPrice(up *UnitPrice, targetUnit string) (*UnitPrice, bool)`:
  - Exact NIST/ISO factors:
    - Weight: `1 oz = 28.349523125 g` (`1 oz = 0.28349523125 * 100g`, so `centsPer100g = centsPerOz / 0.28349523125`).
    - Volume: `1 US fl_oz = 29.5735295625 ml` (`1 fl_oz = 0.295735295625 * 100ml`).
    - Length: `1 ft = 0.3048 m`.
    - Count: `ct == ct` (1:1).
  - Returns `(nil, false)` when either input is nil/empty or dimensions differ.
- **Reuse in `compareShoppingPricePoints`**: Update `internal/api/store_price.go` so two stores using e.g. `16 oz` and `500 g` compare on `"unit_price"` via `ConvertUnitPrice` instead of silently skipping.
- **Alternative considered**: Storing a single universal unit (`g`, `ml`, `m`) everywhere. Rejected because displaying `\$0.25 / oz` on an `oz`-labeled product feels natural for imperial shoppers; keeping each entry's native canonical unit while converting to Latest's canonical unit for comparison/charting preserves native display.

### 2. Unified Comparison Basis & Latest-vs-Prior-Average Trend Math
- All calculations operate on **grouped priced purchase entries** (`price_cents != nil`, ordered newest first, collapsing same-date/variant/store/price batches so buying 4 cans on one trip counts as 1 purchase point rather than 4).
- **Anchor unit**: Inspect the priced entries in the selected range:
  - If `< 2` priced entries exist in the window (including 1-entry filtered ranges such as `3M` with only the latest purchase):
    - `trend = null`, `deal = null`, `unit_trend_status = "insufficient_history"`.
    - If the single priced entry has a unit price `U`, set `comparison_basis = "unit_price"` and `comparison_unit = U` so its unit price stays displayed cleanly without triggering `"partial_or_incomparable"`; otherwise set `comparison_basis = "item_price"` and `comparison_unit = null`.
  - If `>= 2` priced entries exist in the window, inspect the latest priced entry (`entries[0]`):
    - If `latest` has a unit price with unit `U`, scan earlier priced entries and convert any same-dimension entry to `U` via `ConvertUnitPrice`.
    - If **>= 1** earlier priced entry is comparable in dimension `U`:
      - `comparison_basis = "unit_price"`
      - `comparison_unit = U`
      - `unit_trend_status = "available"`
      - Comparable pool = `latest` + all earlier entries convertible to `U` (isolated unmeasured or different-dimension older entries are ignored for unit math).
    - Else:
      - `comparison_basis = "item_price"`
      - `comparison_unit = null`
      - `unit_trend_status = "no_measurements"` if zero priced entries in the window have measurements, else `"partial_or_incomparable"`.
      - Comparable pool = all priced entries in the window using `float64(price_cents)`.
- **Trend (`Latest` vs. `Prior Average`)**:
  - Requires `>= 2` entries in the comparable pool (`priorCount >= 1`).
  - `priorAvg = mean(comparable[1..])`, `latestVal = comparable[0]`.
  - `deltaPercent = ((latestVal - priorAvg) / priorAvg) * 100` (rounded to 1 decimal place).
  - `direction`: `"steady"` when `abs(deltaPercent) <= 0.5` (or `priorAvg == 0`), `"up"` when `deltaPercent > 0.5`, `"down"` when `deltaPercent < -0.5`.
  - Note: With 2 comparable entries, `priorAvg` equals the previous purchase (`\$0.80 -> \$0.95`, `+18.8%`); with 3+ entries, averaging priors prevents a single historical sale from exaggerating the next regular purchase.
- **Lowest Price & Deal Status**:
  - `lowest_price` selects the minimum value in the comparable pool (tie-breaking on most recent purchase), used in both `GET /api/products/{id}` (embedded `price_history.lowest_price`) and `GET /api/products/{id}/price-history`.
  - `deal` (only when comparable pool has `>= 2` entries and `minVal > 0`):
    - `"lowest"` when `latestVal <= minVal * 1.0001` (matches minimum within floating-point tolerance)
    - `"near_lowest"` when `latestVal <= minVal * 1.05`
    - `null` otherwise.
- **Alternative considered**: Latest vs. Full Average (including latest). Rejected because on a 2-entry shrinkflation case (`\$0.80` -> `\$0.95`) including the latest point halves the apparent increase to `+8.6%`.

### 3. Backend API Contract (`GET /api/products/{id}/price-history`)
- Route: `GET /api/products/{id}/price-history` on `authed` router in `internal/api/server.go`.
- Query param `range`: `"all"` (default when omitted/empty), `"1y"` (`today.AddDate(-1, 0, 0)`), `"3m"` (`today.AddDate(0, -3, 0)`), validated against `domain.DateLayout`; invalid value returns `422`.
- Filtering: Compute `eff_date = COALESCE(NULLIF(i.purchased_on_date, ''), substr(i.created_at, 1, 10))`. Filter rows by `eff_date >= cutoffDate` when `range` is `"3m"` or `"1y"`. No `maxPriceHistoryEntries` limit on this endpoint.
- Response payload:
  ```json
  {
    "range": "all",
    "has_any_entries": true,
    "total_priced_entries": 4,
    "comparison_basis": "unit_price",
    "comparison_unit": "100g",
    "unit_trend_status": "available",
    "last_purchase": { "...": "PriceHistorySummaryItem + measurement_value, measurement_unit" },
    "lowest_price": { "...": "PriceHistorySummaryItem + measurement_value, measurement_unit" },
    "trend": {
      "basis": "unit_price",
      "unit": "100g",
      "direction": "up",
      "percent_change": 18.8,
      "prior_avg": 80.0,
      "latest": 95.0,
      "prior_count": 3
    },
    "deal": null,
    "store_summaries": [
      {
        "store_id": 2,
        "store_name": "Trader Joe's",
        "latest": { "...": "PriceHistorySummaryItem" },
        "lowest": { "...": "PriceHistorySummaryItem" },
        "last_purchased_date": "2026-02-18",
        "entry_count": 2
      }
    ],
    "entries": [
      {
        "...": "existing PriceHistoryEntry fields",
        "measurement_value": 400,
        "measurement_unit": "g",
        "comparable_unit_price_cents": 95.0,
        "comparable_unit_price_unit": "100g"
      }
    ]
  }
  ```
- **Per-store summaries**: Group priced entries with `store_id != nil` by `store_id`. When `comparison_basis == "unit_price"`, compute a store's `lowest` from its entries convertible to `comparison_unit` if that store has at least one comparable entry (falling back to raw `price_cents` if a store only has unmeasured entries). Sort stores by lowest comparable price ascending (preferring stores that have comparable unit prices when `comparison_basis == "unit_price"`), tie-breaking by most recent `last_purchased_date` and `store_name`.
- **Keeping `GET /api/products/{id}` fast**: Embedded `price_history` continues using the `50`-entry cap on `entries`, while computing `last_purchase` and `lowest_price` using the same Unified Comparison Basis helper so summary cards agree immediately on first paint.

### 4. Frontend Architecture & Design-System Alignment
- **Query wiring (`web/src/api.ts`)**:
  - Add `PriceHistoryRange = "3m" | "1y" | "all"`, `ProductPriceHistoryResponse`, `PriceHistoryTrend`, and `PriceHistoryStoreSummary` types.
  - Extend `invalidateInventoryQueries(qc)` to also invalidate `["product-price-history"]` so item edits, purchases, consumes, deletes, and store updates automatically refresh the chart and range stats.
  - `ProductDetailPage` fetches `GET /api/products/:id/price-history?range=${range}` via `useQuery({ queryKey: ["product-price-history", id, range] })`, seeding initial `all` summary cards cleanly from `data.price_history` while loading if needed.
- **Price mode toggle (`Unit Price` | `Item Price`)**:
  - Defaults to `"unit_price"` whenever `comparison_basis === "unit_price"`; resets/locks to `"item_price"` with `Unit Price` disabled when `comparison_basis === "item_price"`.
  - **Card formatting**:
    - `Unit Price` mode: `Last Price` hero `$0.95 / 100 g` + `(400 g)`, meta `Aldi • 2026-03-15 • $3.80`; `Lowest Price · By Unit` hero `$0.77 / 100 g` + `(500 g)`, meta `Trader Joe's • 2026-02-18 • $3.85`.
    - `Item Price` mode: `Last Price` hero `$3.80` + `(400 g)`, meta `Aldi • 2026-03-15 • $0.95 / 100 g`; `Lowest Price · By Unit` (when `comparison_basis === "unit_price"`) keeps hero `$3.85` + `(500 g)`, meta `Trader Joe's • 2026-02-18 • $0.77 / 100 g`.
  - **Two-line trend badge** (always anchored to `comparison_basis`; hidden when `trend === null`, e.g., when only 1 priced entry exists in `3M`):
    - Label: `Unit price up 18.8%` / `Unit price down ...` / `Unit price steady` (or `Item price ...`).
    - Subtext: `$0.80 → $0.95 / 100 g` when `prior_count === 1`, `Prior {prior_count} avg $0.80 → $0.95 / 100 g` when `prior_count >= 2`, plus `· Unit trend unavailable` only when `trend !== null && unit_trend_status === "partial_or_incomparable"`.
- **Custom SVG Chart (`PriceHistoryChart.tsx`)**:
  - Plots entries chronologically (`oldest` -> `latest`) grouped into one series per store (plus an `"Unassigned Store"` series when `store_id == null` entries exist), assigned from a fixed accessible light/dark palette (`indigo-600`, `teal-600`, `amber-600`, `rose-600`, `sky-600`, `violet-600`).
  - Y-axis plots `comparable_unit_price_cents` in `Unit Price` mode (filtering out entries without `comparable_unit_price_cents` and showing a subtle caption when points are omitted) and `price_cents` in `Item Price` mode.
  - Renders horizontal gridlines, dashed horizontal average reference line explicitly labeled with the plotted entry count (`All {plottedCount} avg ($0.84 / 100 g)` / `All {plottedCount} avg $0.84/100g` to contrast cleanly with `Prior {prior_count} avg`), interactive pointer + keyboard-focusable (`tabIndex={0}`, `aria-label` per point) markers, and an edge-clamped hover/focus/tap tooltip showing date, store, variant/measurement, item price, and unit price.
  - **Responsive mobile layout**: Measure the chart container's actual pixel width with `ResizeObserver` (defaulting cleanly when unavailable in SSR/JSDOM) and size the SVG `viewBox` 1:1 with the container width (`height = 180` when `width < 480`, `212` otherwise; `padLeft = 46` on mobile vs `64` on wider viewports, `padRight = 14`, `padTop = 14`, `padBottom = 26`) so `1 SVG unit === 1 CSS pixel` with zero vertical letterboxing or shrunk axis fonts/markers. On narrow screens (`sm:hidden`), render an inline selected-point detail bar beneath the chart when a point is tapped/focused while retaining the floating hover/focus tooltip on wider viewports (`hidden sm:block`).
  - Hidden completely when fewer than 2 plottable points exist in the active mode/range; shows an empty-range prompt with a button to switch to `All` when `range !== "all"` and `has_any_entries === true`, and a compact note to switch to `All` for trends and chart when `range !== "all"` has only 1 priced entry while `total_priced_entries >= 2` (keeping **Last Price** visible and hiding trend/deal badges cleanly without showing `"Unit trend unavailable"`).
- **Existing desktop table bug fix**: In `ProductDetailPage.tsx:922-946`, note that the `Item` header column currently renders conditionally without a matching `<td>` cell; keep the existing Price History table structure aligned (`Date`, `Store`, `Variant`, `Qty`, `Item Price`, `Unit Price`) when refactoring into `PriceHistorySection`.
- **Note on community review**: Revised multi-store mockups matching this design were posted to GitHub issue #59; any wording or minor UI adjustments requested during review can be folded into this change via `openspec-update-change` prior to apply.

## Risks / Trade-offs

- **Floating-point rounding in cross-system conversion** (`oz` <-> `100g`) -> Mitigation: Use exact NIST/ISO constants (`28.349523125`, `29.5735295625`, `0.3048`), round `percent_change` to 1 decimal place cleanly, and use a `1.0001` relative tolerance when checking `deal == "lowest"` so converted tie values are not missed.
- **Responsive tooltip clipping near SVG right/left edges** -> Mitigation: Anchor tooltip alignment dynamically (`left` vs `right` flip based on point X percentage) and support tap/click selection on touch devices in addition to hover/focus.
- **Large historical datasets (`range=all`)** -> Mitigation: SQLite query uses `idx_items_product_price_history (product_id, purchased_on_date)` and groups identical batches in Go before serializing JSON, keeping payloads compact even across years of purchases.
