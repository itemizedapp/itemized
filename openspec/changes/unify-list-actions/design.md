# Design

## Context

`web/src/pages/ProductsPage.tsx` renders five list views (`In Stock`, `Due Soon`, `Overdue`, `All Items`, and `Shopping List`), plus filtered category/location subsets. Currently, `ProductsPage` branches into two distinct UI implementations for `isShoppingList` vs. inventory lists—with divergent checkbox semantics, mobile-vs-desktop selection availability, inline action placement, and bulk action availability. Meanwhile, `web/src/components/Layout.tsx` already provides `useMobileDock()` to swap the mobile bottom navigation bar (`< lg` / `< 1024px`) for contextual actions, currently used by `ShoppingPage.tsx`.

All required mutations already exist on the Go API (`POST /api/products/{id}/consume-next`, `PATCH /api/items/{id}`, `PUT /api/shopping-list/{id}`, `POST /api/shopping-list`, `DELETE /api/shopping-list/{id}`, `POST /api/products/merge`, `POST /api/products/reclassify/*`, and `DELETE /api/products/{id}`), so this change is strictly a frontend UX and component architecture unification.

## Goals / Non-Goals

**Goals:**
- Unify checkbox semantics (selection only) and mobile card structure (top-right checkbox, stock badge in metadata row, card-click navigation ignoring interactive targets) across every list view.
- Separate fast 1-tap inline quick actions (`Consume` on inventory lists, `Mark Bought` on Shopping List, gated by `quick_actions_enabled`) from multi-item and secondary/destructive actions in a cohesive bulk bar.
- Prevent bulk-bar clutter on desktop (`>= 1024px`) and mobile/tablet (`< 1024px`) via a primary workflow slot + `More` overflow menu/sheet, using `Layout.tsx`'s bottom navigation dock takeover on `< 1024px`.
- Support batch `Mark Bought`, `Consume` (with batch Undo), `Add to Shopping List`, `Remove from List`, `Merge`, `Reclassify`, and `Delete Product` without changing backend endpoints or database schema.

**Non-Goals:**
- Changing `/search`, desktop Quick Search, `/products/:id`, `Scan / Action` (`Purchase` mode), or Shopping Mode (`/shopping`, `/shopping/:id`) behavior.
- Adding new backend batch endpoints; per-item `Promise.allSettled` calls match existing `handleBulkDelete` semantics and isolate partial failures cleanly.
- Exposing selection or bulk actions on the `"Ready to put away"` queue in `ShoppingListPendingSection.tsx` (its row-level Qty/Save, Undo, and Put Away controls stay focused on pending items).

## Decisions

### 1. Shared Selection Projection Across `Product` and `ShoppingListItem`
Because `ShoppingListItem extends Product` in `web/src/api.ts`, `ProductsPage` can treat both list modes uniformly for selection and bulk operations:
- Compute `visibleItems: Product[]` (`activeShoppingItems` when `isShoppingList`, otherwise `products`).
- Keep a single `selectedIds: number[]`, `activeSelectedIds`, `activeSelectedItems`, `allSelected`, and `someSelected` derived from `visibleItems`, clearing selection whenever `queryStr` changes.
- **Alternative considered:** Separate `shoppingSelectedIds` and `productSelectedIds` state. Rejected because `ShoppingListItem` already carries `id`, `name`, `in_stock_count`, `manually_added_to_shopping_list`, `low_stock`, and `on_shopping_list`, so one projection removes duplication and lets `Merge`, `Reclassify`, `Consume`, `Mark Bought`, and `Delete Product` work identically on both views.

### 2. Extracted `ProductsBulkBar` Component with Two-Tier Action Hierarchy
Extract bulk action rendering into a dedicated `web/src/components/ProductsBulkBar.tsx` component to keep `ProductsPage.tsx` (currently >2,100 lines) maintainable.

Action visibility and hierarchy:
- **Primary bar actions** (always directly accessible):
  - On inventory lists: `Consume` (enabled when any selected item has `in_stock_count > 0`) and `Mark Bought` (desktop shows both; mobile dock shows `Consume` when at least one selected item is in stock, automatically promoting `Mark Bought` to the primary slot when zero selected items are in stock).
  - On Shopping List: `Mark Bought` (primary on both desktop and mobile dock) and `Remove from List` (shown as secondary primary button on desktop when at least one selected item is removable manual `manually_added_to_shopping_list && !low_stock`; always accessible in `More` on mobile).
- **`More` overflow menu (desktop upward popover) / upward action sheet (mobile `< 1024px`)**:
  - Mobile-only header action: `Select all (N)` / `Deselect all` so mobile users have the same select-all capability as the desktop table header without adding toolbar clutter.
  - Contextual workflow items not already in the primary mobile/desktop slot: `Consume` (when in Shopping List or hidden from primary), `Mark Bought` (when not in mobile primary slot), `Add to Shopping List` (shown when any selected item is not `manually_added_to_shopping_list`), `Remove from List` (shown when any selected item is removable manual).
  - Catalog maintenance: `Merge` (when `selectedCount >= 2`), `Reclassify` (when `llmEnabled`).
  - Separated destructive divider + `Delete Product` in rose styling (triggers existing confirmation prompt).
- **Dismissal**: Clicking outside, pressing `Escape`, or completing/clearing selection closes the `More` popover/sheet.
- **Alternative considered:** Rendering all 6–7 buttons inline in a wrapping horizontal pill. Rejected because it overflows mobile widths, wraps awkwardly, and puts `Remove from List` right next to catalog-destructive `Delete Product`.

### 3. Flexible `mobileDock` Container in `Layout.tsx`
In `web/src/components/Layout.tsx`, `<nav aria-label="Mobile navigation">` currently hardcodes `mobileDock ? "grid-cols-2" : "grid-cols-3"` for Shopping Mode's two-button dock.
- Change `Layout.tsx` so custom `mobileDock` renders inside `grid-cols-1` (or `flex`) while the default navigation keeps `grid-cols-3`.
- Update `web/src/pages/ShoppingPage.tsx` to wrap its two dock buttons in `<div className="grid h-full w-full grid-cols-2">...</div>` so Shopping Mode's visual layout is 100% preserved.
- `ProductsBulkBar` registers its 3-zone mobile dock (`Clear + N selected`, `Primary CTA`, `More ^`) via `useMobileDock()` whenever `selectedCount > 0`, and clears `setMobileDock(null)` on unmount or when `selectedCount === 0`.
- **Breakpoint alignment:** `Layout.tsx` hides the mobile bottom nav at `lg:` (`>= 1024px`), so `ProductsBulkBar` renders its floating sticky bar with `hidden lg:flex` and uses `useMobileDock()` for `< 1024px`. This guarantees exactly one bulk bar is visible at every viewport width (including tablets `768px–1023px` where the desktop table is shown alongside the bottom nav).
- **Alternative considered:** Keeping a floating bulk pill above the mobile bottom dock (`bottom-[calc(4.5rem+env(safe-area-inset-bottom))]`). Rejected because stacking a floating bulk bar over the bottom nav wastes vertical space on small phones and collides with status/undo toasts.

### 4. Batch Execution, Toast Coordination, and Partial Failure Handling
- **Bulk `Consume`**:
  - Filters selected items to `in_stock_count > 0`, calls `POST /api/products/{id}/consume-next` via `Promise.allSettled`.
  - Updates `undoToast` to hold `itemIds: number[]` instead of a single `itemId: number` so `Undo` calls `PATCH /api/items/{id} { consumed_on_date: null }` across all items created by the batch.
  - Message format: single item preserves `"Consumed 1 <Name> from <Location>"`; multiple items shows `"Consumed <N> items"`.
- **Bulk & Inline `Mark Bought`**:
  - Calls `PUT /api/shopping-list/{id}` with `{"checked": true}` via `Promise.allSettled`.
  - On Shopping List, items move immediately to `"Ready to put away"`.
  - On non-shopping-list views, displays a bottom status toast (`"Marked <N> item(s) bought — ready to put away"`) with a `"View"` link to `/?status=shopping_list` and dismiss button.
- **Bulk `Add to Shopping List` & `Remove from List`**:
  - `Add to Shopping List` calls `POST /api/shopping-list` with `{"product_id": id}` for selected items not already manually pinned, showing a confirmation toast (`"Added <N> item(s) to Shopping List"` with `"View"` link when outside Shopping List).
  - `Remove from List` targets selected removable manual items (`manually_added_to_shopping_list && !low_stock`, or `reason === "manual" && !low_stock` on Shopping List), calls `DELETE /api/shopping-list/{id}`, and if the user had also selected low-stock items, shows a clear notice (e.g., `"Removed <M> manual item(s); <K> low-stock item(s) stayed on the list"`).
- **Partial failure handling**: Matches `handleBulkDelete`—any rejected product IDs remain selected while succeeded IDs are cleared, `invalidateInventoryQueries(qc)` refreshes counts/lists, and `bulkError` displays the failure count.
- **Toast & dock coordination**: Because clearing selection on success restores the default mobile bottom dock, toasts positioned at `bottom-[calc(4.5rem+env(safe-area-inset-bottom))]` on `< lg` sit cleanly above the dock.

### 5. Unified Mobile Card Layout & Desktop Table Parity
- Both inventory lists and the Shopping List render mobile cards using a `<div onClick={...}>` container with the same interactive-target guard as desktop table rows (`target?.closest("a, button, input, label")`), top-right selection checkbox, `{in_stock_count} in stock` pill in the badge row, and optional footer inline button (`Consume` when `in_stock_count > 0` on inventory lists; `Mark Bought` on Shopping List) only when `quickActionsEnabled` is `true`.
- Desktop tables on both inventory lists and the Shopping List include the header select-all checkbox and conditionally render the trailing `Actions` column only when `quickActionsEnabled` is `true` (removing the always-on `Remove` column from Shopping List).

## Risks / Trade-offs

- **Multiple parallel requests for large selections** → Acceptable for typical household batch sizes (1–20 items) and consistent with `handleBulkDelete`; `Promise.allSettled` ensures partial failures keep only failed items selected without hiding what succeeded.
- **Shopping Mode mobile dock regression** → Wrapping `ShoppingPage.tsx`'s two buttons inside a `grid grid-cols-2` container preserves existing layout; verified by updating/checking `Layout.test.tsx` and `ShoppingPage.test.tsx`.
- **Keyboard & touch accessibility for the `More` sheet/popover** → Must support `Escape` key dismissal, backdrop/outside-click dismissal, accessible `aria-expanded` / `role="dialog"` or `role="menu"` semantics, and safe-area bottom padding on iOS PWAs.
- **Breaking existing Shopping List checkbox tests** → Existing tests in `ProductsPage.test.tsx` that click the checkbox to immediately trigger `PUT /api/shopping-list/{id}` will be updated to verify multi-select behavior plus inline `Mark Bought` and bulk `Mark Bought` / `Remove from List` flows.
