# Design

## Context

See [proposal.md](proposal.md) for motivation and [specs/shopping-mode/spec.md](specs/shopping-mode/spec.md) and [specs/shopping-list-auto-clear/spec.md](specs/shopping-list-auto-clear/spec.md) for requirements.

Currently, `products` stores only `minimum_value` and the boolean `manually_added_to_shopping_list`. Both `GET /api/shopping` (`loadShoppingState` in `internal/api/shopping.go`) and `/api/shopping-list` (`shoppingListBaseNeed` in `internal/api/shopping_list.go`) compute `needed_quantity` dynamically from `max(0, minimum_value - in_stock_count)` or `1` when manually added. There is no persisted quantity override and no endpoint to adjust `needed_quantity` on a list item.

In `web/src/pages/ShoppingPage.tsx`, `List` cards display a static `Need N` badge (hidden once `captured`), and manually added non-low-stock cards show a `Trash2` (`Remove from list`) icon next to `EyeOff` (`Hide for now`) in the top-right header, while `In Cart` `Ready` cards use a bordered `[- N +]` quantity stepper.

## Goals / Non-Goals

**Goals:**
- Persist an optional target replenishment quantity per product without altering `minimum_value` or requiring changes to `shopping_cart_items`.
- Keep `needed_quantity`, `min_needed_quantity`, and clearing semantics consistent across `/shopping`, `/api/shopping`, `/api/shopping-list`, `/api/workflows/purchase`, `/api/items`, and `POST /api/products/{id}/toggle-shopping-list`.
- Reuse the `In Cart` bordered stepper pattern on `List` cards (including captured cards) and unify the top-right header to a single aligned `Hide for now` action.

**Non-Goals:**
- Supporting partial-trip remainder tracking (decrementing `shopping_list_quantity` on partial purchases across multiple stores).
- Editing `shopping_list_quantity` from the inline `+ Add to List` UI bar, Product Detail page, or Inventory bulk action bar (API callers may pass `quantity` to `POST /api/shopping-list`, while UI surfaces stay simple and adjust on the `List` card).
- Changing how `In Cart` or `Put Away` steppers work.

## Decisions

### 1. Store nullable target quantity `shopping_list_quantity` on `products` (Option A)
- **Choice**: Add `shopping_list_quantity INTEGER CHECK (shopping_list_quantity IS NULL OR shopping_list_quantity >= 1)` to `products` in `internal/db/migrations/014_shopping_list_quantity.sql`. Compute:
  - `shortage = max(0, minimum_value - in_stock_count)` (`0` when not low stock).
  - `min_needed_quantity = shortage`.
  - When on the shopping list (`manually_added_to_shopping_list || shortage > 0`):
    - If `shopping_list_quantity != nil`: `needed_quantity = max(shortage, *shopping_list_quantity)`
    - Else if `manually_added_to_shopping_list`: `needed_quantity = max(shortage, 1)`
    - Else: `needed_quantity = shortage`
- **Clearing semantics**: Clear `shopping_list_quantity = NULL` alongside `manually_added_to_shopping_list = 0` on any purchase/commit (`POST /api/shopping/cart/commit`, `POST /api/workflows/purchase`, `POST /api/items`, `POST /api/shopping-list/{id}/put-away`), `DELETE /api/shopping-list/{id}`, `POST /api/products/{id}/toggle-shopping-list` (when toggling off), or when a low-stock product is lowered back down to `shortage`.
- **Alternatives considered**:
  - *Target quantity decremented on partial purchase (Option B)*: Would keep remaining units on the list after committing fewer units than requested, conflicting with the existing `shopping-list-auto-clear` rule that commits clear manual list flags and creating surprise remainders when a shopper chooses to buy fewer units.
  - *Extra delta column (`shortage + extra`)*: If stock drops while an item is on the list, an extra delta would silently inflate the total (e.g., wanting 4 total becomes 5 when 1 item is consumed), whereas a target quantity keeps the target at `max(shortage, 4)`.

### 2. Dedicated `PATCH /api/shopping/list/{productId}` endpoint returning `ShoppingState`
- **Choice**: Add `PATCH /api/shopping/list/{productId}` (accepting `{ "needed_quantity": N }`, supporting `?store_layout_id=` like other `/api/shopping/*` mutations) rather than overloading `PUT /api/shopping-list/{id}`.
- **Rationale**: `PUT /api/shopping-list/{id}` is the Home Assistant / integration check-off endpoint that writes to `shopping_cart_items` (`checked: true/false`). Keeping list-need adjustments on `PATCH /api/shopping/list/{productId}` avoids mixing cart staging with list target quantity, validates the live `shortage` floor and `maxBatchQuantity (500)` inside a transaction, broadcasts `shopping_updated` on `/api/shopping/events`, and returns `{ "shopping": ShoppingState, "removed": bool }` for immediate UI update (matching `PATCH /api/shopping/cart/{cartItemId}`).
- **Floor & zero handling**:
  - If `N < shortage` or `N > 500`, respond with HTTP `422` without mutating rows.
  - If `N == 0` (valid only when `shortage == 0`), clear `manually_added_to_shopping_list = 0`, `shopping_list_quantity = NULL`, and delete staged `shopping_cart_items` rows for `productId`, returning `removed: true`.
  - If `shortage > 0 && N == shortage`, store `shopping_list_quantity = NULL` so no stale override remains; otherwise store `shopping_list_quantity = N` (without flipping `manually_added_to_shopping_list` on purely low-stock items).
- **Integration parity**: `POST /api/shopping-list` optionally accepts `quantity` (`1..500`), setting `shopping_list_quantity` when provided; `GET /api/shopping-list` and `PUT /api/shopping-list/{id}` share the domain helper for `needed_quantity`; `DELETE /api/shopping-list/{id}` continues to work for integration callers and also clears `shopping_list_quantity = NULL`.

### 3. Cohesive right-aligned `Need [- N +]` stepper, left-side reason badges, and uniform `Hide for now` header on `List` cards
- **Choice**: Adopt a uniform left-metadata / right-controls card grammar across `List` and `In Cart` `Ready` cards with a responsive bottom-bar layout:
  - **Bottom-left (read-only status & source metadata)**: Render an amber `Min need N` badge (with tooltip `"Minimum stock: <minimum_value> (<in_stock_count> in stock)"`) when `min_needed_quantity > 0`, or a neutral slate `Manually added` badge when `min_needed_quantity === 0`, alongside any `X in cart` badge.
  - **Bottom-right (interactive controls)**: Place `Need` + the bordered `[- N +]` stepper (`rounded-lg border border-slate-200 dark:border-slate-700`, `Minus`/`Plus` `h-3.5 w-3.5`) immediately before `Quick +N` (when uncaptured) and `Add to Cart`, matching the right-aligned quantity stepper next to `Edit` on `In Cart` `Ready` cards. Keep the stepper visible even when `isCaptured` is true.
  - **Responsive `< sm` / `sm+` bottom-bar structure**: Avoid placing the `Need [- N +]` stepper, `Quick +N`, and `Add to Cart` inside one unwrapped `shrink-0` cluster that can overflow narrow 320px–375px screens or force an orphan badge row. On mobile (`< sm`), render a wrap-safe upper row pairing the left-side badges (`Min need N` / `Manually added` + `X in cart`) with the right-aligned `Need [- N +]` stepper, above a right-aligned lower action row (`Quick +N` + `Add to Cart`). On `sm+` (`>= 640px`), collapse both into a single horizontal bottom row matching `In Cart` `Ready` cards.
  - **Top-right header**: Remove the `Trash2` (`Remove from list`) icon button so every card has only `Hide for now` (`EyeOff`) in the top-right header.
  - **Zero backend/API changes**: `GET /api/shopping` already returns `min_needed_quantity`, `minimum_value`, `in_stock_count`, and `manually_added_to_shopping_list`.
- **Rationale**: Keeping interactive steppers on the right and read-only badges on the left makes `List` and `In Cart` visually consistent, while the two-row mobile / single-row `sm+` structure guarantees multi-digit quantities never spill horizontally on narrow screens. Showing `Min need N` vs. `Manually added` makes it obvious at a glance why an item is on the list and why `-` stops at the minimum floor. Dropping the top-right trash icon eliminates the alignment jump between manual-only cards and low-stock cards while giving manual-only items a single clear removal path (`-` at `1 -> 0` when `min_needed_quantity === 0`). Keeping the stepper visible on captured cards lets shoppers bump `needed_quantity` above `in_cart_quantity` directly from the card, immediately un-crossing it and restoring `Quick +N`.
- **Concurrent stock drop**: If another device consumes stock while a user clicks `-` to `0` or below the new `shortage`, `PATCH /api/shopping/list/{productId}` returns `422`. The UI catches the `422`, invalidates/refetches `["shopping"]`, and shows a status notice explaining that the item requires at least its minimum-stock replenishment quantity.

### 4. Product merge handling
- **Choice**: When merging products via `mergeProductsTx` in `internal/api/catalog.go`, clear or preserve `shopping_list_quantity` safely alongside `manually_added_to_shopping_list` if applicable, and ensure demo seed/reset works cleanly with the new nullable column (`NULL` default).

## Risks / Trade-offs

- **[Risk] Removing the top-right `Trash2` button means removing a `Need 4` manual item from `/shopping` takes 4 `-` taps instead of 1** -> Mitigation: This was explicitly chosen for header uniformity and simplicity; users can still remove items from Inventory bulk actions or Product Detail, and stepping `-` is instant/optimistic or single-request per tap with an in-flight guard per product.
- **[Risk] Rapidly clicking `+`/`-` could issue out-of-order `PATCH` requests** -> Mitigation: Track per-product pending adjustment state in `ShoppingPage` (or disable that card's stepper buttons briefly while its `PATCH` is in flight) so each step reads the latest confirmed `needed_quantity`.
- **[Risk] Concurrent stock drop changes `shortage` between render and `PATCH`** -> Mitigation: Server enforces `N >= shortage` inside the handler transaction; on `422`, the frontend refreshes `["shopping"]` and displays a clear notice.

## Migration Plan

1. Add `internal/db/migrations/014_shopping_list_quantity.sql`:
   ```sql
   ALTER TABLE products
       ADD COLUMN shopping_list_quantity INTEGER CHECK (shopping_list_quantity IS NULL OR shopping_list_quantity >= 1);
   ```
2. Existing rows default to `NULL`, preserving current `needed_quantity` behavior with no backfill needed.
3. No reverse migration is required for additive nullable columns in SQLite; rollback would ignore the column or drop it on SQLite 3.35+.
