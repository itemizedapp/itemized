# Design

## Context

See `proposal.md` for motivation. Currently in `web/src/pages/ShoppingPage.tsx`:
- `List` cards render outlined `Details` (opening `CartReviewModal` in `add_from_list` mode) next to solid-indigo `Add to Cart` (calling `handleOneTapAddToCart`, which sends `PUT /api/shopping-list/{id}` with `quantity = item.needed_quantity`).
- `In Cart` -> `Needs Details` cards render outlined `Scan` (opening `CartReviewModal` with `focusScan: true`) next to solid-indigo `Review` (opening the exact same `CartReviewModal` without `focusScan`).
- The store selector bar renders `+ New Store` with `border-dashed border-slate-300 text-slate-600 ... dark:border-slate-700 dark:text-slate-400`, unlike `Edit Store` and every other button in the application (which reserve `border-dashed` strictly for empty-state placeholders).

## Goals / Non-Goals

**Goals:**
- Guide shoppers toward upfront detail entry (`Add to Cart` -> `Ready`) as the primary `List` action while keeping 1-tap default staging obvious and quantity-explicit (`Quick +N`).
- Make `Quick +N` additive for partial carts instead of overwriting existing `shopping_cart_items` rows.
- Remove redundant dual buttons (`Scan` + `Review`) on `Needs Details` cards in favor of a single `Add Details` action.
- Align `+ New Store` button styling with `Edit Store`.

**Non-Goals:**
- Changing backend API schemas, SQLite tables, or `PUT /api/shopping-list/{id}` semantics for Home Assistant / API integrations.
- Changing `Ready` (`Edit` + quantity stepper), `Put Away`, or the top-level `Scan to Cart` / mobile bottom dock flows.

## Decisions

1. **Flip `List` card button hierarchy and labels (`web/src/pages/ShoppingPage.tsx`)**:
   - Compute `const remainingNeeded = Math.max(1, (item.needed_quantity || 1) - item.in_cart_quantity);`.
   - When `!isCaptured`: render outlined `Quick +${remainingNeeded}` on the left (`handleQuickAddToCart(item, remainingNeeded)`) and solid-indigo `[ShoppingCart] Add to Cart` on the right (`setReviewTarget({ kind: "add_from_list", item })`).
   - When `isCaptured`: omit `Quick +N` and render `[ShoppingCart] Add to Cart` with secondary outlined styling (`border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800`).
   - *Alternatives considered*: `Quick Add` (doesn't surface the quantity staged) or `Add with Details` (too wide on narrow mobile viewports alongside `Need N` / `in cart` badges).

2. **Additive 1-tap staging via `POST /api/shopping/cart`**:
   - Replace `PUT /api/shopping-list/${item.product_id}` inside `handleQuickAddToCart` with `POST /api/shopping/cart` (`{ product_id: item.product_id, quantity: remainingNeeded, details_confirmed: false }`), applying `res.shopping` via `applyShoppingUpdate(res.shopping)` and invalidating `["shopping-list"]` and `["shopping"]`.
   - Display status notice `Added ${remainingNeeded} × ${item.name} to cart.` (or `Added ${item.name} to cart.` when `remainingNeeded === 1`).
   - *Rationale*: `PUT /api/shopping-list/{id}` in `internal/api/shopping_list.go` overwrites/collapses existing cart rows when any cart row already exists for `product_id`. Using `POST /api/shopping/cart` adds the remaining `N` units without clobbering existing `Ready` or variant-specific entries, while preserving `PUT /api/shopping-list/{id}` for external integrations.

3. **Pre-fill remaining quantity in `CartReviewModal` (`web/src/components/shopping/CartReviewModal.tsx`)**:
   - For `target.kind === "add_from_list"`, initialize `quantity` to `Math.max(1, (activeListItem.needed_quantity || 1) - activeListItem.in_cart_quantity)` instead of `Math.max(1, activeListItem.needed_quantity || 1)`.
   - *Rationale*: Keeps the modal's default quantity consistent with `Quick +N` on partially-staged items and defaults to `1` when adding extra units of an already-captured item.

4. **Single `Add Details` action on `In Cart` -> `Needs Details` cards (`web/src/pages/ShoppingPage.tsx`)**:
   - Remove the outlined `Scan` button (`focusScan: true`) and relabel the solid-indigo `Review` button to `Add Details` (keeping `setReviewTarget({ kind: "single", cartItem: item })`).
   - `CartReviewModal` retains its integrated `BarcodeScanner` (and `focusScan` field on `CartReviewTarget` can either be removed cleanly or left optional if still tested in `CartReviewModal.tsx`).
   - *Rationale*: `Scan` and `Review` opened the exact same modal with only mobile camera auto-start differing; collapsing them eliminates visual duplication with `Scan to Cart` in the header/dock and pairs directly with the `NEEDS DETAILS` section heading.

5. **Solid secondary styling on `+ New Store` (`web/src/pages/ShoppingPage.tsx`)**:
   - Replace `border-dashed border-slate-300 ... text-slate-600 hover:border-indigo-400 hover:text-indigo-700 dark:border-slate-700 dark:text-slate-400` with `border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800` matching `Edit Store`.

## Risks / Trade-offs

- **Muscle-memory shift for existing users**: Users accustomed to 1-tap `Add to Cart` will now get the details modal from `Add to Cart` and 1-tap staging from `Quick +N` right next to it → Clear side-by-side labels and `Quick +N` quantity cue mitigate confusion.
- **One extra tap for unlinked-barcode camera scan on `Needs Details` mobile cards**: Removing the card-level `Scan` button means users scanning an *unknown* barcode directly onto a `Needs Details` card tap the Camera toggle inside `Add Details` → Acceptable trade-off since `Scan to Cart` in the header/mobile dock already auto-starts the camera and auto-merges known barcodes.
- **Test selector updates**: Existing tests in `ShoppingPage.test.tsx` query `"Add to Cart"` for 1-tap check-off or `"Review"`/`"Scan"` on `Needs Details` → Update test expectations alongside adding new coverage for `Quick +N`, partial carts, captured state, and `+ New Store`.
