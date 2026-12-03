# Spec Delta

## MODIFIED Requirements

### Requirement: Unified Shopping navigation and context-aware mobile dock
The web application SHALL expose one **`Shopping`** sidebar link (`/shopping`) showing the to-buy count badge and `In Cart` / `Put Away` indicator, redirect `/?status=shopping_list` and `/shopping/:id` to `/shopping`, preserve uninterrupted tab and sidebar navigation, hide duplicate desktop primary actions on mobile viewports, and replace the mobile bottom dock while on `/shopping` with a flush 2-column `grid-cols-2` icon-over-label dock matching the app's default dock style and progressing left-to-right from indigo to emerald (`List`: `Scan to Cart` | `In Cart (N)`; `In Cart`: `Scan to Cart` | `Finish & Print` [or `Finish Shopping`]; `Put Away`: `Set Location` | `Done`), restoring the default dock when leaving `/shopping`. Both `GET /api/shopping` `counts.in_cart` (used by the sidebar `Shopping` badge as `to_buy + in_cart`) and the `List` tab mobile bottom dock `In Cart (N)` button SHALL count staged cart entries (`len(cart_items)`, matching the sum of the top `In Cart` tab header badges `Needs Details + Ready`) rather than summing unit quantities, while per-product `in_cart_quantity` and `captured` progress on `List` remain unit-based.

#### Scenario: Unified Shopping link and legacy redirects
- **WHEN** a user views the sidebar or navigates to `/?status=shopping_list` or `/shopping/42`
- **THEN** the sidebar shows one `Shopping` link with live counts and legacy URLs redirect cleanly to `/shopping`

#### Scenario: Mobile bottom dock adapts to the active Shopping tab without blocking navigation
- **WHEN** a user switches between `List`, `In Cart`, and `Put Away` on `/shopping` on a mobile viewport
- **THEN** the mobile bottom dock renders a flush 2-column grid with indigo left (`Scan to Cart` on `List`/`In Cart`, `Set Location` on `Put Away`) and emerald/secondary right (`In Cart (N)` on `List`, `Finish & Print` on `In Cart`, `Done` on `Put Away`), hides duplicate top-right desktop `Set Location`/`Done` buttons on mobile, restores the default dock when navigating away, and never freezes tab or sidebar navigation

#### Scenario: In Cart mobile bottom dock and sidebar counts match top In Cart header for multi-unit entries
- **WHEN** `In Cart` contains 1 staged entry with `quantity = 2` alongside 2 uncaptured items on `List`
- **THEN** `GET /api/shopping` reports `counts.in_cart = 1`, the mobile bottom dock on `List` displays `In Cart (1)` matching the top `In Cart` tab header badge `1`, the sidebar `Shopping` badge shows `3` (`to_buy + in_cart`), and the `List` card continues displaying `2 in cart`
- **AND** when `In Cart` contains 1 `Needs Details` entry (`quantity = 2`) and 2 `Ready` entries (`quantity = 3` and `1`), the mobile bottom dock displays `In Cart (3)` matching the top `In Cart` split tab header (`1` | `2`) rather than summing unit quantities to `6`
