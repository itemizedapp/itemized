# Proposal

## Why

Non-perishable products such as paper goods, cleaning supplies, and household essentials do not expire, yet today every product form displays four due-date day inputs upfront, separates the rolling-average toggle from the `Due Days` field it controls, and surfaces due-date inputs, columns, and badges across purchase, cart, item-edit, detail, and notification workflows. Addressing GitHub issue #81, introducing a per-product opt-out alongside a reorganized **Due Date Tracking** card simplifies both product configuration and everyday inventory workflows without breaking existing API callers or wiping configured rules.

## What Changes

- **Per-product `disable_due_date` flag (non-destructive)**: Add `disable_due_date INTEGER NOT NULL DEFAULT 0` to `products` via SQLite migration `025_disable_due_date.sql`, exposed on product API payloads as boolean `disable_due_date` (defaulting to `false` when omitted for full backwards compatibility). Disabling due dates on an existing product preserves stored due-date defaults (`default_due_days`, `default_due_days_on_open`, `default_due_days_on_freeze`, `default_due_days_on_thaw`, `use_average_for_due_date`) and existing items' `due_on_date` values in SQLite while suppressing due-date auto-calculation, catalog/integration due exposure, printed label due dates, and expiration push digests.
- **Backend and notification suppression**:
  - Skip due-date auto-calculation on purchase (`POST /api/items`, `POST /api/workflows/purchase`), shopping cart / commit / put-away (`POST/PATCH /api/shopping/cart`, `POST /api/shopping/cart/commit`, put-away), open (`POST /api/items/:id/open`, bulk open), and freezer/thaw transfers (`POST /api/items/:id/transfer`, `POST /api/workflows/transfer`, bulk update), preventing spurious due-date-change label reprints.
  - Suppress `next_due_on_date`, `due_soon`, `overdue`, and `calculated_due_days` on product, catalog, resolve, and summary responses when `disable_due_date` is `true`.
  - On `GET /api/items`, emit `due_on_date: null` for items belonging to disabled products, sort them after dated items, and exclude them from `due_after` / `due_before` range filters.
  - Omit due dates from printed item labels and exclude disabled products from daily expiration push digests (`internal/notify/scheduler.go`), even if legacy items retain a stored `due_on_date`.
- **Product Form reorganization**: Replace the scattered 4-column due-days grid and distant rolling-average checkbox on `web/src/pages/ProductFormPage.tsx` with a grouped **Due Date Tracking** card:
  - Top **Track due dates** toggle (ON by default for new products; maps to `!disable_due_date`). Turning it OFF collapses the card to a single row with a short helper note while preserving configured rules in form state on save.
  - When ON: a 3-way **Default on purchase** selector (`Rolling average` | `Fixed days` | `Manual`) where `Fixed days` reveals the `Due Days` numeric input, plus a collapsible **Lifecycle rules (On Open, Freeze, Thaw)** drawer (collapsed with a concise summary when empty, auto-expanded when any of `on_open`, `on_freeze`, or `on_thaw` is set).
- **Inline creation and app-wide UI cleanup**:
  - `PurchaseItemForm.tsx` (Scanner and Shopping Cart new-product creation): compact `Track due dates` toggle + 3-way mode (`Rolling avg` | `Fixed` | `Manual`, revealing `Due Days` when `Fixed`). Turning it OFF immediately hides the item `Due Date` field below it.
  - `AddItemModal.tsx`, `ScannerDrawer.tsx`, `CartReviewModal.tsx`, and `ItemEditModal.tsx`: hide `Due Date` inputs when `disable_due_date` is `true`, adapt grid columns cleanly, and update Cart Review's `Going to freezer` helper text so it refers to freezer placement without mentioning freeze due days.
  - `ProductDetailPage.tsx`: omit the `Default Due Days` metadata tile when `disable_due_date` is `true`, hide the `Due` column in the desktop `Items in Stock` table (rendering any `Opened YYYY-MM-DD` badge inline under `Item / Variant`), and suppress due/overdue pills on mobile item cards.
  - `QrActionPage.tsx` and `ProductsPage.tsx`: skip due-date calculation on Quick Add (+1) and suppress due/overdue badges when `disable_due_date` is `true`.

## Capabilities

### New Capabilities

_(None — extends existing catalog, UI, shopping, scanning, QR, and notification capabilities.)_

### Modified Capabilities

- `inventory-catalog`: Add per-product `disable_due_date` (boolean defaulting to `false`) with non-destructive persistence; skip due-date calculations and reprints when disabled; suppress `calculated_due_days`, `next_due_on_date`, `due_soon`, and `overdue` on product/catalog/resolve/summary responses; emit `due_on_date: null` and exclude disabled products from `due_after`/`due_before` filters on `GET /api/items`; omit due dates on printed labels for disabled products.
- `web-ui`: Reorganize product due-date settings into a grouped **Due Date Tracking** card with a `Track due dates` toggle, 3-way default mode (`Rolling average` | `Fixed days` | `Manual`), and collapsible lifecycle overrides on `/products/new` and `/products/:id/edit`, plus the compact variant in inline product creation; omit `Default Due Days` tile, `Add Item` `Due Date`, and `ItemEditModal` `Due Date` when `disable_due_date` is `true`.
- `product-detail-responsive-ui`: Omit the `Due` column in the desktop `Items in Stock` table (showing any `Opened YYYY-MM-DD` badge inline under `Item / Variant`) and suppress due/overdue pills on mobile item cards when `product.disable_due_date` is `true`.
- `shopping-mode`: Hide `Due Date` in `CartReviewModal`, keep `Going to freezer` placement with non-due-date helper copy, and leave `due_on_date` unset on cart commit and put-away when `disable_due_date` is `true`.
- `barcode-scanning`: Hide `Due Date` for existing disabled products in Scanner Purchase mode and provide the compact `Track due dates` + 3-way due-mode control during inline new-product creation.
- `qr-quick-action`: Skip due-date calculation on Quick Add (+1) and suppress due badges on `/go/p/:id` when `product.disable_due_date` is `true`.
- `push-notifications`: Exclude items of products with `disable_due_date = true` from overdue and due-soon daily expiration digests even if legacy items retain a stored `due_on_date`.

## Impact

- **Database**: New additive SQLite migration `internal/db/migrations/025_disable_due_date.sql` adding `disable_due_date INTEGER NOT NULL DEFAULT 0` to `products`.
- **Backend (Go)**: `internal/api/catalog.go`, `internal/api/items.go`, `internal/api/workflows.go`, `internal/api/shopping.go`, `internal/api/shopping_list.go`, `internal/notify/scheduler.go`, and corresponding tests (plus `internal/db/db_test.go`).
- **Frontend (React/TypeScript)**: `web/src/api.ts`, `web/src/pages/ProductFormPage.tsx`, `web/src/components/shopping/PurchaseItemForm.tsx`, `web/src/components/ScannerDrawer.tsx`, `web/src/components/products/AddItemModal.tsx`, `web/src/components/shopping/CartReviewModal.tsx`, `web/src/components/products/ItemEditModal.tsx`, `web/src/pages/ProductDetailPage.tsx`, `web/src/pages/QrActionPage.tsx`, and Vitest tests.
- **Docs**: `docs/api.md`, `docs/use/inventory-and-expiration.md`, and `docs/use/barcode-scanning.md` (rebuilt via `make docs-build` during apply).
- **Dependencies**: None. No breaking changes for existing API callers (omitted `disable_due_date` defaults to `false`).
