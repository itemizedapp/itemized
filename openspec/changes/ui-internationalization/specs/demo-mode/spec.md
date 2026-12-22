# Spec Delta

## ADDED Requirements

### Requirement: Local-only language switching in demo mode
When `DEMO_MODE=true`, visitors SHALL be able to select a UI language in **Settings -> Account** for their browser session. Changes SHALL be stored exclusively in browser `localStorage` (`itemized_language`), SHALL immediately update the UI and `<html lang>` attribute, SHALL NOT invoke `PATCH /api/auth/account`, and SHALL display a local-session notice matching theme behavior.

#### Scenario: Demo visitor switches language locally
- **WHEN** `demo_mode` is `true` and a visitor selects `Español` in **Settings -> Account**
- **THEN** the UI switches immediately to Spanish, `localStorage["itemized_language"]` is set to `"es"`, no `PATCH /api/auth/account` request is made, and a flash notice confirms the preference is updated locally for this browser
