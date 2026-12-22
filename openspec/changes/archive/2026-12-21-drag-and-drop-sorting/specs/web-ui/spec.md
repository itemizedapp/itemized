# Spec Delta

## ADDED Requirements

### Requirement: Pointer-driven drag-and-drop reordering for sortable entity lists
Manually sortable entity lists SHALL support zero-dependency Pointer Events vertical drag-and-drop via a dedicated left-side drag handle (`touch-action: none`) alongside existing Up/Down buttons. Dragging SHALL activate only after a small vertical movement threshold, show a dimmed source row and indigo insertion line at the target boundary, auto-scroll the nearest scrollable container near its top/bottom edges, and abort cleanly on `Escape` or `pointercancel`.

#### Scenario: Dragging a row by its grip handle reorders it on mouse or touch
- **WHEN** a user presses the left-side drag handle on a sortable row, moves vertically past the activation threshold across other rows, and releases
- **THEN** the row moves directly to the indicated insertion position in a single reorder operation without affecting normal vertical scrolling when touching outside the handle

#### Scenario: Pressing Escape or triggering pointercancel aborts a drag
- **WHEN** a user starts dragging a row and presses `Escape` or the browser fires `pointercancel`
- **THEN** the drag terminates cleanly, visual drag indicators clear, and the original item order remains unchanged

#### Scenario: Existing Up/Down controls remain available alongside drag handles
- **WHEN** a user renders any manually sortable list
- **THEN** each sortable row exposes both the left-side drag handle and the existing accessible Up/Down buttons for single-step and keyboard reordering

## MODIFIED Requirements

### Requirement: Category custom field management UI on Categories page
Users SHALL be able to open a `ModalBackdrop` dialog via `Custom Fields` inside any category row's `...` `ActionMenu` on `/categories` to view inherited fields (read-only, non-draggable) and add, edit, reorder, and delete direct custom fields (name with default placeholder `"Field name (e.g. Serial Number)"`, `product` or `item` scope, `Text`/`Number`/`Yes/No`/`Image` type labels backed by `text`/`number`/`boolean`/`image`, `required` flag defaulting to off, and `sensitive` flag). Direct fields SHALL support both left-side drag-and-drop reordering and Up/Down buttons (with dragging disabled while a row is open for inline edit), calling `PUT /api/categories/{id}/fields/reorder` with optimistic reordering and rollback plus an inline error alert on failure.

#### Scenario: Adding a custom field from the Categories page
- **WHEN** a user opens a category row's `...` `ActionMenu` on `/categories`, selects `Custom Fields`, enters `"Serial Number"` with scope `Item`, type `Text`, and `Sensitive` checked (leaving `Required` unchecked or checking it) inside the custom fields modal, and saves
- **THEN** the UI sends `POST /api/categories/{id}/fields`, displays the new field under that category inside the modal (with `Yes/No` shown for boolean types, `Image` shown for image types, and a `Required` badge when enabled), and renders inherited parent fields read-only
- **AND** closing the modal via `Done`, the close button, backdrop click, or `Escape` returns cleanly to the category tree

#### Scenario: Adding an image custom field from the Categories page
- **WHEN** a user opens the custom fields modal on `/categories` and adds `"Cooking Instructions"` with scope `Product` and type `Image`
- **THEN** the UI sends `POST /api/categories/{id}/fields` with `field_type: "image"` and displays `Image` as the field type label

#### Scenario: Reordering direct custom fields via drag-and-drop uses atomic bulk reorder
- **WHEN** a user drags a direct custom field across multiple positions in the custom fields modal (or clicks Up/Down)
- **THEN** the UI optimistically updates the direct field order, sends `PUT /api/categories/{id}/fields/reorder` with the full reordered direct `field_ids`, and keeps inherited fields read-only and non-draggable above direct fields

#### Scenario: Failed custom field reorder rolls back optimistically updated order
- **WHEN** `PUT /api/categories/{id}/fields/reorder` responds with an error (such as HTTP 422 after a concurrent change)
- **THEN** the UI restores the previous field order, displays an inline `role="alert"` error message, and refetches the category fields

#### Scenario: Dragging is disabled while editing a custom field inline
- **WHEN** a user clicks Edit on a direct custom field row inside the custom fields modal
- **THEN** drag handles are disabled across direct fields until the inline edit is saved or cancelled

#### Scenario: Deleting a category custom field requires confirmation
- **WHEN** a user clicks delete on a custom field inside the custom fields modal on `/categories` and confirms
- **THEN** the UI sends `DELETE /api/categories/{id}/fields/{fieldId}` and removes the field from the category view
