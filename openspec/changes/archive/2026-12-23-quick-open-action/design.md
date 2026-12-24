# Design

## Context

See `proposal.md` for motivation and scope. In the current codebase:

- `internal/api/catalog.go` (`loadProducts`, shared by both `GET /api/products` and `getProductByID` / `GET /api/products/{id}`) already scans all unconsumed items (`WHERE i.consumed_on_date IS NULL`) in FEFO order (`statRows`) to compute `in_stock_count`, `next_due_on_date`, `next_location_name`, and `next_item_id`.
- `internal/api/items.go` implements `handleConsumeNextProductItem` (`POST /api/products/{id}/consume-next`) and `handleOpenItem` (`POST /api/items/{id}/open`). `handleOpenItem` uses `domain.CalculateOpenDueDate`, respects `disable_due_date`, runs `reprintIfDueDateChanged` and `reprintPDFURLsIfDueDateChanged`, publishes an inventory change event, and returns `{ item, previous, already_opened, print_warnings, pdf_urls }`.
- `web/src/pages/ProductsPage.tsx` renders an inline `Consume` button on mobile cards and in a trailing desktop table column gated by `quickActionsEnabled && p.in_stock_count > 0`. Its 8-second Undo toast currently stores `{ itemIds: number[]; message: string; undoing?: boolean }` and always patches `{ consumed_on_date: null }`.
- `web/src/components/ProductsBulkBar.tsx` renders Stock overflow items (`Consume All`, `Mark Spoiled`) inside `ActionMenu` using muted neutral slate icons. `ItemsBulkBar.tsx` already uses `PackageOpen` for bulk item `Open`.
- `web/src/components/settings/AccountPreferencesPanel.tsx` displays the `Quick Actions` `Enabled | Disabled` toggle backed by `user.quick_actions_enabled` with localized copy in `web/src/locales/{en,de,es,fr,nl}.json`.

## Goals / Non-Goals

**Goals:**
- Add `unopened_count` to `Product` without introducing extra database queries.
- Provide `POST /api/products/{id}/open-next` with the same FEFO ordering, `disable_due_date` handling, due-date recalculation, and label-reprint/PDF semantics as existing endpoints.
- Render inline `Open` to the left of `Consume` on inventory lists with aligned desktop rows and mutual in-flight disabling on the same product row.
- Generalize `ProductsPage`'s Undo toast so both `Consume` and `Open` (single and bulk) share one consistent 8-second toast mechanism.
- Expose bulk `Open` in `ProductsBulkBar`'s Stock group with partial-failure retention, floating bottom error toast, and batch Undo.
- Update copy across all 5 locales and relevant user/API docs.

**Non-Goals:**
- Per-action customization settings or new database columns/migrations (Option A chosen: keep the single `Enabled | Disabled` toggle).
- Showing an unopened-count badge on inventory list rows.
- Modifying `POST /api/items/{id}/open`, `ItemsBulkBar`, `QrActionPage`, or Shopping Mode quick actions.

## Decisions

1. **Compute `unopened_count` inside `loadProducts`'s existing `statRows` scan (`internal/api/catalog.go`).**
   - Add `i.opened_on_date` to the `SELECT` in `statRows` and increment `st.unopenedCount` whenever `!opened.Valid || opened.String == ""`.
   - *Rationale*: Zero additional SQL queries, and both `GET /api/products` and `GET /api/products/{id}` (via `getProductByID` -> `loadProducts`) receive `unopened_count` automatically.
   - *Alternative considered*: Separate `COUNT(*)` subquery per product — rejected as unnecessary overhead and duplication.

2. **Add `POST /api/products/{id}/open-next` sharing open-item logic with `handleOpenItem` (`internal/api/items.go`, `internal/api/server.go`).**
   - Validate `id` (`400`), verify product existence (`404`), select the next unopened unconsumed item with `WHERE i.product_id = ? AND i.consumed_on_date IS NULL AND (i.opened_on_date IS NULL OR i.opened_on_date = '')` and the exact FEFO / `disable_due_date` / `i.id ASC` `ORDER BY` used by `handleConsumeNextProductItem` (`409` if none).
   - Extract or reuse a helper for loading the product, calculating `nextDue` with `domain.CalculateOpenDueDate` (skipped when `p.DisableDueDate`), updating `opened_on_date`/`due_on_date`/`updated_at`, publishing inventory change, and collecting `print_warnings` and `pdf_urls` so `open-next` and `POST /api/items/{id}/open` stay in sync.
   - Return HTTP 200 `{ "item", "previous", "print_warnings", "pdf_urls" }`.
   - *Alternative considered*: Calling `GET /api/products/{id}` then `POST /api/items/{id}/open` from the frontend — rejected because it adds an extra round-trip, leaks selection ordering rules to clients, and lacks an atomic server-side endpoint for API consumers and bulk open.

3. **Generalize `ProductsPage` Undo toast to per-item `PATCH` payloads (`web/src/pages/ProductsPage.tsx`).**
   - Change toast state from `{ itemIds: number[]; message: string; undoing?: boolean }` to `{ items: Array<{ id: number; patch: Record<string, unknown> }>; message: string; undoing?: boolean }`.
   - Consume / Consume All / Mark Spoiled pass `{ id, patch: { consumed_on_date: null } }`.
   - Quick Open / Bulk Open pass `{ id: res.item.id, patch: { opened_on_date: res.previous?.opened_on_date ?? null, due_on_date: res.previous?.due_on_date ?? null } }`.
   - Keep `data-testid="quick-consume-toast"` on the toast container so existing tests continue to work without unrelated churn.
   - *Rationale*: Reuses one toast lifecycle, timer, and `Promise.allSettled` undo error handler for both Consume and Open.

4. **Inline button placement, alignment, and double-mutation guard (`web/src/pages/ProductsPage.tsx`).**
   - Render `[Open] [Consume]` inside a `flex shrink-0 items-center justify-end gap-1.5` container on desktop rows and `ml-auto flex shrink-0 items-center justify-end gap-1.5` on mobile cards, with `Open` (`PackageOpen` icon) to the left of `Consume` and omitted when `p.unopened_count === 0`. Using `ml-auto` on mobile keeps the button group flush-right even when badges and buttons wrap onto a second line inside `flex-wrap justify-between gap-2`.
   - Change the desktop trailing `<th>` from fixed `w-24` to `w-px whitespace-nowrap` so both buttons fit comfortably on a single line without wrapping.
   - Track `openingIds` alongside `consumingIds` and disable **both** `Open` and `Consume` for `p.id` whenever either `openingIds.includes(p.id)` or `consumingIds.includes(p.id)` is true.
   - *Rationale*: Keeping `Consume` on the right keeps it vertically aligned across rows with and without `Open`; disabling both buttons while either request is in flight avoids racing `open-next` and `consume-next` on single-unit stock.

5. **Label PDF printing and `print_warnings` handling on `ProductsPage`.**
   - Reuse `openPDFForPrint(pdfUrl)` (already used in `ProductDetailPage.tsx` and `QrActionPage.tsx`) for every URL in `res.pdf_urls`.
   - Show any joined `print_warnings` via the floating bottom error alert (`quickConsumeError`) without dismissing the Undo toast.
   - *Rationale*: Keeps label-printing behavior consistent across all screens that can open an item.

6. **Bulk `Open` in `ProductsBulkBar` (`web/src/components/ProductsBulkBar.tsx`, `web/src/pages/ProductsPage.tsx`).**
   - Add `unopenedSelectedCount: number` and `onOpen: () => void` props, add `"open"` to `BulkBusyAction`, and push `Open` (`PackageOpen` icon, neutral slate styling) to the top of `stockItems` when `unopenedSelectedCount > 0`.
   - Implement `handleBulkOpen` mirroring `handleBulkConsume`: call `POST /api/products/{id}/open-next` via `Promise.allSettled` for selected products where `p.unopened_count > 0`, print any returned `pdf_urls`, collect `print_warnings`, retain only failed product IDs on partial failure with a floating bottom error toast, invalidate inventory queries, and display the 8-second batch Undo toast for all succeeded items.

## Risks / Trade-offs

- **Narrow mobile cards with multiple badges plus two buttons** → Wrapping `[Open] [Consume]` in a `ml-auto flex shrink-0 items-center justify-end gap-1.5` container inside the existing `flex-wrap justify-between gap-2` card footer keeps the pair together and flush-right if the footer wraps to a second line.
- **Racing `Open` and `Consume` inline on the same single-unit product** → Disabling both buttons for `p.id` while either inline request is in flight prevents overlapping mutations.
- **Undo toast replacement** → Triggering a second quick action replaces the active Undo toast, matching existing behavior for quick consume.
- **Partial `open-next` failures in bulk mode** → Retaining failed IDs in selection, reporting failure count in the floating error toast, and keeping Undo active for succeeded items matches existing bulk consume semantics.
