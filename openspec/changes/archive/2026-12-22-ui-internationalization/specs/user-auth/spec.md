# Spec Delta

## ADDED Requirements

### Requirement: Per-user language preference
The system SHALL persist `users.language` (`""` to inherit default, or a normalized code in `en`, `de`, `fr`, `es`, `nl`) and include it on `User` payloads. `PATCH /api/auth/account` SHALL accept an optional `language` field in local and Home Assistant modes: omitting leaves it unchanged, `""` resets to inherit, valid codes/BCP-47 tags persist normalized, and unsupported non-empty values return HTTP `422 Unprocessable Entity`.

#### Scenario: User saves and resets language preference
- **WHEN** an authenticated user sends `PATCH /api/auth/account` with `{"language": "es-MX"}`
- **THEN** the server persists and returns `user.language: "es"`, and a subsequent `PATCH /api/auth/account` with `{"language": ""}` resets `user.language` to `""`

#### Scenario: Omitting language leaves preference untouched
- **WHEN** a user with `language: "fr"` sends `PATCH /api/auth/account` with `{"theme": "dark"}` (omitting `language`)
- **THEN** `user.language` remains `"fr"`

#### Scenario: Home Assistant user can update language preference
- **WHEN** a user authenticated under `AUTH_MODE=home_assistant` sends `PATCH /api/auth/account` with `{"language": "nl"}`
- **THEN** the server persists and returns `user.language: "nl"` while continuing to reject email/password changes

#### Scenario: Unsupported language value is rejected
- **WHEN** an authenticated user sends `PATCH /api/auth/account` with `{"language": "xx"}`
- **THEN** the server responds HTTP `422 Unprocessable Entity` and leaves the existing `user.language` unchanged

### Requirement: Auth status exposes effective default language for pre-auth screens
`GET /api/auth/status` SHALL include `default_language` set to the instance's effective normalized default language code (`"en"`, `"de"`, `"fr"`, `"es"`, or `"nl"`), or `""` when configured for auto/browser detection, so unauthenticated Login and first-run Setup views render in the configured default language.

#### Scenario: Unauthenticated auth status exposes configured default language
- **WHEN** `DEFAULT_LANGUAGE=fr` is set (or an admin saves `default_language: "fr"`) and an unauthenticated visitor loads `GET /api/auth/status`
- **THEN** the response includes `"default_language": "fr"` and the Login/Setup screens render in French (unless overridden locally)
