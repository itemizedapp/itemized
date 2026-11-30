# Spec Delta

## ADDED Requirements

### Requirement: Operator printing mode
The system SHALL honor the operator's printing mode. `enabled` (default) keeps all printing behavior. `browser_only` allows only the `browser_pdf` driver and SHALL NOT open any server-originated printer connection. `disabled` turns off printer management, label templates, and every print action. Requests the mode forbids SHALL be rejected with HTTP 403.

#### Scenario: Browser-only mode rejects network printer configuration
- **WHEN** an admin sends `POST /api/printers` with driver `raw_tcp_zpl` on an instance whose printing mode is `browser_only`
- **THEN** the system responds with HTTP 403 stating that only browser PDF printing is available, and creates no printer

#### Scenario: Browser-only mode allows browser PDF printers
- **WHEN** an admin creates a `browser_pdf` printer and a member prints an item label on an instance whose printing mode is `browser_only`
- **THEN** the printer is created and the label is returned as a PDF without any server-originated network connection

#### Scenario: Browser-only mode skips existing network printers
- **WHEN** an instance whose printing mode is `browser_only` still has an enabled `ipp_zpl` printer stored from earlier configuration and a user triggers a print action
- **THEN** the system opens no connection to that printer, and the stored network printer is reported as unavailable instead of being used

#### Scenario: Disabled mode rejects printing endpoints
- **WHEN** a client calls any `/api/printers*` or `/api/label-templates*` endpoint, or any item, product, or location print-label action, on an instance whose printing mode is `disabled`
- **THEN** the system responds with HTTP 403 stating that label printing is disabled on this instance

#### Scenario: Disabled mode suppresses printing side effects in workflows
- **WHEN** a user completes a Purchase, Quick Add, Open, or Transfer workflow that would normally offer or trigger label printing on an instance whose printing mode is `disabled`
- **THEN** the workflow succeeds, no print is attempted, and the response contains no print warnings or print results

#### Scenario: Printing status reflects the mode
- **WHEN** a client calls `GET /api/auth/status` on an instance whose printing mode is `disabled` and that still has stored enabled printers
- **THEN** the response reports `printers_enabled: false`
