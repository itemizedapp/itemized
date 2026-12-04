# Proposal

## Why

On `/shopping`'s **List** tab, the outlined `Details` button reads like a read-only product inspection action rather than adding to the cart with details, while the primary solid-indigo `Add to Cart` button performs a 1-tap default check-off (`details_confirmed = false`) that pushes variant, due date, and freezer entry to the next screen (**In Cart** -> **Needs Details**) and overwrites existing cart rows via `PUT /api/shopping-list/{id}` when partial entries already exist. Meanwhile, **In Cart** -> **Needs Details** cards show two redundant buttons (`Scan` and `Review`) that open the exact same modal (differing only in mobile camera auto-start) while competing with `Scan to Cart` above them, and the top store bar's `+ New Store` button is the only `border-dashed` button in the app, making it look unfinished alongside `All Stores` and `Edit Store`.

## What Changes

- **Flip button emphasis and labels on `List` item cards**: Place an outlined **`Quick +N`** button on the left (where `N = max(1, needed_quantity - in_cart_quantity)`) for 1-tap default staging via `POST /api/shopping/cart` with `details_confirmed: false` (adding the remaining quantity without clobbering existing cart rows, while leaving `PUT /api/shopping-list/{id}` untouched for Home Assistant/API callers), and place a solid-indigo **`Add to Cart`** button on the right to open the upfront details modal (`CartReviewModal` in `add_from_list` mode, pre-filling remaining needed quantity) so items go straight to **Ready**.
- **Captured state cleanup on `List` cards**: Once `in_cart_quantity >= needed_quantity`, hide **`Quick +N`** and demote **`Add to Cart`** to outlined secondary styling alongside the existing crossed-off muted emerald card styling.
- **Collapse `Needs Details` card actions to a single button**: Replace the duplicate `Scan` and `Review` buttons on **In Cart** -> **Needs Details** cards with a single solid-indigo **`Add Details`** button that opens `CartReviewModal` (which already includes the inline barcode scanner and camera toggle).
- **Normalize `+ New Store` button styling**: Replace the dashed border and muted text on `+ New Store` in the `/shopping` store bar with solid secondary button styling matching `Edit Store`.
- **Update frontend tests and user docs**: Align `ShoppingPage.test.tsx`, `CartReviewModal.test.tsx`, `docs/use/shopping-mode.md`, `docs/use/shopping-list.md`, and generated help assets with the updated labels, behavior, and styling.

## Capabilities

### New Capabilities

### Modified Capabilities
- `shopping-mode`: Update `List` card action hierarchy (`Quick +N` secondary vs. `Add to Cart` primary modal flow, hiding `Quick +N` when captured), `+ New Store` solid secondary border styling, `In Cart` `Needs Details` single `Add Details` action, and associated scanner behavior expectations.

## Impact

- **Frontend**: `web/src/pages/ShoppingPage.tsx`, `web/src/components/shopping/CartReviewModal.tsx`
- **Tests**: `web/src/pages/ShoppingPage.test.tsx`, `web/src/components/shopping/CartReviewModal.test.tsx`
- **Docs & Help Bundle**: `docs/use/shopping-mode.md`, `docs/use/shopping-list.md`, rebuilt help assets (`make docs-build`)
- **Backend / Database**: None — `POST /api/shopping/cart` already supports `details_confirmed: false`, and `PUT /api/shopping-list/{id}` remains unchanged for integrations.
