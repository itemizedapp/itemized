# Design

## Context

On `/shopping` (`web/src/pages/ShoppingPage.tsx`), `List` cards currently render a text-labeled `Hide for now` button (`EyeOff` + `<span className="hidden sm:inline">Hide for now</span>`) in the top-right header, whereas `In Cart` cards (`Needs Details` and `Ready`) render a compact icon-only `Trash2` button (`rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10`). Meanwhile, the backend already supports removing manual shopping-list pins via `DELETE /api/shopping-list/{id}` (`handleRemoveShoppingListProduct` in `internal/api/shopping_list.go`), and `ShoppingListItemView` in `GET /api/shopping` already returns `manually_added_to_shopping_list`, `minimum_value`, and `in_stock_count`. See `proposal.md` for motivation and `specs/shopping-mode/spec.md` for behavioral requirements.

## Goals / Non-Goals

**Goals:**
- Allow users to remove eligible manually added items directly from `List` tab cards without leaving `/shopping`.
- Align `List` card top-right icon buttons visually and structurally with `In Cart` card delete buttons.
- Reuse the existing `DELETE /api/shopping-list/{id}` API contract and SSE broadcast path (`"shopping_updated"`).

**Non-Goals:**
- Adding a confirmation modal before removing a manual shopping-list pin (consistent with `In Cart` card deletion and Inventory bulk `Remove from List`, which act immediately).
- Allowing deletion of low-stock items from `List` (low-stock items belong to the list automatically until restocked or minimum stock is changed; `Hide for now` covers temporary dismissal).
- Modifying Go API endpoints, database schema, or `ShoppingState` response shapes.

## Decisions

### 1. Eligibility rule matches Inventory bulk `isRemovableManual`
A `ShoppingListItemView` on `List` shows the delete button only when:
```ts
const isLowStock =
  item.minimum_value != null && item.in_stock_count < item.minimum_value;
const canRemoveFromList = item.manually_added_to_shopping_list && !isLowStock;
```
**Rationale:** Matches `isRemovableManual` in `web/src/pages/ProductsPage.tsx` so Shopping and Inventory agree on which items can be removed. If an item is manually pinned *and* currently low stock, `DELETE /api/shopping-list/{id}` clears the manual flag but returns `still_on_list: true` because it remains below minimum stock; hiding the delete icon up front prevents a confusing no-op removal in the UI. Note that if a manually added non-low-stock item is already staged in `In Cart` (`in_cart_quantity > 0`), `canRemoveFromList` remains `true`, and clicking delete invokes `DELETE /api/shopping-list/{id}` which removes both the manual flag and its `shopping_cart_items` rows.

**Alternative considered:** Showing the delete icon whenever `manually_added_to_shopping_list` is true regardless of stock, or adding a new endpoint that only clears `manually_added_to_shopping_list` without touching `shopping_cart_items`. Rejected because leaving an item visibly on the list after clicking a trash icon feels broken, and `DELETE /api/shopping-list/{id}` is the established contract used by `ProductsPage.tsx` and Home Assistant.

### 2. Cohesive icon-only top-right action cluster
Replace the text-labeled `Hide for now` button on `List` cards with a `<div className="flex shrink-0 items-center gap-1">` containing two icon-only `<button type="button">` controls:
- **Hide (`EyeOff`)**: `className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"`, `<EyeOff className="h-4 w-4" />`, `aria-label={`Hide ${item.name} for now`}`, `title="Hide for now"`.
- **Remove (`Trash2`, conditional on `canRemoveFromList`)**: `className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 disabled:opacity-50"`, `<Trash2 className="h-4 w-4" />`, `aria-label={`Remove ${item.name} from list`}`, `title="Remove from list"`, `disabled={removingProductId === item.product_id}`.

Also add `title="Remove from cart"` to both `In Cart` card delete buttons (`Needs Details` and `Ready`) so every top-right card icon button across `/shopping` shares `p-1`, `h-4 w-4`, `text-slate-400`, `aria-label`, and `title`.

**Rationale:** Dropping the `sm:inline` text label on `Hide for now` ensures both icons sit cleanly together without wrapping long product titles on mobile or tablet widths and keeps `List` and `In Cart` card headers visually uniform. Existing tests locate the Hide button via accessible name (`/Hide Whole Milk for now/i`), which `aria-label` preserves.

### 3. Request lifecycle, cache invalidation, and concurrency fallback
Add `removingProductId` state (`number | null`) in `ShoppingPage` to prevent duplicate `DELETE /api/shopping-list/${item.product_id}` submissions for the same item while in flight. On response (`ShoppingListDeleteResponse`):
- If `res.still_on_list`, call `showStatusNotice(`${item.name} stayed on the list because stock is below its minimum.`)`.
- Otherwise, call `showStatusNotice(`Removed ${item.name} from shopping list.`)`.
- Invalidate `["shopping"]`, `["shopping-list"]`, and call `invalidateInventoryQueries(qc)` so list, cart, sidebar counts, and product views stay synchronized immediately (in addition to the server's `"shopping_updated"` SSE broadcast).
- On error, surface via `setPageError`.

## Risks / Trade-offs

- **Loss of visible "Hide for now" text on desktop `List` cards** → Preserving `aria-label="Hide <name> for now"` and `title="Hide for now"` keeps hover tooltips and screen-reader labels intact while matching the icon-only top-right pattern of `In Cart`.
- **Removing a manually added item that also has staged `In Cart` units clears those cart rows** → This is the existing behavior of `DELETE /api/shopping-list/{id}`; if a user only wants to tuck an item away temporarily without touching the cart, the adjacent `EyeOff` (`Hide for now`) icon remains available.
