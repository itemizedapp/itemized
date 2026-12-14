# Proposal

## Why

In `ScannerDrawer` Purchase mode, adding products that do not have a retail barcode—such as `Leftovers`, fresh produce, or bulk-bin staples—currently requires typing the product name into `"Scan barcode or type to search..."` and submitting every time. Surfacing quick-purchase shortcuts directly on the Purchase screen (GitHub issue #61) lets users start adding frequent barcode-less items in a single tap.

## What Changes

- Add an authenticated `GET /api/workflows/purchase/shortcuts` endpoint (`internal/api/workflows.go`, registered in `internal/api/server.go`) accepting an optional `limit` query parameter (default `8`, valid range `1..20`, returning HTTP `400` for invalid values) that returns hydrated `Product` records (`{ "products": [...] }`) with zero associated barcodes across all variants, ordered by recent and frequent purchase activity (including consumed historical items) with fallback to `use_item_names` and recently created barcode-less products.
- Add a compact `"Quick Add"` chip strip in `ScannerDrawer` Purchase mode (`web/src/components/ScannerDrawer.tsx`) below the scanner/search bar whenever Purchase mode is idle (no lookup, search hits, selected product, or inline product creation active) and at least one barcode-less product exists; hide the strip cleanly with no empty wrapper when no barcode-less products exist.
- Tapping a shortcut chip opens `PurchaseItemForm` immediately pre-selected to that product (pausing the live camera if active, matching existing Purchase behavior). For products with `use_item_names = true` (such as `Leftovers`), switch the purchase destination to `Put Away Immediately` and focus the `Item Name` input (`web/src/components/shopping/PurchaseItemForm.tsx`) so the user can enter the dish name right away.
- Invalidate `["purchase-shortcuts"]` inside `invalidateInventoryQueries` (`web/src/api.ts`) so newly purchased or barcoded products immediately keep the shortcut strip fresh.
- Document the new endpoint and Purchase quick-add shortcuts in `docs/api.md` and `docs/use/barcode-scanning.md`.
- Add Go API tests (`internal/api/purchase_shortcuts_test.go`) and frontend Vitest tests (`web/src/components/Scanner.test.tsx`).

## Capabilities

### New Capabilities
<!-- None: extends the existing barcode-scanning Purchase workflow. -->

### Modified Capabilities
- `barcode-scanning`: Add requirements for the `GET /api/workflows/purchase/shortcuts` endpoint and the `Quick Add` chip strip in `Scan` Purchase mode, and refine the idle Purchase compact-height requirement to account for the conditional `Quick Add` strip when barcode-less products exist.

## Impact

- `internal/api/server.go`, `internal/api/workflows.go`, `internal/api/purchase_shortcuts_test.go`
- `web/src/api.ts`, `web/src/components/ScannerDrawer.tsx`, `web/src/components/shopping/PurchaseItemForm.tsx`, `web/src/components/Scanner.test.tsx`
- `docs/api.md`, `docs/use/barcode-scanning.md`
- No database migrations, no new environment variables, and no breaking API changes.
