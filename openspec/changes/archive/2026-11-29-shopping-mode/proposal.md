# Proposal

## Why

Grocery shopping in Itemized currently requires jumping between three separate flows: checking the Shopping List view, using the Scan / Action drawer to purchase items (which immediately commits inventory and prints labels), and later transferring items one-by-one into storage locations. Household members shopping together at the same store also have no way to organize the shopping list by store aisle order, stay in sync across devices, or defer label printing until they are home unpacking.

## What Changes

- Introduce **Shopping Mode**, an end-to-end, multi-device synced grocery trip workflow accessible from the Shopping List view ("Start / Resume Shopping") and the sidebar navigation (with a live active-trip badge).
- Introduce **Shared Store Layouts** (creatable and editable by any authenticated user) that define a logical category ordering and excluded categories (tree-aware across hierarchical categories, with newly added or unordered categories appended at the bottom).
- Support **multi-user / multi-device real-time sync** via Go stdlib Server-Sent Events (SSE) with light fallback refetch, where selecting a Store Layout automatically joins its active session (at most one active session per layout, no session codes).
- Support **Phase 1: Shopping (Staged Cart)**:
  - Display the shopping list grouped by Store Layout category order, hiding excluded categories and showing partial progress (`in_cart / needed`) for low-stock items.
  - Allow per-session item dismissal (with a collapsible undoable "Dismissed" list) without modifying the underlying shopping list.
  - Allow adding items via a right-side `Scan / Action`-style slide-over drawer with a unified `"Scan barcode or type to search..."` input (scanning barcodes, searching existing catalog products like produce, or creating new products directly into the catalog) or by tapping any shopping-list row, pre-populating the Due Date input with the product's computed default due date and staging purchases in the session cart without committing inventory or printing labels yet.
  - Include a `going_to_freezer` flag on staged cart entries (defaulting to `true` when the product's default location is a freezer, overridable upfront) that applies `default_due_days_on_freeze` over entered/computed purchase due dates so printed labels are immediately accurate.
  - Provide a running cart list to edit or remove staged entries, plus a "Cancel Trip" action to discard an uncommitted session cleanly.
- Support **Checkout Commit & Batch Label Printing**:
  - In a single transaction, commit all staged cart entries into real `items` rows (assigned `default_location_id`), clear `manually_added_to_shopping_list` on purchased products, batch-print labels to enabled network printers and/or return a single consolidated multi-page `browser_pdf` (omitting print controls/copy when `printers_enabled` is `false`), and transition the session to Transferring.
- Support **Phase 2: Transferring (Put-Away)**:
  - Display a synced list of committed session items not yet marked transferred, showing default location hints and supporting individual/grouped selection for multi-quantity purchases.
  - Allow checking one or more items and scanning a location QR code or selecting a location from a picker (or confirming default location), clearing transferred items from the list and using each item's staged `going_to_freezer` baseline to prevent spurious thaw/freeze label reprints.
  - Automatically complete and exit Shopping Mode when all items are transferred, or allow exiting early via a "Done" button (leaving remaining items in their default locations).

## Capabilities

### New Capabilities
- `shopping-mode`: Shared store layouts, multi-device SSE-synced shopping sessions, staged cart purchasing with upfront freezer due-date handling, checkout commit with deferred batch label printing, and post-checkout transfer put-away workflow.

### Modified Capabilities
<!-- None — existing purchase, transfer, label printing, and shopping-list auto-clear endpoints retain their current behavior. -->

## Impact

- **Database**: New migration adding tables for `store_layouts`, `store_layout_categories`, `shopping_sessions`, `shopping_session_dismissals`, `shopping_cart_items`, and `shopping_session_committed_items`.
- **Backend (`internal/api`, `internal/domain`)**: New Store Layout CRUD endpoints, Shopping Session lifecycle/cart/dismiss/commit/transfer endpoints, and a lightweight Go stdlib SSE broker (`internal/api` or `internal/shopping`) with zero external dependencies.
- **Frontend (`web/src`)**: New Shopping Mode page/route, Store Layout editor modal/view, synced Shopping List + Staged Cart + Transfer Mode views, Shopping List entry button, and sidebar navigation link with active-session badge.
- **Documentation & Tests**: Go unit/API/SSE tests, Vitest frontend tests, and help/API documentation updates.
