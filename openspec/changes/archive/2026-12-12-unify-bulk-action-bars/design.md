# Design

## Context

See `proposal.md` for motivation. `ProductsBulkBar` (`web/src/components/ProductsBulkBar.tsx`) and `ItemsBulkBar` (`web/src/components/ItemsBulkBar.tsx`) are the two bulk-selection bars in `itemized` (both hooking into `useMobileDock()` from `web/src/components/Layout.tsx`). They currently duplicate ~300 lines of desktop sticky floating bar, `More` popover, outside-click/`Escape` listener, 4-slot mobile dock takeover, and mobile upward action sheet markup. This change builds on top of `bulk-consume-all-items` (which added `Consume All` to `ProductsBulkBar`).

## Goals / Non-Goals

**Goals:**
- Extract a shared `BulkActionBar` primitive (`web/src/components/BulkActionBar.tsx`) so desktop bar, `w-48` adaptive popover, mobile dock, and mobile sheet layout/behavior stay uniform across `ProductsBulkBar` and `ItemsBulkBar`.
- Adaptively place the desktop `More` popover upward (`bottom-full`) or downward (`top-full`) against `#main-content` so short lists are never clipped by `<header>` / `#main-content`.
- Organize `More` overflow menus into logical domains separated by plain hairline dividers rendered only between non-empty groups.
- Use muted neutral slate icons (`text-slate-500 dark:text-slate-400`) for all non-destructive overflow actions, keeping saturated color on primary bar/dock buttons and rose exclusively on destructive `Delete Product` / `Delete Item`.
- Switch `Consume All` to `PackageMinus` and show it only when at least one selected product has `in_stock_count > 1` (`hasMultiStockSelected`).
- Align entity-accurate mobile sheet headers (`product(s)` vs `item(s)`), consistent `"Add to List"` copy, consistent `w-48` popover width, and floating bottom error toast parity on `ProductsPage`.

**Non-Goals:**
- Modifying Shopping → Put Away (`web/src/pages/ShoppingPage.tsx`), which remains its own workflow tab.
- Changing primary action slot colors or promotion rules on `ProductsBulkBar` or `ItemsBulkBar`.
- Adding uppercase section header labels inside `More` (plain hairline dividers were chosen).
- Changing any backend API endpoints or database schemas.

## Decisions

### 1. Shared `BulkActionBar` Primitive (`web/src/components/BulkActionBar.tsx`)
- **Decision**: Extract `BulkActionBar` accepting declarative descriptors:
  - `selectedCount: number`, `totalCount: number`, `allSelected: boolean`, `entityLabel: { singular: string; plural: string }`, `busy: boolean`
  - `testIds: { desktopBar: string; desktopMoreMenu: string; mobileDock: string; mobileSheet: string }` — preserving existing `data-testid` values (`products-bulk-bar`, `bulk-more-menu`, `products-mobile-bulk-dock`, `bulk-mobile-sheet` for `ProductsBulkBar`; `items-bulk-bar`, `items-bulk-more-menu`, `items-mobile-bulk-dock`, `items-bulk-mobile-sheet` for `ItemsBulkBar`) so existing tests and selectors stay stable.
  - `primaryActions: BulkPrimaryAction[]` (1–2 descriptors with `key`, `label`, `mobileLabel?`, `busyLabel?`, `icon`, `colorClass`, `mobileColorClass`, `ariaLabel?`, `isBusy`, `onClick`)
  - `overflowGroups: BulkOverflowGroup[]` (each group containing visible `BulkOverflowItem` descriptors with `key`, `label`, `busyLabel?`, `icon`, `destructive?`, `isBusy?`, `onClick`)
  - `onClearSelection: () => void`, `onToggleSelectAll: () => void`
- `ProductsBulkBar` and `ItemsBulkBar` remain thin domain-specific wrappers preserving their public prop interfaces (adding `hasMultiStockSelected: boolean` to `ProductsBulkBarProps`).
- **Rationale**: Keeps page call sites decoupled from shared chrome while guaranteeing identical spacing, `h-8` desktop controls, `w-48` popover width, keyboard/outside-click handling, mobile 4-slot dock layout, and mobile sheet behavior.

### 2. Plain-Divider Overflow Grouping & Neutral Icon Palette
- **Decision**:
  - `BulkActionBar` filters out empty `overflowGroups` (`group.items.length === 0`) before rendering and inserts `<div className="my-1 border-t border-slate-200 dark:border-slate-800" />` only between adjacent non-empty groups (never leading, trailing, or duplicated).
  - Non-destructive overflow icons render in `text-slate-500 dark:text-slate-400` (`h-3.5 w-3.5` desktop, `h-4 w-4` mobile). Destructive items (`Delete Product`, `Delete Item`) render in rose (`text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-500/15`), inheriting rose on `Trash2`.
  - Group definitions:
    - `ProductsBulkBar`:
      1. Stock: `Consume All` (when `canConsume && hasMultiStockSelected`), `Mark Spoiled` (when `canConsume`)
      2. Shopping: `Add to Cart` (when `!hasMarkBoughtPrimary`), `Add to List` (when `canAddToList && !hasAddToListPrimary`), `Remove from List` (when `canRemoveFromList && !hasRemoveFromListPrimary`)
      3. Catalog: `Merge` (when `canMerge`), `Reclassify` (when `canReclassify`)
      4. Destructive: `Delete Product`
    - `ItemsBulkBar`:
      1. Stock: `Open` (when `hasUnopenedSelected`), `Mark Spoiled`
      2. Labels: `Reprint Labels` (when `printersEnabled`)
      3. Destructive: `Delete Item`
- **Rationale**: Eliminates the visual "rainbow" and separates unrelated action domains with minimal vertical overhead—fitting compactly in both `w-48` desktop popovers and mobile sheets even when optional groups have 1 item. Placing `Open` above `Mark Spoiled` orders the everyday positive stock transition before negative spoilage.

### 3. `Consume All` `PackageMinus` Icon & `in_stock_count > 1` Visibility
- **Decision**:
  - In `web/src/pages/ProductsPage.tsx`, compute `hasMultiStockSelected = activeSelectedProducts.some((p) => p.in_stock_count > 1)` and pass it to `<ProductsBulkBar>`.
  - In `ProductsBulkBar.tsx`, render `Consume All` with `PackageMinus` (from `lucide-react`) only when `canConsume && hasMultiStockSelected`.
  - In `ProductsPage.tsx`, keep `handleBulkConsumeAll` consuming all in-stock items across all selected `in_stock_count > 0` products whenever invoked (including mixed selections containing both `in_stock_count > 1` and `in_stock_count === 1` products).
- **Rationale**: If every selected product has `in_stock_count <= 1`, primary `Consume` already depletes 100% of selected stock (1 unit per product), making `Consume All` redundant. Using `PackageMinus` aligns `Consume All` with `PackageCheck` (`Consume`) and `PackageX` (`Mark Spoiled`).

### 4. Copy & Floating Error Toast Parity on `ProductsPage`
- **Decision**:
  - Set `entityLabel` on `ProductsBulkBar` to `{ singular: "product", plural: "products" }` so the mobile sheet header reads `"Actions for N selected product(s)"` (while `ItemsBulkBar` uses `"Actions for N selected item(s)"`).
  - Use `"Add to List"` consistently in `ProductsBulkBar` overflow (replacing `"Add to Shopping List"`).
  - In `ProductsPage.tsx`, replace the top inline `{bulkError && ...}` alert banner with a dismissible floating bottom error toast (`role="alert"`, `data-testid="products-error-toast"`) using the exact positioning and styling of `quickConsumeError` and `ProductDetailPage`'s `product-detail-error-toast` (clearable via `X` button and auto-cleared when starting a new bulk or quick-consume action).
- **Rationale**: Eliminates scroll-dependent missed error banners on long product lists and brings visual/behavioral parity between `ProductsPage` and `ProductDetailPage`.

### 5. Adaptive Vertical Popover Placement in `BulkActionBar`
- **Decision**:
  - Measure the `More` trigger button and rendered menu `getBoundingClientRect()` inside `useLayoutEffect` when `desktopMoreOpen` is `true`, comparing `availableAbove = triggerRect.top - containerTop` and `availableBelow = containerBottom - triggerRect.bottom` against `#main-content` (falling back to `0` and `window.innerHeight`).
  - Open upward (`bottom-full mb-2`) when `availableAbove >= menuHeight + 8` or `availableAbove >= availableBelow`; otherwise flip downward (`top-full mt-2`).
  - Re-evaluate on `resize` and `#main-content` `scroll` while open, and clamp `maxHeight` to `Math.max(120, Math.floor(chosenSpace - 8))` with `overflow-y-auto` when the menu exceeds the available space on very short viewports.
- **Rationale**: On short product lists or single-item product detail pages, `sticky bottom-4` sits close to the top of `#main-content` right beneath `<header>`, causing an upward-only popover to be clipped by `#main-content`'s `overflow-y-auto` boundary. Flipping downward uses the open canvas below the bar cleanly without colliding with `<header>`.
- **Alternative considered**: Portaling the popover over `<header>` via `createPortal` + `fixed`. Rejected because overlapping the top navigation/Help header looks worse than opening cleanly into the empty space below the bulk bar on short lists.

## Risks / Trade-offs

- **Test selector updates**: Existing tests asserting `"Add to Shopping List"` in `ProductsPage.test.tsx`, `"selected items"` in product-list mobile sheet tests, or `Consume All` on 1-unit mock products (if any) must be updated to match the unified copy and `in_stock_count > 1` threshold → Explicitly captured in Tasks 2.3 and 3.2.
- **Unarchived `bulk-consume-all-items` spec coordination**: `unify-bulk-action-bars` refines the implemented `Consume All` UI on top of `bulk-consume-all-items`; archiving `bulk-consume-all-items` first (or keeping `ADDED` requirements non-overlapping) prevents spec merge conflicts at archive time.
