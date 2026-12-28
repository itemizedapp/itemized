# Spec Delta

## ADDED Requirements

### Requirement: Household default label print mode for new products
The system SHALL support an administrator-managed household setting `default_label_print_mode` persisted in the `settings` table with allowed values `"per_item"`, `"single"`, or `"none"` (defaulting to `"per_item"` when unset). `GET /api/settings` and `GET /api/auth/status` SHALL expose `default_label_print_mode`, and `PATCH /api/settings` SHALL validate and persist updates (rejecting invalid values with HTTP `422 Unprocessable Entity`). This default SHALL apply only to **newly created products**—backend creation fallbacks when `label_print_mode` is omitted or empty (`POST /api/products`, `POST /api/workflows/purchase`, `POST /api/shopping/cart`, and quick-create on `POST /api/shopping-list`) and frontend new-product flows (`ScannerDrawer` and `/products/new`, including resetting via `"Create new product instead"` after an LLM match). Existing products SHALL retain their own stored `label_print_mode` on purchase, review, and edit flows.

#### Scenario: Unset household default falls back to per_item
- **WHEN** no `default_label_print_mode` setting has been persisted
- **THEN** `GET /api/settings` and `GET /api/auth/status` return `"default_label_print_mode": "per_item"`, and newly created products omitting `label_print_mode` receive `"per_item"`

#### Scenario: Admin updates household default label print mode
- **WHEN** an authenticated administrator sends `PATCH /api/settings` with `{ "default_label_print_mode": "none" }`
- **THEN** the server persists `"none"`, returns `"default_label_print_mode": "none"` on subsequent `GET /api/settings` and `GET /api/auth/status` calls for both `admin` and `member` users, and rejects non-admin updates with HTTP `403 Forbidden`

#### Scenario: Rejecting invalid default_label_print_mode
- **WHEN** an authenticated administrator sends `PATCH /api/settings` with a non-string or unsupported `default_label_print_mode` (such as `"batch"` or `""`)
- **THEN** the server rejects the request with HTTP `422 Unprocessable Entity` and leaves the stored setting unchanged

#### Scenario: New product creation endpoints inherit household default when omitted
- **WHEN** `default_label_print_mode` is set to `"single"` (or `"none"`) and a client creates a new product without specifying `label_print_mode` via `POST /api/products`, `POST /api/workflows/purchase`, `POST /api/shopping/cart`, or `POST /api/shopping-list`
- **THEN** the newly created product is persisted with `label_print_mode` equal to the household default

#### Scenario: Explicit label_print_mode overrides household default on create
- **WHEN** `default_label_print_mode` is set to `"none"` and a user explicitly selects `"per_item"` when creating a new product
- **THEN** the product is persisted with `"per_item"` and the purchase prints labels per item

#### Scenario: Existing products ignore household default label print mode
- **WHEN** `default_label_print_mode` is set to `"none"` and a user purchases, reviews in Cart Review, or edits an existing product whose stored `label_print_mode` is `"per_item"`
- **THEN** the UI pre-fills `"per_item"` from that product's stored value and does not replace it with `"none"`

### Requirement: Household and per-user default printer selection and single-printer routing
When multiple printers are configured, every non-test label print trigger (Purchase, Quick Add, Open or freeze/thaw Transfer due-date auto-reprint, manual Print Label on an item/product/location, bulk Reprint Labels, Shopping Cart Commit, and Personal API Token print actions) SHALL resolve **at most one** enabled, policy-allowed printer using the priority order:
1. Authenticated user's `users.default_printer_id` (if set, exists, enabled, and allowed by policy)
2. Household `settings["default_printer_id"]` (if set, exists, enabled, and allowed by policy)
3. First enabled, policy-allowed printer ordered by `id ASC`

The server SHALL dispatch only to that single resolved printer (sending a network job and returning no `pdf_urls` for network drivers, or sending no network job and returning `pdf_urls` targeting `?printer_id=<resolved_id>` for `browser_pdf`). Settings **Test Print** (`POST /api/printers/{id}/test`) SHALL continue to target the explicitly requested printer ID. `GET /api/settings` SHALL expose `default_printer_id` (`number | null`), and `PATCH /api/settings` SHALL accept `default_printer_id` (integer to select, `null` to clear; returning HTTP `422` for missing/disabled/invalid IDs and HTTP `403` for network printers when `DisableNetworkPrinters` is `true`). Deleting a printer via `DELETE /api/printers/{id}` SHALL clear `settings["default_printer_id"]` if it pointed to that printer (and database foreign-key enforcement `ON DELETE SET NULL` SHALL clear `users.default_printer_id`).

#### Scenario: Single-printer routing follows user default over household default
- **WHEN** Printer A (network) is the household default printer, Printer B (`browser_pdf`) is set as the authenticated user's `default_printer_id`, and the user triggers a purchase, manual print, bulk reprint, or cart commit
- **THEN** only Printer B is used (no job is sent to Printer A, and `pdf_urls` targets `?printer_id=<B.id>`)

#### Scenario: User without personal default uses household default printer
- **WHEN** Printer A and Printer B are both enabled, Printer B is configured as the household `default_printer_id`, and the authenticated user has `default_printer_id = null`
- **THEN** every print triggered by that user routes solely to Printer B

#### Scenario: No user or household default falls back to first enabled allowed printer
- **WHEN** Printer A (`id` lower) and Printer B (`id` higher) are enabled, neither a user default nor a household default is set, and a user triggers a print
- **THEN** the print routes solely to Printer A

#### Scenario: Disabled or deleted default printer falls back cleanly
- **WHEN** a user's `default_printer_id` points to a disabled printer (or a printer is deleted via `DELETE /api/printers/{id}`)
- **THEN** deleting the printer clears `settings["default_printer_id"]` (if matched) and `users.default_printer_id` (`ON DELETE SET NULL`), and disabled default printers are skipped in favor of the next valid printer in resolution order (household default, then first enabled allowed printer)

#### Scenario: Rejecting invalid or disabled household default printer
- **WHEN** an admin submits `PATCH /api/settings` with `default_printer_id` referencing a non-existent ID, a disabled printer, or a non-integer value
- **THEN** the server rejects the request with HTTP `422 Unprocessable Entity` and preserves the existing setting

#### Scenario: Settings Test Print targets the explicit printer regardless of defaults
- **WHEN** Printer A is the user and household default and an admin clicks **Test Print** on Printer B
- **THEN** `POST /api/printers/{B.id}/test` tests Printer B directly

## MODIFIED Requirements

### Requirement: Client-side single-label PDF printing
The system SHALL support a `browser_pdf` printer driver that requires no network endpoint and renders exact-size PDFs (one label per page) on demand for authenticated users (`admin` and `member`). Manual prints, bulk reprints, Purchase / Quick Add workflows, and Open or freeze/thaw Transfer due-date reprints SHALL open a consolidated single- or multi-page PDF when the resolved printer for that request is a `browser_pdf` printer, and Settings Test Print SHALL open a test label PDF. Server-returned `pdf_urls` SHALL remain logical app-relative API paths, and the browser SHALL resolve them under the current deployment prefix.

#### Scenario: Manual print with a browser_pdf printer enabled
- **WHEN** a `browser_pdf` printer is the resolved printer and an authenticated user clicks "Print Label" on an item, product, or location
- **THEN** the server renders a single-page PDF sized to that printer's configured `label_width_mm` and `label_height_mm` and the web application opens it for browser printing

#### Scenario: Bulk reprint of multiple items with a browser_pdf printer enabled
- **WHEN** a `browser_pdf` printer is the resolved printer and an authenticated user selects multiple items (e.g., 2 or more) and triggers `Reprint Labels` (`POST /api/items/bulk` with `action: "print_label"`)
- **THEN** the server returns a consolidated batch PDF URL (`GET /api/labels/batch/pdf?entity_type=item&ids=...&printer_id=...`) that renders a multi-page PDF with one exact-size label per page, and the web application opens it for browser printing

#### Scenario: Purchase or Quick Add triggers browser PDF printing
- **WHEN** a `browser_pdf` printer is the resolved printer and a user completes a Purchase (`POST /api/workflows/purchase`) or Quick Add (`POST /api/items`) for a product with `label_print_mode` `per_item` or `single`
- **THEN** the server returns `pdf_urls` matching the product's label mode (a multi-page item PDF for `per_item`, or a single-page product PDF for `single`) and the web application opens the PDF for browser printing automatically
- **AND** when `label_print_mode` is `none`, no `pdf_urls` are returned and no browser print is triggered

#### Scenario: Auto-reprint on Open or freeze/thaw Transfer with a browser_pdf printer enabled
- **WHEN** a `browser_pdf` printer is the resolved printer and an authenticated user opens an item (`POST /api/items/{id}/open` or bulk `open`) or transfers an item into or out of a freezer (`POST /api/items/{id}/transfer` or bulk `transfer`) belonging to a `per_item` product such that `due_on_date` changes
- **THEN** the server returns `pdf_urls` (a single-item PDF URL for one item, or a consolidated multi-page batch PDF URL for multiple items) reflecting the updated due date, and the web application opens the PDF for browser printing from `ProductDetailPage`, `ScannerDrawer`, and `QrActionPage`

#### Scenario: Test print for a browser_pdf printer in Settings
- **WHEN** an administrator clicks "Test Print" on a `browser_pdf` printer in Settings
- **THEN** the system renders a single-page sample test label PDF sized to that printer's media configuration and opens it in the browser

#### Scenario: Server-side print alongside browser_pdf
- **WHEN** both a LAN printer (e.g., `ipp_zpl`) and a `browser_pdf` printer are enabled and a user triggers a manual Print Label, bulk reprint, Purchase, or Shopping Cart Commit action
- **THEN** only the single resolved printer executes (if the resolved printer is the LAN printer, only the LAN print job is sent and `pdf_urls` is empty; if the resolved printer is `browser_pdf`, no LAN print job is sent and `pdf_urls` targets that `browser_pdf` printer)

#### Scenario: PDF URLs are resolved under the deployment prefix
- **WHEN** the server returns `pdf_urls` while the app runs at `/itemized` or a trusted ingress prefix
- **THEN** each `pdf_urls` value remains a logical `/api/labels/...` path and the browser fetches it under the current deployment prefix exactly once, leaving blob preview and print URLs untouched

### Requirement: Conditional label UI based on printer availability
When `printers_enabled` is `false`, the web application SHALL omit all print-label action buttons and all product/purchase label print mode displays and selectors outside Settings, while preserving backend print endpoints, stored `label_print_mode` values, and Settings printer administration. Adding or deleting a printer in Settings SHALL invalidate cached auth status so label controls update immediately without a reload.

#### Scenario: Adding or removing the last printer in Settings updates label UI immediately
- **WHEN** an administrator adds the first printer or deletes the last printer in Settings
- **THEN** the web application invalidates the cached `auth-status` query so print buttons and label print mode controls immediately appear or disappear across the application without a manual page refresh

#### Scenario: Preserving stored label_print_mode when hidden on edit or purchase
- **WHEN** `printers_enabled` is `false` and a user edits an existing product or submits a purchase in the Scanner drawer
- **THEN** the `Label Print Mode` / `Label Mode` selector is omitted from the UI and submitting the form preserves the product's existing `label_print_mode` (or the household `default_label_print_mode`, falling back to `"per_item"`, for new products) without triggering print jobs

### Requirement: Optional browser-PDF-only printer policy
When `DisableNetworkPrinters` is enabled, the system SHALL permit only `browser_pdf` printers, rejecting non-`browser_pdf` drivers on create, update, test, and media detection with HTTP `403`, skipping pre-existing network printer rows during print dispatch and printer resolution without outbound dialing, excluding network printers from `available_printers` on `GET /api/auth/status`, rejecting `default_printer_id` updates targeting a network printer on `PATCH /api/settings` and `PATCH /api/auth/account` with HTTP `403`, and exposing `network_printers_enabled: false` on `GET /api/auth/status` and `GET /api/printers` so Settings filters driver selection to `browser_pdf`.

#### Scenario: Creating or updating a network printer is rejected when network printers are disabled
- **WHEN** `DisableNetworkPrinters` is `true` and an admin submits `POST /api/printers` or `PATCH /api/printers/{id}` with driver `ipp_zpl` or `raw_tcp_zpl`
- **THEN** the server responds with HTTP `403 Forbidden` and does not persist the printer

#### Scenario: Pre-existing network printer rows cannot dial outbound when disabled
- **WHEN** an imported database contains an enabled `raw_tcp_zpl` printer and `DisableNetworkPrinters` is `true`
- **THEN** `POST /api/printers/{id}/test` and `POST /api/printers/{id}/detect-media` return HTTP `403 Forbidden`, auto-print workflows make zero outbound TCP/IPP connections, and `DELETE /api/printers/{id}` remains permitted

#### Scenario: Selecting a network printer as default is rejected and excluded from resolution when disabled
- **WHEN** `DisableNetworkPrinters` is `true` and an imported database contains an enabled `raw_tcp_zpl` printer alongside an enabled `browser_pdf` printer
- **THEN** `available_printers` on `GET /api/auth/status` includes only the `browser_pdf` printer, `PATCH /api/settings` and `PATCH /api/auth/account` reject setting `default_printer_id` to the `raw_tcp_zpl` printer with HTTP `403 Forbidden`, and any legacy stored default pointing to the `raw_tcp_zpl` printer is skipped in favor of the `browser_pdf` printer

#### Scenario: Settings UI filters drivers to browser_pdf when network printers are disabled
- **WHEN** `network_printers_enabled` is `false` and an admin opens Settings -> Label Printing
- **THEN** the printer driver selector offers only `Browser Print / PDF (Local Printer)` (`browser_pdf`)
