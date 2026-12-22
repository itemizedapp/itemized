# Design

## Context

See `proposal.md` - Why. Itemized currently has three manually ordered vertical lists, each using single-step Up/Down arrow buttons:

1. **Store Layout Editor** (`web/src/components/shopping/StoreLayoutEditorModal.tsx`): Flat list of category rows inside a scrollable `overflow-y-auto` modal (`rows` state persisted in one batch on form submit via `POST`/`PATCH /api/store-layouts`).
2. **Category Custom Fields** (`web/src/components/taxonomy/CategoryCustomFieldsModal.tsx`): Read-only inherited fields above reorderable direct fields (`directFields`). Currently moves swap two neighbors with two sequential `PATCH /api/categories/{id}/fields/{fieldId}` calls.
3. **Label Designer cell elements** (`web/src/components/settings/LabelPrintingPanel.tsx`): Enabled fields belonging to the selected 3×3 anchor cell, rendered twice responsively—as stacked cards below `@[680px]` (`@[680px]:hidden`) and as a 6-column `<table>` at `@[680px]` and above (`hidden @[680px]:block`). `moveCellField` currently swaps two neighbors in `spec.fields`, saved in one batch on **Save Template**.

The frontend (`web/package.json`) is intentionally lean (React 19, TanStack Query, Lucide icons, Tailwind v4) and is used both on desktop browsers and as an installable iOS/mobile PWA.

## Goals / Non-Goals

**Goals:**
- Provide a single zero-dependency Pointer Events drag-and-drop hook (`usePointerSortable`) shared across all three sortable surfaces.
- Work reliably with both desktop mouse pointers and mobile/iOS PWA touch pointers without interfering with modal scrolling or inline inputs/buttons.
- Make long drags inside scrollable modals effortless via nearest-ancestor edge auto-scrolling.
- Keep existing Up/Down buttons everywhere for quick 1-step nudges and keyboard/screen-reader accessibility.
- Make multi-position custom field reordering atomic and fast with a single transactional backend endpoint and optimistic UI updates.

**Non-Goals:**
- Adding `@dnd-kit` or any other new npm dependency.
- Removing existing Up/Down buttons or building a separate keyboard drag-and-drop state machine on handles (the Up/Down buttons already cover keyboard and screen-reader reordering).
- Cross-container dragging (e.g., dragging label elements between 3×3 grid cells) or hierarchical tree reparenting (e.g., dragging categories under new parents).
- Reordering inherited custom fields or the pinned QR Code row in the Label Designer.

## Decisions

### 1. Pointer Events hook over HTML5 DnD or `@dnd-kit`
- **Choice**: Implement `web/src/hooks/usePointerSortable.ts` using standard Pointer Events (`pointerdown`, `pointermove`, `pointerup`, `pointercancel`, `setPointerCapture`).
- **Rationale**: HTML5 Drag & Drop (`draggable`) does not work on iOS Safari touch screens and behaves poorly on `<table>` rows. `@dnd-kit` adds ~15–20 kB gzipped and another dependency to maintain for what is strictly single-column vertical reordering across three lists. A focused Pointer Events hook (~150–250 LOC) satisfies mouse, touch, and table rows with zero new dependencies.
- **Alternatives considered**:
  - HTML5 DnD: Rejected (broken on iOS PWA touch).
  - `@dnd-kit`: Rejected (user preference to avoid adding a dependency when not needed).

### 2. Dedicated left-side `GripVertical` handle with `touch-action: none`
- **Choice**: Attach pointer drag initiation only to a compact left-side handle button/element rendering `GripVertical` from `lucide-react`, styled with `touch-action: none`, `select-none`, and `cursor-grab active:cursor-grabbing`.
- **Rationale**: Restricting `touch-action: none` to the handle lets users scroll normally by touching anywhere else on a row on mobile and keeps inline `<input>`, `<select>`, checkbox, and action buttons fully interactive.
- **Activation threshold & cancel**: Require ~4px of vertical movement after `pointerdown` before activating a drag so accidental taps do not trigger visual flicker or reorders. Abort cleanly on `Escape` or `pointercancel` without calling `onReorder`.
- **Accessibility**: Mark the handle button with a clear `aria-label` (e.g., `Drag to reorder <name>`) and `aria-hidden="true"` on the decorative grip icon; keep existing Up/Down buttons focusable and unchanged for keyboard and assistive-tech reordering.

### 3. Insertion-line drop indicator + dimmed source row
- **Choice**: While dragging, dim/highlight the source item (`opacity-50` and/or subtle indigo ring) and render a crisp indigo horizontal insertion line at the computed drop boundary (`dropIndex` between `0..items.length`), computing the target slot by comparing pointer `clientY` against each registered row element's midpoint (`rect.top + rect.height / 2`).
- **Rationale**: Works identically for stacked `<div>` lists, variable-height mobile cards, and `<table>` `<tr>` rows without CSS transform height-oscillation glitches. On `pointerup`, convert `dropIndex` to the final target index (`dropIndex > fromIndex ? dropIndex - 1 : dropIndex`) and invoke `onReorder(fromIndex, toIndex)` only when `toIndex !== fromIndex`.

### 4. Nearest-ancestor edge auto-scroll via `requestAnimationFrame`
- **Choice**: On drag start, locate the nearest ancestor with vertical scrolling (`overflow-y: auto` or `scroll` and `scrollHeight > clientHeight`), falling back to the window/document scroller when none exists. While a drag is active and the pointer lies within ~48px of the top or bottom edge of that scroll container's visible bounds, run a `requestAnimationFrame` loop scrolling proportionally to edge proximity and re-evaluating the insertion line each frame.
- **Rationale**: Directly addresses the main usability pain point—moving categories across 20–40+ rows inside `StoreLayoutEditorModal`.

### 5. Atomic `PUT /api/categories/{id}/fields/reorder` endpoint + optimistic UI
- **Choice**:
  - Add `PUT /api/categories/{id}/fields/reorder` in `internal/api/server.go` wrapped with `interactiveOnly(...)` (matching `POST`/`PATCH`/`DELETE` custom field routes).
  - Handler (`handleReorderCategoryFields` in `internal/api/custom_fields.go`) accepts `{"field_ids": [int64, ...]}`:
    - Validates category exists (HTTP `404` otherwise).
    - Loads all direct field IDs for `category_id = ?`.
    - Validates `field_ids` contains the exact same set of IDs with no duplicates, omissions, inherited IDs, or unknown IDs (HTTP `422` otherwise).
    - Updates `sort_order = index` (`0..n-1`) and `updated_at = now` for each field inside a single SQLite transaction.
    - Returns HTTP `200` with `{"fields": [...]}` using the same resolved inherited+direct list format as `GET /api/categories/{id}/fields`.
  - Frontend adds `reorderCategoryFields(categoryId, fieldIds)` in `web/src/api.ts`. `CategoryCustomFieldsModal` applies an optimistic reorder via `qc.setQueryData(["category-fields", category.id], ...)` on both drag-drop and Up/Down clicks, writes the canonical server response on success (and invalidates related inventory/custom-field caches), and rolls back the cache + shows inline `panelError` (`role="alert"`) and refetches on failure.
  - Dragging is disabled while any field is open for inline editing (`editingFieldId !== null`), and inherited fields remain read-only/non-draggable.
- **Alternatives considered**:
  - Keeping N sequential `PATCH` calls on drop: Rejected (slow, non-atomic, risks partial-reorder state if a middle request fails).

### 6. Slot-preserving `reorderCellFields` helper in Label Designer
- **Choice**: Replace pairwise neighbor swapping in `LabelPrintingPanel.tsx`'s `moveCellField` with `reorderCellFields(fromPosInCell, toPosInCell)`. It collects `sameCellIndices` (indices in `spec.fields` where `f.enabled && f.position === selectedCell`), reorders the field objects across those exact slot indices using `splice`, and leaves all other cells and disabled fields at their existing indices.
- **Rationale**: Pairwise swapping cannot express multi-position drops cleanly, whereas slot-preserving reordering keeps both Up/Down nudges and drag-and-drop unified on one pure helper. Both the mobile card list and desktop `<table>` bind separate `usePointerSortable` instances (only one is visible at any container width) backed by `reorderCellFields`.

## Risks / Trade-offs

- **iOS Safari pointer capture / scrolling edge cases** → Restrict `touch-action: none` strictly to the grip handle, capture the pointer on `pointerdown` safely (guarded if the browser rejects `setPointerCapture`), and always clean up listeners and auto-scroll RAF on `pointerup`, `pointercancel`, `Escape`, and component unmount.
- **Variable-height rows and table `<tr>` border styling** → For `<table>` rows, apply the insertion indicator via `border-t-2 border-t-indigo-500` / `border-b-2 border-b-indigo-500` (or `shadow-[inset_0_2px_0_0_...]` where borders collapse) rather than inserting extra DOM spacer rows that could trigger layout shifts or invalid table markup.
- **Concurrent custom field mutations while dragging** → Because `PUT /api/categories/{id}/fields/reorder` requires an exact direct-field ID set, a concurrent add/delete returns HTTP `422`. The modal rolls back its optimistic order, displays `panelError`, and refetches the latest field list.
- **jsdom limitations in unit tests** → jsdom does not compute real element bounding boxes or layout. Tests for `usePointerSortable` will mock `getBoundingClientRect` on row refs and dispatch `PointerEvent`s / `KeyboardEvent`s directly, while surface tests verify handles, drag-reorder callbacks/API calls, optimistic rollback, and preserved Up/Down behavior.
- **Container width constraint in Label Designer** → Adding a compact `GripVertical` handle must not cause horizontal overflow on narrow mobile cards or the `@[680px]` desktop table; keep the handle minimal (`p-1 shrink-0`).

## Migration Plan

- No database schema migrations or environment variable changes are required.
- Existing clients and API consumers using `PATCH /api/categories/{id}/fields/{fieldId}` with `sort_order` remain fully supported.
- Rollback is a standard revert of the commit/release; persisted `sort_order` values remain valid integers in SQLite.
