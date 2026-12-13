# Design

## Context

See `proposal.md` for motivation. `ProductsPage` (`web/src/pages/ProductsPage.tsx`) and `ProductsBulkBar` (`web/src/components/ProductsBulkBar.tsx`) render all product list views (`/` with `status`, `category_id`, `location_id`, `q`, and `sort` query parameters). Currently `ProductsBulkBar` provides primary `Consume` (`POST /api/products/{id}/consume-next`) and `More` overflow `Mark Spoiled` (`POST /api/products/{id}/consume-next` with `reason: "spoiled"`), each consuming one unit per selected product. Meanwhile, `ProductDetailPage` (`web/src/pages/ProductDetailPage.tsx`) uses `ItemsBulkBar` (`web/src/components/ItemsBulkBar.tsx`) for per-item selection and must remain unchanged.

On the backend (`internal/api/items.go`), `handleConsumeNextProductItem` already handles single-product FEFO consumption via `POST /api/products/{id}/consume-next`, using `parseConsumeReason`, product existence verification (`404`), and `409` conflict reporting when no unconsumed items exist.

## Goals / Non-Goals

**Goals:**
- Provide an atomic per-product `POST /api/products/{id}/consume-all` endpoint paralleling `POST /api/products/{id}/consume-next` that consumes every unconsumed (`consumed_on_date IS NULL`) item for a product without touching already-consumed items.
- Surface **Consume All** inside `ProductsBulkBar`'s `More` overflow menu (desktop) and upward `More` sheet (mobile/tablet) whenever `inStockSelectedCount > 0`.
- Prompt for confirmation summarizing the selected in-stock product count and total unit count before executing (canceling performs no API calls and preserves selection).
- Support full multi-item `Undo` via the existing 8-second `Undo` toast and clean partial-failure retention when multiple products are selected.
- Keep **Consume All** strictly scoped to product list pages (`ProductsPage` + `ProductsBulkBar`).

**Non-Goals:**
- Modifying `ItemsBulkBar` or `ProductDetailPage` (`/products/:id`).
- Adding per-row or per-card quick `Consume All` buttons outside the bulk action bar overflow.
- Scoping `consume-all` to an active `location_id` filter (when triggered on a product, all unconsumed items for that product are marked consumed).
- Adding a separate `Mark All Spoiled` UI menu item (though the backend endpoint accepts `reason: "used" | "spoiled"` for API consistency with `consume-next`).
- Building a custom React confirmation modal (explicitly matching `Delete Product`'s `window.confirm` style).

## Decisions

### 1. Dedicated `POST /api/products/{id}/consume-all` Endpoint
- **Decision**: Register `POST /api/products/{id}/consume-all` in `internal/api/server.go` adjacent to `POST /api/products/{id}/consume-next`, implemented by `handleConsumeAllProductItems` in `internal/api/items.go`.
  - Parse and validate `id` (`400`), `parseConsumeReason` (`422` for unsupported reasons, defaulting empty/`""` to `"used"`), and `s.getProductByID` (`404` when missing).
  - Open a transaction (`tx, err := s.DB.BeginTx(r.Context(), nil)`). Select all unconsumed item IDs in FEFO order (`SELECT id FROM items WHERE product_id = ? AND consumed_on_date IS NULL ORDER BY CASE WHEN due_on_date IS NULL THEN 1 ELSE 0 END, due_on_date ASC, id ASC`). If zero rows are found, roll back and return `409 Conflict` (`"no in-stock items to consume"`).
  - Execute `UPDATE items SET consumed_on_date = ?, consumed_reason = ?, updated_at = ? WHERE product_id = ? AND consumed_on_date IS NULL` and commit the transaction.
  - After committing, reload the updated items for those IDs via `s.queryItems` in the same FEFO order (so `s.queryItems` can compute location hierarchies without holding a SQLite write transaction or risking `MaxOpenConns(1)` deadlocks).
  - Publish a single `s.publishInventoryChanged()` notification and return HTTP 200 `{ "items": updatedItems, "consumed_count": len(updatedItems) }`.
- **Rationale**: Keeps the multi-item update atomic per product, avoids a second round-trip to list item IDs from the frontend before calling `/api/items/bulk`, and returns the exact consumed `Item` payloads needed for batch `Undo`.
- **Alternative considered**: Fetching `GET /api/products/{id}` from the frontend and passing item IDs to `POST /api/items/bulk`. Rejected because it introduces a race window between reading items and consuming them, adds extra HTTP round-trips per selected product, and breaks API parity with `POST /api/products/{id}/consume-next`.

### 2. `ProductsBulkBar` Overflow Placement & Visibility
- **Decision**:
  - Extend `BulkBusyAction` in `web/src/components/ProductsBulkBar.tsx` with `"consume_all"`.
  - Add `onConsumeAll: () => void` to `ProductsBulkBarProps` and import `CheckCheck` from `lucide-react`.
  - Gate visibility on `canConsume` (`inStockSelectedCount > 0`) — matching `Consume` and `Mark Spoiled`.
  - Render `Consume All` right above `Mark Spoiled` inside both `bulk-more-menu` (desktop `role="menuitem"`, `CheckCheck` in `text-amber-600 dark:text-amber-400`, label `busyAction === "consume_all" ? "Consuming all..." : "Consume All"`) and `bulk-mobile-sheet` (mobile sheet button, closing `mobileSheetOpen` on click).
  - Keep `hasDesktopSecondaryItems` updated (`canConsume` is already included in `hasDesktopSecondaryItems`).
- **Rationale**: Putting `Consume All` inside `More` avoids cluttering the primary 2-tile bar while grouping all product-consumption actions together. Leaving `ItemsBulkBar.tsx` untouched guarantees `/products/:id` is unaffected.
- **Alternative considered**: Promoting `Consume All` as a primary bar button or adding a confirmation dialog. Rejected because `Consume All` is a high-impact secondary shortcut best placed in `More`, and the user specifically requested adding it to the bulk action bar overflow.

### 3. Confirmation, Execution, & Batch `Undo` Toast in `ProductsPage`
- **Decision**:
  - Implement `handleBulkConsumeAll` in `web/src/pages/ProductsPage.tsx` mirroring `handleBulkDelete` (confirmation) and `handleBulkConsume` (batch execution + Undo):
    - Filter `targets = activeSelectedProducts.filter((p) => p.in_stock_count > 0)` and compute `totalUnits = targets.reduce((sum, p) => sum + p.in_stock_count, 0)`. Return early if `targets.length === 0`.
    - Prompt `window.confirm` summarizing both product and unit counts:
      - Singular (`targets.length === 1`): `` `Consume all ${totalUnits} item${totalUnits === 1 ? "" : "s"} for 1 selected product (${targets[0].name})?` ``
      - Plural (`targets.length > 1`): `` `Consume all ${totalUnits} item${totalUnits === 1 ? "" : "s"} across ${targets.length} selected products?` ``
    - If the user cancels, return immediately without sending any requests or changing `selectedIds`.
    - On confirm, set `bulkAction("consume_all")`, clear `bulkError`, and call `POST /api/products/${p.id}/consume-all` for each target via `Promise.allSettled`.
    - Aggregate all returned `items` into `consumedItems: Item[]` and collect `failedIds: number[]` for rejected targets.
    - Update `setSelectedIds(failedIds)`; if `failedIds.length > 0`, set `bulkError(\`Failed to consume all items for ${failedIds.length} of ${targets.length} product(s).\`)`.
    - When `consumedItems.length > 0`, call `showUndoToast(consumedItems.map((item) => item.id), message)` where:
      - `consumedItems.length === 1`: `Consumed 1 ${label}${locSuffix}`
      - `targets.length === 1` (multiple items for one product): `Consumed all ${consumedItems.length} ${label}`
      - Multiple products: `Consumed ${consumedItems.length} items`
    - Call `invalidateInventoryQueries(qc)` and `void qc.invalidateQueries({ queryKey: ["product"] })`.
- **Rationale**: Matches `handleBulkDelete`'s `window.confirm` guard to prevent accidental full-stock depletion while reusing `showUndoToast` and `handleUndoConsume` (`PATCH /api/items/{id}` with `{"consumed_on_date": null}`) so confirmed batches remain immediately reversible.

### 4. Product-List Scoping & Filter Semantics
- **Decision**: `ProductsPage` is the sole consumer of `ProductsBulkBar`, powering `/`, `/?status=...`, `/?category_id=...`, `/?location_id=...`, and `/?q=...`. `Consume All` operates on all unconsumed items of each selected in-stock product regardless of active `location_id` filter, matching the existing behavior of `Consume` and `Mark Spoiled` on `ProductsPage` and the user requirement ("mark all items that are not already consumed for that product as consumed").
- **Rationale**: Product rows represent entire products, and `POST /api/products/{id}/consume-all` is product-scoped just like `POST /api/products/{id}/consume-next`.

## Risks / Trade-offs

- **Large `Undo` batch fan-out** → `handleUndoConsume` issues parallel `PATCH /api/items/{id}` calls via `Promise.allSettled`. Household product item counts are typically small (1–20), and `Promise.allSettled` safely surfaces any partial undo error without breaking state.
- **Accidental consumption of all units across locations when filtered by a single location** → Mitigated by placing `Consume All` inside the `More` overflow (never as a primary button or row action), gating execution behind a `window.confirm` prompt summarizing the product and unit counts, and providing an immediate 8-second `Undo` toast plus `Consumed History -> Restore` on `/products/:id`.
