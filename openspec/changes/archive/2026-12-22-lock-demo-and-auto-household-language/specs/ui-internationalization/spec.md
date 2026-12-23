# Spec Delta

## ADDED Requirements

### Requirement: Explicit auto locking via DEFAULT_LANGUAGE=auto
When `DEFAULT_LANGUAGE` is set to `auto` (case-insensitive, trimmed), the server SHALL treat it as an authoritative environment configuration resolving to `default_language: ""` and `default_language_source: "env"`, overriding any SQLite `default_language` value, rejecting conflicting `PATCH /api/settings` updates with HTTP `409 Conflict`, and preserving browser auto-detection and `auto` AI/UPC behavior.

#### Scenario: DEFAULT_LANGUAGE=auto overrides SQLite setting and locks PATCH
- **WHEN** SQLite `settings.default_language` is `"fr"` and `DEFAULT_LANGUAGE=auto` (or `AUTO`) is set in the environment
- **THEN** `GET /api/settings` returns `default_language: ""`, `default_language_source: "env"`, and `default_language_configured: "fr"`, `GET /api/auth/status` returns `default_language: ""`, `PATCH /api/settings` with `{"default_language": "de"}` returns HTTP `409 Conflict`, and `PATCH /api/settings` with `{"default_language": ""}` succeeds as a no-op without modifying SQLite
