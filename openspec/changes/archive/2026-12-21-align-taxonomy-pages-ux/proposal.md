# Proposal

## Why

The taxonomy pages (`/categories`, `/locations`, and `/locations/:id`) still use an older inline-form pattern that diverges sharply from the rest of the app (`ProductsPage`, `StoreLayoutsPage`, `ProductDetailPage`, `VariantModal`): they pin a creation form permanently at the top of the page, swap tree rows into inline edit forms, expand `CategoryCustomFieldsPanel` inline inside category rows, delete immediately without confirmation or error surfacing (silently dropping `409 Conflict` when in use by products), and omit both list filtering and back navigation on `/locations/:id`. Adding nested child categories or locations is especially tedious because users must scroll back to the top and re-select the parent after every submission.

## What Changes

- **Toolbar and tree filtering on `/categories` and `/locations`**: Match `ProductsPage` and `StoreLayoutsPage` (`max-w-4xl`) with a top toolbar containing a `Filter categories...` / `Filter locations...` search input (filtering tree nodes while preserving ancestor rows for hierarchy context, plus an empty-filter state with a clear button) and a primary solid-indigo `+ New Category` / `+ New Location` button. Replace the plain empty state with a dashed `rounded-2xl border-dashed` empty state offering both `+ New ...` and the starter taxonomy load CTA (`Load Starter Categories` / `Load Starter Locations`).
- **Shared Create / Edit modals (`ModalBackdrop`)**: Replace the pinned top-of-page creation forms, inline row edit forms, and Location Detail inline edit box with responsive `ModalBackdrop` dialogs (bottom sheet on mobile, centered dialog on desktop, `Escape` / backdrop dismissal, inline `role="alert"` API errors, and `HierarchySelect` parent picker excluding self/descendants on edit). In create mode, include a **`Save & Add Another`** button alongside `Cancel` and `Create` that keeps the selected parent (and `is_freezer` state for locations), clears and refocuses `Name`, and displays a brief added confirmation so multiple siblings can be created rapidly.
- **1-tap Add Child on every row**: Add a quiet inline `h-8 w-8` `+` icon button on every category and location row that opens the Create modal pre-filled with that node as `Parent` (and pre-checks `Freezer location` when adding under a location with `is_freezer: true`, still editable).
- **Category Custom Fields modal**: Move `CategoryCustomFieldsPanel` out of inline row expansion into a `ModalBackdrop` dialog (`Custom Fields — <Category Name>`) opened via **`Custom Fields`** inside each category row's `...` `ActionMenu` (removing the inline `Fields` button from category rows), preserving inherited read-only fields, direct field reorder/edit/delete (with confirmation), and the add-field form.
- **Delete confirmation modal and error surfacing**: Replace unconfirmed instant deletes on `/categories`, `/locations`, and `/locations/:id` with a `ModalBackdrop` confirmation dialog matching `StoreLayoutsPage`, displaying server errors (such as `409 Conflict` when in use by products) cleanly inside the dialog.
- **Refreshed `/locations/:id` (`LocationDetailPage`)**: Align with `ProductDetailPage` — add an `<ArrowLeft>` back button linking to `/locations`, display the location short name with a parent path breadcrumb subtitle (plus freezer and audit freshness status), keep primary solid-indigo `Audit` and neutral secondary `Edit` (opening the shared Location modal), move `Add Sub-location`, `Print Label` (when `printers_enabled`), and divider-separated destructive rose `Delete Location` (opening the confirmation modal and navigating to `/locations` on success) into a shared `[...]` `ActionMenu`, and add a **`Sub-locations`** card (derived from the already-fetched `/api/locations` list) with clickable child location links and a `+ Add Sub-location` button above `Items Stored Here`.

## Capabilities

### New Capabilities

_(None — frontend UX alignment of existing taxonomy capabilities.)_

### Modified Capabilities

- `web-ui`: Align `/categories`, `/locations`, and `/locations/:id` management views with toolbar filtering, dashed empty states, `ModalBackdrop` Create/Edit dialogs with `Save & Add Another`, 1-tap row `+` add-child actions, a `Custom Fields` modal on `/categories`, delete confirmation dialogs with error surfacing, and a refreshed `/locations/:id` layout with back navigation, `ActionMenu`, and a `Sub-locations` card.

## Impact

- **Affected code** (frontend-only; no Go API or SQLite schema changes):
  - Modified: `web/src/pages/TaxonomyPages.tsx`, `web/src/pages/TaxonomyPages.test.tsx`
  - New (extracted cohesive modal/helper modules): taxonomy modal components under `web/src/components/taxonomy/` (or colocated cleanly)
- **APIs / Dependencies**: Zero backend endpoint changes, zero SQLite migrations, zero new npm or Go dependencies.
- **Docs**: `make docs-build` keeps generated docs/in-app help up to date (screenshots are regenerated only during `release-prepare`).
