# Design

## Context

See [proposal.md](proposal.md) for motivation and scope. Technically, all changes are confined to the React + Tailwind frontend (`web/src/`). No Go HTTP handlers, API response shapes, or SQLite schema migrations are required — single-item `Mark Spoiled` reuses `POST /api/items/bulk` (`action: "consume"`, `reason: "spoiled"`, `item_ids: [id]`), and single-item `Delete Item` reuses `DELETE /api/items/:id`.

Two existing UI building blocks already establish the target look and feel:
- `BulkActionBar` (`web/src/components/BulkActionBar.tsx`) defines the grouped `w-48` adaptive desktop popover and `< lg` upward mobile bottom sheet with hairline group dividers, muted neutral slate icons, and destructive rose actions at the bottom.
- `ProductsPage` (`web/src/pages/ProductsPage.tsx`) defines the quiet neutral-until-hover `Consume` button (`border-slate-300 bg-slate-50 ... hover:border-amber-400 hover:bg-amber-50 hover:text-amber-800`).

## Goals / Non-Goals

**Goals:**
- Provide one reusable `ActionMenu` component that works cleanly inside headers, cards, AND `overflow-x-auto` desktop tables without clipping.
- Keep `BulkActionBar`'s external props, `data-testid` attributes, and mobile `Select all` sheet header item unchanged while sharing the group/menu/sheet rendering primitives with `ActionMenu`.
- Reduce `/products/:id` desktop `Items in Stock` from 9–10 cramped columns to 5 scannable columns and tighten mobile cards, Price History, and Variants & Barcodes while keeping every datum accessible.
- Roll out one consistent action hierarchy across Product Detail, Location Detail, Locations, Categories, and Stores.

**Non-Goals:**
- Moving Product Detail sections behind tabs (kept as a single scrollable page for this change).
- Changing any backend endpoints, data models, or `ShoppingPage` one-handed in-store cards.
- Changing global keyboard shortcut behavior or regenerating docs screenshots (only done during `release-prepare`).

## Decisions

### 1. Shared `ActionMenu` with Portal-based Desktop Popover
Create `web/src/components/ActionMenu.tsx` exporting:
- Types: `ActionMenuItem`, `ActionMenuGroup` (and `BulkOverflowItem` / `BulkOverflowGroup` can alias or extend them for backwards compatibility).
- Shared presentation helpers:
  - `ActionMenuGroups`: renders non-empty `groups` separated by `<div className="my-1 border-t border-slate-200 dark:border-slate-800" />` with muted neutral slate icons (`text-slate-500 dark:text-slate-400`) and rose destructive styling. Supports both compact desktop popover item classes (`px-3 py-2 text-xs rounded-lg`) and touch-friendly mobile sheet classes (`px-3.5 py-2.5 text-sm rounded-xl`).
  - `ActionMenuSheet`: the `< lg` upward bottom-sheet backdrop + dialog shell (`role="dialog"`, `aria-modal="true"`, header with `title` and close `X`, optional `headerSlot` or `leadingItem` so `BulkActionBar` can keep its `Select all / Deselect all` button at the top).
- `ActionMenu` component:
  - Trigger button (defaults to icon-only `MoreHorizontal` with required `triggerAriaLabel`, customizable `triggerClassName` / `triggerContent` / `disabled`).
  - **Desktop (`>= 1024px` / `lg`)**: Renders the `w-48` popover (`role="menu"`) via `createPortal(..., document.body)` using `position: fixed` coordinates derived from `triggerRef.current.getBoundingClientRect()`.
    - *Why portal + fixed instead of `position: absolute`*: The desktop `Items in Stock` table sits inside `<div className="hidden overflow-x-auto md:block">`. An `absolute` popover inside a `<td>` gets clipped by `overflow-x-auto` (especially on rows near the bottom or edges). A body portal with `fixed` positioning is immune to any ancestor `overflow-x-auto` or `overflow-hidden`.
    - Computes `top` / `bottom`, right-aligned `left` (clamped inside `[8, window.innerWidth - width - 8]`), adaptive upward vs. downward placement against `#main-content` (matching `BulkActionBar`'s `preferredPlacement`: `"down"` default for top-level triggers/rows, `"up"` for sticky bottom bulk bars), and `maxHeight` with `overflow-y-auto` on very short viewports.
    - Repositions or closes cleanly on `resize` and `#main-content` / `window` scroll (`scroll` listener with capture/passive), and dismisses on outside `mousedown` (checking both `triggerRef` and `menuRef`) or `Escape` (`e.stopPropagation()` so parent modals/navigation don't also handle it).
  - **Mobile (`< 1024px`)**: Renders `ActionMenuSheet` via `createPortal(..., document.body)` with `sheetTitle` (e.g., `"Product actions"`, `"Item actions"`, `"Variant actions"`, `"Location actions"`, `"Category actions"`, `"Store actions"`).
  - **Note on Tailwind responsive rendering**: Because jsdom tests don't evaluate CSS media queries unless hidden classes or viewport checks are used, keep the dual desktop/mobile approach clean: either use `hidden lg:block` / `lg:hidden` wrappers inside the portal (matching `BulkActionBar`'s exact pattern so both CSS responsiveness and existing test assertions work cleanly) — avoiding flaky `matchMedia` listeners.
  - **Alternative considered**: Wrapping every table in `overflow-visible` on `lg+` — rejected because narrow desktop laptops (`768px–1024px`) still benefit from `overflow-x-auto` safety, and portal positioning handles arbitrary card/table containers identically.

### 2. Refactoring `BulkActionBar` to Reuse Shared Primitives
- Keep `BulkActionBar`'s sticky desktop bar and mobile dock takeover intact, with all existing `data-testid` attributes (`desktopBar`, `desktopMoreMenu`, `mobileDock`, `mobileSheet`).
- Inside `BulkActionBar`, render the desktop `More` popover contents and mobile `More` sheet via `ActionMenuGroups` and `ActionMenuSheet` (passing `Select all / Deselect all` as `leadingItem` on mobile). `BulkActionBar`'s own `desktopMoreMenu` can remain positioned relative to its floating bar (or use the portal helper) — keeping its `data-testid` and `bottom-full`/`top-full` class behavior tested in `BulkActionBar.test.tsx`.

### 3. Consolidated 5-Column Desktop Table & Compact Mobile Cards on `ProductDetailPage`
Desktop `Items in Stock` table (`hidden md:block`):
1. Checkbox (`w-10` select-all / per-row checkbox)
2. `Item / Variant`:
   - Primary line: `it.name` (if set, bold) + `it.variant_name` (if set, muted separator when both present; if neither is set and no measurement, `—`).
   - Inline pill right beside the primary text: `formatItemMeasurement(it)` (so items without a variant like `1.5 lb` still read clearly at the front instead of floating inside `Purchase`).
   - Secondary line(s) underneath when present: muted `it.notes` (`whitespace-pre-wrap break-words text-xs text-slate-600 dark:text-slate-400`) and `renderFieldEntries(...)` for `itemCustomFields` (preserving sensitive reveal/hide and image thumbnails).
3. `Location`: `it.location_name || "—"` (`text-xs text-slate-600 dark:text-slate-400`).
4. `Purchase`:
   - Line 1 (when price or store is set): formatted price (`font-medium text-slate-900 dark:text-slate-100`) and store name (`text-slate-600 dark:text-slate-400`, separated by `·`).
   - Line 2: `Purchased ${it.purchased_on_date}` (or `—` when all purchase fields are empty).
5. `Due`:
   - Due date rendered with overdue/due-soon pill styling matching `ProductsPage` when past due or within soon threshold (using `localTodayISO()` / `addDaysISO()` from `web/src/utils/dueDate.ts` — checking whether `dueSoon` uses a fixed window like 7 days or backend flags; if no per-item backend flag exists on `Item`, render plain due date by default and rose overdue pill when `it.due_on_date < localTodayISO()`, avoiding inventing an arbitrary client-side due-soon threshold that could disagree with the server!).
   - Compact `Opened ${it.opened_on_date}` neutral/amber badge rendered underneath **only** when `it.opened_on_date` is set.
6. `Actions` (`whitespace-nowrap text-right`):
   - Quiet neutral `Consume` button matching `ProductsPage`: `inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-amber-400 hover:bg-amber-50 hover:text-amber-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-amber-500/60 dark:hover:bg-amber-500/20 dark:hover:text-amber-200`.
   - `ActionMenu` trigger (`...`, `aria-label="Actions for item #${it.id}"`, `preferredPlacement="down"`):
     - Stock group: `Open` (only when `!it.opened_on_date`), `Edit`, `Mark Spoiled`
     - Labels group: `Print Label` (only when `printersEnabled`)
     - Destructive group: `Delete Item` (rose; calls `window.confirm("Delete this item?")` then `DELETE /api/items/${it.id}`, removes from `selectedIds`, refreshes, shows status toast)

*Note on due-soon check*: `web/src/utils/dueDate.ts` currently only contains `addDaysISO`, `todayISO`, `localTodayISO`, and `computeDefaultDueISO`, and `Item` does not carry server `overdue`/`due_soon` booleans. Checking `it.due_on_date < localTodayISO()` cleanly highlights overdue items without inventing a mismatched due-soon window; if the `Item` API payload already includes `overdue`/`due_soon`, reuse those instead.

Mobile `Items in Stock` cards (`space-y-2.5 md:hidden`):
- Top row: padded checkbox + `Item / Variant` & `Location` stacked left, right-aligned due status pill/date (plus `Opened` badge only when set).
- Middle (only when present): single muted purchase summary line (`$7.49 · Neighborhood Market · Purchased 2026-12-05`), notes in subtle contrasting surface (`bg-slate-50 dark:bg-slate-900/80`), and `itemCustomFields`.
- Bottom row: right-aligned `[Consume]` (quiet neutral) + `[...]` `ActionMenu` (`sheetTitle="Item actions"`).

Single-item mutations reuse existing patterns:
- `handleSingleMarkSpoiled(itemId)` posts `POST /api/items/bulk` with `{ action: "consume", item_ids: [itemId], reason: "spoiled" }`, removes `itemId` from selection, refreshes, and calls `showUndoToast([itemId], \`Marked spoiled: ${product.name}\`)`.
- `handleSingleDelete(itemId)` confirms `window.confirm("Delete this item?")`, calls `DELETE /api/items/${itemId}`, removes `itemId` from selection, refreshes, and calls `showStatusToast("Deleted 1 item.")`.

### 4. Price History 3-Column Store Grid & 5-Row Initial Cap
In `web/src/components/products/PriceHistorySection.tsx`:
- Change store comparison summary grid from `sm:grid-cols-2` to `sm:grid-cols-2 lg:grid-cols-3`.
- Add `const [showAllEntries, setShowAllEntries] = useState(false);` and reset it to `false` inside a `useEffect` whenever `productId` or `range` changes so switching to `All` doesn't unexpectedly dump dozens of rows.
- Slice `const visibleEntries = showAllEntries ? effectiveData.entries : effectiveData.entries.slice(0, 5);` and share it across both mobile stacked cards and desktop table rows.
- When `effectiveData.entries.length > 5`, render a single centered/full-width quiet text button below the list/table: `"Show all ${effectiveData.entries.length} purchases"` / `"Show fewer"` with `aria-expanded={showAllEntries}`.

### 5. Collapsible Barcode Form & Overflow Menu on Variant Cards
In `web/src/pages/ProductDetailPage.tsx`:
- Track `const [expandedBarcodeVariantIds, setExpandedBarcodeVariantIds] = useState<Record<number, boolean>>({});`.
- Replace each variant card's inline `Pencil` and `Trash2` icon buttons with a `[...]` `ActionMenu` (`Edit Variant` | divider | destructive rose `Delete Variant`).
- When `!expandedBarcodeVariantIds[v.id]`, render a quiet `+ Add barcode` button below existing barcode badges. Clicking it expands the paired `[Add barcode... | Scan | Qty | Add]` form (with a small `Cancel` / collapse `X` button if desired) and keeps it open after adding so users can scan multiple barcodes in a row. Keep `barcodeDrafts` intact across collapse/expand.

### 6. App-Wide Action Hierarchy Matrix

| Surface | Primary (solid indigo) | Secondary / Quiet Inline | `ActionMenu` (`...`) |
|---|---|---|---|
| `/products/:id` header | _(none — `+ Add Item` below is primary)_ | `Add to List` / `On List`, neutral `Edit` | `Print Label` (if enabled) \| `Delete Product` (rose) |
| `/products/:id` item row/card | _(none)_ | Quiet neutral `Consume` (amber on hover) | `Open` (if unopened), `Edit`, `Mark Spoiled` \| `Print Label` (if enabled) \| `Delete Item` (rose) |
| `/products/:id` variant card | _(none)_ | Quiet `+ Add barcode` toggle | `Edit Variant` \| `Delete Variant` (rose) |
| `/locations/:id` header | `Audit` | Neutral `Edit`, neutral `Print Location Label` (if enabled) | _(none — avoids 1-item menu)_ |
| `/locations` tree row | _(none)_ | `Audit` (if `item_count > 0`) | `Edit`, `Print Label` (if enabled) \| `Delete` (rose) |
| `/categories` tree row | _(none)_ | `Fields` | `Edit` \| `Delete` (rose) |
| `/shopping/stores` card | _(none)_ | _(none)_ | `Edit` \| `Delete` (rose) |

## Risks / Trade-offs

- **[Risk] Extra click for infrequent actions (`Edit`, `Delete`, `Print Label`, `Open`)** -> Mitigation: Highest-frequency action (`Consume` on items, `Audit` on locations, `Fields` on categories, `Add to List` / `Edit` on product header) stays one-click inline; single-item `Mark Spoiled` and `Delete Item` actually become *fewer* clicks than selecting a checkbox first.
- **[Risk] Existing unit tests click inline `Edit` / `Delete` / `Print` / `Open` buttons directly** -> Mitigation: Update `ProductDetailPage.test.tsx`, `TaxonomyPages.test.tsx`, and `StoreLayoutsPage.test.tsx` to open the corresponding `ActionMenu` trigger first, and add focused unit tests in `ActionMenu.test.tsx`.
- **[Risk] Portal popover positioning drifts on scroll or gets clipped near viewport edges** -> Mitigation: Compute fixed coordinates from `getBoundingClientRect()` clamped to viewport padding (`8px`), compute `maxHeight` dynamically when space is tight, and close or reposition on `scroll` / `resize`.
- **[Risk] Client-side `due_on_date` comparison timezone mismatch** -> Mitigation: Use `localTodayISO()` (existing helper in `web/src/utils/dueDate.ts`) for overdue styling so dates match the user's local calendar day.
