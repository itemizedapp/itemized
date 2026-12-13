# Proposal

## Why

1. `loadShoppingPutAwayItems` currently orders the Put Away queue alphabetically by product name (`p.name COLLATE NOCASE ASC, pa.item_id ASC`), which scrambles items relative to the first-printed-first barcode order generated during checkout commit.
2. Users cannot selectively clear a checked subset of items into their default locations from Put Away without clearing the entire queue via `Done`.
3. Placing items into their default locations via `Done` (or the new selective `Default Location` action) bypasses freezer-baseline due-date reconciliation and `per_item` label reprinting when `going_to_freezer` disagrees with `default_location.is_freezer`, and existing `Set Location` transfers also leave a freezer-only due date intact when reverting to a non-freezer location whose `non_freezer_due_on_date` is `NULL`.

## What Changes

- Sort `shopping_put_away_items` by `pa.item_id ASC` so Put Away matches the exact first-printed-first barcode printout order while preserving same-product collapsible grouping at each product's first appearance.
- Dynamically switch the Put Away **`Done`** button (on both the desktop top-right toolbar and the mobile 50/50 bottom dock) to **`Default Location`** whenever one or more items are checked: clicking **`Default Location`** places and clears only the checked items at their default locations and stays on the `Put Away` tab (displaying a status toast, or the Put Away empty state if all remaining items were cleared); with zero items checked it remains **`Done`**, which places and clears all remaining items at their default locations and returns to `List`.
- Extend `POST /api/shopping/put-away/done` to accept an optional `{ "item_ids": [...] }` payload and share freezer-baseline due-date reconciliation plus `per_item` label reprinting across `Set Location`, `Default Location`, and `Done` (including clearing `due_on_date` to `NULL` when reverting from a freezer baseline with `non_freezer_due_on_date IS NULL`). Note that `going_to_freezer` already defaults to `default_location.is_freezer` across all cart entry points, so no cart-staging default changes are needed.

## Capabilities

### New Capabilities

### Modified Capabilities
- `shopping-mode`: Update Put Away queue ordering to `pa.item_id ASC` (first-printed-first barcode order), add dynamic `Done` / `Default Location` button behavior in both desktop and mobile bottom dock controls, and enforce freezer-baseline due-date reconciliation and `per_item` label reprinting across `Set Location`, `Default Location`, and `Done`.

## Impact

- Backend: `internal/api/shopping.go`, `internal/api/shopping_test.go`
- Frontend: `web/src/api.ts`, `web/src/pages/ShoppingPage.tsx`, `web/src/pages/ShoppingPage.test.tsx`
- Docs & Changelog: `docs/use/shopping-mode.md`, `changelog.d/Changed/put-away-order-and-default-location.md`
- No SQLite schema migration or new environment variables required.
