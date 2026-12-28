# Design

## Context

Commit `0f2e659` introduced `HierarchyPath` and `splitLocationHierarchy` inside `web/src/components/LocationBreakdown.tsx` to dim parent prefixes in `"Parent > Child > Grandchild"` strings on `ProductsPage` and in `QuickSearch`'s multi-location breakdown. See `proposal.md` for motivation and scope.

The current implementation hardcodes Tailwind colors (`text-slate-400 dark:text-slate-500` on the parent and `text-slate-700 dark:text-slate-300` on the leaf). Dropping that component unchanged into other surfaces would:
- brighten already de-emphasized metadata rows (e.g., `text-slate-600 dark:text-slate-400` in `QuickSearch`, `ProductDetailPage`, `ShoppingPage`, `ScannerDrawer`, `ProductsPage` mobile cards),
- dim leaf text on primary surfaces (e.g., `HierarchySelect` trigger `text-slate-900 dark:text-white`, `StoreLayoutEditorModal` `text-slate-800 dark:text-slate-200`),
- clash with indigo-tinted selected rows inside `HierarchySelect` (`text-indigo-800 dark:text-indigo-200`), and
- fight excluded/strikethrough rows in `StoreLayoutEditorModal` (`text-slate-400 dark:text-slate-500`).

See `specs/web-ui/spec.md` and `specs/hierarchy-navigation/spec.md` for observable requirements.

## Goals / Non-Goals

**Goals:**
- Provide one reusable, color-inheriting `HierarchyPath` component usable across both category and location paths on muted, primary, and tinted surfaces.
- Preserve existing leaf contrast on every surface (never brightening already-dim metadata).
- Preserve CSS truncation (`text-overflow: ellipsis`) and full `textContent` accessibility across every consumer.
- Keep `LocationBreakdown.tsx` backwards-compatible for existing imports/tests.

**Non-Goals:**
- Refactoring indented tree displays (`Layout.tsx`, `CategoriesPage`/`LocationsPage` names) or `LocationDetailPage`'s ancestor-only subtitle.
- Updating secondary modals/chips excluded in `proposal.md` (mobile filter chips, Merge modal, similar-products warning, custom fields modal, audit inline `"from ..."` text).
- Changing backend API responses, localization strings, or plain-text toasts/tooltips.

## Decisions

### 1. Extract `web/src/components/HierarchyPath.tsx` with inherited leaf color and relative parent dimming
- Export `splitHierarchyPath(name: string): { parent: string | null; leaf: string }` (splitting on the last `" > "`).
- Export `HierarchyPath` accepting:
  ```ts
  interface HierarchyPathProps {
    name: string;
    dimParents?: boolean;
    parentClassName?: string;
    leafClassName?: string;
  }
  ```
- Defaults: `dimParents = true`, `parentClassName = "opacity-60"`, no forced color class on the leaf.
- Render behavior:
  - If `parent === null || !dimParents`: return `<>{name}</>` (or wrap in `<span className={leafClassName}>` only when `leafClassName` is passed).
  - Otherwise: return `<><span className={parentClassName}>{parent} &gt; </span>{leafClassName ? <span className={leafClassName}>{leaf}</span> : leaf}</>`.
- **Why over hardcoded slate classes?** Relative `opacity-60` works seamlessly on dark/light themes, muted metadata (`slate-600/400`), primary inputs (`slate-900/white`), and indigo selected rows (`indigo-800/200`) without ever brightening the leaf or introducing hue clashes.
- **Why fragment instead of block/flex wrapper?** Returning inline text/fragment allows parent elements with `truncate` (`overflow-hidden text-ellipsis whitespace-nowrap`) to keep truncating smoothly without nested flex/block quirks.
- **Alternative considered:** Adding a `variant` enum (`"muted" | "primary" | "indigo"`). Rejected as unnecessary surface area because inheriting the container color + relative opacity handles all cases uniformly.

### 2. Backwards-compatible re-exports from `LocationBreakdown.tsx`
- Re-export `HierarchyPath`, `LocationPath` (`= HierarchyPath`), and `splitLocationHierarchy` (`= splitHierarchyPath`) from `web/src/components/LocationBreakdown.tsx`.
- Update `LocationBreakdownList` so its container sets no conflicting leaf color override (inheriting from its caller; on `ProductsPage` desktop table `<td>` use `text-slate-700 dark:text-slate-300` so Location matches Category, while mobile cards and `QuickSearch` keep their existing `text-slate-600 dark:text-slate-400`).

### 3. Surface-by-surface integration map
1. **`web/src/pages/ProductsPage.tsx`**
   - Desktop table Category `<td>` (`text-slate-700 dark:text-slate-300`) and Location `<td>` (`text-slate-700 dark:text-slate-300` to preserve existing rendered leaf contrast after removing hardcoded colors from `HierarchyPath`).
   - Mobile card metadata keeps `text-slate-600 dark:text-slate-400` so `<HierarchyPath>` no longer brightens the leaf relative to surrounding card metadata.
2. **`web/src/components/QuickSearch.tsx`**
   - Replace flat `metadata = [p.category_name, locationText].filter(Boolean).join(" • ")` string with JSX rendering `<HierarchyPath name={p.category_name} />` and `<HierarchyPath name={singleOrFallback} />` separated by ` • `.
   - On `locSummary.kind === "multiple"` rows, wrap `p.category_name` in `<HierarchyPath name={p.category_name} />` to match the inline `<LocationBreakdownList>` directly below it.
3. **`web/src/pages/ProductDetailPage.tsx`**
   - Header category subtitle (`product.category_name`).
   - Mobile item card location (`it.location_name`).
   - Desktop item table Location cell (`it.location_name`).
   - Recently consumed item location (`it.location_name`).
4. **`web/src/pages/ShoppingPage.tsx`**
   - List tab category section headers (`group.category_name`).
   - List tab item default location (`item.default_location_name`).
   - Hidden/dismissed items category (`d.category_name`).
   - In Cart tab item default location (`item.default_location_name`).
   - Put Away tab `locLabel` for single-item cards, collapsed uniform-location groups (`uniqueLocations.length === 1`), and expanded group item rows.
5. **`web/src/components/HierarchySelect.tsx`**
   - Trigger button value (`selectedItem.hierarchy_name || selectedItem.name`).
   - Cross-hierarchy search result rows (`item.hierarchy_name || item.name`) — handles both default slate and selected indigo rows automatically via relative opacity.
   - Drilled-in parent breadcrumb header (`currentParent.hierarchy_name || currentParent.name`).
6. **`web/src/components/ScannerDrawer.tsx`**
   - Purchase search hits (`p.category_name`).
   - Action (Consume / Open / Transfer) search hits (`p.category_name`).
   - Staged transfer list item location (`it.location_name`).
   - Action candidate list item location (`it.location_name`).
7. **`web/src/components/shopping/StoreLayoutEditorModal.tsx`**
   - Draggable category row label (`row.hierarchyName`) with `dimParents={!effectivelyExcluded}` so excluded strikethrough rows stay uniformly muted.
8. **`web/src/pages/TaxonomyPages.tsx`**
   - `CategoriesPage` default location badge (`c.default_location_name`).

## Risks / Trade-offs

- **Low contrast on very dim containers with `opacity-60`** → On muted dark-mode metadata (`text-slate-400` at 60% over `bg-slate-900`), verify legibility visually in both light and dark modes during implementation; adjust opacity slightly (e.g., `opacity-65`) or allow `parentClassName` override on a specific surface if needed.
- **Double-dimming on disabled/excluded rows** → Pass `dimParents={!effectivelyExcluded}` in `StoreLayoutEditorModal` so excluded rows stay uniform.
- **Truncation regression on nested spans** → Because `HierarchyPath` renders inline text/fragment inside the caller's `truncate` span, ellipsis continues to work cleanly; verify with existing and new component tests.
- **Existing tests checking `textContent`** → Because `<parent> > ` and `<leaf>` remain adjacent inline text nodes with the exact `" > "` separator, `toHaveTextContent("Parent > Child")` assertions and screen readers continue to read the complete path verbatim.
