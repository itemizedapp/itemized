# Proposal

## Why

In GitHub issue #105, users with stock split across multiple storage locations (for example, 7 jars in `HWR` and 1 jar in `Guest Room` for a product defaulting to `HWR`) hit two confusing gaps:

1. In unfiltered inventory views and Quick Search, each product row shows total `in_stock_count` (`8`) next to only the single soonest-due item's `next_location_name` (`HWR`), making it look as though all 8 units are stored in `HWR` (or in the product's default location).
2. Filtering `GET /api/products?location_id=<L>` narrows *which* products are returned, but still computes and returns global `in_stock_count`, `unopened_count`, `next_due_on_date`, `next_location_name`, `due_soon`, `overdue`, and `effective_stock_count` across all locations—and also matches `default_location_id` even on `In Stock` / `Due Soon` / `Overdue` tabs where zero units are stored in `<L>`. Furthermore, clicking Quick/Bulk `Consume`, `Open`, `Mark Spoiled`, or `Consume All` while filtered to a location operates globally rather than on the filtered location.

## What Changes

- **Per-location stock breakdown (`location_counts`)**: Add a non-null `location_counts` array (`[{ location_id, location_name, count }]`, using full `hierarchy_name`) to `Product` payloads from `GET /api/products` and `GET /api/products/{id}`, ordered with the soonest-due (or FIFO when `disable_due_date = true` / unset due dates) item's location first, then remaining locations by `count DESC`, then `location_name ASC` (case-insensitive).
- **Location-scoped product list aggregation (`GET /api/products?location_id=<L>`)**:
  - Expand `location_id` to the selected location and all descendants (`allowedLocs`).
  - Scope `in_stock_count`, `unopened_count`, `next_due_on_date`, `next_location_name`, `next_item_id`, `due_soon`, `overdue`, `location_counts`, and `effective_stock_count` to unconsumed items stored in `allowedLocs`.
  - Keep `on_shopping_list`, `low_stock`, `low_stock_amount`, and `projected_shortage` household-wide.
  - Candidate pool matches products with at least one unconsumed item in `allowedLocs` **or** `default_location_id` in `allowedLocs`.
  - `in_stock`, `due_soon`, and `overdue` status filters (and `status_counts`) evaluate strictly against location-scoped items so zero-in-location products never appear in those tabs; `all` and `shopping_list` retain the full candidate pool (showing `in_stock_count: 0` when none are stored in `allowedLocs`).
  - Sorting (`sort=location`, `sort=stock`, `sort=due_date`, etc.) operates on the location-scoped values.
- **Optional `location_id` on product stock mutation endpoints**:
  - Accept optional `location_id` (matching the location and its descendants) in the JSON body of `POST /api/products/{id}/consume-next`, `POST /api/products/{id}/open-next`, and `POST /api/products/{id}/consume-all`.
  - Validate positive integer referencing an existing location (`422 Unprocessable Entity` otherwise); return `409 Conflict` when no matching unconsumed (or unopened) items exist in that location subtree; preserve existing behavior when omitted or `null`.
- **Multi-location UI display & location-scoped actions**:
  - Share a location-summary formatter across `ProductsPage` and `QuickSearch` (`/search`).
  - Single-location products render unchanged (e.g., `HWR`, without a redundant count).
  - Multi-location products (`>= 2` locations) show stacked `<location_name> (<count>)` lines in the desktop `ProductsPage` table `Location` column and inline `<loc1> (<c1>), <loc2> (<c2>)` in `ProductsPage` mobile cards and `QuickSearch`, capping at 2 entries plus `+N more` (i18n) with a full breakdown `title` tooltip.
  - On `ProductsPage`, when a `location_id` filter is active, pass `location_id` on Quick Open, Quick Consume, Bulk Open, Bulk Consume, Bulk Mark Spoiled, and Bulk Consume All (reflecting the filtered location/count in the `Consume All` confirmation dialog).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `inventory-catalog`: Add `location_counts` to `Product` payloads, scope `GET /api/products?location_id=...` aggregation/filtering/sorting to the selected location subtree (keeping replenishment status household-wide), and accept optional `location_id` on `POST /api/products/{id}/consume-next`, `POST /api/products/{id}/open-next`, and `POST /api/products/{id}/consume-all`.
- `web-ui`: Render multi-location breakdowns consistently on `ProductsPage` (desktop stacked, mobile inline) and `QuickSearch` (inline), and scope `ProductsPage` quick and bulk stock actions (`Open`, `Consume`, `Mark Spoiled`, `Consume All`) to the active `location_id` filter when set.

## Impact

- **Backend (Go)**: `internal/api/catalog.go`, `internal/api/items.go`, `internal/db/partial_stock.go` (helper/reuse for scoped effective stock count from per-item forecasts), plus Go API tests under `internal/api/`.
- **Frontend (React / TypeScript)**: `web/src/api.ts`, new shared location-formatting helper (e.g., `web/src/utils/locationCounts.ts`), `web/src/pages/ProductsPage.tsx`, `web/src/components/QuickSearch.tsx`, `web/src/locales/*.json` (all 17 locale files for `+N more` and scoped `Consume All` copy if added), plus Vitest tests.
- **Docs & Changelog**: `docs/use/inventory-and-expiration.md` and/or `docs/use/search-and-shortcuts.md` if needed, regenerated via `make docs-build`; changelog fragment under `changelog.d/Fixed/location-scoped-stock-overview.md`.
- **No DB migrations, no new environment variables, no breaking API changes** (`location_counts` is additive; `location_id` on mutation endpoints is optional).
