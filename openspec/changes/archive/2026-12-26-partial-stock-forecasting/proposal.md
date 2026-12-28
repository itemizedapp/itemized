# Proposal

## Why

Itemized tracks inventory as discrete physical units (one `items` row per unit), which works well for cans, jars, and packages, but breaks down for large or slow-moving staples such as a 5 lb bag of flour, olive oil, or laundry detergent. Keeping a full unopened backup just to trigger `minimum_value` is impractical. Users need an opt-in per-product way to track remaining percentage on an opened unit, forecast when it will run out from consumption history (and optionally refine that estimate mid-unit), and automatically add the staple to the shopping list a configurable number of days before depletion (GitHub issue #58).

## What Changes

- **Opt-in product settings & strict validation**: Add `track_partial_stock` (boolean, default `false`) and nullable positive integer `replenish_lead_days` on `products`. Both default to disabled/unset for existing and new products. Require `track_partial_stock = true` and `minimum_value >= 1` to set `replenish_lead_days` (returning HTTP `422` otherwise across product create/update and purchase/cart `new_product` endpoints).
- **Item partial-level tracking with auto-open**: Add nullable `remaining_percent` (`1..100` integer; slider clamped to `1..100` so users cannot accidentally drag to `0` and trigger consumption) and `remaining_updated_at` (`YYYY-MM-DD`) on `items`. Setting `remaining_percent` on an unopened item automatically opens it today (applying `default_due_days_on_open` when due dates are enabled). Consuming an item preserves `remaining_percent` and `remaining_updated_at` so Undo restores the prior level losslessly.
- **Cross-size historical baseline & Option A depletion forecasting**: Compute a product's baseline consumption rate from past `used` items with both `opened_on_date` and `consumed_on_date` (excluding `spoiled` and `missing`), immediately picking up existing open-to-consume history when opted in. Normalize across package sizes using `internal/domain/price.go`'s canonical base units (`g`, `ml`, `m`, `ct`) when dimensions match, falling back to `units/day` (`%/day`). Support hands-free baseline forecasting when `%` is never updated, cold-start forecasting on the first unit once `%` is updated (`elapsed_days >= 1`), and Option A recalibration blending observed and baseline rates using `w = (100 - remaining_percent) / 100`.
- **Backup-aware, reversible auto-replenish across all 5 shopping-list surfaces**: Route projected-stock evaluation (`horizon = today + replenish_lead_days`) through a shared domain helper used by `GET /api/products` (`?status=shopping_list`), `GET /api/shopping` (`/shopping`), `GET /api/shopping-list`, `GET /api/summary`, and daily shopping-list push digests. Count unopened backups and opened items not depleting within the lead window toward `projected_stock`; trigger replenishment when `projected_stock < minimum_value` with `reason: "depleting"` (preserving `"manual"` and `"low_stock"` priority) and reverse automatically via SSE when an upward `%` update pushes depletion outside the lead window.
- **Web UI, internationalization, and docs**: Add `track_partial_stock` and gated `replenish_lead_days` controls to `ProductFormPage`; show visual level bar, estimated remaining `%`, estimated depletion date, and quick-update controls (`75%`, `50%`, `25%` presets + `1..100` slider) on `ProductDetailPage` (also covering `/go/i/:id` QR deep links) and `ItemEditModal`; add forecast replenishment badges (e.g., `"Est. empty in 5d · ~20% left"`) on `ShoppingPage` cards; add compact level/depletion indicators on `ProductsPage`; update all 18 locale files under `web/src/locales/`; and update user and API documentation.

## Capabilities

### New Capabilities

None. All behavior extends existing inventory, shopping, product detail, UI, and notification capabilities.

### Modified Capabilities

- `inventory-catalog`: Add opt-in `track_partial_stock` and gated `replenish_lead_days` product settings with HTTP `422` validation; add item `remaining_percent` (`1..100`) and `remaining_updated_at` (`YYYY-MM-DD`) tracking with auto-open on unopened items and lossless consume/undo; add cross-size historical baseline and Option A blended/cold-start depletion forecasting; and extend shopping-list membership, `reason` (`"depleting"`), and summary parity to include backup-aware projected-stock replenishment.
- `shopping-mode`: Extend Shopping Mode `List` membership, `min_needed_quantity` floor, and real-time SSE updates to reflect projected-stock auto-replenishment and reversible clearing when `remaining_percent` changes, and display forecast replenishment badges on `List` cards.
- `product-detail-responsive-ui`: Display visual level bars, estimated remaining `%`, and estimated depletion dates for tracked opened items on `/products/:id` (covering `/go/i/:id` QR deep links), with quick-update controls (`75%`, `50%`, `25%` presets + `1..100` slider) on opened and unopened items and `remaining_percent` editing in `ItemEditModal`.
- `web-ui`: Add `track_partial_stock` toggle and gated `replenish_lead_days` input on `ProductFormPage`, and compact partial-stock level/depletion indicators on `ProductsPage` with Shopping List filtering including depleting products and localized copy across all 18 locales.
- `push-notifications`: Include products triggered by forecasted depletion in daily shopping-list digests via the shared projected-stock rule.

## Impact

- **Database**: New SQLite migration `internal/db/migrations/029_partial_stock_tracking.sql` adding columns to `products` and `items` with `CHECK` constraints.
- **Backend**: New `internal/domain/partial_stock.go` (reusing unit normalization from `internal/domain/price.go`); updates to `internal/api/catalog.go`, `internal/api/items.go`, `internal/api/shopping.go`, `internal/api/shopping_list.go`, `internal/api/summary.go`, `internal/api/workflows.go` (if `new_product` creates products), and `internal/notify/scheduler.go`.
- **Frontend**: Updates to `web/src/api.ts`, `web/src/pages/ProductFormPage.tsx`, `web/src/pages/ProductDetailPage.tsx`, `web/src/components/products/ItemEditModal.tsx`, `web/src/pages/ShoppingPage.tsx`, `web/src/pages/ProductsPage.tsx`, and all 18 locale files under `web/src/locales/`.
- **Documentation & Tests**: Updates to `docs/use/inventory-and-expiration.md`, `docs/use/shopping-list.md`, `docs/api.md`, Go unit/API/notify tests, and frontend Vitest tests. No breaking API changes (all new fields are optional/additive and default off).
