# Proposal

## Why

Consuming an item currently records only `consumed_on_date`, so households cannot distinguish items that were actually eaten or used from items that spoiled or went missing during an inventory audit. In addition, once the 8-second Undo toast disappears, there is no quick way on a product's detail page to see recently consumed items or restore one that was consumed by mistake.

## What Changes

- Add an optional consumption disposition (`consumed_reason`: `'used'`, `'spoiled'`, or `'missing'`, `null` while in stock) on items, defaulting standard consumption actions to `'used'` and audit missing-item reconciliations to `'missing'`.
- Clear `consumed_reason` automatically whenever an item is restored to stock (`consumed_on_date: null`), preserving backwards compatibility for legacy consumed rows (treated as `'used'`).
- Add opt-in **Mark Spoiled** actions in overflow/secondary controls (`ItemsBulkBar` and `ProductsBulkBar` `More` menus, and QR Quick Action) without adding friction to one-tap `Consume` or cluttering the Undo toast. On Product Detail, spoiling requires selecting item(s) first; there is no per-item row/card button.
- Add a `[ Used | Spoiled ]` disposition toggle to Scanner `Consume` mode mirroring Purchase mode's destination toggle.
- Add a collapsible **Consumed History** section on Product Detail showing recently consumed items (with `Spoiled` / `Missing` badges when applicable) and a one-click **Restore** action.

## Capabilities

### New Capabilities
<!-- No standalone new capability needed; extends existing inventory, scanner, QR, product detail, and web UI capabilities. -->

### Modified Capabilities
- `inventory-catalog`: Track optional `consumed_reason` (`used`, `spoiled`, `missing`) across item consumption, bulk consume, audit reconciliation, item updates/un-consume, item listing, and bounded recent consumed history on product detail responses.
- `barcode-scanning`: Add a `[ Used | Spoiled ]` disposition toggle in Scanner `Consume` mode and stamp `'missing'` on items consumed via Inventory Audit reconciliation.
- `qr-quick-action`: Add secondary **Mark Spoiled** actions alongside **Consume** on item, product, and location QR quick-action views, and surface non-`used` disposition on already-consumed item QR screens.
- `product-detail-responsive-ui`: Add `Mark Spoiled` inside the bulk `More` menu after selecting item(s), and a collapsible **Consumed History** section with one-click **Restore**.
- `web-ui`: Add **Mark Spoiled** inside the `ProductsBulkBar` `More` overflow menu on inventory lists while keeping row quick-consume and Undo toasts unchanged.

## Impact

- **Database**: Additive SQLite migration adding nullable `consumed_reason` on `items`.
- **Backend API**: `internal/api/items.go`, `internal/api/workflows.go`, `internal/api/catalog.go`, `internal/api/api_test.go`, `internal/api/items_list_test.go`, `internal/api/quick_consume_test.go`.
- **Frontend**: `web/src/api.ts`, `web/src/pages/ProductDetailPage.tsx`, `web/src/pages/ProductsPage.tsx`, `web/src/pages/QrActionPage.tsx`, `web/src/components/ItemsBulkBar.tsx`, `web/src/components/ProductsBulkBar.tsx`, `web/src/components/ScannerDrawer.tsx`.
- **Docs**: `docs/api.md`, `docs/use/inventory-and-expiration.md`, `docs/use/barcode-scanning.md`.
