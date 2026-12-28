# Design

## Context

See [proposal.md](./proposal.md) for motivation and scope. Existing code constraints that shape this design:

- **Measurements**: `internal/domain/price.go` already defines `unitSpecs` (base factors into `g`, `ml`, `m`, `ct`), `UnitDimension`, and `EffectiveMeasurementValueAndUnit(itemMeas, variantMeas, productMeas)`. Reusing those helpers keeps cross-size rate normalization aligned with unit-price normalization.
- **Lifecycle dates**: `items` stores `purchased_on_date`, `opened_on_date`, `due_on_date`, and `consumed_on_date` as `YYYY-MM-DD` strings (`domain.DateLayout`), with `consumed_reason` (`'used' | 'spoiled' | 'missing'`).
- **Shopping-list surfaces**: Five separate readers evaluate shopping-list membership using `domain.IsOnShoppingList` / `domain.ShoppingListNeededQuantity`:
  1. `internal/api/catalog.go` (`loadProducts`, `status=shopping_list`)
  2. `internal/api/shopping.go` (`loadShoppingState`, `PATCH /api/shopping/list/{productId}`)
  3. `internal/api/shopping_list.go` (`GET/PUT/POST/DELETE /api/shopping-list`)
  4. `internal/api/summary.go` (`GET /api/summary`)
  5. `internal/notify/scheduler.go` (`LoadDigestSnapshot`)
- **QR scanning**: `/go/i/:id` in `web/src/pages/QrActionPage.tsx` already redirects directly to `/products/:productId?item=:itemId`, so partial-stock controls on `ProductDetailPage` cover QR scans without modifying `QrActionPage`.
- **Migrations**: Latest migration is `028_per_digest_schedules.sql`, so the next migration is `029_partial_stock_tracking.sql`.

## Goals / Non-Goals

**Goals:**
- Keep partial stock forecasting strictly opt-in (`track_partial_stock = false` by default) and zero-cost for untracked products.
- Reuse a single pure-Go domain package (`internal/domain/partial_stock.go`) for baseline calculation, Option A blending, cold start, and projected-stock replenishment so all 5 shopping-list surfaces always agree.
- Batch-load historical `used` items and in-stock opened items only for tracked products to avoid N+1 SQL queries.
- Preserve lossless Undo for both consumption and auto-open triggered by setting `remaining_percent`.

**Non-Goals:**
- Automatic consumption when dragging the slider down (clamped to `1..100`).
- Changing the meaning of physical `low_stock` / `low_stock_amount` or allowing `replenish_lead_days` without `minimum_value >= 1`.
- Creating a new standalone QR action screen (already redirected to `ProductDetailPage`).
- Forecasting from `spoiled` or `missing` consumption events, or across unrelated measurement dimensions (e.g., weight vs. volume).

## Decisions

### 1. Database Schema (`internal/db/migrations/029_partial_stock_tracking.sql`)

```sql
ALTER TABLE products
    ADD COLUMN track_partial_stock INTEGER NOT NULL DEFAULT 0;
ALTER TABLE products
    ADD COLUMN replenish_lead_days INTEGER CHECK (replenish_lead_days IS NULL OR replenish_lead_days > 0);

ALTER TABLE items
    ADD COLUMN remaining_percent INTEGER CHECK (remaining_percent IS NULL OR (remaining_percent >= 1 AND remaining_percent <= 100));
ALTER TABLE items
    ADD COLUMN remaining_updated_at TEXT;
```

- **Why `remaining_updated_at` as `TEXT` (`YYYY-MM-DD`)**: Matches every other lifecycle column on `items` (`purchased_on_date`, `opened_on_date`, `consumed_on_date`) and keeps day-based arithmetic timezone-consistent with `todayUTC()`.
- **Why `CHECK (remaining_percent >= 1 AND remaining_percent <= 100)`**: Enforces the user decision to disallow `0` as a manual input across DB, API (`422`), and UI slider (`min=1 max=100`). Forecasted `estimated_remaining_percent` may still decay down to `0` at runtime.
- **Why strict HTTP `422` for `replenish_lead_days`**: Keeps API validation explicit—`replenish_lead_days` is only valid when `track_partial_stock = true`, `minimum_value >= 1`, and `replenish_lead_days >= 1`. Product updates that disable `track_partial_stock` or clear `minimum_value` must also pass `replenish_lead_days: null`.
- *Alternative considered*: Implicit minimum of `1` when `minimum_value` is null and `replenish_lead_days` is set. Rejected because `minimum_value = 1` already models "no backup required; reorder at zero stock," so requiring `minimum_value >= 1` eliminates special-case logic.

### 2. Pure Domain Math (`internal/domain/partial_stock.go`)

Add a small, exported unit-conversion helper in `internal/domain/price.go` (e.g., `MeasurementToBaseUnits(m Measurement) (dim string, baseValue float64, ok bool)` wrapping `unitSpecs`) so `partial_stock.go` does not duplicate conversion constants.

Types:
```go
type DepletionForecast struct {
    EstimatedRemainingPercent int    `json:"estimated_remaining_percent"`
    EstimatedDepletionDate    *string `json:"estimated_depletion_date"`
    DaysUntilDepletion        *int    `json:"days_until_depletion"`
}

type ConsumptionSample struct {
    OpenedOn    time.Time
    ConsumedOn  time.Time
    Measurement Measurement // effective item -> variant -> product
}
```

Algorithm:
1. **Baseline rate**:
   - Filter samples to `consumed_on >= opened_on`, keeping up to the 10 most recent (ordered `consumed_on_date DESC, id DESC` at query time).
   - Duration: `days = max(daysBetween(opened_on, consumed_on), 1)`.
   - If the opened item has `(itemDim, itemBase)` from `EffectiveMeasurement` + `MeasurementToBaseUnits` and >= 1 sample shares `itemDim`: compute `sampleBase / float64(days)` for matching samples, take the **median**, and compute `baselinePctPerDay = (medianBasePerDay / itemBase) * 100`.
   - Otherwise: compute `100.0 / float64(days)` for all eligible samples and take the **median**.
   - *Why median over mean*: A single pantry staple forgotten during travel won't distort every future forecast.
2. **Option A blending & cold start**:
   - Anchor: `(remaining_updated_at ?? opened_on_date, *remaining_percent)` when `remaining_percent != nil`; else `(opened_on_date, 100)`.
   - If `remaining_percent != nil && *remaining_percent < 100 && elapsedDays(opened_on, anchor) >= 1`:
     `observedPctPerDay = (100.0 - float64(*remaining_percent)) / float64(elapsedDays)`.
   - Weight `w = (100.0 - float64(*remaining_percent)) / 100.0`:
     - Both baseline & observed: `rate = w*observed + (1-w)*baseline`.
     - Observed only (cold start): `rate = observed`.
     - Baseline only (no update, Day-0 update, or `100%`): `rate = baseline`.
     - Neither: return `DepletionForecast{EstimatedRemainingPercent: anchorPct}` (with nil date/days).
3. **Projection** (when `rate > 0`):
   - `daysSinceAnchor = max(daysBetween(anchor, today), 0)`
   - `estPct = clamp(int(math.Round(float64(anchorPct) - rate*float64(daysSinceAnchor))), 0, 100)`
   - `daysFromAnchorToEmpty = int(math.Round(float64(anchorPct) / rate))`
   - `depletionDate = anchor.AddDate(0, 0, daysFromAnchorToEmpty)`
   - `daysUntil = daysBetween(today, depletionDate)`
4. **Projected stock & replenishment**:
   - `ProjectedStockAtHorizon(openedForecasts []*DepletionForecast, unopenedCount int, today time.Time, leadDays int) int`
     Counts `unopenedCount` plus each opened item whose `EstimatedDepletionDate == nil` or strictly after `today.AddDate(0, 0, leadDays)`.
   - `ProjectedShortage(inStock int, minimumValue *int, trackPartialStock bool, leadDays *int, unopenedCount int, openedForecasts []*DepletionForecast, today time.Time) (physicalShortage int, projectedShortage int)`
     When `trackPartialStock && leadDays != nil && *leadDays > 0 && minimumValue != nil && *minimumValue >= 1`, uses `projectedStock`; otherwise `projectedShortage = physicalShortage`.
   - Extend `ShoppingListNeededQuantity` / `IsOnShoppingList` callers to pass the effective `shortage` (keeping existing helper signatures or adding `IsOnShoppingListWithShortage` / `ShoppingListNeededQuantityForShortage` so existing tests and callers remain crystal clear).
   - Product-level `depletion_forecast` summary picks the opened item with the soonest non-nil `EstimatedDepletionDate` (tie-breaking by lowest `EstimatedRemainingPercent`, then item `id ASC`).
   - Product-level `effective_stock_count` (`*float64`, `null` when `!track_partial_stock` or `in_stock_count == 0`) is computed in `internal/db/partial_stock.go` as `math.Round((float64(unopened) + sum(estPct/100.0)) * 100) / 100` (using `100` for opened items without a forecast/remaining percent) and exposed on `Product` in `internal/api/catalog.go` without altering integer `in_stock_count`.

### 3. Batch Loading & Shared Evaluation Helper

To avoid duplicating queries across `catalog.go`, `shopping.go`, `shopping_list.go`, `summary.go`, and `internal/notify/scheduler.go`, place a shared loader in `internal/domain` or `internal/db` / `internal/notify` (Wait: `internal/api` already imports `internal/notify`, and both import `internal/domain`! Keeping the SQL batch loader in a small helper in `internal/domain`? No—`internal/domain` is pure logic with no `database/sql`. Putting a tiny `LoadPartialStockForecasts(ctx, querier, productIDs, today)` helper in `internal/notify` or a new/existing shared DB helper—actually `internal/db` is imported by both `internal/api` and `internal/notify`! Let's check or keep `ForecastProductInputs` builder small in `internal/db/partial_stock.go` returning `map[int64]ProductForecast` built via `internal/domain`!).

Queries execute **only** when `len(trackedProductIDs) > 0`:
1. One query loading up to 10 recent `used` consumed items per tracked product (using `ROW_NUMBER() OVER (PARTITION BY i.product_id ORDER BY i.consumed_on_date DESC, i.id DESC)`) joined with `variants` and `products` measurements.
2. One query loading all unconsumed items (`consumed_on_date IS NULL`) for tracked products with `opened_on_date`, `remaining_percent`, `remaining_updated_at`, and effective measurements (`items`, `variants`, `products`).

Wait: `internal/api` uses `s.DB` (`*sql.DB`), and `notify.LoadDigestSnapshot` receives `conn *sql.DB`. Using a shared loader accepting `sqlQuerier` (or `*sql.DB`) avoids any divergence across all 5 surfaces and executes zero extra queries when no products opt in.

### 4. Auto-Open & SSE on `PATCH /api/items/{id}`

In `handleUpdateItem` (`internal/api/items.go`):
- Parse optional `remaining_percent` (integer `1..100` or `null`) and optional `remaining_updated_at` (`YYYY-MM-DD` or `null`). Reject non-integer floats, values outside `1..100`, or invalid date strings with HTTP `422`.
- When `remaining_percent` key is present and non-null:
  - If `remaining_updated_at` key was not explicitly supplied, set `remaining_updated_at = todayUTC().Format(domain.DateLayout)`.
  - If the resulting `opened` date is nil/empty, set `opened = todayUTC().Format(domain.DateLayout)` and, when `!product.DisableDueDate`, compute `due = domain.FormatDate(domain.CalculateOpenDueDate(todayUTC(), existingDue, product.DefaultDueDaysOnOpen))` (unless `due_on_date` was explicitly supplied in the patch). Collect label reprint warnings / `pdf_urls` if `due_on_date` changed on a `per_item` product.
- When `remaining_percent` key is present and `null`, also clear `remaining_updated_at = nil`.
- When `remaining_percent` or `remaining_updated_at` changed (or when `opened_on_date` changed on a tracked item, or an item is consumed/restored on a tracked product), broadcast both `s.publishInventoryChanged()` and `s.publishShoppingChanged("shopping_updated")` so `/shopping` updates immediately.

### 5. Frontend Design & i18n

- `web/src/api.ts`: Add `DepletionForecast`, `track_partial_stock`, `replenish_lead_days`, `depletion_forecast` on `Product` / `ShoppingListItemView` / `ShoppingListItem`, and `remaining_percent`, `remaining_updated_at`, `depletion_forecast` on `Item`.
- `web/src/pages/ProductFormPage.tsx`: Group `Minimum Stock`, the right-aligned header `Track partial stock` checkbox, and `Replenish lead days` into a single **Stock & Replenishment** card (`data-testid="stock-replenishment-card"`) matching **Due Date Tracking** card chrome (Option B). When `trackPartialStock` is OFF, show `Minimum Stock` with its *Shopping List threshold* hint and omit `Replenish lead days`. When ON, show a concise partial-stock description under the heading and arrange `Minimum Stock` and `Replenish lead days` side by side in a 2-column responsive grid (`Replenish lead days` enabled only when `Number(minVal) >= 1`; sends `null` otherwise). When `printersEnabled` is true, render `Label Print Mode` on its own row below the card.
- `web/src/pages/ProductDetailPage.tsx`: Extract a small reusable `PartialStockControl` component for tracked items displaying:
  - A **single** color-coded interactive `1..100` range slider (emerald > 45%, amber 21–45%, rose <= 20%, neutral when unopened) whose track fill reflects the live draft value and whose top-left readout (`~X% left` or `Unopened`) updates live during drag—no separate static progress bar or duplicate percentage text beside the presets.
  - Estimated depletion text (`Est. empty in Nd` / `Est. empty today` / `No forecast yet`) on the top-right.
  - Quick preset buttons (`75%`, `50%`, `25%`) committing via `PATCH /api/items/:id`; slider commits on pointer/keyboard release or blur.
  - Shown on both opened and unopened items (with subtle copy/tooltip that setting `%` on an unopened item opens it today); Undo toast restores `{ opened_on_date, due_on_date, remaining_percent, remaining_updated_at }`.
  - Supports a `variant="compact"` borderless 2-line layout rendered inside a dedicated conditional `Level` column (`items.colLevel`) in the desktop items table before `Actions` (keeping the default card variant on mobile cards and omitting the column when `track_partial_stock` is `false`).
- `web/src/components/shopping/PurchaseItemForm.tsx` & `web/src/components/ScannerDrawer.tsx`: Add a compact flex-wrap row under `Track due dates` inside `Create Product & Add Items` leading with the `Track partial stock` checkbox on the left (vertically aligned with `Track due dates` and `Variable measurement per item`), followed by the always-editable `Min stock` input and conditional `Lead days` input (disabled until `Min stock >= 1`), passing `minimum_value`, `track_partial_stock`, and gated `replenish_lead_days` inside `new_product` on both `POST /api/workflows/purchase` and `POST /api/shopping/cart`.
- `web/src/components/products/ItemEditModal.tsx`: Show optional `Remaining %` (`1..100` slider/number + Clear) when `product.track_partial_stock` is `true`.
- `web/src/pages/ShoppingPage.tsx`: On `List` cards, render a subtle depletion badge when `item.depletion_forecast` is present and `item.reason === "depleting"` (or `days_until_depletion` is within lead window), e.g., `"Est. empty in 5d · ~20% left"`.
- `web/src/pages/ProductsPage.tsx`: Replace the separate blue partial-stock pill with fractional `effective_stock_count` formatting (`Intl.NumberFormat`, up to 2 decimals stripping trailing zeros; `~0 in stock` / `~0` with physical-unit tooltip when decayed to `0` while units remain unconsumed) directly inside the existing stock pill on mobile cards and desktop table rows.
- **Localization**: Add all new copy keys under `web/src/locales/en.json` and propagate to all 17 sibling locale files, verified via `make i18n-check`.

## Risks / Trade-offs

- **[Risk] Unwanted shopping-list noise from a single fast outlier consumed item** -> Mitigation: Use median across up to 10 recent `used` items and exclude `spoiled` / `missing`. Users can also correct mid-unit with a single `%` update.
- **[Risk] Slider drag firing excessive PATCH requests** -> Mitigation: Track local draft value during `onChange` and commit `PATCH /api/items/:id` on `onPointerUp`/`onKeyUp`/`onBlur` (or preset button click).
- **[Risk] Divergence between `/api/shopping`, `/api/shopping-list`, `/api/products`, `/api/summary`, and push digests** -> Mitigation: Centralize forecasting math in `internal/domain/partial_stock.go` and SQL batch loading in one shared helper invoked by all five code paths, backed by parity tests.
- **[Risk] Day-0 jitter on first `%` update** -> Mitigation: Ignore observed rate when `elapsed_days < 1` or `remaining_percent == 100`; blend observed rate with baseline weighted by `fraction_used = (100 - remaining_percent) / 100`.
- **[Risk] `PATCH /api/items/:id` auto-open changing `due_on_date` unexpectedly on Undo** -> Mitigation: Return previous item fields / capture `{ opened_on_date, due_on_date, remaining_percent, remaining_updated_at }` in the frontend Undo toast payload so Undo restores all four fields in one PATCH.

## Migration Plan

1. Apply additive migration `029_partial_stock_tracking.sql` automatically on startup (no destructive changes; all existing products default to `track_partial_stock = 0`, `replenish_lead_days = NULL`, and all items default to `remaining_percent = NULL`, `remaining_updated_at = NULL`).
2. Rollback is safe at the application layer: older builds ignore the new nullable/defaulted columns.
