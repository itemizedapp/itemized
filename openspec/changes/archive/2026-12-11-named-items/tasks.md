# Tasks

## 1. Database & Backend Catalog / Items / Search API

- [x] 1.1 Add additive SQLite migration `internal/db/migrations/017_named_items.sql` adding `use_item_names INTEGER NOT NULL DEFAULT 0` to `products` and nullable `name TEXT` to `items`, and verify `go test ./internal/db/...` passes.
- [x] 1.2 Update `Product` and `Item` structs, queries, and handlers across `internal/api/catalog.go`, `internal/api/items.go`, and `internal/api/workflows.go` to persist `products.use_item_names`, accept/trim/clear optional `items.name` on `POST /api/items`, `PATCH /api/items/{id}`, `POST /api/items/bulk` (`action: "update"`), and `POST /api/workflows/purchase`, expose `name` in `Item` JSON (keeping `product_name` strictly unchanged), and match unconsumed `items.name` in `GET /api/products?q=...`; verify with Go API tests in `internal/api/`.
- [x] 1.3 Update `docs/api.md` for `Product.use_item_names`, `Item.name`, and search behavior, verifying API doc contract checks pass.

## 2. Label Printing & Designer

- [x] 2.1 Add `FieldItemName = "item_name"` in `internal/printer/template.go`, `ItemName` on `LabelPayload` in `internal/printer/printer.go`, rendering in `internal/printer/render.go`, and the default `item_name` entry (`size: "sm"`, `bold: false`, `max_lines: 2`, `icon: "none"`) between `product_name` and `due_date` in `internal/printer/templates/item.json`; populate `ItemName` in `itemLabelPayload` (`internal/api/items.go`) and `buildLabelPayload` (`internal/api/workflows.go`) and verify with `go test ./internal/printer/... ./internal/api/...`.
- [x] 2.2 Add `item_name` (`Item Name`) to the Visual Label Designer field selector and sample preview in `web/src/components/settings/LabelPrintingPanel.tsx` and update `docs/configure/label-printing.md`, verifying with frontend tests.

## 3. Expiration Push Digests

- [x] 3.1 Update `LoadDigestSnapshot` in `internal/notify/scheduler.go` to format expiring items that have a non-empty `items.name` as `<Product Name> (<Item Name>)` inside the expiration digest (deduplicating identical `(product_id, name)` entries in the same bucket while keeping unnamed items as `<Product Name>`), update `docs/configure/push-notifications.md`, and verify with `go test ./internal/notify/...`.

## 4. Frontend Product Form, Item Modals, Scanner & Detail Views

- [x] 4.1 Update `Product` and `Item` TypeScript types in `web/src/api.ts`, and add the **Name individual items** (`use_item_names`) toggle on `/products/new` and `/products/:id/edit` in `web/src/pages/ProductFormPage.tsx` (omitted from `Scan → Purchase` inline product creation), verifying with `ProductFormPage.test.tsx`.
- [x] 4.2 Prompt optional `Item Name` in **Add Item** (when `product.use_item_names` is `true`) and **Edit Item** (when `product.use_item_names` is `true` or `item.name` is set) and render `item.name` prominently in `Items in Stock` and `Consumed History` in `web/src/pages/ProductDetailPage.tsx`, verifying with `ProductDetailPage.test.tsx`.
- [x] 4.3 Prompt optional `Item Name` in `Scan → Purchase` (`Put Away Immediately`) when selecting an existing product with `use_item_names: true` (never showing the product toggle on inline create), display `item.name` in `Consume`/`Open`/`Transfer`/`Audit` candidate rows and confirmation banners in `web/src/components/ScannerDrawer.tsx` and `web/src/components/shopping/PurchaseItemForm.tsx`, and verify with `Scanner.test.tsx`.
- [x] 4.4 Display `item.name` alongside `product_name` on `/go/i/:id`, `/go/p/:id`, and `/go/l/:id` in `web/src/pages/QrActionPage.tsx` and on `/locations/:id` in `web/src/pages/TaxonomyPages.tsx` (keeping `ProductsPage` rows uncluttered), verifying with `QrActionPage.test.tsx` and `TaxonomyPages.test.tsx`.
- [x] 4.5 Update user docs (`docs/use/inventory-and-expiration.md`, `docs/use/barcode-scanning.md`) and run `make docs-build`, verifying docs checks pass.

## 5. Verification, Build & Changelog

- [x] 5.1 Run `go test ./...`, `go vet ./...`, `gopls check` on modified/all Go files, `make check`, and `make build` (rebuilding `web/dist` and the `itemized` binary), confirming zero errors.
- [x] 5.2 Add a changelog fragment at `changelog.d/Added/named-items.md` following `.agents/rules/changelog.md` (including an indented `Upgrade note:` line for migration `017_named_items.sql`) and verify with `make release-check`.
