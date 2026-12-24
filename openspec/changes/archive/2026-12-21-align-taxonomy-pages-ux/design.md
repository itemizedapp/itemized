# Design

## Context

See [proposal.md](proposal.md) for motivation and scope. All changes are confined to the React + Tailwind frontend (`web/src/`). No Go HTTP handlers, API response shapes, or SQLite schema migrations are required — `/api/categories`, `/api/locations`, `/api/categories/:id/fields`, and `/api/onboarding/starter-taxonomy` already support every needed operation, and `LocationDetailPage` already fetches `["locations"]` so direct child sub-locations can be computed client-side with zero backend changes.

Existing components already establish the target patterns:
- `ModalBackdrop` (`web/src/components/ModalBackdrop.tsx`): responsive dialog backdrop (`z-50`, click-outside safe against drag-release).
- `VariantModal` (`web/src/components/products/VariantModal.tsx`): scrollable modal shell (`flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl ... sm:rounded-2xl`), header with close `X`, body, sticky footer, and `Escape` handler calling `e.stopPropagation()`.
- `StoreLayoutsPage` (`web/src/pages/StoreLayoutsPage.tsx`): `max-w-4xl` layout, dashed empty state, and delete confirmation modal.
- `ProductDetailPage` (`web/src/pages/ProductDetailPage.tsx`): `<ArrowLeft>` back button, wrapping title/subtitle header with right-aligned actions and `ActionMenu`.
- `ActionMenu` (`web/src/components/ActionMenu.tsx`): shared `w-48` adaptive desktop popover and `< lg` upward mobile bottom sheet.

## Goals / Non-Goals

**Goals:**
- Align `/categories`, `/locations`, and `/locations/:id` visually and behaviorally with `ProductsPage`, `StoreLayoutsPage`, `ProductDetailPage`, `VariantModal`, and `ActionMenu`.
- Make adding nested child nodes 1-tap from any row and multi-sibling creation effortless via `Save & Add Another`.
- Prevent accidental deletes and surface `409 Conflict` / validation errors cleanly inside confirmation dialogs.
- Keep the category tree compact by moving `CategoryCustomFieldsPanel` into a scrollable modal.

**Non-Goals:**
- Any Go backend, API contract, or SQLite schema changes.
- Drag-and-drop reparenting or bulk selection/bulk delete on taxonomy trees.
- Regenerating documentation screenshots (only done during `release-prepare`).

## Decisions

### 1. Component Structure
Extract cohesive, reusable taxonomy components (e.g., under `web/src/components/taxonomy/` or a clean `TaxonomyModals.tsx` module alongside a small tree-filter helper):
- `CategoryModal`: Create/Edit modal for categories (`name`, `parent_id` via `HierarchySelect`, `Save & Add Another` in create mode, inline `role="alert"` error, inline success note after `Save & Add Another`).
- `LocationModal`: Create/Edit modal for locations (`name`, `parent_id` via `HierarchySelect`, `is_freezer` checkbox, `Save & Add Another` in create mode, inline `role="alert"` error, inline success note after `Save & Add Another`).
- `CategoryCustomFieldsModal`: Wraps `CategoryCustomFieldsPanel` inside a `VariantModal`-style scrollable `ModalBackdrop` (`max-w-xl`, `max-h-[92dvh]`) with category name + parent path subtitle in the header and a `Done` footer button.
- `DeleteConfirmModal`: Reusable confirmation dialog matching `StoreLayoutsPage` (`ModalBackdrop`, title, entity description, inline `role="alert"` error banner for `409 Conflict` / API errors, Cancel + destructive rose confirm button with loading state).
- `filterHierarchyItems`: Pure helper that preserves ancestor context while filtering.

*Alternative considered*: Keeping all modal JSX inline inside `TaxonomyPages.tsx` — rejected because `TaxonomyPages.tsx` is already 1,174 lines and `LocationModal` / `DeleteConfirmModal` are shared directly between `LocationsPage` and `LocationDetailPage`.

### 2. Create / Edit Modals and `Save & Add Another`
Both `CategoryModal` and `LocationModal` use `ModalBackdrop` with `flex items-end justify-center sm:items-center sm:p-4` (bottom sheet on mobile, centered `max-w-md` card on desktop).
- Register a `keydown` listener for `Escape` that calls `e.stopPropagation()` when not submitting so `Layout.tsx`'s global `Escape -> navigate("/")` shortcut does not trigger while a modal is open.
- In edit mode, exclude `collectDescendantIds(target.id, items)` from `HierarchySelect` options to prevent circular hierarchies.
- In create mode, accept `defaultParentId: number | null` (and `defaultIsFreezer: boolean` for `LocationModal`). Clicking `Save & Add Another`:
  1. Submits `POST /api/categories` or `POST /api/locations`.
  2. Invalidates `["categories"]` or `["locations"]` (and `invalidateInventoryQueries(qc)`).
  3. Retains `parentId` (and `isFreezer` on `LocationModal`), clears `name`, shows a brief status banner (`Added "<name>".`), and refocuses the name `<input>` via `ref`.
- Clicking `Create` saves and closes the modal.

*Alternative considered*: Inline child-creation rows directly inside the tree — rejected in favor of modals for consistency across the app and better mobile ergonomics (especially with `HierarchySelect` + `Freezer` toggle).

### 3. Ancestor-Preserving Tree Filtering
`filterHierarchyItems<T extends HierarchyItem>(items: T[], query: string)` builds the hierarchy tree via `buildHierarchyTree`, normalizes `query.trim().toLowerCase()`, and when non-empty retains every node whose `name` or `hierarchy_name` matches OR that has at least one matching descendant. It returns flattened entries `{ item, depth, matched }[]` in parent-before-children order so non-matching ancestor rows can render slightly muted while keeping visual indentation and row actions intact.

### 4. Row Controls and Action Hierarchy
- Container width matches `StoreLayoutsPage` (`mx-auto max-w-4xl space-y-4`).
- Top toolbar mirrors `ProductsPage`: filter input (`Filter categories...` / `Filter locations...`, `Search` icon, clear `X` button when non-empty) + primary solid-indigo `+ New Category` / `+ New Location` button.
- Category rows: quiet `h-8 w-8` `+` button (`aria-label="Add subcategory under ${c.name}"`) + `ActionMenu` (`Manage`: `Edit`, `Custom Fields` with `SlidersHorizontal` icon | divider | destructive rose `Delete`), removing the inline `Fields` button so category rows stay uncluttered.
- Location rows: quiet `h-8 w-8` `+` button (`aria-label="Add sub-location under ${l.name}"`) + `Audit` button (when `item_count > 0`) + `ActionMenu` (`Edit`, `Print Label` when `printersEnabled` | divider | destructive rose `Delete`).
- When clicking `+` on a location with `is_freezer: true`, `LocationModal` opens with `defaultParentId = l.id` and `defaultIsFreezer = true`.

### 5. `CategoryCustomFieldsModal`
Moves `CategoryCustomFieldsPanel` out of inline row expansion without losing any functionality:
- Header shows `Custom Fields` and the category `hierarchy_name` (or name) subtitle, plus close `X`.
- Body scrolls independently (`flex-1 overflow-y-auto`) and keeps inherited read-only fields, direct field reorder/edit/delete (with confirmation), and the Add Field form (with existing placeholders/labels).
- Footer provides a `Done` button.
- `Escape` stops propagation and closes the modal.

### 6. `DeleteConfirmModal` and Error Handling
Replaces immediate `DELETE` calls in `CategoriesPage`, `LocationsPage`, and adds delete support to `LocationDetailPage`.
- Calls `DELETE /api/categories/${id}` or `DELETE /api/locations/${id}` only after explicit confirmation.
- On error (e.g., HTTP `409 Conflict` when referenced by products or child nodes), keeps the modal open and displays the server error in a `role="alert"` box.
- On success, invalidates `["categories"]` / `["locations"]` and `invalidateInventoryQueries(qc)`; on `LocationDetailPage`, navigates back to `/locations`.

### 7. `LocationDetailPage` Refresh
Aligns `/locations/:id` with `ProductDetailPage`:
- Header: `<Link to="/locations">` with `<ArrowLeft>` (`aria-label="Back to Locations"`), short `location.name` `<h2>` heading, parent breadcrumb subtitle (derived from `location.hierarchy_name` minus the leaf name when `location.parent_id != null`), freezer indicator and audit freshness/overdue badges.
- Header actions: primary solid-indigo `Audit` button, neutral secondary `Edit` button (opens `LocationModal` in edit mode), and shared `[...]` `ActionMenu` (`Add Sub-location`, `Print Label` when `printersEnabled` | divider | destructive rose `Delete Location`).
- `Sub-locations` card above `Items Stored Here`: lists direct children (`allLocations.filter((l) => l.parent_id === location.id)`), sorted alphabetically by name, with `<Link to="/locations/${child.id}">`, optional freezer icon, and item count. Includes a header `+ Add Sub-location` button opening `LocationModal` with `defaultParentId = location.id` and `defaultIsFreezer = location.is_freezer`. Empty child state shows a compact message so the action stays discoverable.
- Preserves existing `Items Stored Here` list with named-item display and scroll restoration (`saveMainScrollPosition` / `restoreMainScrollPosition`).

## Risks / Trade-offs

- **[Risk] `HierarchySelect` portal layering inside `ModalBackdrop`** -> Mitigation: Verify `HierarchySelect`'s body portal (`hierarchy-portal-menu`) renders with a z-index above `ModalBackdrop` (`z-50`) during implementation so dropdowns are never hidden behind the modal dialog, adjusting its portal z-index if needed.
- **[Risk] `Escape` key conflicts with `Layout.tsx`'s global `Escape` shortcut (navigating to `/`)** -> Mitigation: Every taxonomy modal stops `Escape` event propagation (`e.stopPropagation()`) while open (matching `VariantModal`).
- **[Risk] Existing `TaxonomyPages.test.tsx` tests assert inline forms, inline custom fields expansion, and unconfirmed deletes** -> Mitigation: Update and expand `TaxonomyPages.test.tsx` to cover the new modal flows, `Save & Add Another`, 1-tap `+` add-child + freezer inheritance default, ancestor-preserving filtering, `Custom Fields` modal, delete confirmation + `409` error surfacing, and refreshed `LocationDetailPage`.
- **[Risk] Non-matching ancestor rows look ambiguous when filtering** -> Mitigation: Render non-matching ancestors with slightly muted text (`text-slate-500 dark:text-slate-400`) while keeping full visual indentation and `+` add-child controls.
