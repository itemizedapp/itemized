# Spec Delta

## MODIFIED Requirements

### Requirement: Atomic checkout commit and deferred batch label printing
When a user finishes shopping (`POST /api/shopping/sessions/{id}/commit`), the system SHALL atomically create all real `items` rows (assigned each product's `default_location_id`), clear `manually_added_to_shopping_list` on purchased products, transition the session to `transferring`, and batch-print labels for enabled network printers (detached from client cancellation with a bounded timeout) and/or return a consolidated `browser_pdf` URL. Concurrent commits SHALL return HTTP 409.

#### Scenario: Commit creates items, clears manual shopping pins, and prints labels once
- **WHEN** a user clicks Finish Shopping on a session with staged cart items and an enabled printer
- **THEN** all staged quantities are committed to `items` with their `default_location_id` and effective due dates
- **AND** `manually_added_to_shopping_list` is cleared on all purchased products
- **AND** labels are printed honoring each cart entry's `label_print_mode` (or returned as a consolidated `browser_pdf`)
- **AND** the session phase transitions to `transferring`

#### Scenario: Post-commit batch printing survives client disconnect
- **WHEN** a client disconnects or cancels the HTTP request after `POST /api/shopping/sessions/{id}/commit` has committed the database transaction while network labels are still printing
- **THEN** the server continues printing the remaining committed labels up to its bounded server-side timeout rather than aborting with `context canceled`

#### Scenario: Printers disabled omits label controls and skips printing
- **WHEN** `printers_enabled` is `false`
- **THEN** Shopping Mode hides label print mode controls and labels the checkout button "Finish Shopping" without attempting to print labels

#### Scenario: Duplicate concurrent commit is rejected
- **WHEN** two devices submit commit requests for the same `shopping` session concurrently
- **THEN** only one commit succeeds and prints labels, and the second receives HTTP 409

## ADDED Requirements

### Requirement: Transfer Mode label reprint recovery
In Shopping Mode `transferring` phase when `printers_enabled` is `true`, the system SHALL provide a **Reprint Labels** action that reprints item labels for the currently selected untransferred items (or all untransferred committed items when none are selected), surfacing any `print_warnings` and opening consolidated `pdf_urls` for `browser_pdf` printers.

#### Scenario: Reprinting labels for selected items in Transfer Mode
- **WHEN** a user in `transferring` phase selects 2 untransferred items and clicks **Reprint Labels**
- **THEN** the system triggers label printing for only those 2 item IDs, displays any returned `print_warnings`, and opens any returned `pdf_urls`

#### Scenario: Reprinting all untransferred items when none are selected
- **WHEN** a user in `transferring` phase clicks **Reprint Labels** with zero items selected
- **THEN** the system triggers label printing for all untransferred items in the session, displays any returned `print_warnings`, and opens any returned `pdf_urls`

#### Scenario: Reprint Labels hidden when printers are disabled
- **WHEN** `printers_enabled` is `false` in `transferring` phase
- **THEN** the **Reprint Labels** control is not displayed
