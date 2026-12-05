# Design

## Context

See `proposal.md` for motivation. Currently across the frontend:
- `web/src/components/Layout.tsx` renders a fixed `<nav aria-label="Mobile navigation">` bottom dock on `< lg` (`< 1024px`) defaulting to a 3-column grid (`Inventory` | `Scan / Action` | `Search`), and exposes `useMobileDock()` so child pages can take over the dock inside `grid-cols-1`.
- `web/src/pages/ShoppingPage.tsx` uses `useMobileDock()` to render a 2-column icon-over-label dock (`grid-cols-2`) with left-to-right `indigo` -> `emerald` actions (`Scan to Cart` | `In Cart (N)`, `Scan to Cart` | `Finish & Print` / `Finish Shopping`, and `Set Location` | `Done`), with no dock control to return to Inventory.
- `web/src/components/ProductsBulkBar.tsx` takes over `useMobileDock()` when `selectedCount > 0` on `< 1024px` using a 3-zone horizontal inline strip (`X selected` | single `Consume` or `Add to Cart` button | `More`), leaving out the second primary action and omitting stacked icon-over-label tiles.
- `web/src/scrollRestore.ts` stores `main-content` scroll offsets keyed by URL in an in-memory `Map`, but does not remember the last visited Inventory URL when switching to `/shopping` or `/search`, nor does it preserve `ProductsPage` checkbox selections across drilling into `/products/:id` and returning back.
- Button colors conflict across views: `Consume` is `indigo-600` in `ProductsBulkBar.tsx`, `rose-600` in `ProductDetailPage.tsx`, and `emerald-600` in `QrActionPage.tsx`; `Open` is `amber-600` in `ProductDetailPage.tsx` and `sky` in `QrActionPage.tsx`; and `"Scan / Action"` (sidebar/dock/onboarding) disagrees with `"Scan & Action"` (`ScannerDrawer.tsx` header).

## Goals / Non-Goals

**Goals:**
- Unify the mobile bottom dock language around Shopping Mode's icon-over-label tiles and purposeful semantic colors while keeping Shopping Mode's `indigo` -> `emerald` right-hand action pair intact.
- Separate **navigation landmarks** (mobile top-header underline tabs for `Inventory` and `Shopping`) from **contextual bottom dock actions** (`Scan` on `/` idle & subpages, `grid-cols-2` on `/shopping`, 4-slot bulk bar on list selection, hidden on `/settings` & `/help`), preserving the user's last Inventory URL (`/?status=...`, filters, search, sort) and scroll position across `Inventory <-> Shopping`.
- Ground mobile Inventory users (`/` on `< 1024px`) with segmented status pills (`In Stock | Due Soon | Overdue | All`) and named removable filter chips, while moving Shopping Mode's Store Layout bar below its workspace tabs on `List` only so Inventory and Shopping share identical row-for-row symmetry.
- Preserve checked `ProductsPage` selections across navigating to `/products/:id` and returning back, while widening mobile card checkbox hit targets to reduce mis-taps.
- Upgrade the mobile mass-action dock to a 4-slot stacked icon-over-label bar with two primary actions and align the desktop floating bulk bar to the same priorities and colors.
- Standardize the `"Scan / Action"` / `"Scan & Action"` naming to **`Scan`** and establish a consistent 4-hue semantic color system (`emerald`, `amber`, `indigo`, `rose`, plus `slate`) across docks, bulk bars, the Scan modal, `ProductDetailPage`, and `QrActionPage`.

**Non-Goals:**
- Changing backend API endpoints, database schema, or Shopping Mode tab structure (`List`, `In Cart`, `Put Away`).
- Adding new bulk endpoints or modifying quick-action / cart staging semantics.
- Coloring inactive mode tabs in `ScannerDrawer.tsx` (only the active tab and primary submit CTA take the mode's semantic hue so the modal stays uncluttered).

## Decisions

### 1. Grounded Mobile Top-Header Tabs, Inventory Sub-View Grounding & Pure-Action Bottom Docks (`Layout.tsx`, `ProductsPage.tsx`, `ShoppingPage.tsx`)
Separate landmark navigation from bottom-bar actions while aligning `/` and `/shopping` row-for-row:

- **Mobile top-header underline tabs (`Layout.tsx`, `lg:hidden`)**:
  - When `loc.pathname === "/"` or `loc.pathname === "/shopping"`, replace the single `<h1>{title}</h1>` inside the fixed `h-[calc(4rem+env(safe-area-inset-top))]` header with a text-only 2-tab underline switcher keeping header height unchanged (`64px` + safe area):
    - **`Inventory`**: `Link` to `getLastInventoryUrl()` (saving scroll when leaving `/`, no-op when already on `/`), rendered with a flush bottom `border-b-2 border-indigo-600 dark:border-indigo-400` when `loc.pathname === "/"`.
    - **`Shopping`**: `Link` to `"/shopping"` (saving `saveMainScrollPosition` when leaving `/`), rendered with a flush bottom `border-b-2 border-emerald-600 dark:border-emerald-400` when `loc.pathname === "/shopping"` and an inline `emerald` count pill (`activeShoppingCount` when `> 0`, matching the sidebar badge).
  - On all other routes (`/shopping/stores`, `/products/:id`, `/locations`, `/categories`, `/settings`, `/help`, `/search`, `/go/*`) and on desktop (`>= 1024px`), render `<h1>{title}</h1>` as before.
  - Keep Lucide's `Store` icon on the `Shopping` link in the sidebar / slide-out drawer (distinct from `ShoppingCart` in `In Cart`).

- **Pure-action mobile bottom dock (`Layout.tsx`, `ShoppingPage.tsx`, `< 1024px`)**:
  - **Omitted on utility/management routes**: Hide `<nav aria-label="Mobile navigation">` completely when `loc.pathname === "/settings"` or `loc.pathname === "/shopping/stores"` or `loc.pathname === "/help"` or `loc.pathname.startsWith("/help/")`, and omit `pb-[calc(5rem+env(safe-area-inset-bottom))]` on `<main>` on those routes so Settings, Store Layouts, and Help get full vertical height.
  - **Default dock (`/` idle and all non-settings/help subpages)**: Render `grid-cols-1` with a single full-width `[ScanBarcode] Scan` button (`bg-indigo-600 text-white active:bg-indigo-700`, opening `ScannerDrawer`).
  - **Shopping Mode (`loc.pathname === "/shopping"` inside `ShoppingPage.tsx`'s `mobileDock`)**: Restore the clean 50/50 **`grid-cols-2`** action dock (desktop `lg:flex` toolbar buttons keep `Scan to Cart`):
    - `List` tab: `[ScanBarcode] Scan` (`bg-indigo-600 text-white`, still opens `ScannerDrawer` in `purchase` mode with `purchaseDestination: "cart"`) | `[ShoppingCart] In Cart` (`bg-emerald-600 font-semibold text-white` when `inCartCount > 0` else muted `slate`, with clean `"In Cart"` label and overlaid `bg-white text-emerald-700` corner count badge on `ShoppingCart` when `inCartCount > 0`).
    - `In Cart` tab: `[ScanBarcode] Scan` (`bg-indigo-600 text-white`, with `purchaseDestination: "cart"`) | `Finish & Print` / `Finish Shopping` (`bg-emerald-600`).
    - `Put Away` tab: `Set Location` (`bg-indigo-600`) | `Done` (`bg-emerald-600`).

- **Mobile Inventory view & filter grounding (`ProductsPage.tsx`, `lg:hidden`)**:
  - Add a mobile-only segmented status pill strip (`In Stock`, `Due Soon`, `Overdue`, `All`) with explicit **`h-9`** button height (matching Shopping Mode's `List | In Cart | Put Away` `h-9` pill buttons so both pill bars share the same `46px` outer height), using `data?.status_counts` to show compact amber (`Due Soon`) and rose (`Overdue`) count badges when `> 0`. Switching status pills preserves active `category_id`, `location_id`, `q`, and `sort` URL parameters.
  - When `location_id` or `category_id` is active on mobile, display named removable filter chips (e.g., `Fridge ×`, `Dairy ×`) using resolved hierarchy/display names from `/api/locations` and `/api/categories` right below the toolbar.

- **Cohesive `List` toolbar & dedicated `Store Layouts` page (`ShoppingPage.tsx`, `StoreLayoutsPage.tsx`, `App.tsx`, `screens.ts`)**:
  - Set `h-9` button height on the `List | In Cart | Put Away` workspace tab buttons to lock height parity with Inventory's mobile status pills.
  - Replace the boxed `List`-tab store bar and separate `+ Add to list` row with a single `@container` `flex flex-nowrap items-center gap-2` toolbar matching Inventory's `min-h-[38px] rounded-xl` toolbar geometry:
    - Store `<select>` (`min-w-0 flex-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 px-3 text-sm text-slate-900 dark:text-white`, showing `All Stores` and saved layouts).
    - Gear `<Link to="/shopping/stores">` (`aria-label="Manage Store Layouts"`, `title="Manage Store Layouts"`, `Settings` icon, `min-h-[38px] min-w-[38px] rounded-xl border`, icon-only below `540px` and `"Manage Stores"` at `@[540px]+`).
    - Solid indigo **`Add to List`** toggle button (`min-h-[38px] min-w-[38px] rounded-xl bg-indigo-600 text-white`, `Plus` icon, icon-only `+` below `540px` and `"Add to List"` at `@[540px]+`), standardizing capital `L` (`"Add to List"`) and removing the duplicate desktop `Scan to Cart` button on `List` (since desktop sidebar already has `Scan`).
  - Upgrade the `In Cart` (`Clear Cart`, desktop `Scan to Cart`, desktop `Finish & Print` / `Finish Shopping`) and `Put Away` (`Reprint Labels`, desktop `Set Location`, desktop `Done`) toolbar buttons from `h-9 rounded-lg` to cohesive `min-h-[38px] rounded-xl` sizing.
  - Add **`StoreLayoutsPage.tsx`** at `/shopping/stores` (registered in `App.tsx` **before** `/shopping/:id` redirect and registered in `screens.ts` as `{ id: "shopping-stores", kind: "route", label: "Store Layouts", routePath: "/shopping/stores" }`): renders `<-` back link to `/shopping`, heading + `+ New Store` button, list of saved Store Layouts showing name + ordered aisle/excluded summary with `Edit` (`StoreLayoutEditorModal`) and `Delete` (confirmation, clearing `selectedStoreId` if active) controls.

*Alternative considered*: Keeping a `Shopping <-> Inventory` button in the bottom-left corner of the dock or stacking a second header row below `{title}`. Rejected because bottom-left toggles only show the opposite destination (making mobile users lose their place) and a two-row header consumes extra vertical space and repeats `Inventory`/`Shopping` twice; inline underline tabs inside the single `4rem` top header keep the bar compact while dedicating the bottom dock purely to actions.

### 2. Last Inventory URL, Scroll, and List Selection Persistence (`scrollRestore.ts`, `Layout.tsx`, `ProductsPage.tsx`)
- **Last Inventory URL memory**: Add `setLastInventoryUrl(url)` and `getLastInventoryUrl()` (defaulting to `"/"`) in `web/src/scrollRestore.ts`. In `Layout.tsx`, whenever `loc.pathname === "/"`, update `setLastInventoryUrl(`${loc.pathname}${loc.search}`)`. Clicking any explicit status/category/location link in the sidebar continues to navigate directly to that link's URL and updates `lastInventoryUrl` on arrival.
- **Scroll restoration**: When navigating away from `/` via the mobile top-header **`Shopping`** tab, save `saveMainScrollPosition(`${loc.pathname}${loc.search}`)` so tapping top-header **`Inventory`** returns to `getLastInventoryUrl()` and restores `main-content.scrollTop` via `ProductsPage`'s existing `restoreMainScrollPosition`.
- **Checked selection persistence across product drill-in**: Add `saveListSelection(key, ids)`, `consumeListSelection(key)`, and `clearListSelection(key)` in `web/src/scrollRestore.ts`.
  - When `ProductsPage.tsx` navigates to `/products/:id` (via `handleRowClick`, `handleCardClick`, or clicking the product `<Link>`), call `saveListSelection(currentListUrl, activeSelectedIds)` alongside `saveMainScrollPosition(currentListUrl)`.
  - On mount (or when `currentListUrl` is restored with loaded `products`), initialize/restore `selectedIds` from `consumeListSelection(currentListUrl)`. Because `ProductsPage` already computes `activeSelectedIds = selectedIds.filter((id) => visibleIdSet.has(id))`, any product whose last item was consumed or deleted while viewing `/products/:id` is automatically pruned.
  - Changing `queryStr` (status, category/location filter, search `q`, or `sort`), clicking `Clear`, or completing a bulk action clears the stored selection so stale selections never leak across filters.
- **Mobile checkbox tap target**: Wrap the mobile card checkbox in a padded clickable `<label>` (`onClick={(e) => e.stopPropagation()}` with `-m-2 p-2` hit padding) in `ProductsPage.tsx` so imprecise thumb taps near the top-right corner toggle selection rather than accidentally opening the product detail page.

### 3. Stacked Icon-Over-Label Mass-Action Dock & Desktop Alignment (`ProductsBulkBar.tsx`)
Replace the mobile `< 1024px` horizontal bulk strip with a 4-column stacked icon-over-label dock (`grid h-full w-full grid-cols-[4.5rem_1fr_1fr_4.5rem] items-stretch`):
- **Slot 1 (left)**: `[X] Clear (${selectedCount})` in neutral `slate` (`border-r`, `aria-label="Clear selection"`).
- **Slots 2 & 3 (center, 2 full-bleed colored action tiles)**:
  - When `canConsume` (`inStockSelectedCount > 0`):
    - Slot 2: `[PackageCheck] Consume` (`bg-amber-600 text-white active:bg-amber-700`).
    - Slot 3: `[ListPlus] Add to List` (`bg-indigo-600 text-white active:bg-indigo-700`) when `canAddToList` (`addableToListCount > 0`); if all selected in-stock products are already manually on the Shopping List (`!canAddToList`), promote `[ShoppingBag] Add to Cart` (`bg-emerald-600 text-white active:bg-emerald-700`) instead so neither center slot is ever dead/disabled.
  - When `!canConsume` (`inStockSelectedCount === 0`, e.g., out-of-stock items in `All Items`):
    - If `canAddToList`: Slot 2 is `[ListPlus] Add to List` (`bg-indigo-600`), Slot 3 is `[ShoppingBag] Add to Cart` (`bg-emerald-600`).
    - If `!canAddToList` and `canRemoveFromList`: Slot 2 is `[ListMinus] Remove` (`bg-slate-600 text-white active:bg-slate-700` or neutral), Slot 3 is `[ShoppingBag] Add to Cart` (`bg-emerald-600`).
    - If neither `canAddToList` nor `canRemoveFromList`: render `[ShoppingBag] Add to Cart` (`bg-emerald-600`) spanning both center columns (`col-span-2`).
- **Slot 4 (right)**: `[MoreHorizontal] More` in neutral `slate` (`border-l`, `aria-label="More bulk actions"`), opening the upward sheet containing `Select all / Deselect all`, any workflow action not currently promoted in Slots 2–3 (`Add to Cart`, `Add to Shopping List`, `Remove from List`), `Merge`, `Reclassify`, and rose `Delete Product`.
- **Desktop floating bulk bar (`>= 1024px`)**: Align primary visible buttons and colors to match mobile (`Consume` in `bg-amber-600` when `canConsume`, `Add to List` in `bg-indigo-600` when `canAddToList`, `Add to Cart` in `bg-emerald-600` when `!canConsume || !canAddToList`, with non-promoted workflow actions available inside the `More` popover).

*Alternative considered*: Always showing `Consume` + `Add to Cart` on the dock and keeping `Add to Shopping List` in `More`. Rejected because when browsing inventory lists at home, adding low/needed stock to the Shopping List is the natural companion to consuming stock, while `Add to Cart` remains one tap away in `More` (and promotes automatically when out-of-stock items are selected).

### 4. App-Wide 4-Hue Semantic Color System & Scan Modal Cues
Standardize four semantic hues plus neutral `slate` across all list, scan, detail, and QR surfaces:
- **Emerald (`emerald-600`)** — Stock IN / Cart / Complete:
  - `ScannerDrawer`: active `Purchase` tab and `PurchaseItemForm` submit button (via optional `submitTone?: "indigo" | "emerald"` prop on `PurchaseItemForm.tsx`, defaulting to `"indigo"` so `CartReviewModal` stays untouched), `Inventory` audit `Apply Reconciliation` button.
  - Docks, header & bulk bars: `Shopping` top-tab underline & count badge (when `N > 0`), `In Cart` emerald tile + icon count badge (when `N > 0`), `Finish & Print` / `Finish Shopping`, `Done`, `Add to Cart`.
  - `ProductDetailPage`: `Set Due` confirmation button.
- **Amber (`amber-600` solid; tinted/outlined `amber` for secondary `Open`)** — Stock USED / Depleting:
  - `ScannerDrawer`: active `Consume` and `Open` mode tabs, plus `Apply consume` / `Apply open` action buttons (`bg-amber-600 hover:bg-amber-700`).
  - `ProductsBulkBar`: `Consume` button on both mobile dock and desktop bar (`bg-amber-600`).
  - `ProductDetailPage`: bulk `Consume` (`bg-amber-600`) and `Open` (`border border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200`) so `Open` stays visually distinct next to `Consume`.
  - `QrActionPage`: `Consume` / `Consume Next` (`bg-amber-600 hover:bg-amber-500`) and `Open` (tinted/outlined `amber`).
- **Indigo (`indigo-600`)** — Action / Organize / Plan:
  - `Scan` triggers (dock, sidebar, onboarding), `Inventory` top-tab underline, `Add to List`, `Transfer` active mode tab + `Add to Transfer List` / `Complete Transfer` buttons, `Inventory` active mode tab, `Set Location`, `Move` / `Set Variant`.
- **Rose (`rose-600`)** — Destructive / Alert ONLY:
  - `Delete Product`, `Overdue` badges. Never used for `Consume`.
- **Slate** — Neutral navigation and chrome (`Clear (N)`, `More`, inactive top-header tab text, inactive mode pills in `ScannerDrawer`).

### 5. Unified `Scan` Naming
Replace `"Scan / Action"` and `"Scan & Action"` with **`Scan`** across:
- `web/src/components/Layout.tsx` (sidebar button and mobile dock button)
- `web/src/components/ScannerDrawer.tsx` (modal `<h2>Scan</h2>` and help button `aria-label="Help for Scan"`)
- `web/src/pages/ProductsPage.tsx` (onboarding card button)
- `web/src/screens.ts` (`dialog/scanner` label `"Scan Drawer"`)
- Documentation files under `docs/` and rebuilt help assets (`make docs-build`).

## Risks / Trade-offs

- **50/50 Shopping Mode dock width on narrow `375px` phones** → Moving `Inventory` <-> `Shopping` to the top header restores Shopping Mode's spacious 2-column `grid-cols-2` bottom dock (`~187px` per tile on `375px`), leaving ample room for `Scan`, `In Cart` (with overlaid icon count badge), `Finish & Print`, `Set Location`, and `Done`.
- **Test and documentation churn from renaming `Scan / Action` -> `Scan` and changing primary bulk/dock buttons** → All affected unit tests (`Layout.test.tsx`, `ProductsPage.test.tsx`, `ShoppingPage.test.tsx`, `Scanner.test.tsx`, `ProductDetailPage.test.tsx`, `QrActionPage.test.tsx`) and user docs are enumerated explicitly in `tasks.md` and validated with `npm --prefix web test` and `make docs-check`.
- **Stale list selection restoration on stale queries** → Storing `selectedIds` keyed by `currentListUrl` and filtering through `visibleIdSet` while clearing on `queryStr` changes prevents selections from leaking across filters or retaining deleted products.
