# Design

## Context

See `proposal.md` for motivation and scope (GitHub issue #81). Today, due-date configuration is stored on `products` via five columns (`default_due_days`, `default_due_days_on_open`, `default_due_days_on_freeze`, `default_due_days_on_thaw`, `use_average_for_due_date`) and rendered on `ProductFormPage.tsx` as a flat 4-column input row plus a separate rolling-average checkbox placed two rows away below `Minimum Stock` and `Label Print Mode`. Meanwhile, purchase, cart, item-edit, detail, QR, integration, label, and notification flows assume every product wants due-date UI and calculation.

## Goals / Non-Goals

**Goals:**
- Support per-product opt-out of due dates via a backwards-compatible, non-destructive `disable_due_date` flag.
- Suppress due-date auto-calculation, exposure, labels, and expiration notifications everywhere when a product has `disable_due_date = true`, without deleting stored product settings or legacy item dates.
- Reorganize `ProductFormPage.tsx` into a single **Due Date Tracking** card with a master toggle, 3-way purchase default mode, and collapsible lifecycle overrides (plus a compact inline variant in `PurchaseItemForm.tsx`).
- Hide due-date inputs, metadata tiles, table columns, and badges cleanly across product workflows when disabled.

**Non-Goals:**
- Category-level default `disable_due_date` inheritance (kept strictly per-product in this change).
- Deleting or clearing existing `items.due_on_date` rows or saved `default_due_days*` rules when disabling due dates.
- Changing how `Open` tracking works — items can still be marked opened and display `Opened YYYY-MM-DD` badges even when due dates are disabled.
- Changing global `due_date_average_count` settings behavior.

## Decisions

### 1. Inverted boolean schema & JSON field: `disable_due_date`
- Add `disable_due_date INTEGER NOT NULL DEFAULT 0` to `products` in `internal/db/migrations/025_disable_due_date.sql`.
- Expose `DisableDueDate bool \`json:"disable_due_date"\`` on `Product` and product input payloads (`productInput`, `new_product` in `workflows.go` and `shopping.go`).
- **Why inverted (`disable_due_date`) over `track_due_dates`?** In Go, an omitted boolean field decodes to `false`. With `disable_due_date` defaulting to `false`, every existing API caller, Home Assistant integration, and script automatically keeps due dates enabled without needing to send a new field. In the UI, the user-facing toggle uses positive framing (**Track due dates**, checked = `!disable_due_date`).
- **Alternative considered:** Pointer `*bool` `track_due_dates` defaulting to `true` when `nil`. Rejected because it requires custom nil-handling everywhere while `disable_due_date bool` matches existing opt-in flags on `products` (`use_item_names`, `use_item_measurements`, `use_average_for_due_date`).

### 2. Non-destructive suppression contract across backend, labels, and notifications
When `products.disable_due_date` is `1` (`true`), all stored configuration (`default_due_days*`, `use_average_for_due_date`) and any existing `items.due_on_date` remain intact in SQLite, while runtime behavior suppresses due dates consistently:

| Layer / File | Suppression behavior when `disable_due_date = true` |
|---|---|
| `internal/api/catalog.go` | Load/persist `disable_due_date` in `Product` reads, `handleCreateProduct`, `handleUpdateProduct`. In catalog stats (`attachProductStats`), skip `next_due_on_date`, `due_soon`, and `overdue` (so `NextDueOnDate = nil`, `DueSoon = false`, `Overdue = false`) and skip `CalculatedDueDays`. Order stats query by `CASE WHEN p.disable_due_date != 0 OR i.due_on_date IS NULL OR i.due_on_date = '' THEN 1 ELSE 0 END ASC` so `next_location_name` / `next_item_id` remain deterministic FIFO. |
| `internal/api/items.go` | `computeProductDueDate` returns `nil`. `handleOpenItem` and bulk `open` skip `CalculateOpenDueDate` (and reprints). `transferItem` skips `CalculateTransferDueDate`. Bulk `update` skips freeze/thaw recalculation (and reprints) when `location_id` changes without explicit `due_on_date`. Label builders omit `DueOnDate` (`""`) when the product has `disable_due_date = true`. In `handleListItems` (`GET /api/items`), select `p.disable_due_date`, add `p.disable_due_date = 0` to `due_after`/`due_before` filters, emit `DueOnDate: nil`, and sort disabled-product items after dated items via `CASE WHEN p.disable_due_date != 0 OR i.due_on_date IS NULL OR i.due_on_date = '' THEN 1 ELSE 0 END`. |
| `internal/api/workflows.go` | `handlePurchaseWorkflow` persists `disable_due_date` for `new_product`, skips auto-due calculation when `p.DisableDueDate` is `true`, and `handleTransferWorkflow` skips freeze/thaw due calculation. Label builders omit `DueOnDate` when `p.DisableDueDate` is `true`. |
| `internal/api/shopping.go` | Persist `disable_due_date` in `new_product` (`POST /api/shopping/cart`), include `disable_due_date` on shopping list/cart response structs, return `CalculatedDueDays = nil` and `EffectiveDueOnDate = nil` when `disable_due_date = true`, skip `computeCartItemEffectiveDueDate` during `commit`, and skip freeze/thaw recalculation in put-away. |
| `internal/api/shopping_list.go` | Ensure shopping list item queries/new-item handling skip auto due-date calculation if `disable_due_date = true`. |
| `internal/api/resolve.go` & `summary.go` | Automatically inherit suppressed `NextDueOnDate = nil` from `Product`. |
| `internal/notify/scheduler.go` | Select `p.disable_due_date` (or join `products`) in the daily digest item query; still increment `p.inStock` for shopping-list digests, but skip updating `nextDue`, `overdueByKey`, and `dueSoonByKey` when `disable_due_date` is set. |

- **Note on explicit `due_on_date` in `POST /api/items` / `PATCH /api/items/:id`:** We do not reject an explicit `due_on_date` with 422 (non-destructive / backwards compatible), while UI surfaces stop sending it and all auto-calculation/exposure/digest/label surfaces suppress it.

### 3. Product Form reorganization (Option A)
In `web/src/pages/ProductFormPage.tsx`, group all due-date controls into a single bordered **Due Date Tracking** card:
- Derive local UI state `dueMode: "rolling" | "fixed" | "manual"` and `trackDueDates: boolean` (`!p.disable_due_date`):
  - On create: `trackDueDates = true`, `dueMode = "rolling"`, `lifecycleOpen = false`.
  - On edit load: `trackDueDates = !p.disable_due_date`; `dueMode = p.use_average_for_due_date ? "rolling" : p.default_due_days != null ? "fixed" : "manual"`; `lifecycleOpen = p.default_due_days_on_open != null || p.default_due_days_on_freeze != null || p.default_due_days_on_thaw != null`.
- When `trackDueDates` is `false`:
  - Render only the header row with the toggle and one muted helper line (`Disabled — due date fields, labels, and expiration reminders are hidden for this product.`).
  - On submit, send `disable_due_date: true` while still preserving `use_average_for_due_date`, `default_due_days`, `default_due_days_on_open`, `default_due_days_on_freeze`, and `default_due_days_on_thaw` from current state so toggling off and back on never wipes configuration.
- When `trackDueDates` is `true`:
  - Render a 3-way segmented radio/button group (`Rolling average` | `Fixed days` | `Manual`).
  - Only show the `Due Days` numeric input when `dueMode === "fixed"`.
  - Render a collapsible **Lifecycle rules (On Open, Freeze, Thaw)** button displaying a concise summary (e.g., `None set` when empty, or compact active values when collapsed). Expanding reveals the 3-column row (`On Open (days)`, `On Freeze (days)`, `On Thaw (days)`).
- **Mapping on submit:**
  - `dueMode === "rolling"` -> `use_average_for_due_date: true`, `default_due_days: null` (or keep preserved value only when untouched if needed; keeping `null` matches existing `ProductFormPage` behavior).
  - `dueMode === "fixed"` -> `use_average_for_due_date: false`, `default_due_days: dueDays ? Number(dueDays) : null`.
  - `dueMode === "manual"` -> `use_average_for_due_date: false`, `default_due_days: null`.
- **Alternatives considered:**
  - Single 4-way selector (`None | Rolling avg | Fixed | Manual`): rejected because it is less obvious that `None` hides due-date UI across the entire workflow (vs. just "no purchase default").
  - Toggle + always-visible flat lifecycle row: rejected because most products do not configure open/freeze/thaw overrides.

### 4. Compact inline creation & workflow UI suppression
- **`web/src/components/shopping/PurchaseItemForm.tsx`**:
  - Add optional props `disableDueDate?: boolean` (for existing products), `newProdTrackDueDates?: boolean` + `onNewProdTrackDueDatesChange`, and `newProdDueMode?: "rolling" | "fixed" | "manual"` + `onNewProdDueModeChange` (with sensible defaults so existing callers remain compatible).
  - In `creatingNew` mode: render `Track due dates` inline **without** a bordered container wrapper, with the compact 3-way selector (`Rolling avg` | `Fixed` | `Manual`) and optional `Due Days` input sitting inline beside the checkbox when checked (wrapping cleanly on narrow screens), so `Track due dates` aligns visually on the same left edge as the adjacent unboxed `Variable measurement per item` checkbox above the boxed collapsible `Product Measurement (Optional)` disclosure. The full bordered **Due Date Tracking** card remains on `ProductFormPage.tsx`.
  - Compute `showDueDateInput = creatingNew ? newProdTrackDueDates : !disableDueDate`. When `false`, omit the `Due Date` input and adjust the core grid column count (`sm:grid-cols-3` / `sm:grid-cols-2` depending on `printersEnabled`).
  - When `disableDueDate` is `true` in `destination === "cart"`, keep `Going to freezer` for placement and show placement-only helper text (`Marks this item for freezer storage at checkout.`) without referencing freeze due days.
- **`web/src/components/ScannerDrawer.tsx`**:
  - Track `newProdTrackDueDates` (default `true`) and `newProdDueMode` (default `"rolling"`), reset in `resetSubState`.
  - Pass `disableDueDate={Boolean(purchaseProduct?.disable_due_date)}` for existing products, omit `due_on_date` when disabled, and pass `disable_due_date: !newProdTrackDueDates` in `new_product`.
  - Skip pre-populating `purchaseDueDate` when the selected product has `disable_due_date = true`.
- **`web/src/components/products/AddItemModal.tsx`**:
  - Pass `disableDueDate={Boolean(product.disable_due_date)}`, skip computing initial `dueOn`, and omit `due_on_date` from the purchase payload when `product.disable_due_date` is `true`.
- **`web/src/components/shopping/CartReviewModal.tsx`**:
  - Pass `disableDueDate` from the active cart/list item, skip computing `dueOn`, and omit `due_on_date` (or send `null`) when disabled.
- **`web/src/components/products/ItemEditModal.tsx`**:
  - Accept optional `disableDueDate?: boolean` (passed from `ProductDetailPage.tsx`). When `true`, omit the `Due Date` input and switch the date grid from `sm:grid-cols-3` to `sm:grid-cols-2` (`Purchased Date` and `Opened Date`).
- **`web/src/pages/ProductDetailPage.tsx`**:
  - Compute `showDueDate = !product.disable_due_date`.
  - Metadata grid: `tileCount = 2 + (showDueDate ? 1 : 0) + (printersEnabled ? 1 : 0) + (productMeas ? 1 : 0)` and omit the `Default Due Days` tile when `!showDueDate`.
  - Desktop `Items in Stock` table: omit `<th>Due</th>` and its `<td>` when `!showDueDate`; when `!showDueDate && it.opened_on_date`, render the `Opened YYYY-MM-DD` badge inline inside the `Item / Variant` cell.
  - Mobile cards: guard `Due` / `Overdue` badge rendering with `showDueDate && it.due_on_date`, while continuing to render `Opened YYYY-MM-DD` when set.
- **`web/src/pages/QrActionPage.tsx`**:
  - When `product.disable_due_date` is `true`, skip setting `due_on_date` in `handleQuickAdd`, suppress due-date badges on item rows, and omit `· Due ...` text from the `Consume Next` summary.
- **`web/src/pages/ProductsPage.tsx`**:
  - Already relies on `p.next_due_on_date`, `p.overdue`, and `p.due_soon` from the catalog API; once suppressed server-side, inventory cards/table rows automatically hide due/overdue indicators for disabled products.

## Risks / Trade-offs

- **Legacy stored `due_on_date` after toggling off:** Existing items may retain a `due_on_date` in SQLite so toggling back on restores them cleanly. **Mitigation:** Explicitly suppress due dates in catalog stats, `GET /api/items`, label generation, push digests, and UI rendering whenever `products.disable_due_date = 1`.
- **Two-column vs. three-column modal grids when hiding `Due Date`:** Responsive grids on mobile/desktop could look uneven if `grid-cols` classes stay hardcoded. **Mitigation:** Compute grid column counts dynamically from visibility flags (`showDueDate`, `printersEnabled`), matching the existing `printersEnabled` pattern.
- **Label reprints on transfer/open:** Transferring a disabled product's item between freezer and non-freezer must not trigger due-date recalculation or spurious reprints. **Mitigation:** Guard every `CalculateOpenDueDate` and `CalculateTransferDueDate` callsite with `!product.DisableDueDate` and cover with API tests.
- **Re-editing a disabled product preserving rules:** Nulling out `default_due_days` on save when `trackDueDates` is off would break non-destructive behavior. **Mitigation:** Keep `dueMode`, `dueDays`, `openDays`, `freezeDays`, `thawDays` untouched in state and submit them when saving even while `trackDueDates` is `false`.

## Migration Plan

1. Add `internal/db/migrations/025_disable_due_date.sql`:
   ```sql
   ALTER TABLE products ADD COLUMN disable_due_date INTEGER NOT NULL DEFAULT 0;
   ```
2. Existing rows automatically receive `disable_due_date = 0` with zero backfill required.
3. Rollback is safe at runtime (toggling `Track due dates` back ON restores prior rules immediately). No destructive schema changes are introduced.
