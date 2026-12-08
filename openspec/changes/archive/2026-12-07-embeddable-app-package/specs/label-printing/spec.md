## ADDED Requirements

### Requirement: Optional browser-PDF-only printer policy
When `DisableNetworkPrinters` is enabled, the system SHALL permit only `browser_pdf` printers, rejecting non-`browser_pdf` drivers on create, update, test, and media detection with HTTP `403`, skipping pre-existing network printer rows during print dispatch without outbound dialing, and exposing `network_printers_enabled: false` on `GET /api/auth/status` and `GET /api/printers` so Settings filters driver selection to `browser_pdf`.

#### Scenario: Creating or updating a network printer is rejected when network printers are disabled
- **WHEN** `DisableNetworkPrinters` is `true` and an admin submits `POST /api/printers` or `PATCH /api/printers/{id}` with driver `ipp_zpl` or `raw_tcp_zpl`
- **THEN** the server responds with HTTP `403 Forbidden` and does not persist the printer

#### Scenario: Pre-existing network printer rows cannot dial outbound when disabled
- **WHEN** an imported database contains an enabled `raw_tcp_zpl` printer and `DisableNetworkPrinters` is `true`
- **THEN** `POST /api/printers/{id}/test` and `POST /api/printers/{id}/detect-media` return HTTP `403 Forbidden`, auto-print workflows make zero outbound TCP/IPP connections, and `DELETE /api/printers/{id}` remains permitted

#### Scenario: Settings UI filters drivers to browser_pdf when network printers are disabled
- **WHEN** `network_printers_enabled` is `false` and an admin opens Settings -> Label Printing
- **THEN** the printer driver selector offers only `Browser Print / PDF (Local Printer)` (`browser_pdf`)

## MODIFIED Requirements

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
