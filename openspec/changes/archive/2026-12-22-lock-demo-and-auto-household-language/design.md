# Design

## Context

See `proposal.md` for motivation. Language resolution lives in `internal/api/language.go`, settings mutation handling in `internal/api/server.go`, and the Admin General Settings selector in `web/src/components/settings/GeneralSettingsPanel.tsx`.

## Goals / Non-Goals

**Goals:**
- Make Demo Mode safe by default by locking **Household Language** to `auto` (`source: "demo"`) and ignoring SQLite `default_language` rows.
- Support explicit environment locking to auto via `DEFAULT_LANGUAGE=auto` (`source: "env"`, `language: ""`).
- Keep UI feedback clear and localized across all 5 Tier 1 catalogs (`en`, `de`, `fr`, `es`, `nl`).
- Keep operator documentation (`docs/self-hosting/configuration.md`, `docs/configure/settings.md`, `docs/api.md`) accurate.

**Non-Goals:**
- Restricting per-user `users.language` overrides or Demo Mode local-only `localStorage` language previews.
- Changing `domain.NormalizeLanguageCode` (which validates concrete language codes for user accounts and DB values, where `"auto"` is represented as `""`).

## Decisions

### 1. Resolution precedence in `internal/api/language.go`
Order of precedence inside `resolveDefaultLanguage(ctx)`:
1. If `!s.DisableEnvFallback` and `rawEnv := strings.TrimSpace(os.Getenv("DEFAULT_LANGUAGE")); rawEnv != ""`:
   - If `strings.EqualFold(rawEnv, "auto")` → `{ Language: "", Source: "env", Configured: configured }` (with `Configured: ""` in Demo Mode since SQLite `default_language` is ignored).
   - Else if `normEnv, err := domain.NormalizeLanguageCode(rawEnv); err == nil` → `{ Language: normEnv, Source: "env", Configured: configured }` (with `Configured: ""` in Demo Mode).
   - Else log a warning mentioning `auto` alongside `domain.SupportedLanguages` and fall through.
2. If `s.DemoMode` → `{ Language: "", Source: "demo", Configured: "" }` (ignoring SQLite `default_language`, matching how Demo Mode ignores SQLite `llm_*`).
3. If `configured != ""` → `{ Language: configured, Source: "db", Configured: configured }`.
4. Fallback → `{ Language: "", Source: "auto", Configured: "" }`.

*Alternative considered:* Adding only `DEFAULT_LANGUAGE=auto` without Demo Mode locking. Rejected because Demo Mode should be safe out of the box without requiring extra environment variables.

### 2. `PATCH /api/settings` enforcement in `internal/api/server.go`
- When `langRes.Source == "env"`: conflicting `normLang != langRes.Language` returns HTTP `409 Conflict` (`"default_language is managed by the DEFAULT_LANGUAGE environment variable"`); identical values delete `req["default_language"]` without writing to SQLite.
- Else when `s.DemoMode` (`langRes.Source == "demo"`): conflicting `normLang != langRes.Language` returns HTTP `403 Forbidden` (`"default_language cannot be changed in demo mode"`); identical `""` deletes `req["default_language"]` without writing so saving other General Settings continues working.
- Also set `allowed["default_language"] = !s.DemoMode` as defense-in-depth alongside `update_check_enabled`, `oidc_*`, and `llm_*`.

### 3. Frontend UI (`web/src/api.ts`, `GeneralSettingsPanel.tsx`, `web/src/locales/*.json`)
- Extend `AppSettings.default_language_source` to `"env" | "demo" | "db" | "auto"`.
- Compute:
  - `langEnvManaged = settings?.default_language_source === "env"`
  - `langDemoLocked = !langEnvManaged && (demoMode || settings?.default_language_source === "demo")`
  - `langLocked = langEnvManaged || langDemoLocked`
- Disable the **Household Language** `<select>` when `langLocked`, omit `default_language` from the `PATCH /api/settings` payload when `langLocked`, and render `t("settings.general.defaultLanguageManaged")` for `langEnvManaged` or `t("settings.general.defaultLanguageDemoLocked")` for `langDemoLocked`.
- Add `settings.general.defaultLanguageDemoLocked` to all 5 locale catalogs (`en`, `de`, `fr`, `es`, `nl`).

### 4. Documentation
Update `docs/self-hosting/configuration.md`, `docs/configure/settings.md`, and `docs/api.md` to describe `DEFAULT_LANGUAGE=auto` and the Demo Mode lock (and `default_language_source: "demo"`), keeping `docs/configure/settings.md` under 1,000 words with lowercase `itemized` outside sentence starts.

## Risks / Trade-offs

- **Existing Demo Mode tests setting `DEFAULT_LANGUAGE=de`** → Checking env before the Demo Mode fallback preserves `TestAccountLanguageAPIAndDemoMode` unchanged.
- **Standard user-guide screenshots** → Captured with `DEMO_MODE=false`, so the Demo Mode hint will not appear in standard screenshots (and we do not run `make docs-screenshots`).
