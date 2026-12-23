# Spec Delta

## ADDED Requirements

### Requirement: Authoritative DEFAULT_LANGUAGE environment variable
The server SHALL support an optional `DEFAULT_LANGUAGE` env var accepting supported Tier 1 language codes or BCP-47 tags (`en`, `de`, `fr`, `es`, `nl`). When valid (and env fallback is enabled), it SHALL override SQLite `settings.default_language`, report `default_language_source: "env"`, and reject conflicting `PATCH /api/settings` values with HTTP `409 Conflict`. When unset, source SHALL be `"db"` or `"auto"`. Unsupported env values SHALL log a warning and behave as unset.

#### Scenario: DEFAULT_LANGUAGE overrides database setting and locks PATCH
- **WHEN** the server runs with `DEFAULT_LANGUAGE=de-DE` while SQLite contains `default_language = "fr"`
- **THEN** `GET /api/auth/status` returns `default_language: "de"`, `GET /api/settings` returns `default_language: "de"`, `default_language_source: "env"`, and `default_language_configured: "fr"`, and `PATCH /api/settings` with `{"default_language": "es"}` returns HTTP `409 Conflict`

#### Scenario: Matching value on PATCH is accepted without persisting
- **WHEN** the server runs with `DEFAULT_LANGUAGE=de` and an admin sends `PATCH /api/settings` with `{"default_language": "de"}`
- **THEN** the server responds HTTP `200 OK` without overwriting or persisting a conflicting `default_language` row in SQLite

#### Scenario: Unsupported DEFAULT_LANGUAGE logs warning and falls back cleanly
- **WHEN** the server starts with `DEFAULT_LANGUAGE=klingon`
- **THEN** the server starts normally, logs a warning mentioning `DEFAULT_LANGUAGE`, and resolves `default_language` as if the env var were unset (`"db"` if SQLite has a valid value, otherwise `"auto"`)

#### Scenario: Unsupported default_language on PATCH returns HTTP 422
- **WHEN** `DEFAULT_LANGUAGE` is unset and an admin sends `PATCH /api/settings` with `{"default_language": "zz"}`
- **THEN** the server responds HTTP `422 Unprocessable Entity` and does not persist the invalid value
