# web-ui Delta Spec

## ADDED Requirements

### Requirement: Shared custom confirmation modal for destructive and bulk actions
The web application SHALL render all user confirmation prompts for destructive and bulk actions using a single shared `ConfirmModal` component built on `ModalBackdrop`, and SHALL NOT invoke native browser `window.confirm()`, `window.alert()`, or `window.prompt()` dialogs anywhere in the web client.

`ConfirmModal` SHALL:
- Display a mobile bottom-sheet layout (`rounded-t-2xl` with safe-area bottom padding) on narrow viewports and a centered dialog card on `sm+` viewports, with full light and dark mode styling.
- Support `variant="destructive"` (rose primary action button, default) for delete actions and `variant="primary"` (indigo primary action button) for non-delete confirmation actions such as bulk `Consume All`.
- Disable Cancel, Confirm, backdrop click dismissal, and `Escape` dismissal while an async action is `busy`, displaying a contextual busy label (e.g., `Deleting...`, `Consuming...`, or `Working...`).
- Render an inline `role="alert"` error banner inside the dialog when an `error` message is provided, keeping single-target delete dialogs open so the user can retry or cancel.
- Support nested invocation above another open modal (such as Category Custom Fields) so clicking the inner backdrop or pressing `Escape` closes only the confirmation modal without dismissing the underlying dialog.

#### Scenario: Confirming bulk product deletion uses the shared destructive ConfirmModal
- **WHEN** a user selects one or more products in an inventory list view, opens `More` in the bulk action bar or mobile sheet, and clicks `Delete Product`
- **THEN** a destructive `ConfirmModal` dialog opens with the selected product count, warning that the product(s) and their items will be deleted
- **AND** canceling or pressing `Escape` closes the dialog without sending `DELETE` requests and preserves the selection
- **AND** confirming keeps the dialog in a busy state (`Deleting...`) while `DELETE /api/products/{id}` requests execute, then closes the dialog, clears succeeded IDs (retaining only failed IDs with an error notice on partial failure), and refreshes inventory queries

#### Scenario: Deleting a Store or taxonomy entity uses the unified ConfirmModal
- **WHEN** a user triggers `Delete` on a Category, Location, Location Detail, or Store
- **THEN** the shared `ConfirmModal` opens with `Escape` and backdrop dismissal enabled while idle
- **AND** if the `DELETE` request fails, the modal remains open displaying an inline `role="alert"` error message so the user can retry or cancel

#### Scenario: Nested confirmation modal scopes Escape and backdrop clicks
- **WHEN** a user opens `Custom Fields` for a category and clicks delete on a direct custom field
- **THEN** `ConfirmModal` renders cleanly above the Custom Fields dialog without nesting inside its backdrop element
- **AND** pressing `Escape` or clicking Cancel closes only the delete confirmation modal, keeping the Custom Fields dialog open

#### Scenario: Dismissal is blocked while a confirmation action is in flight
- **WHEN** a user confirms an action in `ConfirmModal` and the request is still pending (`busy` is `true`)
- **THEN** the Cancel button, Confirm button, backdrop click handler, and `Escape` key do not dismiss the dialog until the request settles

## MODIFIED Requirements

### Requirement: Bulk Consume All action on product list views
Product list views (`In Stock`, `Due Soon`, `Overdue`, `All Items`, and filtered category/location product lists) SHALL provide a **Consume All** action inside the bulk action bar's `More` overflow menu on desktop (`>= 1024px`) and upward `More` sheet on mobile/tablet (`< 1024px`) whenever at least one selected product has `in_stock_count > 0`. Activating **Consume All** SHALL open the shared `ConfirmModal` with `variant="primary"` (indigo styling) and busy label `Consuming...` summarizing the selected in-stock product count and total in-stock units to consume (instead of a native browser dialog); canceling SHALL perform no API requests and preserve the current selection. Confirming SHALL mark all unconsumed items for each selected in-stock product as consumed (regardless of active list filters) via `POST /api/products/{id}/consume-all`, leaving already-consumed items untouched, clearing the selection on full success (or retaining only failed product IDs with an error notice on partial failure), refreshing inventory and product queries, and displaying an 8-second `Undo` toast containing all consumed item IDs so the batch can be restored via `PATCH /api/items/{id}` with `{"consumed_on_date": null}`. **Consume All** SHALL be hidden when no selected products have in-stock units, and SHALL NOT be rendered on product detail item bulk bars (`/products/:id`) or non-product-list views (`/search`, `/shopping`).

#### Scenario: Consuming all items for a selected product from the desktop More menu with Undo
- **WHEN** a user selects a product with 3 in-stock items on an inventory product list view, opens `More` in the floating bulk bar, clicks `Consume All`, and confirms in the primary `ConfirmModal` showing the selected product and 3 units
- **THEN** the application calls `POST /api/products/{id}/consume-all`, clears the selection, refreshes the product list and sidebar counts, and displays a toast (`Consumed all 3 <product name>`) with an `Undo` action
- **AND** clicking `Undo` sends `PATCH /api/items/{id}` with `{"consumed_on_date": null}` for all 3 consumed items and restores them to active stock

#### Scenario: Canceling Consume All confirmation leaves stock and selection unchanged
- **WHEN** a user selects one or more in-stock products, clicks `Consume All` in the desktop `More` menu or mobile `More` sheet, and cancels the `ConfirmModal` (via Cancel, backdrop click, or `Escape`)
- **THEN** zero `POST /api/products/{id}/consume-all` requests are sent, stock counts remain unchanged, and the current selection remains intact

#### Scenario: Consuming all items across multiple products from the mobile bottom dock More sheet
- **WHEN** a user selects both an in-stock product and an out-of-stock product on `All Items` in a mobile viewport (`< 1024px`), opens `More` on the bottom bulk dock, taps `Consume All`, and confirms in `ConfirmModal`
- **THEN** the application calls `POST /api/products/{id}/consume-all` only for the selected product(s) with `in_stock_count > 0`, leaves out-of-stock products untouched, clears the selection on full success, and displays a batch `Undo` toast covering every consumed item ID

#### Scenario: Partial failure when consuming all items retains failed product IDs
- **WHEN** a user selects two in-stock products, clicks `Consume All`, confirms in `ConfirmModal`, and one product's `POST /api/products/{id}/consume-all` request succeeds while the other fails
- **THEN** the failed product ID remains selected, an error message is shown, inventory queries refresh, and the `Undo` toast remains available for the succeeded product's consumed items

#### Scenario: Consume All is hidden when no selected products are in stock
- **WHEN** a user selects only out-of-stock products (`in_stock_count === 0`) on `All Items` and opens `More`
- **THEN** `Consume All` is not rendered in the `More` menu or mobile sheet

#### Scenario: Consume All is exclusive to product list pages
- **WHEN** a user selects one or more in-stock items on `/products/:id` and opens `More` in the item bulk bar or mobile sheet
- **THEN** `Consume All` is not rendered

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
- **WHEN** a user clicks delete on a custom field inside the custom fields modal on `/categories`
- **THEN** a destructive `ConfirmModal` opens above the custom fields modal explaining that all stored values for the field will also be deleted
- **AND** canceling or pressing `Escape` closes only the confirmation modal while leaving the custom fields modal open and the field untouched
- **AND** confirming sends `DELETE /api/categories/{id}/fields/{fieldId}`, removes the field from the category view on success, or displays an inline `role="alert"` error inside the confirmation modal on failure
