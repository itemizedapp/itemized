# Design

## Context

See `proposal.md` for motivation. Currently:
- `POST /api/shopping/put-away/transfer` (`internal/api/shopping.go`) delegates to `placePutAwayItems`, which iterates over `item_ids`, executes individual `UPDATE items` and `DELETE FROM shopping_put_away_items` queries directly on `s.DB` (not inside a transaction), and reprints `per_item` labels when `due_on_date` changes.
- `POST /api/shopping/put-away/done` (`internal/api/shopping.go`) calls `placePutAwayItems` with `targetLocationID = nil`, which only updates `items.due_on_date` when `dueChanged` is true and assumes `items.location_id` already equals `p.DefaultLocationID`.
- `POST /api/shopping-list/{id}/put-away` (`internal/api/shopping_list.go`), `POST /api/workflows/purchase` (`internal/api/workflows.go`), and `POST /api/items` (`internal/api/items.go`) already run their writes inside SQLite transactions, but ignore default location updates when a non-default `location_id` is chosen.
- On the frontend, `ShoppingPage.tsx` renders the `Set Location` modal with QR scanning and `<HierarchySelect>` + `Move N Item(s)`, and `PurchaseItemForm.tsx` renders the `Location` selector in `destination === "immediate"` (used by `ScannerDrawer.tsx` and `AddItemModal.tsx`).

## Goals / Non-Goals

**Goals:**
- Provide explicit, opt-in default-location updates (`set_as_default_location`, default `false`) during Put Away and immediate Purchase/Put Away API calls with zero automatic default drift.
- Guarantee atomicity across item placement, put-away queue cleanup, and `products.default_location_id` updates within one SQLite transaction before post-commit label printing.
- Keep remaining put-away units of a product consistent if an earlier partial Put Away updated `products.default_location_id` and the user later clicks `Default Location` or `Done`.
- Keep the UI clean and non-intrusive by hiding the toggle unless a non-default destination is selected, and keeping payloads minimal/backward-compatible when unchecked.

**Non-Goals:**
- No automatic inference or background mutation of `products.default_location_id` from historical item locations or generic inventory `Transfer` actions.
- No database schema changes or SQLite migrations (`products.default_location_id` already exists).
- No changes to `Add to Cart` staging (cart items do not select a destination `location_id` until Put Away).

## Decisions

### 1. Transactional `placePutAwayItems` and Put Away Done Sync (`internal/api/shopping.go`)
Wrap `placePutAwayItems` in a single `s.DB.BeginTx(ctx, nil)` transaction (rolling back on error, committing before `printBatchToActivePrinters` / `browserBatchPDFURLs`):
- Track `updatedProducts := make(map[int64]bool)` for distinct products whose items were actually found in `shopping_put_away_items` and placed.
- When `targetLocationID != nil && setAsDefaultLocation`, update `products SET default_location_id = ?, updated_at = ? WHERE id = ? AND default_location_id != ?` once per distinct placed product ID inside the same transaction, incrementing `res.defaultLocationUpdated` when `RowsAffected() > 0` (or tracking `res.inventoryChanged = true` whenever any item or product changed).
- When `targetLocationID == nil` (`POST /api/shopping/put-away/done` / `Default Location`), check whether `prev.LocationID == nil || *prev.LocationID != p.DefaultLocationID`; if so, update `location_id = p.DefaultLocationID` alongside `due_on_date` so any remaining put-away units follow a recently updated default location.
- Expose `default_location_updated` in the `POST /api/shopping/put-away/transfer` JSON response, and publish both `s.publishShoppingChanged("put_away_updated")` and `s.publishInventoryChanged()` when `res.inventoryChanged || res.defaultLocationUpdated > 0`.

**Alternative considered:** Updating `products.default_location_id` in a separate query or separate API call from the frontend (`PATCH /api/products/{id}`). Rejected because two requests can partially fail, race with SSE refreshes, and cannot guarantee atomic commit with item movement.

### 2. Consistent `set_as_default_location` Flag Across Purchase & Put-Away Endpoints
Accept `SetAsDefaultLocation bool` (`json:"set_as_default_location"`) in:
- `POST /api/shopping/put-away/transfer` (`handleTransferPutAwayItems`)
- `POST /api/shopping-list/{id}/put-away` (`handlePutAwayShoppingListProduct`)
- `POST /api/workflows/purchase` (`handlePurchaseWorkflow`, only when `req.ProductID != nil` since `new_product` already sets `default_location_id`)
- `POST /api/items` (`handleCreateItems`)

In `handlePutAwayShoppingListProduct`, `handlePurchaseWorkflow`, and `handleCreateItems`, validate `location_id` (existing FK / existence check + `insertItemsTx` / `INSERT INTO items`) first, and only run `UPDATE products SET default_location_id = ?, updated_at = ? WHERE id = ? AND default_location_id != ?` inside the same `tx` when `req.SetAsDefaultLocation && req.LocationID != nil && *req.LocationID > 0 && *req.LocationID != product.DefaultLocationID`. In `handlePurchaseWorkflow`, run this update before `tx.Commit()` so the subsequent `s.getProductByID` returns the updated `default_location_id` in the HTTP 201 response.

### 3. Shopping Mode `Put Away` -> `Set Location` Modal UI (`web/src/pages/ShoppingPage.tsx`)
In `ShoppingPage.tsx`:
- Add `setAsDefaultLocation` boolean state (default `false`), reset to `false` whenever the `Set Location` modal opens or closes.
- Compute `selectedPutAwayItems` from `putAwayItems` matching `selectedPutAwayIds`, derive `distinctSelectedProducts` (unique `{ id, name }`), and determine `hasNonDefaultSelection = putAwayLocId > 0 && selectedPutAwayItems.some((item) => item.default_location_id !== putAwayLocId)`.
- Whenever `putAwayLocId` changes such that `!hasNonDefaultSelection`, reset `setAsDefaultLocation` to `false` so stale checked state cannot carry over if the user switches back to the default location and then to another location.
- Render an opt-in checkbox card (matching the bordered card styling of `Going to freezer` in `PurchaseItemForm.tsx`) between `<HierarchySelect>` and the `Move N Item(s)` button only when `hasNonDefaultSelection` is `true`:
  - Single distinct product: `"Also set as default location for <Product>"`
  - Multiple distinct products: `"Set as default location"`
- When submitting `Move N Item(s)`, pass `setAsDefaultLocation` to `handleTransferToLocation`. Omit `set_as_default_location` from the JSON request body when `false`, and include `set_as_default_location: true` when `true`.
- Keep QR scan auto-transfer (`handleLocationQrCapture`) passing `false` so scanning a location QR does not silently alter product defaults without an explicit opt-in.
- On success, `applyShoppingUpdate(res.shopping)` and `invalidateInventoryQueries(qc)` refresh shopping, product, product-detail, location, and quick-search caches, and show a confirmation toast (noting when the default location was updated).

**Alternative considered:** Disabling the checkbox instead of hiding it when the selected location already matches the default. Hiding it (with state reset) keeps the modal clean when no location or the existing default is chosen and satisfies the issue's "Hide or disable" criterion while avoiding confusing disabled states on multi-product selections.

### 4. Immediate Purchase Toggle in `PurchaseItemForm` (`PurchaseItemForm.tsx`, `ScannerDrawer.tsx`, `AddItemModal.tsx`)
Add optional props to `PurchaseItemFormProps`:
- `defaultLocationId?: number | null`
- `productName?: string`
- `setAsDefaultLocation?: boolean`
- `onSetAsDefaultLocationChange?: (checked: boolean) => void`

Render the opt-in checkbox card below `<HierarchySelect>` inside the `destination === "immediate"` branch only when `!creatingNew && onSetAsDefaultLocationChange && purchaseLocId > 0 && defaultLocationId != null && purchaseLocId !== defaultLocationId`, labeled `"Also set as default location for <productName>"` (falling back to `"Also set as default location"` if `productName` is empty).
- In `ScannerDrawer.tsx`, maintain `setAsDefaultLocation` state, reset it to `false` on sub-state reset / product selection / when `purchaseLocId === purchaseProduct?.default_location_id` or `purchaseDestination !== "immediate"`, and pass `...(setAsDefaultLocation ? { set_as_default_location: true } : {})` in the `/api/workflows/purchase` payload alongside `invalidateInventory()`.
- In `AddItemModal.tsx`, maintain `setAsDefaultLocation` state, reset it to `false` when `purchaseLocId === product.default_location_id`, and include `...(setAsDefaultLocation ? { set_as_default_location: true } : {})` in the `/api/workflows/purchase` payload alongside `invalidateInventoryQueries(qc)`.

## Risks / Trade-offs

- **Stale `item_ids` in `POST /api/shopping/put-away/transfer`** → Only update `products.default_location_id` for products whose items actually existed in `shopping_put_away_items` and were placed during the transaction, never from raw unverified `item_ids`.
- **Partial put-away of multi-unit products** → If a user puts away 1 of 2 items for a product with `set_as_default_location: true`, `products.default_location_id` changes while item #2 remains in `shopping_put_away_items` with its original `items.location_id`. Updating `items.location_id` in `placePutAwayItems` when `targetLocationID == nil` ensures subsequent `Default Location` or `Done` moves item #2 to the updated default rather than leaving it at the old location.
- **Existing test payload expectations** → `ShoppingPage.test.tsx` asserts `{ item_ids: [500], location_id: 11 }` when moving without the toggle. Omitting `set_as_default_location` from the JSON payload when `false` preserves exact backward compatibility while sending `set_as_default_location: true` when enabled.
- **Label reprints when changing location** → Because `placePutAwayItems` already evaluates `going_to_freezer` vs `toLoc.is_freezer`, moving an item to a freezer (or out of a freezer) during Put Away with `set_as_default_location: true` will naturally update `due_on_date` and trigger `per_item` label reprints after the transaction commits.
