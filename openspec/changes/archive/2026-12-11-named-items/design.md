# Design

## Context

See [proposal.md](proposal.md) for motivation. `itemized` is product-centric across catalog lists, fuzzy search (`loadProducts` in `internal/api/catalog.go`), label printing (`internal/printer/templates/item.json` + `render.go`), push expiration digests (`internal/notify/scheduler.go`), and integrations (`GET /api/items`). Meanwhile, `items` already stores per-unit `notes`, `store_id`, and `price_cents`, and `internal/printer/render.go` skips any template field whose resolved value is `""` with zero vertical gap.

## Goals / Non-Goals

**Goals:**
- Let households label, search, and track individual homemade batches or leftovers under an organized catch-all `Product` (such as `Leftovers`) via opt-in `products.use_item_names` and optional `items.name`.
- Keep normal grocery products, `Scan → Purchase` inline product creation, Inventory list rows, and `GET /api/items` `product_name` consumers completely untouched.
- Render `Product Name` / `Item Name` / `Expiration Date` automatically on default `item` labels when `item.name` is set, and pixel-for-pixel unchanged (`Product Name` / `Expiration Date`) when `item.name` is empty.

**Non-Goals:**
- Ephemeral/auto-pruned products—rejected to avoid orphan-product clutter and catalog bypass.
- Forcing `item.name` as required—prompting without requiring keeps QR Quick Add (+1), Audit, and hurried kitchen entry frictionless.
- Storing `item.name` in `shopping_cart_items`—cart staging is for store groceries rather than homemade leftovers, so `Scan → Purchase` prompts optional `Item Name` only in `Put Away Immediately` mode.

## Decisions

### 1. Schema & API backwards compatibility (`017_named_items.sql`)
- **Choice**: Add `use_item_names INTEGER NOT NULL DEFAULT 0` to `products` and nullable `name TEXT` to `items`. Trim `name` on write and normalize empty/whitespace values to `NULL`. Add `name` (`*string`) to `Item` JSON across `/api/items*`, `/api/products/{id}` (`items` and `recent_consumed`), `/api/locations/{id}`, `/api/scan/resolve`, and `/api/workflows/*`, while keeping `product_name` strictly equal to `products.name` everywhere.
- **Rationale**: Existing Home Assistant sensors, calendars, and REST scripts expecting `product_name` to identify the catalog product continue working without breakage, while new consumers can read `name` when present.

### 2. Label Designer & Default `item.json` Template (`internal/printer/`)
- **Choice**: Add `FieldItemName = "item_name"` to `internal/printer/template.go`, `ItemName string` to `LabelPayload` (`printer.go`), and `case FieldItemName:` to `resolveFieldValue` (`render.go`), populated in both `itemLabelPayload` (`items.go`) and `buildLabelPayload` (`workflows.go`). Place `item_name` in `internal/printer/templates/item.json` between `product_name` and `due_date` at `middle_right` with `size: "sm"`, `bold: false`, `align: "left"`, `max_lines: 2`, and `icon: "none"`.
- **Rationale**: `render.go` already skips fields resolving to `""` (`if val == "" { continue }`), so unnamed items take zero extra vertical space while named items naturally stack `Product Name` -> `Item Name` (`sm`, regular weight) -> `Expiration Date`. Expose `item_name` in `LabelPrintingPanel.tsx`'s field picker and preview payload (`ItemName` for `item` entity previews).
- **Alternatives considered**: Combining `ProductName` and `ItemName` inside `FieldProductName`—rejected because making `item_name` its own field lets users style, move, or disable it independently in the Visual Label Designer.

### 3. Product Search Matching Active Named Items (`internal/api/catalog.go`)
- **Choice**: Inside `loadProducts(ctx, q)` when `q != ""` and `q` is not a barcode-only query, batch-load active unconsumed `(product_id, name)` pairs where `name IS NOT NULL AND name != ''`, score each active item name with `domain.MatchProductName(q, itemName)` (after checking product name), and assign each product the best `(Tier, Similarity)` across its product name and active named items.
- **Rationale**: Zero extra SQLite FTS triggers to maintain, strictly ignores consumed items so old leftovers don't pollute search, and preserves the exact relevance ranking of product search while surfacing `Leftovers` when searching `"chili"` or `"soup"`.

### 4. Expiration Push Digest Formatting (`internal/notify/scheduler.go`)
- **Choice**: In `LoadDigestSnapshot`, load unconsumed items' `name` alongside `product_id` and `due_on_date`. When a product has expiring (`Overdue` or `DueSoon`) items with non-empty `name`, emit `<Product Name> (<Item Name>)` entries (deduplicating identical `(product_id, item.name)` within the same bucket so 3 identical containers appear cleanly as one entry) in the digest snapshot; keep unnamed expiring items formatted as `<Product Name>`.
- **Rationale**: Surfaces actionable dish names in push notifications while leaving `product_name` untouched everywhere else.

### 5. UI Scoping & Entry Points
- **Choice**:
  - Show the **Name individual items** (`use_item_names`) checkbox only on `/products/new` and `/products/:id/edit` (`ProductFormPage.tsx`), never in `Scan → Purchase`'s inline Create New Product form.
  - Show optional `Item Name` in **Add Item** (`ProductDetailPage.tsx`) and `Scan → Purchase` (`Put Away Immediately` in `ScannerDrawer.tsx` / `PurchaseItemForm.tsx`) only when `product.use_item_names` is `true`.
  - Show `Item Name` in **Edit Item** (`ProductDetailPage.tsx`) whenever `product.use_item_names` is `true` OR `item.name` is already non-empty (so historical names remain editable/clearable even if the toggle is turned off).
  - Display `item.name` alongside `product_name` in `Items in Stock`, `Consumed History`, `/locations/:id`, `/go/i/:id`, `/go/p/:id`, `/go/l/:id`, and Scanner `Consume`/`Open`/`Transfer`/`Audit` candidate rows & confirmations—keeping `ProductsPage` rows strictly clean (`Leftovers`, count, soonest due date).

## Risks / Trade-offs

- **Customized `item` label templates stored in `label_templates`** → Users who previously saved a custom `item` template keep their custom JSON and can add `Item Name` in Settings → Label Printing (or reset to default); all uncustomized installs pick up the new `item.json` automatically.
- **Multiple items created in one batch (`quantity > 1`) with an `Item Name`** → All containers in that batch (e.g., 3 containers of `"Chicken Tortilla Soup"`) share that `name` cleanly, matching how batch leftovers are portioned and labeled.
- **Demo mode seed data** → Optionally keep existing demo data valid with default `use_item_names = 0` (or optionally showcase a sample named leftover if desired; not required).

## Migration Plan

1. Apply additive SQLite migration `017_named_items.sql` (`ALTER TABLE products ADD COLUMN use_item_names INTEGER NOT NULL DEFAULT 0;` and `ALTER TABLE items ADD COLUMN name TEXT;`).
2. Existing products default to `use_item_names = 0` and existing items default to `name = NULL`, requiring no backfill or manual operator steps.
