# Design

## Context

`ScannerDrawer` (`web/src/components/ScannerDrawer.tsx`) hosts the shared `Scan` modal across `Purchase`, `Consume`, `Open`, `Transfer`, and `Audit` workflows. When `Purchase` mode is idle (`!hasPurchaseContent`), it currently renders only `BarcodeScanner` so the modal stays compact when no barcode-less shortcuts are available. Selecting an existing product transitions into `applyPurchaseProduct` and renders `PurchaseItemForm` (`web/src/components/shopping/PurchaseItemForm.tsx`), pausing the live camera if enabled and resuming it on submission.

On the backend, `internal/api/workflows.go` handles scan resolution and purchase submissions (`POST /api/workflows/purchase`), while `internal/api/catalog.go` provides `loadProducts` to hydrate full `Product` records (including `calculated_due_days`, `category_name`, `default_location_name`, `use_item_names`, and stock stats). Barcodes live in the `barcodes` table linked via `variants(product_id)`. See `proposal.md` for motivation and `specs/barcode-scanning/spec.md` for behavioral contracts.

## Goals / Non-Goals

**Goals:**
- Surface top recent/frequent barcode-less products as one-tap `Quick Add` chips in idle `ScannerDrawer` Purchase mode.
- Exclude any product that has one or more barcodes across any of its variants.
- Open `PurchaseItemForm` pre-selected to the tapped product in one tap, automatically switching `use_item_names` products to `Put Away Immediately` and focusing `Item Name`.
- Keep the existing idle `Scan` compact layout untouched when zero barcode-less shortcuts exist.

**Non-Goals:**
- Manual pinning, hiding, or custom reordering of shortcuts by the user.
- Showing shortcuts in `Consume`, `Open`, `Transfer`, or `Audit` modes.
- Modifying `GET /api/products` filtering/status-count semantics or adding database migrations.

## Decisions

### 1. Dedicated `GET /api/workflows/purchase/shortcuts` endpoint vs. extending `GET /api/products`
- **Choice**: Register `GET /api/workflows/purchase/shortcuts` in `internal/api/server.go` (`handlePurchaseShortcuts` in `internal/api/workflows.go`), accepting optional `limit` (`1..20`, default `8`, HTTP `400` `"invalid limit"` otherwise).
- **Rationale**:
  - `GET /api/products` defaults to `status=in_stock`, computes household-wide `status_counts`, and has no `limit` parameter; frequent barcode-less staples (e.g., `Bananas`, `Leftovers`) are often purchased when out of stock (`in_stock_count == 0`).
  - Isolating shortcuts under `/api/workflows/purchase/shortcuts` avoids coupling to `/api/products` query semantics and prevents breaking existing frontend test mocks or API clients expecting `/api/products` behavior.
  - Matches `internal/api/resolve.go`'s pattern for bounded `limit` validation.
- **Alternative considered**: Adding `without_barcodes=true&sort=recent_purchase&limit=8` to `handleListProducts`. Rejected because it forces callers to pass `status=all` and mixes workflow-specific purchase recency ranking into the catalog list handler.

### 2. SQLite ranking and `loadProducts` hydration
- **Choice**: Run a single SQL query (`listPurchaseShortcutProductIDs`) selecting ordered `p.id`:
  ```sql
  SELECT p.id
  FROM products p
  LEFT JOIN items i ON i.product_id = p.id
  WHERE NOT EXISTS (
      SELECT 1
      FROM variants v
      JOIN barcodes b ON b.variant_id = v.id
      WHERE v.product_id = p.id
  )
  GROUP BY p.id
  ORDER BY
      CASE WHEN COUNT(i.id) > 0 THEN 1 ELSE 0 END DESC,
      COALESCE(MAX(COALESCE(NULLIF(i.purchased_on_date, ''), substr(i.created_at, 1, 10))), '') DESC,
      COUNT(i.id) DESC,
      COALESCE(MAX(i.created_at), '') DESC,
      COALESCE(MAX(i.id), 0) DESC,
      p.use_item_names DESC,
      p.created_at DESC,
      p.id DESC
  LIMIT ?
  ```
  If no IDs are returned, respond immediately with `{"products": []}` (avoiding unnecessary hydration queries). Otherwise call `s.loadProducts(ctx, "")`, index by `p.ID`, and return products in the exact SQL-ranked order.
- **Rationale**: Includes both in-stock and consumed items in purchase history so regularly repurchased items remain ranked at the top even when currently out of stock, breaks same-day ties by purchase count and newest item creation, prioritizes `use_item_names` products (like `Leftovers`) and newly created products when purchase history is sparse, and guarantees identical `Product` fields (`calculated_due_days`, `default_location_name`, etc.) to `GET /api/products` with zero duplicated hydration logic.
- **Alternative considered**: Re-implementing rolling-average due-day and stock hydration inside `workflows.go`. Rejected to avoid drift with `catalog.go`.

### 3. Frontend query lifecycle, destination switching, and `Item Name` focus
- **Choice**:
  - Fetch `GET /api/workflows/purchase/shortcuts?limit=8` via React Query (`queryKey: ["purchase-shortcuts"]`, `enabled: mode === "purchase"`) inside `ScannerDrawerContent`, defaulting to `[]` while loading or if unmocked in isolated unit tests.
  - Add `void qc.invalidateQueries({ queryKey: ["purchase-shortcuts"] });` to `invalidateInventoryQueries` (`web/src/api.ts`) so purchasing, creating, merging, or editing products/barcodes keeps shortcuts current.
  - Extend `applyPurchaseProduct` in `ScannerDrawer.tsx` with an optional `destinationOverride?: PurchaseDestination` parameter so `unreviewedQtyForProductId` uses `const effectiveDest = opts?.destinationOverride ?? purchaseDestination;` within the same click handler when overriding `"cart"` to `"immediate"`.
  - Add optional `itemNameInputRef?: React.RefObject<HTMLInputElement | null>` to `PurchaseItemFormProps` (`web/src/components/shopping/PurchaseItemForm.tsx`) attached to the `Item Name` `<input>`, and trigger a one-shot `pendingFocusItemName` state + `useEffect` in `ScannerDrawerContent` when clicking a `use_item_names` shortcut (clearing it immediately after calling `.focus()` and in `resetSubState()`).
- **Rationale**: When `purchaseDestination` starts as `"cart"` (e.g., opened from `/shopping`), switching to `"immediate"` and rendering `PurchaseItemForm`'s `Item Name` input occurs on the next React commit. Using a one-shot state flag + `useEffect` focuses the input reliably across that transition without stealing focus when the user later edits other fields or manually toggles destinations.
- **Alternative considered**: Calling `focus()` synchronously in the click handler or setting `autoFocus` on `PurchaseItemForm`'s `Item Name` input. Synchronous `focus()` fails when the input isn't mounted yet (e.g., switching from `"cart"`), and unconditional `autoFocus` would unexpectedly jump focus on `AddItemModal` or `CartReviewModal` callers.

### 4. UI layout and compact idle height preservation
- **Choice**: Render the `"Quick Add"` strip (`data-testid="purchase-quick-add"`) as a direct conditional block in `ScannerDrawerContent` only when `mode === "purchase" && !hasPurchaseContent && purchaseShortcuts.length > 0`, using `flex flex-wrap gap-1.5` buttons with `max-w-full` and `<span className="truncate">` alongside a decorative `Plus` icon (`aria-hidden="true"`).
- **Rationale**: Omitting any wrapper when `purchaseShortcuts.length === 0` keeps `scanner-body` at a single child in idle `Purchase` mode (matching `Consume` and `Open` compact height), while wrapping pills with truncation fit cleanly on both narrow mobile drawers and desktop modals.

## Risks / Trade-offs

- **Hydrating via `loadProducts(ctx, "")`**: `loadProducts` queries all products to compute rolling averages and stock stats, matching existing `getProductByID` and `handleResolveProductName`. → Acceptable for household-scale catalogs; short-circuiting when SQL returns 0 IDs avoids any overhead when all products have barcodes.
- **Destination override on `use_item_names` shortcuts**: Tapping `Leftovers` when `Add to Cart` is active switches the drawer toggle to `Put Away Immediately` because `Add to Cart` omits per-item naming. → Users can still flip the toggle back to `Add to Cart` manually if desired without losing product selection.
- **Existing tests mocking `/api/products` without mocking `/api/workflows/purchase/shortcuts`**: Unhandled fetch mocks in isolated unit tests may reject or return `{}`. → Guard `purchaseShortcuts` parsing safely (`data?.products ?? []`) and handle query errors silently in the chip strip (hiding it rather than showing an error banner on idle open).

## Migration Plan

No database schema migrations or configuration changes required. Additive endpoint and UI enhancement only; fully reversible.
