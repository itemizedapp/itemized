# Spec Delta: product-detail-responsive-ui

## MODIFIED Requirements

### Requirement: Compact Price History section on product detail
`/products/:id` SHALL render a **Price History** section with `3M | 1Y | All` range controls (default `All`), a `Unit Price | Item Price` chart toggle, mode-aware **Last Price** and **Lowest Price** cards (unit-anchored trend/deal badges and **Lowest Price**), an interactive light/dark store-colored price chart (hidden on 0 or 1 priced entries), compact per-store comparison cards, and grouped purchase rows without mobile horizontal overflow.

#### Scenario: Displaying Last Price, Lowest Price, and unit price on product detail
- **WHEN** a product with a `16 oz` variant has purchases at `"Whole Foods"` for `$5.99` on `"2026-12-01"` and `"Aldi"` for `$3.99` on `"2026-11-15"`
- **THEN** the Price History section defaults to `Unit Price` mode and shows **Last Price** `$0.37 / oz` (`16 oz`, meta `Whole Foods • 2026-12-01 • $5.99`) and **Lowest Price** `$0.25 / oz` (`16 oz`, meta `Aldi • 2026-11-15 • $3.99`), plus per-store cards, chart, and both purchase entries

#### Scenario: Toggling Item Price on a shrinkflated product keeps trend and Lowest Price anchored to unit price
- **WHEN** a product has prior `500 g` purchases averaging `$0.80 / 100 g` (`$4.15` at `"Trader Joe's"`, `$4.00` at `"Aldi"`, `$3.85` at `"Trader Joe's"`) and a latest `400 g` purchase at `"Aldi"` for `$3.80` (`$0.95 / 100 g`) and the user switches the chart toggle from `Unit Price` to `Item Price`
- **THEN** the chart switches to plot item prices (`$3.80` at `"Aldi"`, `$3.85` at `"Trader Joe's"`) with average reference line `All 4 avg ($3.95)` (and `All 4 avg ($0.84 / 100 g)` in `Unit Price` mode), **Last Price** displays `$3.80 (400 g)` with `Aldi • 2026-03-15 • $0.95 / 100 g`, **Lowest Price · By Unit** remains `$3.85 (500 g)` at `"Trader Joe's"` (`$0.77 / 100 g`), and the **Last Price** trend badge continues to display `Unit price up 18.8%` with `Prior 3 avg $0.80 → $0.95 / 100 g` underneath

#### Scenario: Missing weight on one purchase falls back to Item Price with explicit label
- **WHEN** a product has a `500 g` purchase (`$4.15`), an unmeasured purchase (`$3.85`), and a latest unmeasured purchase (`$3.80`)
- **THEN** the `Unit Price` toggle is disabled in `Item Price` mode, the **Last Price** badge displays `Item price down 5%` with `Prior 2 avg $4.00 → $3.80 · Unit trend unavailable` underneath, the chart shows `All 3 avg ($3.93)`, and **Lowest Price · By Item** displays `$3.80`

#### Scenario: Unmeasured product hides Unit Price toggle without unavailable warning
- **WHEN** a product has priced purchases and zero measurements across all entries
- **THEN** **Price History** operates in `Item Price` mode without showing a `"Unit trend unavailable"` message

#### Scenario: Switching date-range filters updates chart, summaries, and store cards
- **WHEN** a user switches the range filter from `All` to `3M` or `1Y`
- **THEN** the UI fetches `GET /api/products/:id/price-history?range=3m` (or `1y`) without the 50-entry cutoff and updates the chart, **Last Price**, **Lowest Price**, trend/deal badges, store comparison cards, and history rows; if the filtered window has 0 entries while `All` has entries, an empty-range prompt offers a one-click reset to `All`

#### Scenario: Switching from All to 3M with only one remaining purchase keeps price visible and hides trend and deal badges
- **WHEN** a product has multiple purchases in `All` and the user switches the range filter to `3M` where only the latest purchase remains
- **THEN** **Last Price** remains visible with its price (and unit price when measured), the trend badge, deal badge, and chart are hidden without showing `"Unit trend unavailable"`, a compact prompt offers switching back to `All` to view trends and chart, and switching back to `All` restores the trend badge, deal badge, and chart

#### Scenario: Empty price history renders cleanly without clutter
- **WHEN** a product has no items with `store_id` or `price_cents`
- **THEN** `/products/:id` renders cleanly without showing bogus `$0.00` figures, empty chart axes, or throwing errors

#### Scenario: Single priced entry hides chart chrome cleanly
- **WHEN** a product has only 1 priced entry in the selected range
- **THEN** the multi-point price chart is omitted without empty chart axes/chrome while the summary cards and row still render cleanly

#### Scenario: Mixed measured and unmeasured history notes hidden points in Unit Price mode
- **WHEN** a product has at least 2 comparable measured entries plus an older unmeasured entry in `Unit Price` mode
- **THEN** the chart plots the comparable measured entries and displays a muted note indicating unmeasured entries are visible when switching to `Item Price`

#### Scenario: Responsive mobile chart preserves legible sizing without letterboxing
- **WHEN** a user views `/products/:id` on a narrow mobile viewport (`< 640px`) with at least 2 plottable purchases
- **THEN** the SVG price chart adapts its coordinate width and padding to the container width so axis labels and markers render at full legible size without vertical letterboxing, and selecting a data point displays an inline detail readout beneath the chart without obstructing the plot
