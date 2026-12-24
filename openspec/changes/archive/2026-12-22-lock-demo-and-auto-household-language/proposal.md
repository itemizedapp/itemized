# Proposal

## Why

In public Demo Mode (`DEMO_MODE=true`), all visitors share one SQLite database between hourly resets; allowing any visitor to change **Settings → Admin → General → Household Language** switches the default UI language and LLM/UPC/receipt language for every other visitor, even though visitors already have a safe per-browser language switcher under **Settings → Account → Language**. Separately, operators who manage configuration via environment variables can pin `DEFAULT_LANGUAGE` to a fixed code (`en`, `de`, `fr`, `es`, `nl`), but cannot currently lock **Household Language** to `auto` (`DEFAULT_LANGUAGE=auto` logs a warning and falls back to SQLite).

## What Changes

- Support `DEFAULT_LANGUAGE=auto` (case-insensitive) in `internal/api/language.go`, resolving to `{ Language: "", Source: "env" }` so admins cannot override it in the UI (`PATCH /api/settings` returns HTTP `409 Conflict` for conflicting values) while browsers continue auto-detecting language and AI/UPC workflows stay in `auto` mode.
- Automatically lock `default_language` in Demo Mode (`DEMO_MODE=true`) when `DEFAULT_LANGUAGE` is unset: ignore SQLite `default_language`, resolve `{ Language: "", Source: "demo", Configured: "" }`, reject conflicting `PATCH /api/settings` `default_language` updates with HTTP `403 Forbidden`, and gate `allowed["default_language"] = !s.DemoMode` (while still honoring explicit `DEFAULT_LANGUAGE` env overrides if an operator pins a demo instance to a specific language or `auto`).
- Update `web/src/api.ts` (`default_language_source?: "env" | "demo" | "db" | "auto"`), `web/src/components/settings/GeneralSettingsPanel.tsx`, and all 5 Tier 1 locale files (`web/src/locales/{en,de,fr,es,nl}.json`) to disable the **Household Language** selector when `default_language_source` is `"env"` or `"demo"` (or `demoMode` is active) and show a clear notice directing demo visitors to **Account → Language** for local preview.
- Update `docs/self-hosting/configuration.md`, `docs/configure/settings.md`, and `docs/api.md`, add Go and Vitest unit tests, and add a changelog fragment (`changelog.d/Changed/lock-demo-and-auto-household-language.md`).

## Capabilities

### New Capabilities

<!-- None -->

### Modified Capabilities

- `ui-internationalization`: Support `DEFAULT_LANGUAGE=auto` (case-insensitive) to lock the instance default to browser auto-detection (`source: "env"`, `language: ""`).
- `demo-mode`: Lock `default_language` in Demo Mode (ignoring SQLite rows, resolving to `auto` unless `DEFAULT_LANGUAGE` env is set, and rejecting conflicting `PATCH /api/settings` mutations with HTTP `403 Forbidden`).
- `web-ui`: Update the Admin General Settings **Household Language** selector to lock in Demo Mode (showing a demo-mode notice) as well as when `DEFAULT_LANGUAGE=auto` or a fixed code is set via environment variable.

## Impact

- **Backend:** `internal/api/language.go`, `internal/api/server.go`, `internal/api/language_test.go`.
- **Frontend:** `web/src/api.ts`, `web/src/components/settings/GeneralSettingsPanel.tsx`, `web/src/locales/{en,de,fr,es,nl}.json`, `web/src/pages/SettingsPage.test.tsx`.
- **Documentation:** `docs/self-hosting/configuration.md`, `docs/configure/settings.md`, `docs/api.md` (and rebuilt generated docs/help/`README.md`).
- **Migrations / Breaking Changes:** None. Existing per-user `users.language` overrides and Demo Mode `localStorage` language previews are unchanged.
