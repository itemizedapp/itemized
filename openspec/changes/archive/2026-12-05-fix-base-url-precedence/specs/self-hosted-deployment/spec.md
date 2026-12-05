# Spec Delta

## ADDED Requirements

### Requirement: Authoritative BASE_URL environment precedence
When the `BASE_URL` environment variable is set (non-empty after trimming whitespace and trailing slashes), it SHALL take precedence over any persisted `base_url` row in SQLite across all settings, QR label, OIDC callback, and notification readers. `GET /api/settings` SHALL return `base_url` (effective normalized value), `base_url_source` (`"env"`, `"db"`, or `"request"`), and `base_url_configured` (the explicit persisted SQLite override, or `""` when unset). When `BASE_URL` is set in the environment, `PATCH /api/settings` SHALL reject attempts to set `base_url` to a different value with HTTP 409 Conflict (while allowing requests that omit `base_url` or pass the identical normalized value). On startup, the server SHALL log a notice when a persisted SQLite `base_url` value differs from `BASE_URL`, and a database migration SHALL remove previously persisted `base_url` values containing `/api/hassio_ingress/` without altering other user-configured URLs.

#### Scenario: BASE_URL environment variable overrides a persisted database setting
- **WHEN** SQLite contains `settings.base_url = "https://old.example.com"` and the server starts with `BASE_URL=https://new.example.com/`
- **THEN** the server logs a startup notice that `BASE_URL` overrides the persisted setting, QR labels and `GET /api/settings` use `"https://new.example.com"`, `base_url_source` is `"env"`, and `base_url_configured` remains `"https://old.example.com"`

#### Scenario: Conflicting UI or API update while BASE_URL is env-managed is rejected
- **WHEN** `BASE_URL=https://new.example.com` is set and an administrator sends `PATCH /api/settings` with `{"base_url": "https://other.example.com"}`
- **THEN** the system responds with HTTP 409 Conflict and does not alter settings

#### Scenario: Unrelated settings update succeeds while BASE_URL is env-managed
- **WHEN** `BASE_URL=https://new.example.com` is set and an administrator sends `PATCH /api/settings` updating `currency_code` or `due_date_average_count` (omitting `base_url` or sending the matching env value)
- **THEN** the update succeeds with HTTP 200 and preserves the env-managed `base_url`

#### Scenario: Clearing persisted base_url reverts to request-derived fallback
- **WHEN** `BASE_URL` is unset and an administrator sends `PATCH /api/settings` with `{"base_url": ""}`
- **THEN** the persisted override is cleared and `GET /api/settings` reports `base_url_source: "request"` and `base_url_configured: ""`

#### Scenario: Migration cleans stored ingress URLs while preserving valid URLs
- **WHEN** migrations run against a database whose `settings.base_url` contains `http://homeassistant.local/api/hassio_ingress/token123`
- **THEN** that `settings.base_url` row is deleted by the migration
- **AND** when `settings.base_url` contains `https://pantry.example.com`, the row is preserved intact
