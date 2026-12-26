# Spec Delta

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
- **THEN** the server returns `pdf_urls` (a single-item PDF URL for one item, or a consolidated multi-page batch PDF URL for multiple items) reflecting the updated due date, and the web application opens the PDF for browser printing from `ProductDetailPage` and `ScannerDrawer`

#### Scenario: Test print for a browser_pdf printer in Settings
- **WHEN** an administrator clicks "Test Print" on a `browser_pdf` printer in Settings
- **THEN** the system renders a single-page sample test label PDF sized to that printer's media configuration and opens it in the browser

#### Scenario: Server-side print alongside browser_pdf
- **WHEN** both a LAN printer (e.g., `ipp_zpl`) and a `browser_pdf` printer are enabled and a user triggers a manual Print Label, bulk reprint, Purchase, or Shopping Cart Commit action
- **THEN** only the single resolved printer executes (if the resolved printer is the LAN printer, only the LAN print job is sent and `pdf_urls` is empty; if the resolved printer is `browser_pdf`, no LAN print job is sent and `pdf_urls` targets that `browser_pdf` printer)

#### Scenario: PDF URLs are resolved under the deployment prefix
- **WHEN** the server returns `pdf_urls` while the app runs at `/itemized` or a trusted ingress prefix
- **THEN** each `pdf_urls` value remains a logical `/api/labels/...` path and the browser fetches it under the current deployment prefix exactly once, leaving blob preview and print URLs untouched
