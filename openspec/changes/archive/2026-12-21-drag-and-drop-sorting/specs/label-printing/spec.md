# Spec Delta

## MODIFIED Requirements

### Requirement: Structured printer-agnostic label templates and WYSIWYG builder
The system SHALL ship embedded default structured JSON templates for `item`, `product`, and `location` labels, allowing authenticated administrators to place the optional QR code and each field (including `item_name`) on a 9-position (3×3) anchor grid (`top_left` through `bottom_right`) with independent per-field text alignment (`left`, `center`, `right`), QR sizing, padding, font sizing, icons, live preview, and reset controls. Across both mobile and desktop viewports, the Label Printing settings page (including the Label Printers form/list, 3×3 grid, preview size selector, add-element controls, and selected-cell element editor) SHALL fit within its container width with zero horizontal scrolling: all dropdowns and inputs SHALL stay bounded within their container, and the selected-cell element editor SHALL render stacked multi-line cards whenever its container is narrower than the width required for the full 6-column table (switching to the compact 6-column table only when the container has sufficient width to display all columns including Actions without clipping or horizontal scrolling). Within the selected-cell element editor, enabled field elements SHALL support drag-and-drop reordering via a left-side drag handle alongside the existing Up/Down buttons in both the stacked card layout and the wide desktop table, leaving inline controls interactive, keeping the QR Code non-draggable, and reordering only the selected cell's enabled fields. Non-admin requests to `/api/label-templates*` SHALL be rejected with HTTP 403.

#### Scenario: 9-position anchor grid placement and default layouts
- **WHEN** the default `item`, `product`, or `location` template is rendered
- **THEN** `item` anchors a `sm` QR code at `middle_left` with `product_name` (`md`, bold, left-aligned, no icon/prefix), `item_name` (`sm`, non-bold, left-aligned, `max_lines: 2`, no icon/prefix), and `due_date` (`sm`, non-bold, left-aligned, `hourglass`, no prefix) stacked in `middle_right`, `product` anchors `sm` QR at `middle_left` with `product_name` and `due_date` stacked in `middle_right`, and `location` anchors a `sm` QR code at `middle_left` with `location_name` (`md`, bold, left-aligned, no icon/prefix) and `parent_location_name` (`sm`, left-aligned, `pin`, no prefix) stacked in `middle_right`

#### Scenario: Item label renders Item Name between Product Name and Expiration Date when present
- **WHEN** the default `item` label template renders an item with `name = "Chicken Tortilla Soup"`
- **THEN** the label prints `Product Name` (`md`, bold), `Chicken Tortilla Soup` (`sm`, non-bold), and `Expiration Date` (`sm`, non-bold) in order
- **AND** when an item has `name = null` or empty, `item_name` is omitted with zero blank gap so normal labels render identically (`Product Name` followed immediately by `Expiration Date`)

#### Scenario: Non-overlapping grid balancing across rows and columns
- **WHEN** multiple elements occupy different rows or columns (such as `product_name` at `top_right` above `due_date` at `bottom_right`, or `product_name` at `top_left` above `due_date` at `middle_right`)
- **THEN** the renderer partitions available space into strictly disjoint row and column regions separated by gaps and scales text down if needed so no two elements overlap

#### Scenario: Interactive 3×3 Label Grid Board in Settings
- **WHEN** an administrator opens the Label Designer in Settings and clicks any cell of the 3×3 grid
- **THEN** the grid displays the elements placed in each cell without overflowing the viewport, selecting a cell opens an editor for the elements in that cell with inline controls (alignment, size, bold, icon, prefix, QR size, reorder, and delete)—rendered as stacked multi-line cards with zero horizontal scrolling whenever the elements container is narrower than `@[680px]` (both mobile and medium desktop panes) and as a compact multi-column table only when the container is `@[680px]` or wider so all columns including Actions fit without clipping—and provides an add control constrained within the container width to place new elements (including `item_name`) directly into the selected cell

#### Scenario: Dragging field elements reorders only the selected cell in card and table layouts
- **WHEN** an administrator drags a field element by its left-side drag handle inside either the stacked mobile card layout (`< @[680px]`) or the wide desktop table (`>= @[680px]`)
- **THEN** only the enabled fields in the selected cell are reordered in `spec.fields` (leaving other cells and disabled fields untouched), the QR Code row remains un-draggable, existing Up/Down buttons continue to work, and no horizontal overflow is introduced

#### Scenario: Independent per-field text alignment and anchor stacking
- **WHEN** an administrator places multiple fields into the same 3×3 anchor position or assigns `left`, `center`, or `right` text alignment independently of the anchor position
- **THEN** fields sharing an anchor stack vertically within that anchor's region and each field's lines align according to its own `align` setting

#### Scenario: Live server-rendered preview with size switcher
- **WHEN** an administrator edits a template in Settings and selects a configured printer or label size preset in the preview switcher
- **THEN** the preview size dropdown and all Label Printers form dropdowns stay constrained within their container width without causing horizontal page overflow, and the system renders a preview image using the same layout engine used for printing at that label's physical dimensions and DPI, using sample payload data whose product name follows the standardized LLM-classified comma-inverted Title Case format (e.g., `"Milk, Whole"`)

#### Scenario: Saving and resetting a structured template
- **WHEN** an administrator saves a valid structured JSON template for `item` labels (including QR/field anchor positions, text alignment, field toggles, ordering, font scale, bold styling, line limits, icons, and date formatting)
- **THEN** subsequent item label prints and previews use the saved override
- **AND** when the administrator resets the template, the override is deleted and the embedded default structured template is restored

#### Scenario: Rejecting invalid template JSON
- **WHEN** an administrator submits a `PUT /api/label-templates/{entityType}` request with malformed JSON, an unsupported anchor position, an unsupported alignment, or invalid field definitions
- **THEN** the server rejects the request with HTTP 422 Unprocessable Entity and does not persist the invalid template

#### Scenario: Non-admin attempts to manage or preview label templates
- **WHEN** an authenticated `member` requests `GET/POST /api/label-templates*` or `PUT/DELETE /api/label-templates/{entityType}`
- **THEN** the system rejects the request with HTTP 403 Forbidden
