# Design

## Context

See `proposal.md` for motivation (GitHub issue #105). Today in `internal/api/catalog.go`:

- `loadProducts(ctx, q)` scans all unconsumed items in FEFO/FIFO order, aggregates global `in_stock_count`, `unopened_count`, `next_due_on_date`, `next_location_name`, `next_item_id`, and merges `db.LoadPartialStockForecasts(ctx, s.DB, nil, today)` for household-wide `effective_stock_count` and `projected_shortage`.
- `handleListProducts` applies `location_id` solely as a membership filter (`allowedLocs[p.DefaultLocationID] || allowedLocProducts[p.ID]`) without recomputing stats, due status, or partial-stock effective counts for `allowedLocs`.
- `handleConsumeNextProductItem`, `handleConsumeAllProductItems`, and `handleOpenNextProductItem` in `internal/api/items.go` select/update unconsumed items across all locations for the product.
- `ProductsPage.tsx` and `QuickSearch.tsx` render only `next_location_name` (falling back to `default_location_name` in `QuickSearch`), giving no indication when stock is split across multiple locations.

## Goals / Non-Goals

**Goals:**
- Expose a deterministic, non-null `location_counts` breakdown on `Product` payloads from `GET /api/products` and `GET /api/products/{id}` without altering `getProductByID` or `GET /api/summary` global semantics.
- Scope product list aggregation, status evaluation (`in_stock`, `due_soon`, `overdue`), `status_counts`, sorting, and `effective_stock_count` to `allowedLocs` when `GET /api/products?location_id=<L>` is supplied, while keeping household-wide replenishment flags (`on_shopping_list`, `low_stock`, `low_stock_amount`).
- Accept optional `location_id` (expanded to descendants) on `POST /api/products/{id}/consume-next`, `open-next`, and `consume-all` with clean `422` / `409` handling and zero behavior change when omitted.
- Present a single shared multi-location display format across `ProductsPage` (desktop stacked, mobile inline) and `QuickSearch` (inline) with full tooltip details and consistent i18n.

**Non-Goals:**
- Database schema changes or per-location `minimum_value` / shopping-list thresholds.
- Expanding `ProductsPage` into multiple rows per product (stays one row per product).
- Changing `GET /api/summary` or `POST /api/scan/resolve` response contracts.
- Changing `/locations/:id` detail page behavior (already lists individual items stored there).

## Decisions

### 1. `ProductLocationCount` struct and deterministic ordering
Add to `Product` in `internal/api/catalog.go`:
```go
type ProductLocationCount struct {
    LocationID   int64  `json:"location_id"`
    LocationName string `json:"location_name"`
    Count        int    `json:"count"`
}
```
Serialize as `location_counts` (non-null slice, initialized to `[]ProductLocationCount{}` on every `Product`, matching `barcodes: []` so the frontend never needs null guards).

Ordering algorithm:
1. Track the first seen non-null `location_id` from the FEFO/FIFO-ordered unconsumed item scan (the exact row producing `next_item_id` and `next_location_name`).
2. Place that location first (`location_counts[0]`), keeping `location_counts[0].location_name` aligned with `next_location_name` and `sort=location`.
3. Sort all remaining locations by `count DESC`, then `strings.ToLower(location_name) ASC` (tie-break by `location_id ASC`).
4. Items with `location_id IS NULL` still increment `in_stock_count` and `unopened_count`, and are omitted from `location_counts`.

*Alternative considered:* Always sorting strictly by `count DESC`. Rejected because `next_location_name` comes from the soonest-due item; if `Guest Room` holds 1 expiring jar and `HWR` holds 7 newer jars, putting `Guest Room` first keeps the first line aligned with the due date and `sort=location`.

### 2. Refactoring `loadProducts` to support optional `allowedLocs` scoping
Split `loadProducts(ctx, q)` into a shared internal helper:
```go
func (s *Server) loadProducts(ctx context.Context, q string) ([]Product, error)
func (s *Server) loadProductsWithLocationScope(ctx context.Context, q string, allowedLocs map[int64]bool) ([]Product, error)
```
When `allowedLocs == nil`, behavior is global (plus `location_counts`). When `allowedLocs != nil`:
- First compute household-wide replenishment state (`on_shopping_list`, `low_stock`, `low_stock_amount`, `projected_shortage`) from **all** unconsumed items and global `partialForecasts`.
- In the same single item query pass (no extra SQL round-trip), also accumulate per-product **scoped** stats (`scopedCount`, `scopedUnopened`, `scopedNextDue`, `scopedNextLocName`, `scopedNextItemID`, `scopedLocCounts`, `scopedItemIDs`) for rows where `locID.Valid && allowedLocs[locID.Int64]`.
- Keep candidate pool filtering in `handleListProducts`: `allowedLocs[p.DefaultLocationID] || hasScopedItem[p.ID]`.
- Overlay scoped fields onto the returned `Product` copy when `allowedLocs != nil`:
  - `InStockCount`, `UnopenedCount`, `NextDueOnDate`, `NextLocationName`, `NextItemID`, `LocationCounts`
  - Recompute `DueSoon` and `Overdue` from scoped `NextDueOnDate` (respecting `DisableDueDate`)
  - Compute scoped `EffectiveStockCount` using `partialForecasts[p.ID].ItemForecasts` for items in `allowedLocs` (summing `RemainingPercent / 100` for opened tracked items + `scopedUnopened`, matching the rounding in `db.LoadPartialStockForecasts`). When `scopedCount == 0`, set `EffectiveStockCount = nil`.
  - Leave `OnShoppingList`, `LowStock`, `LowStockAmount`, and `ProjectedShortage` household-wide.
- In `handleListProducts`, because `p.InStockCount`, `p.DueSoon`, and `p.Overdue` are already scoped, the existing status switches and `status_counts` automatically exclude default-location-only products from `in_stock`, `due_soon`, and `overdue` while keeping them in `all` and `shopping_list` (with `in_stock_count: 0`). Existing `sort` cases (`location`, `stock`, `due_date`) automatically sort on scoped values.

*Alternative considered:* Issuing a second filtered SQL query in `handleListProducts`. Rejected because `loadProducts` already scans unconsumed items in one pass with FEFO/FIFO ordering; accumulating both global and scoped structs in one pass avoids extra DB load and guarantees global replenishment calculations stay consistent with the unfiltered list.

### 3. Reusing partial-stock calculation for scoped `effective_stock_count`
In `internal/db/partial_stock.go`, `LoadPartialStockForecasts` already populates `ProductPartialForecast.ItemForecasts` (`map[int64]*domain.DepletionForecast`) for opened items with `remaining_percent`. We can either record `ItemRemainingPercent map[int64]int` (or `OpenedItemIDs` / helper method `ScopedEffectiveStockCount(itemIDs map[int64]bool, unopenedCount int) *float64`) on `ProductPartialForecast` or compute the scoped sum directly from `items.remaining_percent` in the `loadProducts` SQL scan (simplest: select `i.remaining_percent` in the existing unconsumed items query and apply the same `clamp(remaining_percent, 0, 100) / 100` rounding rule, matching `partial_stock.go`). Let's check `partial_stock.go` lines 250–310 during apply to share the exact formula/helper rather than duplicating rounding logic.

### 4. Optional `location_id` parsing on `consume-next`, `open-next`, and `consume-all`
Add a small shared request decoder helper in `internal/api/items.go`:
- `parseConsumeActionOptions(w, r)` decodes optional JSON `{ "reason": string, "location_id": *int64 }` (handling `io.EOF`, `MaxBytesReader`, and invalid JSON identically to `parseConsumeReason`).
- `parseLocationScopeOption(w, r)` (for `open-next`, or reuse the same helper ignoring `reason`) decodes optional `{ "location_id": *int64 }`.
- Resolve `allowedLocs`: when `locationID != nil`:
  - Reject `*locationID <= 0` or ID not found in `s.listAllLocations(ctx)` with HTTP `422 Unprocessable Entity` (`"invalid location_id"` / `"location_id not found"`).
  - Expand `allowedLocs = collectDescendantLocationIDs(*locationID, locs)` and build sorted `IN (?, ?, ...)` SQL placeholder clause (`int64Placeholders`).
- Apply `AND i.location_id IN (...)` to the SELECT (and UPDATE in `handleConsumeAllProductItems`).
- Existing `sql.ErrNoRows` / `len(updated) == 0` paths naturally return HTTP `409 Conflict` when no matching unconsumed (or unopened) items exist in the requested location subtree.
- In `handleConsumeAllProductItems`, validate `location_id` against the transaction/DB before executing the UPDATE so errors roll back cleanly without mutating state.

*Alternative considered:* Query parameter `?location_id=` on `POST` endpoints. Rejected because `consume-next` and `consume-all` already use an optional JSON request body (`{"reason": "spoiled"}`); keeping `location_id` in the JSON body matches that convention consistently across all three endpoints.

### 5. Shared frontend multi-location formatter & i18n
Create `web/src/utils/locationCounts.ts` exporting a small pure helper:
- `summarizeLocationCounts(locationCounts, fallbackLocationName, formatMore)`:
  - `counts.length === 0`: returns `{ mode: "empty", fallback: fallbackLocationName || "", items: [], hiddenCount: 0, tooltip: "" }`.
  - `counts.length === 1`: returns `{ mode: "single", label: counts[0].location_name, items: counts, hiddenCount: 0, tooltip: "" }`.
  - `counts.length >= 2`: returns `{ mode: "multiple", visible: counts.slice(0, 2), hiddenCount: Math.max(0, counts.length - 2), tooltip: counts.map(c => "${c.location_name} (${c.count})").join(", ") }`.
- Add i18n key(s) in `web/src/locales/en.json` and all 16 sibling locale files (following existing plural/interpolation conventions):
  - `products.locationsMore`: `"+{{count}} more"` (reused in both `ProductsPage` and `QuickSearch`)
  - Optionally `products.bulk.consumeAllMessageLocation` / `consumeAllTitleLocation` if `Bulk Consume All` confirmation displays the active location filter name when `location_id` is set.
- `web/src/components/LocationBreakdown.tsx`:
  - `LocationPath` dims hierarchical parent prefixes (`Parent > `) in muted slate so the leaf storage name stands out.
  - `LocationBreakdownList` renders each entry with a fixed-width leading tabular count pill (`min-w-[1.25rem]`) and hanging indent (`flex items-start gap-1.5`) when `layout="stacked"`, or a compact wrapped pill strip (`flex flex-wrap items-center gap-x-3 gap-y-1`) when `layout="inline"`, capping at 2 entries plus `+N more` with `title={tooltip}`.
- `ProductsPage.tsx`:
  - Desktop table `Location` cell: renders `—` (empty), `label` (single), or `LocationBreakdownList` (`layout="stacked"`) with `title={tooltip}`.
  - Mobile card subtitle: omits segment (empty), appends `• label` (single), or places Category on its own line with `LocationBreakdownList` (`layout="stacked"`) directly underneath (multiple).
  - Quick & bulk action requests (`handleQuickOpen`, `handleQuickConsume`, `handleBulkOpen`, `handleBulkConsume`, `handleBulkMarkSpoiled`, `executeBulkConsumeAll`) include `location_id: Number(locationId)` in the JSON body when `locationId` is non-empty (preserving `reason: "spoiled"` on `Mark Spoiled`).
- `QuickSearch.tsx`:
  - Uses the same `summarizeLocationCounts` helper and `LocationBreakdownList` (`layout="inline"`) below Category for multi-location results, falling back to `next_location_name || default_location_name` for single-location or empty rows.

## Risks / Trade-offs

- **Invalid `location_id` query param on `GET /api/products`**: Today `strconv.ParseInt` failure is silently ignored; keep existing non-breaking behavior (or leave invalid query param handling untouched since issue #105 is about valid location filtering), while enforcing strict `422` on mutating `POST` endpoints where silent widening would consume items from the wrong room.
- **Race between UI `in_stock_count` and mutation**: If the last item in `Guest Room` is consumed/moved concurrently, the scoped `POST` endpoint returns `409 Conflict` rather than accidentally consuming an item from `HWR` — strictly safer than global fallback.
- **Tooltip visibility on touch devices**: Capping at 2 entries keeps mobile cards and table cells compact while directly showing both locations for the common 2-location case (like `HWR (7), Guest Room (1)`). Users with 3+ locations still see the primary two inline and can tap into `/products/:id` for the full list.
- **Translation drift across 17 locale files**: Update all locale files under `web/src/locales/` when adding `products.locationsMore` (and any scoped Consume All confirmation key) so i18n checks pass cleanly.
