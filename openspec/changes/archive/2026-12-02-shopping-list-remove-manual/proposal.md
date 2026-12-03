# Proposal

## Why

On `/shopping`'s `List` tab, users can temporarily hide any item with `Hide for now`, but cannot directly remove a manually added product from the list without navigating away to Inventory or the product detail page. Adding a compact delete icon right next to the hide icon in the card's top-right corner—styled identically to the delete icon on `In Cart` cards—lets shoppers cleanly unpin manual items in place.

## What Changes

- Update the top-right action area of `List` tab cards in `ShoppingPage` to display cohesive, icon-only controls side by side:
  - Always show the `Hide for now` (`EyeOff`) icon button (`aria-label="Hide <name> for now"`, `title="Hide for now"`), matching the compact `p-1` icon sizing of `In Cart` cards.
  - Conditionally show a `Remove from list` (`Trash2`) icon button (`aria-label="Remove <name> from list"`, `title="Remove from list"`) beside it when the item is manually added and not currently low stock (`manually_added_to_shopping_list && !(minimum_value != null && in_stock_count < minimum_value)`), styled identically to the `In Cart` card delete icon (`rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10`).
- Wire the delete icon to the existing `DELETE /api/shopping-list/{id}` endpoint, clearing both the manual shopping-list pin and any staged `In Cart` entries for that product, updating shopping and inventory queries, and displaying a status notice (including a fallback notice if concurrent stock changes leave `still_on_list: true`).
- Add matching `title="Remove from cart"` tooltips to the `In Cart` card delete buttons for consistent hover/accessibility behavior.
- Update user documentation (`docs/use/shopping-mode.md` and `docs/use/shopping-list.md`) and rebuild generated help assets.

## Capabilities

### New Capabilities

### Modified Capabilities
- `shopping-mode`: Update `Unified Shopping workspace with Store Layout view organizer` to replace the text-labeled `Hide for now` button with a cohesive icon-only `Hide for now` (`EyeOff`) action and an adjacent conditional `Remove from list` (`Trash2`) icon button on `List` cards for removable manually added items, matching `In Cart` delete icon styling.

## Impact

- Web UI: `web/src/pages/ShoppingPage.tsx` and `web/src/pages/ShoppingPage.test.tsx`.
- Backend API: No backend code changes required; reuses `DELETE /api/shopping-list/{id}` (`handleRemoveShoppingListProduct` in `internal/api/shopping_list.go`) and existing `ShoppingListItemView` fields from `GET /api/shopping`.
- Documentation: `docs/use/shopping-mode.md`, `docs/use/shopping-list.md`, and `web/src/generated/help/index.ts`.
- Changelog: `changelog.d/Added/shopping-list-remove-manual.md`.
