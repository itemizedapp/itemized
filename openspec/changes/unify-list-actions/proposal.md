# Proposal

## Why

List pages in `ProductsPage` currently follow two conflicting interaction models:
- On inventory lists (`In Stock`, `Due Soon`, `Overdue`, `All Items`, and filtered category/location views), checkboxes multi-select rows for a desktop-only bulk action bar (`Reclassify`, `Merge`, `Delete`), while mobile cards have no checkboxes or bulk actions at all.
- On the Shopping List (`/?status=shopping_list`), checkboxes immediately mark an item as bought and move it into the `"Ready to put away"` queue, mobile cards render a top-right checkbox while desktop has no select-all or bulk bar, and manual items show an inline `Remove` button instead of a primary buy action.

Adding a `"Mark Bought"` action across all list views and bringing selection + bulk actions to mobile requires a unified, uncluttered interaction model so users know what checkboxes do, can trigger primary workflow actions in one tap when Quick Actions are enabled, and can batch-act cleanly on both desktop and mobile.

## What Changes

- **Consistent multi-select checkboxes across all list pages and viewports**:
  - Checkboxes on every list view (including `/?status=shopping_list`) always select rows/cards for bulk actions and never mutate data on click.
  - Desktop tables include a leading selection column and select-all header checkbox across all list views; mobile cards place the selection checkbox in the top-right corner across all list views (moving the stock count pill into the badge row) with full-card click navigation that ignores interactive targets.
- **Two-tier action architecture (Inline Quick Actions + Bulk Action Bar)**:
  - **Inline quick actions** (controlled by the per-user `Quick Actions` preference, enabled by default):
    - Inventory list views show an inline **`Consume`** button when `in_stock_count > 0` (1-tap consume of the next-due item with an Undo toast).
    - Shopping List shows an inline **`Mark Bought`** button (1-tap stage into `"Ready to put away"`).
    - Disabling `Quick Actions` in Settings hides inline action buttons and the trailing desktop action column across all list views; all actions remain accessible via selection and the bulk bar.
  - **Clear vocabulary split**:
    - **`Mark Bought`** stages 1..N items into `"Ready to put away"` (`PUT /api/shopping-list/{id}` with `{"checked": true}`), keeping **`Purchase`** reserved for `Scan / Action` and Shopping Mode where real inventory items are committed immediately.
    - When `Mark Bought` is triggered from non-shopping-list views, a status toast confirms the staged items with a `"View"` link to `/?status=shopping_list`.
  - **Uncluttered bulk action bar with `More` overflow menu/sheet**:
    - Primary slot surfaces the view's primary workflow action(s): `Consume` (with batch Undo toast) and `Mark Bought` on inventory lists; `Mark Bought` and `Remove from List` (when removable manual items are selected) on the Shopping List.
    - **`More`** overflow menu/sheet groups secondary workflow actions (`Add to Shopping List`, `Remove from List`, and `Consume` / `Mark Bought` when not in primary), catalog maintenance (`Merge` when 2+ selected, `Reclassify` when LLM is enabled), mobile `Select all` / `Deselect all`, and separated destructive **`Delete Product`** (with confirmation) so removing an item from the Shopping List cannot be confused with deleting the product.
- **Responsive bulk bar placement (desktop floating pill + mobile bottom dock takeover)**:
  - Desktop (`>= 1024px`, matching the `lg` layout breakpoint) displays a sticky floating bar with clear selection, selected count, primary actions, and an upward `More` popover.
  - Mobile and tablet (`< 1024px`) temporarily take over the fixed bottom navigation dock via `useMobileDock()`—showing clear/selected count, a single primary CTA (promoting `Mark Bought` on inventory lists if none of the selected products are in stock), and a `More` upward action sheet—restoring the normal bottom dock when selection is cleared.
- **Settings copy and documentation updates**:
  - Update the `Quick Actions` description in Account Settings (`AccountPreferencesPanel.tsx`) and user-facing documentation/help (`docs/use/shopping-list.md`, `docs/use/inventory-and-expiration.md`, `docs/use/variants-and-barcodes.md`, `docs/configure/upc-and-ai.md`, `docs/configure/accounts-and-sso.md`, `docs/configure/settings.md`) and rebuild generated help assets.

## Capabilities

### New Capabilities
<!-- None: all requirements extend existing web-ui list and shopping-list behaviors. -->

### Modified Capabilities
- `web-ui`: Unify selection checkboxes and mobile card layout across inventory and shopping list views, add responsive bulk action bar with `More` overflow menu and mobile bottom-dock takeover, add bulk `Mark Bought` / `Consume` / `Add to Shopping List` / `Remove from List`, make `Mark Bought` the inline quick action on Shopping List (moving `Remove from List` into the bulk bar), and update the `Quick Actions` preference description.

## Impact

- **Affected frontend files**: `web/src/pages/ProductsPage.tsx`, new `ProductsBulkBar` component (e.g., `web/src/components/ProductsBulkBar.tsx`), `web/src/components/Layout.tsx`, `web/src/pages/ShoppingPage.tsx` (flexible `mobileDock` container layout), `web/src/components/settings/AccountPreferencesPanel.tsx`, and Vitest suites (`ProductsPage.test.tsx`, `SettingsPage.test.tsx`, `Layout.test.tsx`, `ShoppingPage.test.tsx`).
- **Affected docs**: `docs/use/shopping-list.md`, `docs/use/inventory-and-expiration.md`, `docs/use/variants-and-barcodes.md`, `docs/configure/upc-and-ai.md`, `docs/configure/accounts-and-sso.md`, `docs/configure/settings.md`, and generated `web/src/generated/help/index.ts`.
- **Backend / APIs**: No backend changes or database migrations required; reuses existing endpoints (`POST /api/products/{id}/consume-next`, `PATCH /api/items/{id}`, `PUT /api/shopping-list/{id}`, `POST /api/shopping-list`, `DELETE /api/shopping-list/{id}`, `POST /api/products/merge`, `POST /api/products/reclassify/*`, `DELETE /api/products/{id}`).
