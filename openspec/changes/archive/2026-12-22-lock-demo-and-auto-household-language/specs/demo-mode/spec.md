# Spec Delta

## ADDED Requirements

### Requirement: Household language locked in demo mode
When `DEMO_MODE=true`, the server SHALL ignore SQLite `default_language` rows and reject conflicting `PATCH /api/settings` `default_language` updates (`403 Forbidden` when unlocked by env, `409 Conflict` when locked by `DEFAULT_LANGUAGE`). With `DEFAULT_LANGUAGE` unset, `GET /api/settings` SHALL report `default_language: ""`, `default_language_source: "demo"`, and `default_language_configured: ""`, while `GET /api/auth/status` returns `default_language: ""`.

#### Scenario: Demo mode defaults to auto and blocks household language changes
- **WHEN** `DEMO_MODE=true` with `DEFAULT_LANGUAGE` unset (even if SQLite contains `default_language: "de"`)
- **THEN** `GET /api/settings` returns `default_language: ""`, `default_language_source: "demo"`, and `default_language_configured: ""`, `GET /api/auth/status` returns `default_language: ""`, `PATCH /api/settings` with `{"default_language": "fr"}` returns HTTP `403 Forbidden`, and `PATCH /api/settings` updating another allowed field succeeds

#### Scenario: Explicit DEFAULT_LANGUAGE still applies in demo mode
- **WHEN** `DEMO_MODE=true` and `DEFAULT_LANGUAGE=de` (or `DEFAULT_LANGUAGE=auto`) is set in the environment
- **THEN** `GET /api/settings` returns `default_language_source: "env"` with `default_language: "de"` (or `""` for `auto`) and `PATCH /api/settings` rejects conflicting `default_language` updates with HTTP `409 Conflict`
