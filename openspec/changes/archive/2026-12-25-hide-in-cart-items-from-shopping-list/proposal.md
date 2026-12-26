# Proposal

## Why

In Shopping Mode, once a product's needed quantity is staged in **`In Cart`**, the **`List`** tab currently keeps it rendered in place with strikethrough styling (`line-through`). During a real shopping trip, users have to keep scrolling past already-picked items and finished category sections while working through the rest of their list.

## What Changes

- **Omit fulfilled items from the Shopping `List` tab**: When a product's cart quantity meets or exceeds its `needed_quantity` (`in_cart_quantity >= needed_quantity`, i.e., `captured == true`), omit it from `GET /api/shopping` `groups` and omit any category section once all of its items are fulfilled. Also omit captured items from `dismissed_items` (`Hidden for now`) while they are already fulfilled in the cart.
- **Keep partially-staged items visible on `List`**: Items with `0 < in_cart_quantity < needed_quantity` remain visible on **`List`** with their `X in cart` badge, `Need` stepper, **`Quick +N`**, and **`Add to Cart`** controls until their needed quantity is met.
- **Automatic restoration from `In Cart`**: Removing an item from **`In Cart`** or lowering its cart quantity below `needed_quantity` automatically returns it to **`List`** (synced across household devices via SSE).
- **Remove crossed-off in-place state on `List`**: Remove the strikethrough (`line-through`), muted emerald card styling, and demoted secondary **`Add to Cart`** button state on **`List`**, since fulfilled items live exclusively in **`In Cart`**.
- **Add a cart-aware empty state on `List`**: When **`List`** has no remaining uncaptured items while **`In Cart`** has one or more entries (`inCartCount > 0`), display a dedicated dashed empty state (*"Everything on your shopping list is in your cart."*) with **`Scan Item to Cart`** leftmost, **`View In Cart`** switching to the **`In Cart`** tab, and **`+ Add to List`**. Keep the existing nothing-to-buy empty state when `inCartCount == 0`.
- **Keep external integrations unchanged**: Leave `/api/shopping-list` (Home Assistant and API token integrations) completely unchanged.
- **Update user documentation and translations**: Update `docs/use/shopping-mode.md` and `docs/use/shopping-list.md`, and add new empty-state/action strings across all five frontend locale bundles (`en.json`, `de.json`, `es.json`, `fr.json`, `nl.json`).

## Capabilities

### New Capabilities
<!-- None; this modifies existing Shopping Mode list behavior. -->

### Modified Capabilities
- `shopping-mode`: Omit fulfilled (`captured`) items (and empty category sections and captured `Hidden for now` entries) from the Shopping **`List`** tab, return items to **`List`** when removed or reduced below `needed_quantity` in **`In Cart`**, and show a cart-aware empty state with **`View In Cart`** when all list items are in the cart.

## Impact

- **Backend**: `internal/api/shopping.go`, `internal/api/shopping_test.go`.
- **Frontend**: `web/src/pages/ShoppingPage.tsx`, `web/src/pages/ShoppingPage.test.tsx`, `web/src/locales/{en,de,es,fr,nl}.json`.
- **Docs**: `docs/use/shopping-mode.md`, `docs/use/shopping-list.md`.
- **Database / Config / Compatibility**: No SQLite schema migrations, no new environment variables, and no breaking API field removals (`ShoppingListItemView.Captured` remains in the JSON struct for backward compatibility, always `false` for items returned in `groups`).
