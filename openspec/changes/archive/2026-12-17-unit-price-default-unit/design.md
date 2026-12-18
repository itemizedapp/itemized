# Design

## Context

See [proposal.md](file:///Users/hagerman/Code/itemized/openspec/changes/unit-price-default-unit/proposal.md) for motivation. Today:
- `internal/domain/price.go` defines `CalculateUnitPrice`, `UnitDimension`, and `ConvertUnitPrice`. `CalculateUnitPrice` collapses all measurements into 7 fixed canonical units (`oz`, `100g`, `fl_oz`, `100ml`, `ft`, `m`, `ct`) regardless of the product's default measurement, and `ConvertUnitPrice` only converts among 6 hardcoded pairs across those 7 units.
- `internal/api/store_price.go` computes `ProductPriceHistoryResponse` (`comparison_unit`, `comparable_unit_price_*`) using the latest purchase's `unit_price_unit` and `ConvertUnitPrice`, and evaluates `ShoppingPriceHint.CheaperStore` using `CalculateUnitPrice` + `ConvertUnitPrice`.
- `web/src/components/products/PriceHistorySection.tsx` renders `item.unit_price_*` in `renderSummaryPriceContent` (`Last Purchase` / `Lowest Price` cards) and `comparable_unit_price_*` in store summaries and the chart, while unit-label formatting (`fl_oz`, `100g`, `100ml`) is duplicated across `currency.ts`, `PriceHistorySection.tsx`, and `PriceHistoryChart.tsx`.

## Goals / Non-Goals

- **Goals**:
  - Anchor normalized unit prices to the product's default measurement unit whenever a same-dimension product default exists.
  - Scale tiny measurement units (`mg`, `g`, `ml`, `tsp`, `tbsp`, `mm`, `cm`, `in`) to readable denominators (`100g`, `100ml`, `fl_oz`, `m`, `ft`) while preserving human-scale units (`oz`, `lb`, `kg`, `t`, `short_ton`, `fl_oz`, `cup`, `pt`, `qt`, `gal`, `l`, `ft`, `yd`, `mi`, `m`, `km`, `ct`).
  - Fall back cleanly to each entry's own mapped unit (and thus the latest purchase's mapped unit in Price History) when a product has no default measurement or when an entry is in a different dimension.
  - Support conversion between any two units in the same measurement dimension without proliferating pairwise switch cases.
  - Ensure Price History summary cards (`Last Purchase` / `Lowest Price`) and chart/store cards display a consistent comparison unit even when a product lacks a default measurement.
- **Non-Goals**:
  - Cross-dimension conversions (e.g., weight ↔ volume via assumed density).
  - Adding a per-product "preferred unit-price display unit" override separate from the product's existing measurement fields.
  - Modifying database schema or persisted columns (unit prices are computed dynamically on read).

## Decisions

### 1. Human-Scale Unit Mapping (`PreferredUnitPriceUnit`)

Map every supported measurement unit (and scaled comparison unit) to a readable unit-price target:

| Dimension | Scaled (tiny → readable) | Preserved (human-scale) |
|---|---|---|
| Weight | `mg` → `100g`, `g` → `100g` | `oz`, `lb`, `kg`, `t`, `short_ton` |
| Volume | `ml` → `100ml`, `tsp` → `fl_oz`, `tbsp` → `fl_oz` | `fl_oz`, `cup`, `pt`, `qt`, `gal`, `l` |
| Length | `mm` → `m`, `cm` → `m`, `in` → `ft` | `ft`, `yd`, `mi`, `m`, `km` |
| Count | _(none)_ | `ct` |

- **Rationale**: Preserves intuitive grocery units like `lb`, `kg`, `gal`, `l`, `qt`, `pt`, `cup`, and `yd` while avoiding sub-cent noise on small metric/culinary units (`g`, `mg`, `ml`, `tsp`, `tbsp`, `mm`, `cm`, `in`).
- **Alternative considered**: Using the literal product default unit for all units including `g` and `ml`. Rejected because a `$12.99` `750 ml` bottle of olive oil or `$3.99` `500 g` pasta becomes `$0.017 / ml` or `$0.008 / g`, losing precision and readability at 2 decimal places.

### 2. Base-Factor Conversion Table in `internal/domain/price.go`

Replace the separate `normalizeWeight`/`normalizeVolume`/`normalizeLength`/`normalizeCount` switch statements and the 6-pair `ConvertUnitPrice` switch with one base-unit factor table per dimension:

- **Weight (grams)**: `mg: 0.001`, `g: 1`, `100g: 100`, `kg: 1000`, `t: 1_000_000`, `oz: 28.349523125`, `lb: 453.59237`, `short_ton: 907_184.74` (`2000 * 453.59237`).
- **Volume (milliliters)**: `ml: 1`, `100ml: 100`, `l: 1000`, `fl_oz: 29.5735295625`, `tsp: 29.5735295625 / 6`, `tbsp: 29.5735295625 / 2`, `cup: 29.5735295625 * 8`, `pt: 29.5735295625 * 16`, `qt: 29.5735295625 * 32`, `gal: 29.5735295625 * 128`.
- **Length (meters)**: `mm: 0.001`, `cm: 0.01`, `m: 1`, `km: 1000`, `in: 0.0254`, `ft: 0.3048`, `yd: 0.9144`, `mi: 1609.344`.
- **Count (each)**: `ct: 1`.

With this table:
- `UnitDimension(unit)` checks membership in the dimension table (including `100g` and `100ml`).
- `ConvertUnitPrice(up, targetUnit)` verifies both units share a non-empty dimension and computes `up.Cents * (targetFactor / srcFactor)`.
- `CalculateUnitPrice(priceCents, variantMeas, productMeas)`:
  1. Resolves `effVal, effUnit := EffectiveMeasurementValueAndUnit(variantMeas, productMeas)`.
  2. Maps `entryTarget := PreferredUnitPriceUnit(effUnit)`.
  3. Checks the product's own default measurement (`EffectiveMeasurementValueAndUnit(Measurement{}, productMeas)`): if present and `UnitDimension(PreferredUnitPriceUnit(prodUnit)) == UnitDimension(entryTarget)`, uses `targetUnit = PreferredUnitPriceUnit(prodUnit)`; otherwise uses `targetUnit = entryTarget`.
  4. Computes `denom := effVal * (effFactor / targetFactor)` and returns `&UnitPrice{Cents: float64(*priceCents) / denom, Unit: targetUnit}`.
- **Alternative considered**: Keeping `CalculateUnitPrice` fixed to 7 canonical units and converting only inside `computeProductPriceHistory`. Rejected because `GET /api/products/{id}` inline `price_history` rows, the Price History table (`entry.unit_price_*`), and `ShoppingCheaperStore` (`unit_price_*`) all consume `CalculateUnitPrice` directly; computing in `CalculateUnitPrice` keeps every surface consistent.

### 3. Price History & Shopping Hints (`internal/api/store_price.go`)

- In `computeProductPriceHistory`, `targetUnit` is already resolved from `*latest.UnitPriceUnit`:
  - When the product has a same-dimension default measurement, every same-dimension entry's `UnitPriceUnit` is already `PreferredUnitPriceUnit(prodUnit)` — so `comparison_unit` is anchored to the product default regardless of which variant was bought last.
  - When the product has no default measurement, each entry's `UnitPriceUnit` is its own `PreferredUnitPriceUnit(effUnit)`, so `targetUnit = *latest.UnitPriceUnit` naturally selects the most recent purchase's mapped unit and `ConvertUnitPrice` converts all comparable entries to match it.
- In `compareShoppingPricePoints`, `ConvertUnitPrice` converts between any same-dimension units; `savings_percent` is scale-invariant, and `CheaperStore.UnitPriceCents`/`UnitPriceUnit` inherit the product-default (or entry-mapped) unit.

### 4. Frontend Display Alignment (`web/src/`)

- Export `formatUnitLabel(unit: string): string` from `web/src/utils/currency.ts` (`fl_oz` → `"fl oz"`, `100g` → `"100 g"`, `100ml` → `"100 ml"`, `short_ton` → `"short ton"`, otherwise `unit`) and use it across `formatUnitPrice`, `PriceHistorySection.tsx`, and `PriceHistoryChart.tsx`.
- Update `renderSummaryPriceContent` in `web/src/components/products/PriceHistorySection.tsx` to display `item.comparable_unit_price_cents` / `item.comparable_unit_price_unit` when present, falling back to `item.unit_price_cents` / `item.unit_price_unit`. This keeps **Last Purchase** and **Lowest Price** hero figures on the same unit when a product has no default measurement and mixed-unit variants (e.g., `3 lb` latest vs `16 oz` lowest both shown `/ lb`).

## Risks / Trade-offs

- **Existing unit assumptions in tests/clients** → Existing Go and Vitest assertions that expect `oz` for `2 lb` or `fl_oz` for `1 gal` (when the product default is `lb`/`gal` or unset) must be updated to match the new unit strings; API clients relying solely on `unit_price_unit` + `unit_price_cents` continue working without schema changes.
- **Floating-point rounding on large-unit denominators** → Multiplying `effVal` by `effFactor / targetFactor` for e.g. `1 lb` with `lb` target produces exact `effFactor / targetFactor == 1.0`, avoiding unnecessary conversions in the common case (`1 lb` default + `1 lb` or `3 lb` variants).

## Migration Plan

No database migration or backfill is needed because unit prices and comparison summaries are computed dynamically from stored measurements and `price_cents` / `item_price_cents`.
