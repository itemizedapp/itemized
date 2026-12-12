# Proposal

## Why

Households often track varied homemade batches or leftovers under an organized catch-all product such as `Leftovers`, but today every container prints as `"Leftovers"` on QR labels, cannot be told apart in item lists or expiration alerts, and cannot be found by dish name in search. Supporting optional per-item names on opt-in products keeps the catalog organized while making leftovers and homemade batches easy to label, find, and manage.

## What Changes

- Add an opt-in `use_item_names` flag (default `false`) on `Product` (configured on `/products/new` and `/products/:id/edit`, never shown in `Scan → Purchase` inline product creation) and an optional nullable `name` field on `Item` (trimmed on write, blank stored as `NULL`).
- Prompt (without forcing) for an optional **Item Name** when adding items to a product with `use_item_names: true` in Product Detail **Add Item** and in `Scan → Purchase` when selecting that existing product, and expose **Item Name** in **Edit Item** whenever `use_item_names: true` or the item already has a saved `name`.
- Keep `product_name` strictly unchanged across all API responses (including `GET /api/items`, where `name` is added as a separate nullable field so existing integrations expecting consistent `product_name` values never break).
- Add `item_name` (`Item Name`) as a first-class field in the label renderer and Visual Label Designer, enabled by default in `internal/printer/templates/item.json` between `product_name` and `due_date` (`size: "sm"`, `bold: false`, `max_lines: 2`, `icon: "none"`) so normal items render identically (`Product Name` / `Expiration Date`) and named items render `Product Name` / `Item Name` / `Expiration Date`.
- Match `GET /api/products?q=...` against active unconsumed items' `name` so searching `"chili"` or `"soup"` surfaces `Leftovers` without adding subtitle clutter to Inventory status views (`In Stock`, `Due Soon`, `Overdue`, `All`).
- Display `item.name` alongside `product_name` in Product Detail (`Items in Stock` and `Consumed History`), Location Detail (`/locations/:id`), QR Quick Action (`/go/i/:id`, `/go/p/:id`, `/go/l/:id`), Scanner candidate lists / confirmation banners (`Consume`, `Open`, `Transfer`, `Audit`), and daily Expiration Push Digests (`"Leftovers (Chicken Tortilla Soup)"` inside the notification body only).

## Capabilities

### New Capabilities
<!-- None; extends existing catalog, label printing, push notifications, scanner, QR, product detail, and web UI capabilities. -->

### Modified Capabilities
- `inventory-catalog`: Add `products.use_item_names` and nullable `items.name`, expose `name` on `GET /api/items` (preserving `product_name`), accept optional `name` on item creation/update/bulk update/purchase, and match active in-stock `items.name` in `GET /api/products?q=...`.
- `label-printing`: Add `item_name` to structured label templates, renderer, and Visual Label Designer, defaulting `item.json` to render `Item Name` (`sm`, non-bold) between `Product Name` and `Expiration Date` when present.
- `push-notifications`: Include expiring named items in the daily expiration digest text (`"<Product Name> (<Item Name>)"`) without changing `product_name` elsewhere.
- `barcode-scanning`: Prompt for optional `Item Name` in `Purchase` when an existing product has `use_item_names: true` (omitting the product toggle on inline create) and display `item.name` across `Consume`, `Open`, `Transfer`, and `Audit` candidate lists and confirmations.
- `qr-quick-action`: Display `item.name` alongside `product_name` on `/go/i/:id`, `/go/p/:id`, and `/go/l/:id` when present.
- `product-detail-responsive-ui`: Prompt for optional `Item Name` in **Add Item** / **Edit Item** when `use_item_names` is enabled (or the item already has a name) and render `item.name` in `Items in Stock` and `Consumed History`.
- `web-ui`: Add the **Name individual items** (`use_item_names`) toggle on the Product Form (`/products/new` and `/products/:id/edit`), display `item.name` on `/locations/:id`, and keep Inventory list rows (`In Stock`, `Due Soon`, `Overdue`, `All`) uncluttered.

## Impact

- **Database**: Additive SQLite migration `017_named_items.sql` adding `products.use_item_names` and `items.name`.
- **Backend**: `internal/api/catalog.go`, `internal/api/items.go`, `internal/api/workflows.go`, `internal/printer/template.go`, `internal/printer/render.go`, `internal/printer/printer.go`, `internal/printer/templates/item.json`, `internal/notify/scheduler.go`.
- **Frontend**: `web/src/api.ts`, `web/src/pages/ProductFormPage.tsx`, `web/src/pages/ProductDetailPage.tsx`, item add/edit modals, `web/src/components/ScannerDrawer.tsx`, `web/src/components/shopping/PurchaseItemForm.tsx`, `web/src/pages/QrActionPage.tsx`, `web/src/pages/TaxonomyPages.tsx`, `web/src/components/settings/LabelPrintingPanel.tsx`.
- **Docs**: `docs/api.md`, `docs/use/inventory-and-expiration.md`, `docs/use/barcode-scanning.md`, `docs/configure/label-printing.md`, `docs/configure/push-notifications.md`.
