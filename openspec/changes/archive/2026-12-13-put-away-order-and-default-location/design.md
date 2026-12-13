# Design

## Context

See `proposal.md` for motivation. Relevant existing implementation points:

- `loadShoppingPutAwayItems` (`internal/api/shopping.go:796-806`) queries `shopping_put_away_items` ordered by `p.name COLLATE NOCASE ASC, pa.item_id ASC`, whereas `handleCommitShoppingCart` inserts `items` and `shopping_put_away_items` and builds batch print jobs / PDF entries sequentially in cart order, causing `pa.item_id` to monotonically match the exact first-printed-first label printout order.
- `ShoppingPage.tsx` (`putAwayGroups`) groups `put_away_items` using an insertion-ordered `Map<number, ...>`, collapsing duplicate `product_id` rows at the product's first appearance.
- `handleTransferPutAwayItems` (`internal/api/shopping.go:1764-1878`) updates `location_id` and reconciles `going_to_freezer` vs `toLoc.IsFreezer`, but skips clearing `due_on_date` when `wasFreezer && !toLoc.IsFreezer` and `non_freezer_due_on_date` is `NULL` or empty.
- `handleCompletePutAway` (`internal/api/shopping.go:1880-1888`) deletes all rows from `shopping_put_away_items` without accepting `item_ids`, reconciling freezer baselines, or returning `print_warnings` / `pdf_urls`.
- `going_to_freezer` defaulting was verified across all four cart entry points (`handleAddShoppingCartItem`, `CartReviewModal`, `ScannerDrawer`, and `internal/api/shopping_list.go`) and already defaults to `default_location.is_freezer`.

## Goals / Non-Goals

**Goals:**
- Align `Put Away` display order with first-printed-first barcode output (`pa.item_id ASC`) while keeping duplicate-product collapsible grouping.
- Allow users to clear a checked subset of `Put Away` items into their default locations via a dynamic **`Default Location`** action without ending the put-away pass, while keeping unchecked **`Done`** returning to `List`.
- Unify freezer-baseline due-date reconciliation and `per_item` label reprinting across `Set Location`, `Default Location`, and `Done`, including properly clearing freezer-only due dates (`non_freezer_due_on_date IS NULL`) when placed into a non-freezer location.

**Non-Goals:**
- Changing cart commit ordering (`details_confirmed ASC, id ASC`) or changing `going_to_freezer` defaults during cart staging (already defaulted to `default_location.is_freezer`).
- Splitting non-adjacent duplicate products in `Put Away` into separate group cards; grouping by `product_id` at first occurrence is retained.

## Decisions

### 1. Order `shopping_put_away_items` by `pa.item_id ASC`
- **Choice**: Change `loadShoppingPutAwayItems` SQL `ORDER BY` from `p.name COLLATE NOCASE ASC, pa.item_id ASC` to `ORDER BY pa.item_id ASC`.
- **Rationale**: `items.id` increments monotonically as `handleCommitShoppingCart` creates items and queues labels/PDFs, so `pa.item_id ASC` guarantees 1:1 parity with first-printed-first label output. Frontend `putAwayGroups` preserves API order via `Map` insertion order while grouping duplicate products at their first occurrence.
- **Alternative considered**: Ordering by `pa.created_at ASC, pa.item_id ASC` or adding a separate print-sequence column. Rejected because `created_at` shares one timestamp `now` across an entire commit, and `pa.item_id` already encodes exact creation/print sequence with zero schema change.

### 2. Shared Put Away placement & freezer-baseline reconciliation helper
- **Choice**: Extract a shared helper on `Server` (e.g., `reconcileAndClearPutAwayItems`) used by both `handleTransferPutAwayItems` (explicit `location_id`) and `handleCompletePutAway` (each item's `p.DefaultLocationID`).
- **Behavior**:
  - For each target `item_id` (deduplicated, preserving request order or `pa.item_id ASC` when clearing all):
    - Load `going_to_freezer` (`wasFreezer`) and `non_freezer_due_on_date` from `shopping_put_away_items`, plus `prev` (`getItemByID`) and `p` (`getProductByID`).
    - Resolve destination `Location` (`toLoc`) from `locMap`.
    - Compute `nextDue := prev.DueOnDate`:
      - `!wasFreezer && toLoc.IsFreezer`: compute via `domain.CalculateTransferDueDate(todayUTC(), existingDue, false, true, p.DefaultDueDaysOnFreeze, p.DefaultDueDaysOnThaw)`.
      - `wasFreezer && !toLoc.IsFreezer`: if `nonFreezeDue.Valid && nonFreezeDue.String != ""`, set `nextDue` to `&nonFreezeDue.String`; otherwise set `nextDue = nil` so a freezer-only expiration date does not leak onto a pantry/fridge item.
    - When transferring (`Set Location`), update `location_id = toLoc.ID, due_on_date = nextDue, updated_at = now`. When placing at default location (`Default Location` / `Done`), update `due_on_date = nextDue, updated_at = now` only if `dueDateChanged(prev.DueOnDate, nextDue)` (avoiding unnecessary writes when due date is unchanged; `items.location_id` is already `p.DefaultLocationID` from commit).
    - Delete the row from `shopping_put_away_items`.
    - If `p.LabelPrintMode == "per_item"` and `dueDateChanged(prev.DueOnDate, nextDue)`, collect the item for batch printing (`s.printBatchToActivePrinters` and `s.browserBatchPDFURLs`) rather than printing one-by-one inside the loop.
  - Publish `put_away_updated` SSE event and `publishInventoryChanged()` when any item was modified.
- **Alternative considered**: Leaving `Done` as a raw `DELETE FROM shopping_put_away_items` without reconciliation. Rejected because `going_to_freezer` can differ from `default_location.is_freezer` (e.g., user overrides the freezer checkbox during cart review and later taps `Done` or `Default Location`).

### 3. Backward-compatible `POST /api/shopping/put-away/done` contract
- **Choice**: Extend `handleCompletePutAway` to optionally decode JSON `{ "item_ids": []int64 }`. Empty body (`io.EOF`) or empty `item_ids` selects all current rows from `shopping_put_away_items ORDER BY pa.item_id ASC`. Non-empty `item_ids` places only those items. Return `{ "shopping", "placed", "remaining", "print_warnings", "pdf_urls" }`.
- **Rationale**: Existing callers (including tests sending `nil` body) remain 100% compatible while enabling selective default-location clearing and surfacing reprint PDFs/warnings.

### 4. Dynamic `Done` / `Default Location` UI & selective `Reprint Labels` order
- **Choice**:
  - Add `ShoppingPutAwayDoneResponse` in `web/src/api.ts`.
  - In `web/src/pages/ShoppingPage.tsx`, derive `hasPutAwaySelection = selectedPutAwayIds.length > 0`. On both the desktop Put Away toolbar and the mobile 50/50 bottom dock, render the right-hand emerald button label as **`Default Location`** when `hasPutAwaySelection` is true and **`Done`** when false.
  - Clicking **`Default Location`** calls `POST /api/shopping/put-away/done` with `{ item_ids: selectedPutAwayIds }`, updates shopping state, invalidates inventory queries, sets `printWarnings` and opens any `pdf_urls`, shows toast `Placed ${res.placed} item(s) in default location.`, and stays on `Put Away` (naturally showing the empty state if all remaining items were cleared).
  - Clicking **`Done`** (0 checked) calls `POST /api/shopping/put-away/done` without `item_ids`, updates shopping state, invalidates inventory queries, sets `printWarnings` and opens any `pdf_urls`, and navigates to `List`.
  - For **`Reprint Labels`** when items are checked, filter `putAwayItems` in display order (`putAwayItems.filter(i => selectedSet.has(i.item_id)).map(i => i.item_id)`) instead of using click-selection order `selectedPutAwayIds`, so selective reprints also match label print order.

## Risks / Trade-offs

- [Empty-body `POST /api/shopping/put-away/done` decoding] → Explicitly check `r.Body == nil` or `errors.Is(err, io.EOF)` so empty-body `POST` requests continue to mean "complete all put-away items" while malformed JSON still returns `400`.
- [Reconciling `wasFreezer && !toLoc.IsFreezer` clears `due_on_date` when `non_freezer_due_on_date` is `NULL`] → Intentional fix for products with `default_due_days_on_freeze` only; documented in spec scenarios and covered by unit tests.
- [All-items-checked `Default Location` stays on `Put Away` instead of jumping to `List`] → Matches `Set Location` behavior and avoids surprising navigation when clearing items via `Default Location`; the empty state provides a one-tap `Back to List` button.
