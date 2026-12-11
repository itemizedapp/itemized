# Design

## Context

See [proposal.md](proposal.md) for motivation. In `internal/api/`, `consumed_on_date` is currently written in five places:
1. `handleConsumeItem` (`POST /api/items/{id}/consume`)
2. `handleConsumeNextProductItem` (`POST /api/products/{id}/consume-next`)
3. `handleBulkItems` (`POST /api/items/bulk` with `action: "consume"`)
4. `handleUpdateItem` (`PATCH /api/items/{id}`)
5. `handleInventoryApply` (`POST /api/workflows/inventory/apply` for Audit missing items)

And `GET /api/products/{id}` already attaches cross-lifecycle summary data (`price_history` via `buildProductPriceHistory`) without extra client round-trips.

## Goals / Non-Goals

**Goals:**
- Record why an item left stock (`used` | `spoiled` | `missing`) with minimal schema footprint and full backwards compatibility for existing callers and historical rows.
- Keep one-tap `Consume` friction-free (`used`), placing `Mark Spoiled` in bulk overflow surfaces and a secondary QR action, plus a `[ Used | Spoiled ]` toggle in Scanner `Consume` mode.
- Expose bounded recent consumed history on Product Detail with one-click Restore (`consumed_on_date: null`), automatically clearing `consumed_reason`.

**Non-Goals:**
- Building a global household activity log (`activity_events` table / `actor_user_id` tracking across every mutation)—deferred to a separate future change if needed.
- Adding analytics/waste dashboards in this change—this change starts collecting clean `spoiled` data so future Insights can aggregate it.
- Adding a `"Mark Spoiled"` button to the temporary Undo toast.

## Decisions

### 1. Single nullable `consumed_reason` column on `items`
- **Choice**: Add `consumed_reason TEXT CHECK (consumed_reason IS NULL OR consumed_reason IN ('used', 'spoiled', 'missing'))` in an additive SQLite migration (`015_consumed_reason.sql` or next sequential number at apply time). Keep `NULL` while in stock; treat legacy consumed rows (`consumed_on_date IS NOT NULL AND consumed_reason IS NULL`) as `"used"` at serialization time (`scanItem` / `queryItems`), and clear `consumed_reason = NULL` whenever `consumed_on_date` is cleared via `PATCH /api/items/{id}`.
- **Rationale**: Zero backfill risk, simple `CHECK` constraint, and clean reversibility.
- **Alternatives considered**: Separate `consumption_events` table—rejected as over-engineered for single-item lifecycle state that is already stored directly on `items`.

### 2. Optional `{ "reason": "used" | "spoiled" }` body on existing consume endpoints
- **Choice**: Extend `POST /api/items/{id}/consume`, `POST /api/products/{id}/consume-next`, and `POST /api/items/bulk` (`action: "consume"`) with an optional `reason` field (empty body or omitted `reason` defaults to `"used"`; `"missing"` is reserved for Audit reconciliation or explicit `PATCH`, or if submitted to standard consume endpoints only `"used"`/`"spoiled"` are accepted with HTTP 422 on invalid values). `POST /api/workflows/inventory/apply` sets `consumed_reason = 'missing'` on `ConsumeItemIDs`.
- **Rationale**: Preserves 100% compatibility with existing Home Assistant blueprints, REST commands, shortcuts, and tests that POST empty bodies to `/consume` and `/consume-next`.

### 3. Product Detail `recent_consumed` payload on `GET /api/products/{id}`
- **Choice**: Return `recent_consumed` (up to 20 items ordered by `consumed_on_date DESC, id DESC`) in `GET /api/products/{id}` alongside `items` and `price_history`, rather than firing a second `GET /api/items?status=consumed` request on page load.
- **Rationale**: Matches how `price_history` is delivered on Product Detail, keeps the UI collapsed by default with exact item count ready, and avoids an extra waterfall request.
- **Alternatives considered**: Fetching lazily on expand—rejected because knowing whether to show/badge the collapsible section header (`Consumed History (N)`) needs the list or count upfront anyway.

### 4. Secondary/overflow UI placement & Scanner Consume toggle
- **Choice**:
  - **Scanner (`ScannerDrawer`)**: Add a segmented `[ Used | Spoiled ]` toggle in `Consume` mode mirroring `Purchase` mode's `Put Away Immediately | Add to Cart` toggle (`amber` / `rose` accents, resetting to `Used` when the modal closes/reopens so users don't accidentally spoil future scans).
  - **Product Detail**: Do not add a per-item row/card `Mark Spoiled` action. Add `Mark Spoiled` only inside `ItemsBulkBar`'s `More` menu, available after selecting one or more items. Render **Consumed History** as a compact collapsible disclosure matching `Price History` styling, with a `Restore` button calling `PATCH /api/items/{id}` (`{ consumed_on_date: null }`).
  - **Inventory Lists**: Keep row quick-action `Consume` single-tap (`used`) and keep the toast strictly `Undo`; add `Mark Spoiled` in `ProductsBulkBar`'s `More` menu.
  - **QR Quick Action**: Keep `Consume` primary; add secondary `Mark Spoiled` button on `/go/i/:id`, `/go/p/:id`, and `/go/l/:id` with the existing inline `Undo` banner.

## Risks / Trade-offs

- **User leaves Scanner Consume toggle on `Spoiled`** → Reset `consumeReason` to `"used"` whenever `ScannerDrawer` opens/closes (just like transient workflow state resets on close).
- **Per-item spoiling now requires selecting an item first** → Keep the row/card actions uncluttered and put `Mark Spoiled` in the always-available bulk `More` menu; the selection checkbox is already part of the item card/row.
- **Bulk `ProductsBulkBar` `Mark Spoiled` on products with multiple items** → Only consumes the single next-due item per selected product (matching existing `Bulk Consume` semantics via `POST /api/products/{id}/consume-next`), clearly labeled and reversible via the Undo toast.
- **Migration numbering collision across parallel Wave 1 changes** → At apply time, assign the next sequential migration number under `internal/db/migrations/` (e.g. `015_...` / `016_...` depending on merge order).

## Migration Plan

1. Apply additive SQLite migration adding `consumed_reason` column to `items`.
2. Existing consumed rows remain readable and map `NULL` `consumed_reason` to `"used"` in API responses.
3. Rollback (if needed before relying on `consumed_reason`) is safe for existing endpoints because old clients ignore unknown JSON fields.
