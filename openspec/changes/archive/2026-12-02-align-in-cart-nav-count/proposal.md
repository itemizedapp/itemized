# Proposal

## Why

On `/shopping`, the top `In Cart` tab header badge counts staged cart entries (matching `Needs Details (X)` + `Ready (Y)`), whereas the `List` tab mobile bottom dock (`In Cart (N)`) and sidebar `Shopping` badge read `counts.in_cart`, which currently sums unit quantities across all cart rows. When any staged cart entry has a quantity greater than 1, the bottom navigation number disagrees with the top `In Cart` tab header (for example, showing `In Cart (2)` in the bottom dock while the top `In Cart` tab shows `1`).

## What Changes

- Change `GET /api/shopping` `counts.in_cart` from the sum of cart unit quantities to the count of staged cart entries (`len(cart_items)`), matching the sum of `Needs Details` and `Ready` entries shown in the top `In Cart` tab header.
- Keep per-product `in_cart_quantity` and `captured` list-progress calculations strictly unit-based so `List` cards continue showing unit progress (e.g., `2 in cart`) and crossing off items once `in_cart_quantity >= needed_quantity`.
- Drive the `ShoppingPage` mobile bottom dock `In Cart (N)` label/active styling and `Finish & Print` / `Finish Shopping` disabled check from the cart entry count (`cartItems.length`) so the bottom navigation always matches the top `In Cart` header.
- Keep the sidebar `Shopping` badge formula (`to_buy + in_cart`) aligned with entry counts automatically via the updated `counts.in_cart`.

## Capabilities

### New Capabilities

### Modified Capabilities
- `shopping-mode`: Update `Unified Shopping navigation and context-aware mobile dock` so `counts.in_cart`, the mobile bottom dock `In Cart (N)` button, and the sidebar `Shopping` badge count staged cart entries rather than summing unit quantities, matching the top `In Cart` tab header.

## Impact

- Backend API: `internal/api/shopping.go` (`buildShoppingState`) and `internal/api/shopping_test.go`.
- Web UI: `web/src/pages/ShoppingPage.tsx`, `web/src/pages/ShoppingPage.test.tsx`, and `web/src/components/Layout.test.tsx`.
- Changelog: `changelog.d/Fixed/align-in-cart-nav-count.md`.
