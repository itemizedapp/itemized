# Technical Design: Shopping Mode

## Context

See `proposal.md` for motivation and scope. Itemized is a single-binary Go (`net/http`) + SQLite application with a React/Vite/TanStack Query PWA frontend. Today:
- Shopping list membership is computed from `products.manually_added_to_shopping_list = 1` OR `in_stock_count < products.minimum_value`.
- `categories` form a tree (`parent_id`).
- `POST /api/workflows/purchase` creates real `items` rows, clears `manually_added_to_shopping_list`, and immediately triggers label printing (network drivers and/or `browser_pdf` URLs).
- `POST /api/items/{id}/transfer` recalculates `due_on_date` when moving across freezer/non-freezer boundaries and reprints `per_item` labels when `due_on_date` changes.
- All API traffic is currently REST over HTTP with no real-time push channel.

## Goals / Non-Goals

**Goals:**
- Provide shared, hierarchical Store Layouts editable by any authenticated user.
- Provide a single active Shopping Session per Store Layout that auto-joins across devices without session codes.
- Keep staged purchases isolated from live inventory until explicit checkout/commit.
- Sync session state (dismissals, staged cart, phase transitions, transfers) across devices with Go stdlib SSE and light fallback polling.
- Support deferred batch label printing (both network drivers and a single consolidated `browser_pdf`) and accurate upfront freezer due-date calculation.

**Non-Goals:**
- Offline-first / local-only conflict-free (CRDT) shopping mode with disconnected merges.
- Multiple concurrent active sessions for the same Store Layout.
- Price tracking, store receipt OCR, or multi-store split-list optimization.
- Changing existing standalone Purchase, Quick Add, or Transfer endpoints outside Shopping Mode.

## Decisions

### 1. Data Model (Migration `008_shopping_mode.sql`)

```sql
CREATE TABLE store_layouts (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE store_layout_categories (
    store_layout_id INTEGER NOT NULL REFERENCES store_layouts(id) ON DELETE CASCADE,
    category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    excluded INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (store_layout_id, category_id)
);

CREATE TABLE shopping_sessions (
    id INTEGER PRIMARY KEY,
    store_layout_id INTEGER NOT NULL REFERENCES store_layouts(id) ON DELETE CASCADE,
    phase TEXT NOT NULL DEFAULT 'shopping' CHECK (phase IN ('shopping', 'transferring', 'completed', 'cancelled')),
    started_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    committed_at TEXT,
    completed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- Enforce at most one active (shopping or transferring) session per layout
CREATE UNIQUE INDEX idx_shopping_sessions_active_layout
    ON shopping_sessions (store_layout_id)
    WHERE phase IN ('shopping', 'transferring');

CREATE TABLE shopping_session_dismissals (
    session_id INTEGER NOT NULL REFERENCES shopping_sessions(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    dismissed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (session_id, product_id)
);

CREATE TABLE shopping_cart_items (
    id INTEGER PRIMARY KEY,
    session_id INTEGER NOT NULL REFERENCES shopping_sessions(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    variant_id INTEGER REFERENCES variants(id) ON DELETE SET NULL,
    quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
    purchased_on_date TEXT,
    due_on_date TEXT,
    going_to_freezer INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    label_print_mode TEXT NOT NULL DEFAULT 'per_item' CHECK (label_print_mode IN ('none', 'single', 'per_item')),
    added_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE shopping_session_committed_items (
    session_id INTEGER NOT NULL REFERENCES shopping_sessions(id) ON DELETE CASCADE,
    item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    going_to_freezer INTEGER NOT NULL DEFAULT 0,
    non_freezer_due_on_date TEXT,
    transferred_at TEXT,
    PRIMARY KEY (session_id, item_id)
);
```

**Rationale**:
- Separating `shopping_cart_items` (staged) from `items` (real inventory) guarantees clean undo/put-backs and cancellation without mutating `items` or prematurely clearing `manually_added_to_shopping_list`.
- The partial unique index `idx_shopping_sessions_active_layout` enforces the "at most one active session per Store Layout" invariant at the database layer, making auto-join race-safe (`INSERT ... ON CONFLICT` / select active).
- `shopping_session_committed_items` tracks which committed items still need put-away (`transferred_at IS NULL`) and stores `going_to_freezer` + `non_freezer_due_on_date` so Transfer Mode has the exact freeze baseline without relying on `default_location.is_freezer`.

**Alternatives considered**:
- Creating `items` rows immediately with a `staged` flag: rejected because every inventory query (`listItems`, stock counts, summaries, notifications) would need `WHERE staged = 0` filters, increasing blast radius.

### 2. Tree-Aware Store Layout Ordering & Exclusions

- A Store Layout stores rows in `store_layout_categories` with `(sort_order, excluded)` for any category in the hierarchy.
- **Exclusion inheritance**: If any ancestor of a product's category has `excluded = 1`, that product is hidden from the session's shopping list.
- **Ordering resolution**: Each non-excluded category gets an effective sort rank from its own `sort_order` if present, otherwise inheriting its nearest ordered ancestor's `sort_order` (with subcategories ordered stably underneath), and finally any completely unordered/new categories sort at the bottom alphabetically so newly created categories are never silently hidden.
- **Permissions**: Any authenticated user (`member` or `admin`) can create, update, or delete Store Layouts.

### 3. Real-Time Multi-Device Sync via Stdlib SSE

- Add a lightweight in-memory `shoppingBroker` on `Server` (using `sync.RWMutex` + per-session subscriber channels of buffered `chan struct{}` or event payloads, zero external dependencies).
- Endpoint: `GET /api/shopping/sessions/{id}/events` (`Content-Type: text/event-stream`, `Cache-Control: no-cache`, `X-Accel-Buffering: no` for nginx proxies), emitting lightweight versioned events (`session_updated`, `phase_changed`, `session_closed`) plus periodic `: ping` keepalives every 25s.
- Every mutating session endpoint (`dismiss`, `undismiss`, `cart add/edit/delete`, `commit`, `transfer`, `complete`, `cancel`) publishes an event to the session's subscribers after committing to SQLite.
- Frontend subscribes via `EventSource` while in Shopping Mode and invalidates the TanStack Query session key on each event, with a gentle fallback refetch interval (e.g., 15s when SSE is disconnected or on window focus) so reverse proxies that buffer SSE still stay synced. Sync runs silently in the background without cluttering the Shopping Mode header with a live-status badge or icon.

**Alternatives considered**:
- WebSockets: requires a third-party library or complex stdlib upgrade handling and provides no advantage over SSE + REST mutations for small-household sync.
- Pure polling only: higher latency when two people are scanning simultaneously in the same aisle.

### 4. Upfront Freezer Due-Date Calculation & Transfer Baseline

- When adding or editing a staged cart item:
  - `going_to_freezer` defaults to `default_location.is_freezer` on the UI.
  - Effective due date calculation:
    1. Compute `non_freezer_due_on_date` from the user-entered `due_on_date` if provided, else `computeProductDueDate(product, purchasedOn)`.
    2. If `going_to_freezer == true` and `product.DefaultDueDaysOnFreeze > 0`, effective `due_on_date = purchasedOn + default_due_days_on_freeze` (overriding any entered non-freezer date, e.g., 10 days -> 365 days).
    3. Otherwise, effective `due_on_date = non_freezer_due_on_date`.
- On **Commit**:
  - Within a single SQLite transaction: create `quantity` rows in `items` with `location_id = product.DefaultLocationID`, `purchased_on_date`, effective `due_on_date`, `notes`; insert matching rows into `shopping_session_committed_items` (recording `going_to_freezer` and `non_freezer_due_on_date`); clear `manually_added_to_shopping_list = 0` for all distinct purchased `product_id`s; update session `phase = 'transferring'`, `committed_at = now`.
  - After transaction commit: batch-print labels across all committed items honoring each cart line's `label_print_mode` (`none`, `single`, `per_item`), collecting `print_warnings` for network drivers and a single consolidated multi-page `pdf_url` (or `pdf_urls`) for enabled `browser_pdf` printers.
- On **Transfer Mode** (`POST /api/shopping/sessions/{id}/transfer`):
  - Accepts `item_ids: []int64` and `location_id: int64`.
  - For each item, compare target `toLoc.IsFreezer` against the recorded `going_to_freezer` baseline (not `default_location.is_freezer`):
    - Same freeze state (`going_to_freezer == toLoc.IsFreezer`): update `items.location_id` without recalculating `due_on_date` and without reprinting labels.
    - Non-freezer -> Freezer (`!going_to_freezer && toLoc.IsFreezer`): apply `default_due_days_on_freeze` (if set) and reprint if `due_on_date` changed.
    - Freezer -> Non-freezer (`going_to_freezer && !toLoc.IsFreezer`): restore `non_freezer_due_on_date` (if present, else keep existing) and reprint if `due_on_date` changed.
  - Mark `shopping_session_committed_items.transferred_at = now`.
  - If zero untransferred items remain in the session, automatically transition `phase = 'completed'`, `completed_at = now`.

### 5. Shopping Scan / Add Drawer & Transfer Layout

- Use a modal/drawer styled identically to `ScannerDrawer` (`flex items-end justify-center sm:items-center` on `ModalBackdrop`, `max-w-2xl`) with a single `"Scan barcode or type to search..."` input inside `BarcodeScanner` (exposing an optional `onInputChange` callback for live product search results and quick new-product creation, with no separate second search box), while centering modal dialogs like `StoreLayoutEditorModal` (`flex items-end justify-center sm:items-center sm:p-4`).
- In Phase 2 (Transfer Mode), render the list of untransferred items first and place the target location selector + **Transfer Selected** / **Scan Location** action bar at the bottom below the list so users check items and then pick/scan the destination naturally from top to bottom.
- **Navigation & Mobile Bottom Dock**:
  - Place the **Shopping Mode** sidebar item between **Scan / Action** and **Quick Search** (keeping it visible in the mobile slide-out drawer while `Scan / Action` and `Quick Search` remain desktop-only in that section).
  - Expose a `MobileDockContext` from `Layout.tsx` so active Shopping Mode sessions replace the mobile bottom dock (`Inventory`, `Scan / Action`, `Search`) with shopping-specific controls (**Scan / Add Item** and **Finish Shopping & Print** / **Finish Shopping** in `shopping` phase; **Scan Location** and **Done** in `transferring` phase), hiding the duplicate top-header buttons on mobile and restoring the default dock automatically on unmount/exit.
- **Documentation & Screenshots**:
  - Extend `web/scripts/docs/screenshots.ts` to capture dedicated Shopping Mode screenshots (active grouped shopping list + Transfer Mode) into `docs/assets/`, embed them in `docs/use/shopping-mode.md`, and rebuild generated help/docs via `docs:build` and `docs:check`.
- Reuse `/api/scan/resolve`, `/api/products?status=all&q=...`, `/api/upc/lookup`, and `/api/upc/classify` so users can:
  - Scan a known barcode,
  - Search and select an existing catalog product (e.g., produce without barcodes), or
  - Create a new product (from an unknown barcode or typed search name) directly into the catalog and stage the purchase into `shopping_cart_items`.
- When the purchase form opens for a product, pre-populate the Due Date `<input type="date">` with the product's computed default due date (`purchased_on + (calculated_due_days ?? default_due_days)`, or `purchased_on + default_due_days_on_freeze` when `going_to_freezer` is checked) so the date picker opens close to the expected expiration date.

### 6. SQLite Single-Connection Concurrency Safety

- Itemized opens SQLite with `conn.SetMaxOpenConns(1)` to serialize writes cleanly.
- In `loadShoppingSessionDetail` and `loadShoppingCartItems`, all `*sql.Rows` cursors MUST be completely scanned and closed before executing any secondary per-product queries (such as `productRollingAverageDueDays` or `productRecentDueOffsets`), preventing connection-pool deadlocks when rejoining or refreshing sessions containing products with `use_average_for_due_date = 1`.

### 7. API Surface Summary

- **Store Layouts**:
  - `GET /api/store-layouts` (includes active session summary per layout, if any)
  - `POST /api/store-layouts`
  - `GET /api/store-layouts/{id}`
  - `PATCH /api/store-layouts/{id}`
  - `DELETE /api/store-layouts/{id}`
- **Shopping Sessions**:
  - `GET /api/shopping/sessions/active` (lists currently active sessions for sidebar badge & quick resume)
  - `POST /api/shopping/sessions` (body `{ store_layout_id }`: returns existing active session for that layout or creates a new one)
  - `GET /api/shopping/sessions/{id}` (full session state: phase, layout, grouped shopping list with `in_cart_quantity` & `needed_quantity`, dismissed items, staged cart items, untransferred committed items)
  - `GET /api/shopping/sessions/{id}/events` (SSE stream)
  - `POST /api/shopping/sessions/{id}/dismiss` / `DELETE /api/shopping/sessions/{id}/dismiss/{product_id}`
  - `POST /api/shopping/sessions/{id}/cart` (stage item; supports optional `new_product` / `barcode` creation into catalog)
  - `PATCH /api/shopping/sessions/{id}/cart/{cart_item_id}`
  - `DELETE /api/shopping/sessions/{id}/cart/{cart_item_id}`
  - `POST /api/shopping/sessions/{id}/commit` (commits cart, clears manual shopping-list pins, batch-prints labels, moves to `transferring`)
  - `POST /api/shopping/sessions/{id}/transfer` (transfers checked `item_ids` to `location_id`, auto-completes when none remain)
  - `POST /api/shopping/sessions/{id}/complete` (early exit from `transferring`)
  - `POST /api/shopping/sessions/{id}/cancel` (discards uncommitted `shopping` session)

## Risks / Trade-offs

- **[Risk] Reverse proxy buffers SSE responses** → Mitigation: Set `X-Accel-Buffering: no`, `Cache-Control: no-cache`, flush immediately on connect and on each event, send periodic comments, and run a 15s fallback refetch when SSE is disconnected.
- **[Risk] Two users tap "Finish Shopping & Print" simultaneously** → Mitigation: Perform commit inside a transaction that checks `phase = 'shopping'` with an atomic `UPDATE ... WHERE id = ? AND phase = 'shopping'` (checking `RowsAffected() == 1`); return `409 Conflict` to the second caller so labels are never double-printed.
- **[Risk] Deleting a Store Layout with an active session** → Mitigation: Reject `DELETE /api/store-layouts/{id}` with `409 Conflict` while an active session exists for that layout (or require cancelling/completing the trip first).
- **[Risk] Demo mode resets hourly** → Mitigation: Explicitly clear all six Shopping Mode tables (`shopping_session_committed_items`, `shopping_cart_items`, `shopping_session_dismissals`, `shopping_sessions`, `store_layout_categories`, `store_layouts`) in `internal/demo/manager.go` (`resetLocked`) in foreign-key-safe order and seed a fresh sample Store Layout in `internal/demo/seed.go`; SSE streams close cleanly when a session disappears.

## Migration Plan

1. Add `internal/db/migrations/008_shopping_mode.sql` with all six tables and indexes.
2. No backfill required; existing users start with zero store layouts and can create their first layout directly from Shopping Mode.
3. Rollback is safe because no existing tables or endpoints are altered destructively.
