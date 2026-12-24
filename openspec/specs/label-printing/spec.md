# label-printing Specification

## Purpose

Embeds direct LAN label printing into the server with pluggable printer protocols and built-in ZPL templates that can be customized from the web interface.

## Requirements

### Requirement: Direct LAN printer management and pluggable drivers
The system SHALL allow authenticated administrators to configure, list, test, update, and delete shared `Printer` records specifying name, enabled status, driver (`ipp_zpl`, `raw_tcp_zpl`, `ipp_pdf`, `brother_ql_tcp`, `tspl_tcp`, or `browser_pdf`), endpoint (required for network drivers, empty for `browser_pdf`), and media configuration, sending rendered labels directly from the server for all network drivers. Non-admin `member` users SHALL still trigger normal label prints, while `/api/printers*` SHALL reject non-admin users with HTTP 403.

#### Scenario: Printing via IPP ZPL (Zebra ZSB)
- **WHEN** a print is triggered for an enabled `ipp_zpl` printer
- **THEN** the server resolves the target label dimensions (querying IPP `media-ready` when `auto_detect_media` is enabled, falling back to configured dimensions), renders the structured label template to a 1-bit monochrome bitmap at the printer's DPI, encodes it as ZPL II `:Z64:`-compressed `^GFA` (zlib + Base64 + CRC-16/XMODEM, without conflicting `^PW`/`^LL` overrides), submits an IPP `Print-Job` request with `application/vnd.zebra-zpl`, and surfaces any non-OK HTTP status, non-OK IPP response status, or malformed IPP response body as a print error

#### Scenario: Printing via Raw TCP 9100
- **WHEN** a print is triggered for an enabled `raw_tcp_zpl` printer
- **THEN** the server renders the structured label template to a 1-bit monochrome bitmap at the printer's DPI, encodes it as ZPL II `:Z64:`-compressed `^GFA`, and writes the ZPL bytes directly to the configured TCP socket

#### Scenario: Printing via Generic IPP / CUPS PDF
- **WHEN** a print is triggered for an enabled `ipp_pdf` printer
- **THEN** the server renders the structured label template to an exact-size single-page PDF and submits an IPP `Print-Job` request with `application/pdf`

#### Scenario: Printing via Brother QL Network Raster
- **WHEN** a print is triggered for an enabled `brother_ql_tcp` printer
- **THEN** the server renders the structured label template to a 1-bit monochrome bitmap at 300 DPI, encodes it using the Brother QL raster protocol with the configured media width, media type (`die_cut` or `continuous`), and auto-cut settings, and writes it directly to the configured TCP socket

#### Scenario: Printing via TSPL Network
- **WHEN** a print is triggered for an enabled `tspl_tcp` printer
- **THEN** the server renders the structured label template to a 1-bit monochrome bitmap at the printer's DPI, encodes it using TSPL `SIZE`, `GAP`, `CLS`, `BITMAP`, and `PRINT` commands, and writes it directly to the configured TCP socket

#### Scenario: Printer connectivity test
- **WHEN** an administrator triggers a test print or connection check on a network printer in Settings
- **THEN** the system sends a rendered sample label and reports success or a sanitized printer error message

#### Scenario: Non-admin attempts to manage printers
- **WHEN** an authenticated `member` requests `GET/POST /api/printers`, `PATCH/DELETE /api/printers/{id}`, or `POST /api/printers/{id}/test`
- **THEN** the system rejects the request with HTTP 403 Forbidden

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

#### Scenario: Live preview reflects configured printer rotation
- **WHEN** an administrator selects a configured printer with a non-zero `rotation` (`90`, `180`, or `270`) in the Live Preview switcher
- **THEN** the preview switcher option and Live Preview header display the printer's rotation angle (e.g., `90°`), the request to `POST /api/label-templates/preview` includes that printer's `rotation`, and the preview displays the rotated-as-printed image directly without introducing a template-level rotation control
- **AND** when a preset or a printer with `rotation: 0` is selected, no rotation angle is displayed in the preview header or dropdown label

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

### Requirement: Printer-owned label sizes and media configuration
Each `Printer` record SHALL store `label_width_mm`, `label_height_mm`, `dpi`, `media_type` (`die_cut` or `continuous`), `rotation` (`0`, `90`, `180`, or `270` degrees clockwise, defaulting to `0`), and `auto_detect_media` (for IPP drivers). The Settings printer form SHALL provide label size presets, custom `mm`/`in` inputs, and a `Rotation` (`0°`, `90°`, `180°`, `270°`) selector for all drivers and label sizes (auto-detect, presets, and custom) across desktop and mobile viewports; SHALL display non-zero rotation in the configured-printer summary (omitting it when `0`); and SHALL display the `Die-Cut`/`Continuous` media type control and configured-printer summary only for `brother_ql_tcp` and `tspl_tcp` (submitting `die_cut` otherwise). The server SHALL reject invalid dimensions, DPI, media types, or rotation values with HTTP 422.

#### Scenario: Configuring a printer with a label size preset
- **WHEN** an administrator creates or updates a printer selecting a preset (e.g., `2.25"×1.25"`, `2"×1"`, Brother `62×29mm` die-cut, Brother `62mm` continuous, `40×30mm`, `40×40mm`, or `4"×2"`)
- **THEN** the printer stores those exact physical dimensions, DPI, and media type (defaulting to `die_cut` for drivers that do not expose the media type selector), and renders all shared templates to fit that media

#### Scenario: Configuring a printer with custom dimensions
- **WHEN** an administrator enters custom dimensions in `mm` (`5`–`300`) or `in` (`0.2`–`12`, e.g., `4 × 2 in`) on a printer
- **THEN** the form enforces unit-appropriate bounds, the server persists `label_width_mm` and `label_height_mm`, and rendered labels scale accordingly

#### Scenario: Configuring a printer rotation angle
- **WHEN** an administrator creates or updates a printer using any driver and label size (preset, custom, or IPP auto-detect) and selects a `rotation` of `0°`, `90°`, `180°`, or `270°`
- **THEN** the server persists `rotation` on the printer record, the configured printers list displays the rotation angle when non-zero (e.g., `90°`) and omits it when `0`, and editing the printer reloads its saved `rotation`

#### Scenario: Rotating label layout and output bitmap across all drivers
- **WHEN** a label is rendered for a printer with `rotation` set to `90` or `270` degrees clockwise
- **THEN** the layout engine lays out the template onto the swapped `label_height_mm × label_width_mm` canvas and rotates the resulting 1-bit monochrome bitmap clockwise (`90°` or `270°`) back into physical `label_width_mm × label_height_mm` dimensions, preserving physical printhead width, feed length, and PDF MediaBox across all six drivers (`ipp_zpl`, `raw_tcp_zpl`, `ipp_pdf`, `brother_ql_tcp`, `tspl_tcp`, `browser_pdf`), test prints, and single/batch PDFs
- **AND** when `rotation` is `180`, the layout engine lays out on `label_width_mm × label_height_mm` and rotates the bitmap `180°`
- **AND** when `rotation` is `0`, rendered output is unchanged

#### Scenario: Auto-detect label size on save for IPP printers
- **WHEN** an administrator selects `Auto-detect...` (the default label size option for IPP drivers `ipp_zpl` and `ipp_pdf`) and saves a printer
- **THEN** the server immediately queries the printer via IPP to detect its physical label dimensions and persists them on the printer record
- **AND** if the printer cannot be queried or does not report a parseable label size, the server rejects the save with an error message displayed in the UI so the user can fix the endpoint or pick a preset/custom size

#### Scenario: Driver-aware media type visibility in Settings
- **WHEN** an administrator selects `brother_ql_tcp` or `tspl_tcp` in the Settings printer form
- **THEN** the `Media type` (`Die-Cut` / `Continuous`) selector is displayed, and saved printers using those drivers display their configured media type (`Die-Cut` or `Continuous`) in the configured printers list
- **AND** when an administrator selects `raw_tcp_zpl`, `ipp_zpl`, `ipp_pdf`, or `browser_pdf` in the Settings printer form, the `Media type` selector is omitted, saving submits `media_type: "die_cut"`, and saved printers using those drivers omit the `Die-Cut` / `Continuous` label in the configured printers list

#### Scenario: Rejecting invalid media dimensions
- **WHEN** an administrator submits `POST /api/printers` or `PATCH /api/printers/{id}` with `label_width_mm <= 0`, `label_height_mm <= 0`, or an invalid `media_type`
- **THEN** the server rejects the request with HTTP 422 Unprocessable Entity

#### Scenario: Rejecting invalid rotation value
- **WHEN** an administrator submits `POST /api/printers` or `PATCH /api/printers/{id}` (or `POST /api/label-templates/preview`) with a `rotation` value outside `{0, 90, 180, 270}` (for example, `45` or `-90`)
- **THEN** the server rejects the request with HTTP 422 Unprocessable Entity and does not persist the invalid configuration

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

### Requirement: Label print mode enforcement
When items are created in Purchase or Quick Add mode, the system SHALL respect `label_print_mode` (`none`, `single`, or `per_item`), encoding a stable durable `<BASE_URL>/go/{i,p,l}/<id>` in QR payloads and never encoding a request-local ingress prefix, printing to enabled network printers, and returning consolidated logical `pdf_urls` for enabled `browser_pdf` printers. In `AUTH_MODE=home_assistant` with `HA_APP_SLUG` set and no explicit `BASE_URL` or persisted override, QR payloads SHALL encode `<ha-origin>/app/<HA_APP_SLUG>/go/{i,p,l}/<id>` (or the configured canonical `base_url` override when set). For `per_item` products, opening or transferring an item that changes `due_on_date` SHALL print an updated `item` label to network printers and return `pdf_urls` for `browser_pdf` printers.

#### Scenario: Per-item batch print
- **WHEN** 3 items are purchased with `label_print_mode=per_item` and an active network printer is configured
- **THEN** the server sends 3 `item` label jobs, each encoding its own integer item ID in `/go/i/<id>`

#### Scenario: QR payloads use stable BASE_URL and exclude ingress tokens
- **WHEN** a trusted `X-Ingress-Path` header is present and a stable `BASE_URL` such as `https://home.example.com/itemized` is configured while any product, item, or location label is generated, previewed, or test-printed
- **THEN** every QR payload uses `https://home.example.com/itemized/go/{i,p,l}/<id>` and contains no ingress prefix or token

#### Scenario: QR payloads in Home Assistant mode target the HA app panel URL
- **WHEN** `AUTH_MODE=home_assistant`, `HA_APP_SLUG=727c692a_itemized`, no explicit `BASE_URL` or persisted override is set, and a request arrives via Ingress with `X-Forwarded-Proto: https` and `X-Forwarded-Host: abc.ui.nabu.casa`
- **THEN** generated QR payloads encode `https://abc.ui.nabu.casa/app/727c692a_itemized/go/{i,p,l}/<id>` with no `/api/hassio_ingress/` token
- **AND** if an admin has configured a canonical persisted `base_url` override (for example `https://abc.ui.nabu.casa/app/727c692a_itemized`), labels printed from a LAN browser still encode that canonical URL

#### Scenario: Auto-reprint on Open when due date changes
- **WHEN** an item belonging to a `per_item` product is opened and `default_due_days_on_open` shortens its `due_on_date`
- **THEN** the server automatically prints a new `item` label with the updated due date to enabled network printers and returns `pdf_urls` for enabled `browser_pdf` printers, which the web application opens for browser printing

#### Scenario: Auto-reprint on Freeze or Thaw transfer when due date changes
- **WHEN** an item belonging to a `per_item` product is transferred into or out of a freezer location and its `due_on_date` changes
- **THEN** the server automatically prints a new `item` label with the updated due date to enabled network printers and returns `pdf_urls` for enabled `browser_pdf` printers, which the web application opens for browser printing

#### Scenario: Background auto-print skips browser_pdf printers
- **WHEN** an item is purchased, opened, or transferred and only a `browser_pdf` printer is enabled
- **THEN** the server completes the inventory workflow without attempting a network print or returning printer warnings, and includes `pdf_urls` in the HTTP response when labels are due to print

#### Scenario: No reprint when due date is unchanged or mode is not per_item
- **WHEN** an item is opened or transferred without changing its `due_on_date`, or its product uses `label_print_mode` `single` or `none`
- **THEN** no item label print job or `pdf_urls` entry is triggered

### Requirement: Raw TCP printer endpoint normalization and guidance
For all raw TCP `:9100` drivers (`raw_tcp_zpl`, `brother_ql_tcp`, and `tspl_tcp`), the system SHALL normalize endpoints into canonical `host:port` form (defaulting port to `9100`, stripping URL schemes and paths) on create/update and before dialing, and SHALL reject invalid endpoints with HTTP 422 on create/update. The Settings printer form SHALL show driver-appropriate endpoint placeholders (omitting the endpoint field for `browser_pdf`) and display creation/update errors.

#### Scenario: Raw TCP printer with URL-formatted endpoint
- **WHEN** a `raw_tcp_zpl`, `brother_ql_tcp`, or `tspl_tcp` printer is saved or printed with an endpoint containing a URL scheme such as `http://192.168.1.102:9100`, `tcp://192.168.1.102:9100`, or `http://192.168.1.102`
- **THEN** the system strips the scheme and any path, defaults the port to `9100` when omitted, stores the normalized `host:port` on create/update, and dials `192.168.1.102:9100` without a `too many colons in address` error

#### Scenario: Raw TCP printer with bare host or IPv6 address
- **WHEN** a `raw_tcp_zpl`, `brother_ql_tcp`, or `tspl_tcp` printer is saved or printed with a bare hostname, IPv4 address, or IPv6 literal (e.g., `192.168.1.102`, `::1`, `[::1]`, or `[::1]:9100`)
- **THEN** the system resolves it to canonical `host:port` form (e.g., `192.168.1.102:9100`, `[::1]:9100`)

#### Scenario: Rejecting invalid Raw TCP printer endpoint
- **WHEN** an administrator submits `POST /api/printers` or `PATCH /api/printers/{id}` for a raw TCP driver with an unparseable endpoint, missing host, or out-of-range port (e.g., `http://`, `192.168.1.102:99999`, or `192.168.1.102:abc`)
- **THEN** the server rejects the request with HTTP 422 Unprocessable Entity and does not persist the invalid endpoint

#### Scenario: Driver-aware endpoint placeholder in Settings
- **WHEN** an administrator switches drivers in the Settings printer form
- **THEN** drivers are presented in an untruncated model-first dropdown ordered by self-hosted network popularity with `Browser Print / PDF` at the bottom (`Brother QL`, `CUPS / AirPrint / IPP Everywhere`, `Zebra / ZPL Compatible`, `Zebra ZSB Series`, `Rollo / Munbyn / TSC / iDPRT`, `Browser Print / PDF`), raw TCP drivers display a `host:port` placeholder (e.g., `192.168.1.50:9100`), IPP drivers display an IPP URL placeholder (e.g., `http://192.168.1.50:631/ipp/print`), `browser_pdf` omits the endpoint field cleanly without a placeholder box, and any validation error is displayed in the UI

### Requirement: Printer availability indicator
`GET /api/auth/status` SHALL include a boolean `printers_enabled` field indicating whether label printing is available (`true` when at least one enabled printer exists in standard mode—restricted to `browser_pdf` printers when `DisableNetworkPrinters` is `true`—or when at least one printer record exists in demo mode; `false` otherwise) so both `admin` and `member` users can determine printer availability without accessing admin-only `/api/printers` endpoints.

#### Scenario: Auth status reports printers_enabled false when no printers exist
- **WHEN** a client requests `GET /api/auth/status` on a standard instance with zero enabled printers configured
- **THEN** the response includes `"printers_enabled": false` for both `admin` and `member` users

#### Scenario: Auth status reports printers_enabled false when only disabled-by-policy network printers exist
- **WHEN** `DisableNetworkPrinters` is `true` and the database contains only enabled `raw_tcp_zpl` printers (zero `browser_pdf` printers)
- **THEN** `GET /api/auth/status` includes `"printers_enabled": false` and `"network_printers_enabled": false`

#### Scenario: Auth status reports printers_enabled true when an enabled printer exists
- **WHEN** an administrator configures an enabled printer (using `browser_pdf` if `DisableNetworkPrinters` is `true`) and a client requests `GET /api/auth/status`
- **THEN** the response includes `"printers_enabled": true` for both `admin` and `member` users

#### Scenario: Demo mode reports printers_enabled true for the seeded sample printer
- **WHEN** a client requests `GET /api/auth/status` in demo mode while the seeded sample printer exists
- **THEN** the response includes `"printers_enabled": true`
- **AND** if all printers are deleted in demo mode, `GET /api/auth/status` returns `"printers_enabled": false`

### Requirement: Conditional label UI based on printer availability
When `printers_enabled` is `false`, the web application SHALL omit all print-label action buttons and all product/purchase label print mode displays and selectors outside Settings, while preserving backend print endpoints, stored `label_print_mode` values, and Settings printer administration. Adding or deleting a printer in Settings SHALL invalidate cached auth status so label controls update immediately without a reload.

#### Scenario: Adding or removing the last printer in Settings updates label UI immediately
- **WHEN** an administrator adds the first printer or deletes the last printer in Settings
- **THEN** the web application invalidates the cached `auth-status` query so print buttons and label print mode controls immediately appear or disappear across the application without a manual page refresh

#### Scenario: Preserving stored label_print_mode when hidden on edit or purchase
- **WHEN** `printers_enabled` is `false` and a user edits an existing product or submits a purchase in the Scanner drawer
- **THEN** the `Label Print Mode` / `Label Mode` selector is omitted from the UI and submitting the form preserves the product's existing `label_print_mode` (or the household `default_label_print_mode`, falling back to `"per_item"`, for new products) without triggering print jobs

### Requirement: Resilient multi-label batch IPP printing
When printing a batch of multiple labels to an enabled IPP printer (`ipp_zpl` or `ipp_pdf`), the system SHALL query `media-ready` at most once per printer per batch when `auto_detect_media` is enabled, pace consecutive `Print-Job` submissions, and retry transient busy, service-unavailable, or connection-reset errors with bounded backoff before recording a warning.

#### Scenario: Single media-ready query across a multi-label IPP batch
- **WHEN** a batch of 5 labels is printed to an enabled `ipp_zpl` printer with `auto_detect_media` enabled
- **THEN** the server issues at most one IPP `Get-Printer-Attributes` (`media-ready`) request for that printer across the batch and reuses the resolved label dimensions for all 5 labels

#### Scenario: Retrying transient IPP busy errors during a batch
- **WHEN** an IPP printer responds to a `Print-Job` request with a transient busy or service-unavailable error (such as IPP `server-error-busy`, IPP `server-error-service-unavailable`, HTTP 503, or a connection reset) and succeeds on a subsequent retry
- **THEN** the label prints without surfacing a print warning to the user

#### Scenario: Exhausted retries surface a warning and continue remaining labels
- **WHEN** an IPP printer continues returning errors for one label after all retry attempts are exhausted
- **THEN** the server records a print warning naming the printer and error, logs the failure on the server, and continues attempting the remaining labels in the batch

### Requirement: Server-side print error logging and warning visibility
The system SHALL log server-side diagnostics whenever active printer lookup or label printing fails during normal or batch workflows, and the web application SHALL display returned `print_warnings` on item manual print, bulk reprint, and quick-add actions rather than discarding them.

#### Scenario: Server logs print failure details for non-test prints
- **WHEN** a network printer fails during a manual reprint, purchase, quick-add, or Shopping Mode commit
- **THEN** the server writes a log entry identifying the printer, driver, entity type, and error in addition to returning the warning in `print_warnings`

#### Scenario: Product Detail page surfaces print warnings on item actions
- **WHEN** a user triggers an item-level **Print**, bulk **Reprint Labels**, or **Quick Add** action on `ProductDetailPage` and the server returns non-empty `print_warnings`
- **THEN** the UI displays the print warning message instead of an unconditional success notice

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
