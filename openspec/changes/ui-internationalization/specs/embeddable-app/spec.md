# Spec Delta

## ADDED Requirements

### Requirement: Embedded instances ignore DEFAULT_LANGUAGE when DisableEnvFallback is enabled
When `Config.DisableEnvFallback` is `true`, an embedded instance constructed via `app.New` SHALL ignore the `DEFAULT_LANGUAGE` process environment variable across `GET /api/auth/status`, `GET /api/settings`, and `PATCH /api/settings` so multi-tenant instances remain isolated from host process configuration.

#### Scenario: Embedded instance ignores process DEFAULT_LANGUAGE
- **WHEN** the process environment sets `DEFAULT_LANGUAGE=de` and an embedded instance is created with `app.Config{DB: db, DisableEnvFallback: true}`
- **THEN** `GET /api/settings` does not report `default_language_source: "env"`, `GET /api/auth/status` returns the instance's own persisted `default_language` (or `""`), and an admin can update `default_language` via `PATCH /api/settings` without receiving HTTP `409 Conflict`
