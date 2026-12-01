# Spec Delta

## MODIFIED Requirements

### Requirement: Client-side single-label PDF printing
The system SHALL support a `browser_pdf` printer driver that requires no network endpoint and renders exact-size PDFs (one label per page) on demand for authenticated users (`admin` and `member`). Manual prints, bulk reprints, Purchase / Quick Add workflows, and Open or freeze/thaw Transfer due-date reprints SHALL open a consolidated single- or multi-page PDF when a `browser_pdf` printer is enabled, and Settings Test Print SHALL open a test label PDF. Server-returned `pdf_urls` SHALL remain logical app-relative API paths, and the browser SHALL resolve them under the current deployment prefix.

#### Scenario: Manual print with a browser_pdf printer enabled
- **WHEN** a `browser_pdf` printer is enabled and an authenticated user clicks "Print Label" on an item, product, or location
- **THEN** the server renders a single-page PDF sized to that printer's configured `label_width_mm` and `label_height_mm` and the web application opens it for browser printing

#### Scenario: Bulk reprint of multiple items with a browser_pdf printer enabled
- **WHEN** a `browser_pdf` printer is enabled and an authenticated user selects multiple items (e.g., 2 or more) and triggers `Reprint Labels` (`POST /api/items/bulk` with `action: "print_label"`)
- **THEN** the server returns a consolidated batch PDF URL (`GET /api/labels/batch/pdf?entity_type=item&ids=...&printer_id=...`) that renders a multi-page PDF with one exact-size label per page, and the web application opens it for browser printing

#### Scenario: Purchase or Quick Add triggers browser PDF printing
- **WHEN** a `browser_pdf` printer is enabled and a user completes a Purchase (`POST /api/workflows/purchase`) or Quick Add (`POST /api/items`) for a product with `label_print_mode` `per_item` or `single`
- **THEN** the server returns `pdf_urls` matching the product's label mode (a multi-page item PDF for `per_item`, or a single-page product PDF for `single`) and the web application opens the PDF for browser printing automatically
- **AND** when `label_print_mode` is `none`, no `pdf_urls` are returned and no browser print is triggered

#### Scenario: Auto-reprint on Open or freeze/thaw Transfer with a browser_pdf printer enabled
- **WHEN** a `browser_pdf` printer is enabled and an authenticated user opens an item (`POST /api/items/{id}/open` or bulk `open`) or transfers an item into or out of a freezer (`POST /api/items/{id}/transfer` or bulk `transfer`) belonging to a `per_item` product such that `due_on_date` changes
- **THEN** the server returns `pdf_urls` (a single-item PDF URL for one item, or a consolidated multi-page batch PDF URL for multiple items) reflecting the updated due date, and the web application opens the PDF for browser printing from `ProductDetailPage`, `ScannerDrawer`, and `QrActionPage`

#### Scenario: Test print for a browser_pdf printer in Settings
- **WHEN** an administrator clicks "Test Print" on a `browser_pdf` printer in Settings
- **THEN** the system renders a single-page sample test label PDF sized to that printer's media configuration and opens it in the browser

#### Scenario: Server-side print alongside browser_pdf
- **WHEN** both a LAN printer (e.g., `ipp_zpl`) and a `browser_pdf` printer are enabled and a user triggers a manual Print Label, bulk reprint, or Purchase action
- **THEN** the LAN printer receives the server-side print job(s) and the browser opens the PDF for the `browser_pdf` printer

#### Scenario: PDF URLs are resolved under the deployment prefix
- **WHEN** the server returns `pdf_urls` while the app runs at `/itemized` or a trusted ingress prefix
- **THEN** each `pdf_urls` value remains a logical `/api/labels/...` path and the browser fetches it under the current deployment prefix exactly once, leaving blob preview and print URLs untouched

### Requirement: Label print mode enforcement
When items are created in Purchase or Quick Add mode, the system SHALL respect `label_print_mode` (`none`, `single`, or `per_item`), encoding a stable durable `<BASE_URL>/go/{i,p,l}/<id>` in QR payloads and never encoding a request-local ingress prefix, printing to enabled network printers, and returning consolidated logical `pdf_urls` for enabled `browser_pdf` printers. For `per_item` products, opening or transferring an item that changes `due_on_date` SHALL print an updated `item` label to network printers and return `pdf_urls` for `browser_pdf` printers.

#### Scenario: Per-item batch print
- **WHEN** 3 items are purchased with `label_print_mode=per_item` and an active network printer is configured
- **THEN** the server sends 3 `item` label jobs, each encoding its own integer item ID in `/go/i/<id>`

#### Scenario: QR payloads use stable BASE_URL and exclude ingress tokens
- **WHEN** a trusted `X-Ingress-Path` header is present and a stable `BASE_URL` such as `https://home.example.com/itemized` is configured while any product, item, or location label is generated, previewed, or test-printed
- **THEN** every QR payload uses `https://home.example.com/itemized/go/{i,p,l}/<id>` and contains no ingress prefix or token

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
