# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
