# Spec Delta

## MODIFIED Requirements

### Requirement: Household currency configuration
The system SHALL persist a household-wide `currency_code` setting (defaulting to `"USD"`) for supported ISO-4217 currencies (including `PLN`, `CZK`, `CNY`, `TWD`, and `TRY` as 2-decimal currencies). Administrators SHALL be able to view and update `currency_code` via `/api/settings` (rejecting unsupported codes with HTTP 422), and all authenticated users (including demo mode) SHALL receive `currency_code` in `GET /api/auth/status`.

#### Scenario: Default currency is USD
- **WHEN** an instance has not configured `currency_code`
- **THEN** `GET /api/settings` and `GET /api/auth/status` return `"currency_code": "USD"`

#### Scenario: Administrator updates household currency
- **WHEN** an authenticated administrator sends `PATCH /api/settings` with `{"currency_code": "eur"}`
- **THEN** the system normalizes and persists `"EUR"` and returns it on subsequent `GET /api/settings` and `GET /api/auth/status` responses for all household members

#### Scenario: Expanded locale currencies are accepted as two-decimal currencies
- **WHEN** an authenticated administrator saves `PLN`, `CZK`, `CNY`, `TWD`, or `TRY` via `PATCH /api/settings`
- **THEN** the server persists the uppercase ISO-4217 code with 2 minor-unit decimal places and the web UI formats and parses prices accordingly

#### Scenario: Invalid currency code is rejected
- **WHEN** an administrator sends `PATCH /api/settings` with `{"currency_code": "INVALID"}`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity and leaves the stored `currency_code` unchanged
