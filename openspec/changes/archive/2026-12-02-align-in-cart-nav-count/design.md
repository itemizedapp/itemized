# Design

## Context

See `proposal.md` for motivation and `specs/shopping-mode/spec.md` for the updated requirement and scenarios.

Currently:
- In `internal/api/shopping.go` (`buildShoppingState`), `Counts.NeedsDetails` increments per unreviewed `cartItems` row (`!ci.DetailsConfirmed`), whereas `Counts.InCart` is assigned `inCartUnits`, which sums `ci.Quantity` across `cartItems`.
- In `web/src/pages/ShoppingPage.tsx`, the top `In Cart` tab header computes `needsDetailsBadgeCount = needsDetailsItems.length` and `readyCartCount = confirmedCartItems.length`, so the top header displays entry counts (`needsDetailsBadgeCount + readyCartCount === cartItems.length`). Meanwhile, the `List` tab mobile bottom dock renders `In Cart ({counts.in_cart})`, and the `cart` tab disables `Finish & Print` / `Finish Shopping` when `counts.in_cart === 0`.
- In `web/src/components/Layout.tsx`, the sidebar `Shopping` badge displays `(shoppingCounts?.to_buy || 0) + (shoppingCounts?.in_cart || 0)`.

## Goals / Non-Goals

**Goals:**
- Align `GET /api/shopping` `counts.in_cart`, the `ShoppingPage` mobile bottom dock `In Cart (N)` indicator, and the sidebar `Shopping` badge with the top `In Cart` tab header count (`needsDetailsItems.length + confirmedCartItems.length`).
- Keep per-product unit quantities (`in_cart_quantity`, `captured`, `2 in cart` list badges, and cart item `Qty` controls) unchanged.

**Non-Goals:**
- Changing `/api/shopping-list` (`pending_quantity`), `in_cart_quantity`, `captured` thresholds, or cart auto-merge semantics.
- Changing `ShoppingCounts` JSON field names or adding new API fields.

## Decisions

### 1. Count staged cart entries (`len(cartItems)`) rather than distinct `product_id`s or sum of quantities
- **Decision**: Define `counts.in_cart` as the number of rows in `cart_items` (`len(cartItems)` on the backend and `cartItems.length` in `ShoppingPage`), matching `needsDetailsItems.length + confirmedCartItems.length`.
- **Rationale**:
  - The top `In Cart` tab header and `Needs Details (X)` / `Ready (Y)` section headers already count cart entries (`cart_items` rows), so `counts.in_cart = len(cartItems)` guarantees `counts.needs_details <= counts.in_cart` and exact agreement between the top tab header, the mobile bottom dock `In Cart (N)`, and the sidebar `Shopping` badge.
  - Counting distinct `product_id`s instead of `len(cartItems)` was rejected because a product can legitimately have both an unreviewed row (`Needs Details`) and a confirmed row (`Ready`) or distinct variants in `In Cart`, which would cause the bottom dock number to disagree with `Needs Details (X) + Ready (Y)` in the top header.
  - Keeping `SUM(quantity)` was rejected because it caused the reported mismatch (e.g., 1 entry with `quantity = 2` displaying `In Cart (2)` in the bottom dock vs `1` in the top header).

### 2. Compute `inCartCount = cartItems.length` directly in `ShoppingPage.tsx` and keep `counts.in_cart` aligned in `internal/api/shopping.go`
- **Decision**:
  - In `internal/api/shopping.go`, set `Counts.InCart = len(cartItems)` (removing `inCartUnits`, while preserving `inCartByProduct[ci.ProductID] += ci.Quantity` so `InCartQuantity` and `Captured` remain unit-based).
  - In `web/src/pages/ShoppingPage.tsx`, derive `const inCartCount = cartItems.length` and use it for the `List` tab mobile bottom dock (`In Cart (${inCartCount})` and active emerald styling), the `cart` tab `Finish & Print` / `Finish Shopping` disabled state (`inCartCount === 0`), and the dock `useEffect` dependencies.
  - In `web/src/components/Layout.tsx`, retain `(shoppingCounts?.to_buy || 0) + (shoppingCounts?.in_cart || 0)`, which automatically reflects entry counts once `counts.in_cart` is `len(cartItems)` without breaking existing `Layout` tests.
- **Rationale**: Updating both the backend `counts.in_cart` and `ShoppingPage.tsx` keeps the API contract consistent across SSE refreshes, the sidebar badge, and mocked unit tests where `cart_items` is the source of truth for the `In Cart` tab header.

### 3. No API versioning or migration required
- **Decision**: Update `ShoppingCounts.InCart` directly in place.
- **Rationale**: `ShoppingCounts` and `/api/shopping` were introduced on `main` after `v1.3.0` and have not been released yet, so no released API contract or database schema is affected.

## Risks / Trade-offs

- **Existing test fixtures expecting unit totals in `counts.in_cart`** → Update `internal/api/shopping_test.go` assertions where multi-unit cart rows previously asserted `Counts.InCart == 3` instead of `2` entries, and expand `web/src/pages/ShoppingPage.test.tsx` to cover multi-unit entries across top header, bottom dock, and `List` card progress.
- **Clients expecting total physical units in `counts.in_cart`** → None in the codebase; `List` item progress uses `in_cart_quantity` (`inCartByProduct`), and `Cart` cards render `item.quantity` directly.
