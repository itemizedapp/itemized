# Spec Delta

## MODIFIED Requirements

### Requirement: Dedicated Store Layouts management page
The web application SHALL provide a dedicated **`Store Layouts`** management screen at `/shopping/stores` (accessible via the gear button on the Shopping `List` tab toolbar, with a back link to `/shopping` and the mobile bottom dock hidden), displaying all saved Store Layouts with aisle and excluded-category counts, **`+ New Store`**, per-layout **`Edit`** (opening `StoreLayoutEditorModal`), and per-layout **`Delete`** (confirming before calling `DELETE /api/store-layouts/{id}` and resetting any active selection on `/shopping` to `All Stores`). Inside `StoreLayoutEditorModal`, category rows SHALL support drag-and-drop reordering via a left-side drag handle (with a drop-target insertion line and modal edge auto-scrolling) alongside the existing Up/Down buttons, updating local row order before persisting on save.

#### Scenario: Viewing, creating, editing, and deleting Store Layouts on /shopping/stores
- **WHEN** a user opens `/shopping/stores` from the gear control on `/shopping`
- **THEN** existing Store Layouts render with their category/exclusion summary, creating or editing a layout via `StoreLayoutEditorModal` persists via the store-layouts API and updates the list immediately, deleting a layout prompts for confirmation and removes it, and the mobile bottom dock is omitted on `/shopping/stores`

#### Scenario: Dragging categories to reorder aisles in StoreLayoutEditorModal
- **WHEN** a user drags a category row by its left-side drag handle to a new position inside `StoreLayoutEditorModal` and clicks **Save Store** (or **Create Store**)
- **THEN** the category moves to the target position in the list (auto-scrolling the modal when dragged near the top or bottom edge) and saving persists the new `sort_order` sequence in one store-layout API request while keeping existing Up/Down buttons functional
