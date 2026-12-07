# Proposal

## Why

Items added to the shopping list—whether manually pinned or triggered by low stock—currently have a rigid `needed_quantity` derived strictly from `max(1, minimum_value - in_stock_count)`. Users cannot record that they want 4 of a manually added item or temporarily bump a low-stock item's replenishment quantity above its minimum-stock shortage without editing the product's permanent minimum stock threshold.

## What Changes

- Persist an optional target replenishment quantity (`shopping_list_quantity`) on `products` so users can adjust how many units they need on the shopping list without altering `minimum_value`.
- Enforce the low-stock replenishment floor (`minimum_value - in_stock_count`): users can increase `needed_quantity` above the floor or decrease it back down to the floor, while manual-only items (`floor = 0`) can be stepped down to `0` to remove them from the list.
- Replace the static `Need N` badge and top-right `Trash2` (`Remove from list`) icon button on `/shopping` `List` cards with left-side reason badges (`Min need N` for low-stock items vs. `Manually added` for manual-only items) alongside any `X in cart` badge, and a right-aligned cohesive `Need [- N +]` stepper immediately before `Quick +N` and `Add to Cart` (matching the right-aligned quantity stepper on `In Cart` `Ready` cards), stacking responsively on narrow mobile viewports (`< sm`: badges + right-aligned `Need [- N +]` row above right-aligned `Quick +N` / `Add to Cart` row, collapsing into a single bottom row on `sm+` viewports) so controls never spill out of the card, keeping the stepper visible on captured (crossed-off) cards and keeping only `Hide for now` (`EyeOff`) aligned in every card's top-right header.
- Add `PATCH /api/shopping/list/{productId}` to update `needed_quantity` (or remove manual-only items at `0`), broadcast SSE updates, expose `min_needed_quantity` on `GET /api/shopping` list items, optionally accept `quantity` on `POST /api/shopping-list`, and synchronize `shopping_list_quantity` calculation across `/api/shopping` and `/api/shopping-list`.
- Clear `shopping_list_quantity` alongside `manually_added_to_shopping_list` whenever a product is purchased/committed, put away, toggled off, or removed from the shopping list.

## Capabilities

### New Capabilities

### Modified Capabilities
- `shopping-mode`: Replace the static `Need N` badge and top-right `Remove from list` button on `List` cards with left-side `Min need N` / `Manually added` reason badges, responsive mobile wrapping/stacking to prevent horizontal overflow, and a right-aligned cohesive `Need [- N +]` stepper matching `In Cart` `Ready` cards (kept visible on captured cards, floored at `minimum_value - in_stock_count`, and removing manual-only items when stepped from `1` to `0`), add `PATCH /api/shopping/list/{productId}` and `min_needed_quantity` / optional `POST /api/shopping-list` `quantity` support, and clear `shopping_list_quantity` on checkout commit.
- `shopping-list-auto-clear`: Clear `shopping_list_quantity` (`NULL`) alongside `manually_added_to_shopping_list` (`false`) whenever items are purchased, added directly, put away, or committed from the shopping cart.

## Impact

- **Database**: New SQLite migration `internal/db/migrations/014_shopping_list_quantity.sql` adding nullable `shopping_list_quantity` to `products`.
- **Backend (`internal/domain`, `internal/api`)**: Shared needed-quantity and floor domain helpers, `PATCH /api/shopping/list/{productId}`, updates to `GET /api/shopping`, `GET/POST/PUT/DELETE /api/shopping-list`, `POST /api/shopping/cart/commit`, `POST /api/workflows/purchase`, `POST /api/items`, and `POST /api/products/{id}/toggle-shopping-list`.
- **Frontend (`web/src/api.ts`, `web/src/pages/ShoppingPage.tsx`)**: Updated `ShoppingListItemView` type and `List` card stepper/header controls.
- **Documentation & Tests**: Go API/DB/domain tests, Vitest component tests, and user/API docs (`docs/use/shopping-list.md`, `docs/use/shopping-mode.md`, `docs/api.md`).
