# Design

## Context

See `proposal.md` for motivation. Today Itemized has:
- **Two UI workflows**: `/?status=shopping_list` inside `ProductsPage.tsx` (backed by `shopping_list_pending`, `ShoppingListPendingSection.tsx`, and `ShoppingPutAwayModal.tsx`) and `/shopping` + `/shopping/:id` in `ShoppingPage.tsx` (backed by `store_layouts`, `shopping_sessions`, `shopping_cart_items`, `shopping_session_dismissals`, `shopping_session_committed_items`, and `ShoppingPurchaseModal.tsx`).
- **Two purchase scanner modals**: `ScannerDrawer.tsx` (`Purchase` mode committing directly to `items` via `/api/workflows/purchase`) and `ShoppingPurchaseModal.tsx` (a 1,474-line near-duplicate staging to a session cart).
- **External integration contract**: Five `/api/shopping-list` endpoints (registered in `internal/api/server.go`, advertised in `/api/integrations`, and documented in `docs/api.md`) plus `GET /api/summary` used by Home Assistant blueprints.

## Goals / Non-Goals

**Goals:**
- Unify all shopping and put-away flows onto `/shopping` with three independent household-shared tabs: **`List`**, **`In Cart`**, and **`Put Away`**.
- Convert Store Layouts into a zero-friction view organizer on `List` (`All Stores` default + saved stores for aisle ordering and category exclusions), removing explicit shopping sessions.
- Merge `shopping_list_pending` and session-scoped `shopping_cart_items` into one household-wide `shopping_cart_items` table with `details_confirmed`, backing both the web UI and `/api/shopping-list`.
- Support 1-tap `Add to Cart` (`details_confirmed = false`) alongside barcode scanning (`details_confirmed = true`), smart auto-merge on scan, `Needs details` indicators + step-through review, and a soft confirmation prompt at `Finish & Print`.
- Standardize **Scan / Action (`Purchase`)** (with an `Add to Cart` vs. `Put Away Immediately` toggle) and **Cart Enrichment / Edit** onto one cohesive sheet chrome and shared Purchase/Enrichment form component, removing duplicated modals.
- Stream all household shopping mutations (including `/api/shopping-list` calls from Home Assistant) over a single SSE endpoint (`GET /api/shopping/events`).

**Non-Goals:**
- Maintaining parallel per-store isolated shopping carts or explicit multi-session trips.
- Modifying `GET /api/summary` or Home Assistant automation blueprints (`shopping_reminder.yaml` already links to `/shopping`).
- Changing `/api/integrations` capability keys (`shopping_list.read`, `shopping_list.check`, `shopping_list.add`, `shopping_list.remove`, `shopping_list.put_away` remain `true`).

## Decisions

### 1. SQLite Migration `010_unify_shopping.sql`
Create household-wide tables and preserve any in-flight user data cleanly before dropping legacy tables:
- **`shopping_cart_items`** (replaces both session-scoped `shopping_cart_items` and `shopping_list_pending`):
  - Columns: `id INTEGER PRIMARY KEY`, `product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE`, `variant_id INTEGER REFERENCES variants(id) ON DELETE SET NULL`, `quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0)`, `purchased_on_date TEXT`, `due_on_date TEXT`, `going_to_freezer INTEGER NOT NULL DEFAULT 0`, `notes TEXT`, `label_print_mode TEXT NOT NULL DEFAULT 'per_item' CHECK (label_print_mode IN ('none', 'single', 'per_item'))`, `details_confirmed INTEGER NOT NULL DEFAULT 0`, `added_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL`, `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`.
- **`shopping_dismissals`**: `product_id INTEGER PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE`, `dismissed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL`, `created_at TEXT NOT NULL`.
- **`shopping_put_away_items`**: `item_id INTEGER PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE`, `going_to_freezer INTEGER NOT NULL DEFAULT 0`, `non_freezer_due_on_date TEXT`, `created_at TEXT NOT NULL`.
- **Data migration in `010_unify_shopping.sql`**:
  1. Copy rows from legacy `shopping_cart_items` joined to `shopping_sessions` where `phase = 'shopping'`, setting `details_confirmed = 1`.
  2. Copy rows from `shopping_list_pending` into `shopping_cart_items` with `details_confirmed = 0`, deriving `going_to_freezer` from the product's default location (`COALESCE((SELECT is_freezer FROM locations WHERE id = p.default_location_id), 0)`) and `label_print_mode` from `p.label_print_mode`.
  3. Copy distinct `product_id` rows from `shopping_session_dismissals` belonging to `phase = 'shopping'` sessions into `shopping_dismissals`.
  4. Copy untransferred rows (`transferred_at IS NULL`) from `shopping_session_committed_items` belonging to `phase = 'transferring'` sessions into `shopping_put_away_items`.
  5. Drop `shopping_session_committed_items`, `shopping_session_dismissals`, old `shopping_cart_items`, `shopping_sessions`, and `shopping_list_pending`.
- **Demo Mode (`internal/demo/manager.go`)**: Update table wipe order to `shopping_put_away_items`, `shopping_cart_items`, `shopping_dismissals`, `store_layout_categories`, `store_layouts` before re-seeding the sample store layout.
- *Alternative considered*: Keeping `shopping_list_pending` separate and merging only in the UI. Rejected because it perpetuates dual write paths, split queries, and inconsistent partial put-away/cart semantics.

### 2. Unified Backend API & Household SSE Broker
- **`GET /api/shopping`** (optional `?store_layout_id=<id>`):
  - Returns:
    - `store_layout`: selected layout summary or `null` (when `All` is selected or the requested ID no longer exists, falling back cleanly to `All` without 404).
    - `groups`: category-grouped shopping list items (non-dismissed, non-excluded when a layout is selected; includes `needed_quantity`, `in_cart_quantity`, `captured`, `reason` [`manual` | `low_stock`], `default_location_id`, `default_location_name`, `default_location_is_freezer`, `default_due_days`, `calculated_due_days`, `default_due_days_on_freeze`, `label_print_mode`).
    - `dismissed_items`: currently hidden products with `product_id`, `name`, `category_name`.
    - `cart_items`: all `shopping_cart_items` ordered with unreviewed (`details_confirmed = false`) items first, then oldest/newest consistently, including `details_confirmed`, `effective_due_on_date`, `going_to_freezer`, `variant_id`, `variant_name`, `label_print_mode`, `notes`, and product metadata needed by the enrichment sheet.
    - `put_away_items`: all `shopping_put_away_items` joined with `items`/`products`/`variants`/`locations`.
    - `counts`: `{ to_buy, in_cart, needs_details, put_away }` (used for tab badges and sidebar badge).
- **SSE (`internal/api/shopping_broker.go`)**:
  - Replace the per-session subscriber map with a single household subscriber set served at `GET /api/shopping/events`.
  - Every mutation to `/api/shopping/*`, `/api/shopping-list*`, `/api/store-layouts*`, `/api/items` (when clearing cart rows), or `/api/workflows/purchase` (when clearing cart rows) emits an update event so open clients invalidate `["shopping"]` and `["shopping-summary"]` / `["products", "counts"]`.
- **Unified Shopping Mutation Endpoints**:
  - `POST /api/shopping/cart`: accepts product/new-product/variant/barcode payload + `quantity`, `purchased_on_date`, `due_on_date`, `going_to_freezer`, `notes`, `label_print_mode`, `details_confirmed` (default `true` for full-form submissions).
  - `PATCH /api/shopping/cart/{id}`: updates cart item fields and/or sets `details_confirmed` (`true` on `Review` / `Edit` save).
  - `DELETE /api/shopping/cart/{id}`: deletes one cart item.
  - `DELETE /api/shopping/cart`: clears all `shopping_cart_items` (`Clear Cart`).
  - `POST /api/shopping/cart/commit`: runs in a single transaction—requires at least one cart item (returning HTTP 409 when empty), creates `items` in each product's `default_location_id` with effective due dates, inserts into `shopping_put_away_items` (appending alongside any existing unplaced items), clears `manually_added_to_shopping_list` on purchased products, deletes all `shopping_cart_items` and `shopping_dismissals`, then runs post-commit batch printing with a bounded server-side detached context and broadcasts SSE.
  - `POST /api/shopping/dismiss` and `DELETE /api/shopping/dismiss/{productId}`: manage `shopping_dismissals`.
  - `POST /api/shopping/put-away/transfer`: moves selected `item_ids` to `location_id` using each item's `going_to_freezer` baseline from `shopping_put_away_items` (preventing spurious thaw/reprint when a freezer-default product had `going_to_freezer = false`), deletes those rows from `shopping_put_away_items`, and broadcasts SSE.
  - `POST /api/shopping/put-away/done`: clears remaining `shopping_put_away_items` (leaving items in their `default_location_id`) and broadcasts SSE.
- **Store Layouts (`GET/POST/PATCH/DELETE /api/store-layouts`)**: Remove the HTTP 409 active-session delete guard.

### 3. Backward-Compatible `/api/shopping-list` Endpoints
- `internal/api/shopping_list.go` reads/writes `shopping_cart_items` directly instead of `shopping_list_pending`:
  - `GET /api/shopping-list`: sums `quantity` across `shopping_cart_items` per `product_id` into `pending_quantity`, picking the earliest/first `purchased_on_date` when set.
  - `PUT /api/shopping-list/{id}`:
    - `checked: true` with zero cart rows inserts a row with `details_confirmed = 0`, `quantity = supplied || max(base_need, 1)`, `purchased_on_date = supplied || todayUTC`, `going_to_freezer = default_location.is_freezer`, `label_print_mode = product.label_print_mode`.
    - `checked: true` when cart row(s) already exist updates supplied fields on the target unreviewed row (or sole existing row) without incrementing on retries; if multiple rows exist and `quantity` is omitted, no-ops cleanly.
    - `checked: false` deletes all `shopping_cart_items` rows for `product_id` without clearing `manually_added_to_shopping_list`.
  - `DELETE /api/shopping-list/{id}`: deletes all `shopping_cart_items` rows for `product_id` and clears `manually_added_to_shopping_list`.
  - `POST /api/shopping-list/{id}/put-away`: validates `quantity <= sum(cart_items.quantity)`, creates `items` directly, decrements/deletes `shopping_cart_items` rows in order (`details_confirmed ASC, id ASC`), clears `manually_added_to_shopping_list`, prints labels, and returns HTTP 409 `"no pending quantity to put away"` if no cart rows exist.
  - `POST /api/items` and `POST /api/workflows/purchase` clear `shopping_cart_items` for the purchased `product_id` atomically alongside `manually_added_to_shopping_list = 0`.

### 4. Auto-Merge Semantics on Scan
- Inside `POST /api/shopping/cart`, when `details_confirmed == true` and `shopping_cart_items` contains one or more rows for `product_id` with `details_confirmed = 0`:
  1. Walk unreviewed rows in `id ASC` order subtracting `remaining = req.Quantity`:
     - If `row.Quantity <= remaining`: delete `row` and `remaining -= row.Quantity`.
     - If `row.Quantity > remaining`: update `row.Quantity = row.Quantity - remaining` and `remaining = 0`.
  2. Insert the new confirmed (`details_confirmed = 1`) cart entry with `req.Quantity` (and variant/barcode/due/freezer/notes/label_mode).
  3. Return updated cart state and broadcast SSE.
- In the UI (`ScannerDrawer` Purchase mode when destination is `Add to Cart`), look up unreviewed cart entries for the selected/scanned product from the cached `["shopping"]` query:
  - Display an info banner (`"Matching '<product>' in cart (N needing details)"`).
  - Pre-fill `Quantity` with `max(unreviewedQty, barcodeSuggestedQty)`.
- *Alternative considered*: Only merging when opened via a row's `Scan` button. Rejected because users unloading groceries often tap `Scan / Add Item` once and scan every item continuously; auto-merging eliminates duplicate entries in both flows.

### 5. Cohesive Scan / Purchase / Enrichment UI Architecture
- **Extract shared `PurchaseItemForm` (`web/src/components/shopping/PurchaseItemForm.tsx`)**:
  - Single unified form rendered inside both `ScannerDrawer.tsx` (`Purchase` mode) and `CartReviewModal.tsx` (single-item `Review / Edit` and `Review 1 of N` step-through).
  - Consistent `max-w-2xl` bottom-docked mobile / centered desktop sheet chrome matching `BarcodeScanModal.tsx`.
  - Unified field layout:
    1. New-product fields (when creating new: Name + live similar-products, Category, Default Location, Due days / rolling average, optional Product Measurement).
    2. Responsive grid: `Quantity`, `Purchased Date`, `Due Date`, conditional `Label Mode` (omitted when `!printersEnabled`).
    3. Placement slot:
       - `Add to Cart` / Cart Enrichment: `Going to freezer` toggle card (recomputes `Due Date` using `default_due_days_on_freeze` unless manually edited).
       - `Put Away Immediately`: freezer-aware `Location` `HierarchySelect` (with inline location creation + freezer due-date recomputation).
    4. `Notes (optional)`.
    5. Collapsible `Variant & Barcode Details`: existing-variant `<select>` (for existing products when variants exist), variant name, primary barcode + pack qty + inline scan button, optional second barcode + pack qty + inline scan button, and optional variant measurement.
- **Context-aware `ScannerDrawer` (`Layout.tsx`)**:
  - `openScanner(mode?, options?)` accepts `{ purchaseDestination?: "cart" | "immediate" }` (or derives default `"cart"` when `loc.pathname.startsWith("/shopping")` and `"immediate"` elsewhere).
  - `Purchase` mode shows a segmented destination toggle (`Add to Cart` | `Put Away Immediately`) directly above the scanner body so users can switch mid-scan without losing product context.
  - Delete `ShoppingPurchaseModal.tsx`, `ShoppingPutAwayModal.tsx`, and `ShoppingListPendingSection.tsx`.
- **Cart Enrichment (`CartReviewModal.tsx`)**:
  - Supports `mode: "single"` (edit/enrich one cart item) or `mode: "queue"` (`Review 1 of N` step-through from the soft `Finish & Print` prompt, with `Skip`, `Save & Next`, and `Save & Finish & Print` on the final item).
  - Includes an integrated barcode scanner bar / `Scan to enrich` toggle right above the shared `PurchaseItemForm` so scanning an item's barcode attaches its variant, pack quantity, and barcode immediately.

### 6. Unified `/shopping` Page, Navigation & Routes
- **`ShoppingPage.tsx` (`/shopping`)**:
  - **Header**: `All Stores` + saved Store Layouts `<select>` dropdown with `Edit Store` (shown when a layout is selected) and `New Store` (without a decorative store icon, `Manage Stores`, `Live` badge, or duplicate Help button), persisted in URL query (`?store=`) / `localStorage`.
  - **Tabs & Badges (`?tab=list|cart|put-away`)**: **`List (N)`**, **`In Cart`** entry-count split pill (`Needs Details` amber left | `Ready` indigo right, omitting whichever side is zero and showing indigo `0` when empty), **`Put Away (N)`**.
  - **Shared Chrome**: Uniform `h-9` top-left secondary buttons (`Add to list`, `Clear Cart`, `Reprint Labels`), desktop-only (`hidden lg:flex`) top-right indigo -> emerald actions (`Scan to Cart`, `Finish & Print`, `Set Location`, `Done`), two-tier bottom-aligned `rounded-2xl` cards matching inventory mobile cards, app-consistent floating bottom status/error toasts (`ProductsPage.tsx` pattern), and dashed transparent empty-state placeholders (`border-dashed` with no background color, placing **`Scan Item to Cart`** leftmost on `List` and `In Cart`).
  - **`List` tab**: inline `+ Add to list` search/create bar, Store-ordered/all category groups, 1-tap `Add to Cart` (`details_confirmed = false`), crossed-off styling (`line-through`, muted emerald tint, omitted `Need N` badge, secondary `Add to Cart`) once `in_cart_quantity >= needed_quantity`, `Details` modal trigger, `Hide for now` + collapsible `Hidden for now` restore section.
  - **`In Cart` tab**: minimal **`Needs Details (X)`** section heading above **`Ready (Y)`** (without an inline amber menu box or `Confirm defaults` button), per-card `Scan` and `Review` on unreviewed cards, quantity stepper + `Edit` on ready cards, `Clear Cart`, and `Finish & Print` (or `Finish Shopping` when `!printersEnabled`). Clicking `Finish & Print` with unreviewed items opens the soft confirmation sheet (`Review items (N)` vs. `Use defaults & Print anyway`).
  - **`Put Away` tab**: items start unchecked by default; duplicate `product_id` items collapse into a product group container (collapsed by default, expand/collapse chevron right of title & count/selection pills for flush left-alignment with single-item cards, parent checkbox toggling all children with `indeterminate` state on partial selection, expandable `#1`/`#2` child cards); `Reprint Labels` (when `printersEnabled`); **`Set Location`** modal combining `<BarcodeScanner allowQrCodes={true} />` (auto-camera on mobile, inline `locationScanError` banner inside the modal, sending `{ input }` to `/api/scan/resolve`) and `<HierarchySelect>` + `Move N Item(s)`; `Done` leaves unmoved items in their default locations.
  - **Mobile Bottom Dock**: flush 2-column `grid-cols-2` icon-over-label cells matching `Layout.tsx` with left-to-right indigo -> emerald progression (`List`: `Scan to Cart` | `In Cart (N)`; `In Cart`: `Scan to Cart` | `Finish & Print` [or `Finish Shopping`]; `Put Away`: `Set Location` | `Done`), restoring default dock on unmount, with memoized `Layout` contexts and ref-stabilized registration to avoid navigation stalls.
- **Navigation & Redirects**:
  - `Layout.tsx`: single `Shopping` link (`/shopping`) with to-buy badge and `In Cart` / `Put Away` indicator; remove `Shopping List` from the Inventory status list and remove the separate `Shopping Mode` link.
  - `App.tsx`: redirect `/shopping/:id` -> `/shopping`; in `ProductsPage.tsx`, redirect `/?status=shopping_list` -> `/shopping` and rename `Mark Bought` to `Add to Cart` across table/cards/bulk bar (`ProductsBulkBar.tsx`).
  - `shortcuts.ts`: update `g s` route to `/shopping` and label `Shopping`.
  - `screens.ts`: update `shopping` label to `Shopping`, remove `shopping-session`.
  - `SettingsPage.tsx`: update `Quick Actions` description to reference `Consume` and `Add to Cart`.

## Risks / Trade-offs

- **Migration of active sessions into one household state** → Migration `010` merges any active `shopping` cart rows, `shopping_list_pending` rows, and `transferring` committed items cleanly without data loss; if a household somehow had two active layouts in `shopping` phase concurrently before upgrading, both sets of cart rows are preserved together in `shopping_cart_items`.
- **Auto-merge quantity surprises when scanning two different variants** → Decrementing unreviewed quantity (`2 -> 1` when scanning 1 unit) ensures scanning Variant A (`x1`) followed by Variant B (`x1`) cleanly consumes the `2` unreviewed units without double-counting or silently dropping the second unit.
- **Docs and executable API guide synchronization** → Because `internal/docsverify/api_docs_test.go` executes `docs/api.md` examples against an in-process server and `make docs-check` validates `screens.ts`, `shortcuts.ts`, capability coverage, and 600-word user guide limits, docs and screenshots must be updated in the same change.
