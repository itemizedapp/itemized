# Proposal

## Why

Moving items several positions in manually ordered lists—especially Store Layouts with 20–40+ categories—currently requires repeated single-step Up/Down button clicks, which is slow and tedious on both desktop and mobile. Adding pointer-driven drag-and-drop across all three manually sortable surfaces makes large moves effortless while preserving existing Up/Down buttons and avoiding new frontend dependencies.

## What Changes

- Add a shared, zero-dependency Pointer Events sortable hook (`usePointerSortable`) in the web app supporting desktop mouse and mobile/iOS PWA touch via a dedicated left-side drag handle (`GripVertical`) with `touch-action: none`, a small movement activation threshold, source-row dimming, an indigo drop-target insertion line, nearest-scroll-container edge auto-scrolling, and `Escape` / `pointercancel` abort handling.
- Add drag-and-drop reordering alongside existing Up/Down buttons on all three manually sortable UI surfaces:
  - **Store Layout Editor** (`StoreLayoutEditorModal`): drag category rows to reorder aisles inside the scrollable modal list, persisted on **Save Store**.
  - **Category Custom Fields** (`CategoryCustomFieldsModal`): drag direct custom fields (leaving inherited fields read-only/non-draggable and disabling drag while a row is open for inline edit), backed by optimistic UI updates and rollback on error.
  - **Label Designer** (`LabelPrintingPanel`): drag enabled field elements within the selected 3×3 cell in both the stacked mobile card layout (`< @[680px]`) and the wide 6-column desktop table (`>= @[680px]`), keeping QR Code pinned/non-draggable and replacing pairwise swapping with a slot-preserving `reorderCellFields` helper.
- Add an atomic backend endpoint `PUT /api/categories/{id}/fields/reorder` (interactive-session only, matching `POST`/`PATCH`/`DELETE`) accepting `{"field_ids": [...]}` to validate the exact set of direct field IDs for a category, update `sort_order` in a single SQLite transaction, and return the updated resolved `fields`.

## Capabilities

### New Capabilities
<!-- None; all changes extend existing durable capabilities. -->

### Modified Capabilities
- `web-ui`: Add shared pointer-driven drag-and-drop reordering requirements and update Category Custom Field management UI to use drag-and-drop with optimistic bulk reordering alongside Up/Down buttons.
- `shopping-mode`: Extend the Store Layouts management requirement so `StoreLayoutEditorModal` supports drag-and-drop category reordering alongside Up/Down buttons.
- `category-custom-fields`: Extend custom field definition management and interactive-session mutation requirements with the atomic `PUT /api/categories/{id}/fields/reorder` endpoint.
- `label-printing`: Extend the Label Designer requirement so selected-cell field elements support drag-and-drop reordering alongside Up/Down buttons in both stacked card and desktop table layouts.

## Impact

- **Backend**: `internal/api/server.go`, `internal/api/custom_fields.go`, `internal/api/custom_fields_test.go` (new `PUT /api/categories/{id}/fields/reorder` route and handler, no DB migrations).
- **Frontend**: `web/src/hooks/usePointerSortable.ts` (+ tests), `web/src/api.ts` (`reorderCategoryFields`), `web/src/components/shopping/StoreLayoutEditorModal.tsx`, `web/src/components/taxonomy/CategoryCustomFieldsModal.tsx`, `web/src/components/settings/LabelPrintingPanel.tsx`, and matching Vitest suites (`StoreLayoutsPage.test.tsx`, `TaxonomyPages.test.tsx`, `SettingsPage.test.tsx`).
- **Dependencies**: None (`web/package.json` and `go.mod` stay unchanged).
- **Docs**: Minor updates to `docs/use/locations-and-categories.md`, `docs/configure/label-printing.md`, `docs/api.md`, and `docs/use/shopping-list.md` if Store Layout reordering is described there, rebuilt via `make docs-build`.
