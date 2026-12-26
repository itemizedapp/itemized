# Design

## Context

In `internal/api/shopping.go`, `loadShoppingState` already computes `captured := inCart >= needed` and excludes captured items from `counts.to_buy` (the `List` tab badge). However, it still appends captured items into `groupMap` and `dismissedList`, and `web/src/pages/ShoppingPage.tsx` renders captured cards inline with `line-through`, muted emerald styling, and a demoted secondary `Add to Cart` button. External integrations (`internal/api/shopping_list.go`, `/api/shopping-list`) maintain their own projection and are unaffected. See `proposal.md` for motivation.

## Goals / Non-Goals

**Goals:**
- Omit fulfilled items (`in_cart_quantity >= needed_quantity`) and empty category groups from the Shopping `List` tab (`GET /api/shopping` `groups`) and omit fulfilled items from `Hidden for now` (`dismissed_items`).
- Preserve partial-quantity progress (`0 < in_cart_quantity < needed_quantity`) on `List` with `X in cart`, `Need` stepper, `Quick +N`, and primary `Add to Cart`.
- Return items to `List` automatically across devices via SSE when removed from `In Cart` or reduced below `needed_quantity`.
- Show a cart-aware empty state on `List` when `groups` is empty while `In Cart` has entries (`inCartCount > 0`).

**Non-Goals:**
- Changing `/api/shopping-list` (Home Assistant / API token integrations).
- Adding a collapsed "In cart (N)" section on the `List` tab.
- Changing `In Cart` or `Put Away` workflows, database schema, or environment variables.

## Decisions

1. **Filter captured items in `loadShoppingState` (`internal/api/shopping.go`)**
   - Compute `needed`, `inCart`, and `captured := inCart >= needed` before populating `dismissedList` or `groupMap`, and `continue` when `captured` is `true`.
   - *Rationale*: Guarantees `groups` and `counts.to_buy` stay 1:1, empty category sections are omitted automatically, and dismissed items that are scanned directly into the cart don't linger in `Hidden for now` (reappearing if removed from the cart).
   - *Compatibility*: Keep `ShoppingListItemView.Captured` in the JSON struct (always `false` for returned `groups` items) to avoid a breaking API shape change.
   - *Alternative considered*: Frontend-only filtering would still send fulfilled items over the wire and leave `GET /api/shopping` out of sync with `counts.to_buy`.

2. **Defensive filter and simplified card rendering in `web/src/pages/ShoppingPage.tsx`**
   - Derive `visibleGroups` by filtering out any item with `item.captured || (item.needed_quantity > 0 && item.in_cart_quantity >= item.needed_quantity)` and pruning empty groups (guards against stale or mocked client state).
   - Remove the dead crossed-off styling branches (`line-through`, muted emerald card styling, demoted secondary `Add to Cart` button, and `!isCaptured` guard around `Quick +N`) since all rendered `List` cards are uncaptured.
   - Retain `in_cart_quantity > 0` badge, `Need` stepper, `Quick +N`, and primary solid-indigo `Add to Cart` for uncaptured and partially-staged items.

3. **Cart-aware `List` empty state**
   - When `visibleGroups.length === 0`, branch copy and actions on `inCartCount > 0`:
     - `inCartCount > 0`: render `t("shopping.list.emptyAllInCart")` (*"Everything on your shopping list is in your cart."*) with **`Scan Item to Cart`** (leftmost, primary indigo), **`View In Cart`** (calling `setActiveTab("cart")`), and **`+ Add to List`** (secondary outlined).
     - `inCartCount === 0`: preserve `t("shopping.list.empty")` with **`Scan Item to Cart`** and **`+ Add to List`**.
   - *Rationale*: Clearing the last item feels intentional rather than leaving a blank list—especially on desktop where the mobile bottom dock isn't rendered—while keeping `Scan Item to Cart` leftmost per spec.

4. **Locales & Docs**
   - Add `shopping.list.emptyAllInCart` and `shopping.list.viewInCart` across `web/src/locales/{en,de,es,fr,nl}.json` (aligned with `web/src/locales/glossary.md`).
   - Update `docs/use/shopping-mode.md` and `docs/use/shopping-list.md` to reflect that fulfilled items leave **List** once staged in **In Cart**.

## Risks / Trade-offs

- **No longer bumping `Need` from a crossed-off `List` card** -> Users who decide they want an extra unit after picking an item adjust quantity in **`In Cart`** (or scan/add again). Mitigated by the **`View In Cart`** shortcut on the cart-aware empty state and the always-visible **`In Cart`** tab / mobile dock badge.
