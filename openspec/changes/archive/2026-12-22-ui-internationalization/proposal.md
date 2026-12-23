# Proposal

## Why

Self-hosted households outside English-speaking regions want to use itemized in their own language (GitHub issue #78), and operators need a way to set an instance-wide default language without locking out individual users who prefer a different one. Adding structured UI internationalization with LLM-maintained translations and automated parity checks delivers localized releases consistently while preserving itemized's solo-maintained, single-copyright-holder contributor policy.

## What Changes

- **Per-user and instance default language plumbing (Go + SQLite)**:
  - Add SQLite migration `024_user_language.sql` adding `language TEXT NOT NULL DEFAULT ''` to `users` (`""` means inherit the instance/browser default).
  - Add a canonical Tier 1 locale registry and BCP-47 primary-subtag normalization (`en`, `de`, `fr`, `es`, `nl`) shared in contract between Go and TypeScript.
  - Add optional, authoritative `DEFAULT_LANGUAGE` environment variable (matching `BASE_URL` and `DISABLE_UPDATE_CHECK` semantics: overrides SQLite `settings.default_language`, locks the admin UI dropdown with `default_language_source: "env"`, and is ignored when `Config.DisableEnvFallback` is `true`). Invalid `DEFAULT_LANGUAGE` values log a warning and fall back to unset/auto rather than failing startup.
  - Extend `GET /api/auth/status` with `default_language` (effective normalized code or `""` for auto/browser) so pre-auth Login and Setup screens localize immediately.
  - Extend `GET /api/settings` with `default_language`, `default_language_source` (`"env"` | `"db"` | `"auto"`), and `default_language_configured`; extend `PATCH /api/settings` to accept `default_language` (HTTP `422` for unsupported codes, HTTP `409 Conflict` when conflicting with an env-managed value).
  - Extend `PATCH /api/auth/account` with optional `language` pointer field (writable in both local and Home Assistant modes; HTTP `422` for unsupported codes; omitting leaves unchanged and `""` resets to inherit default).
- **Frontend internationalization (`i18next` + `react-i18next`)**:
  - Bundle `web/src/locales/en.json` synchronously as the source-of-truth fallback (and default catalog for tests so existing Vitest text assertions stay green) and lazy-load `de.json`, `fr.json`, `es.json`, and `nl.json` as Vite chunks embedded in the Go binary.
  - Add `LanguageContext` mirroring `ThemeContext`: caches resolved preference in `localStorage` (`itemized_language`), keeps `<html lang="...">` synchronized, resolves effective language using `user preference -> DEFAULT_LANGUAGE env -> admin settings.default_language -> browser navigator.languages/language -> en`, and passes the active locale into `Intl.NumberFormat` / `Intl.DateTimeFormat` formatters.
  - Add a **Language** selector in **Settings -> Account** (showing `Default (<resolved>)` plus native autonyms `English`, `Deutsch`, `Français`, `Español`, `Nederlands`), working locally via `localStorage` in Demo Mode without mutating the server.
  - Add a **Default Language** selector in **Settings -> Admin -> General** (showing `Auto (Browser language)` plus Tier 1 languages), locked with explanatory text when `default_language_source === "env"`.
  - Extract all user-visible React UI strings across `web/src/` (navigation, pages, modals, status badges, flash/error banners, unit labels, placeholders, and accessible labels) into `web/src/locales/en.json`.
- **LLM-maintained translation workflow & automated checks**:
  - Add `web/src/locales/glossary.md` defining itemized domain terminology (`Product`, `Item`, `Variant`, `Location`, `Category`, `Consume`, `Spoiled`, `Due`, `Store`, `Shopping Mode`, `Put Away`, `Quick Actions`) to keep LLM translation passes consistent across releases.
  - Generate Tier 1 translations (`de.json`, `fr.json`, `es.json`, `nl.json`).
  - Add `web/scripts/i18n/check.ts` (`npm run i18n:check`, wired into `Makefile` `check`) verifying valid JSON, key parity, and `{{placeholder}}` interpolation parity across all locales, with no stray/obsolete keys.
- **Contributor policy & documentation**:
  - Update `CONTRIBUTING.md` to explicitly explain that translation wording fixes and new-language requests are welcomed via GitHub Issues (preserving single-copyright-holder status; external translation PRs remain closed).
  - Document `DEFAULT_LANGUAGE`, language settings, API fields, and `ui-internationalization` capability coverage in `docs/`.
- **Explicit v1 non-goals**:
  - Translating `docs/` or in-app Help (`web/src/generated/help/`).
  - Translating backend Go API validation/error messages.
  - Server-side push notification digests (`internal/notify/`).
  - Printed label templates or non-Latin printer fonts (`internal/printer/`).
  - Demo mode seed data (`internal/demo/seed.go`).
  - Right-to-left (RTL) layouts (e.g., Arabic, Hebrew).
  - Runtime mounting of external custom locale files (`CUSTOM_LOCALES_DIR`).

## Capabilities

### New Capabilities
- `ui-internationalization`: Tier 1 localized React UI (`en`, `de`, `fr`, `es`, `nl`), deterministic locale resolution precedence, lazy-loaded embedded locale chunks, locale-aware `Intl` formatting, `<html lang>` sync, in-repo domain glossary for LLM-maintained translations, automated `make check` parity validation, and explicit v1 scope boundaries.

### Modified Capabilities
- `self-hosted-deployment`: Adds optional authoritative `DEFAULT_LANGUAGE` environment variable with `env` > `db` > `auto` precedence, `409 Conflict` lock semantics on `PATCH /api/settings`, and warning-plus-fallback handling for invalid env values.
- `embeddable-app`: Ensures embedded `app.New` instances ignore process `DEFAULT_LANGUAGE` when `Config.DisableEnvFallback` is `true`.
- `user-auth`: Adds persisted per-user `language` preference (`""` or normalized locale code) editable via `PATCH /api/auth/account` in local and Home Assistant modes, and exposes effective `default_language` on `GET /api/auth/status` for pre-auth screens.
- `web-ui`: Adds the Account Preferences Language selector, Admin General Settings Default Language selector (with env-lock state), `itemized_language` `localStorage` caching, and full localization of React UI chrome and accessible labels.
- `demo-mode`: Allows visitors in Demo Mode to switch UI language locally via `localStorage` without calling `PATCH /api/auth/account` or mutating server defaults.
- `documentation`: Updates `CONTRIBUTING.md` for Issue-based translation feedback and documents `DEFAULT_LANGUAGE`, language settings, API fields, and `ui-internationalization` capability coverage.

## Impact

- **Database & Backend**: `internal/db/migrations/024_user_language.sql`, canonical locale helper (in `internal/domain` or `internal/api`), `internal/auth/auth.go`, `internal/api/server.go` (and/or `internal/api/language.go`), `app/app.go`, plus unit tests in `internal/auth/`, `internal/api/`, and `app/`.
- **Frontend**: `web/package.json` (`i18next`, `react-i18next`), `web/src/i18n/`, `web/src/locales/` (`en.json`, `de.json`, `fr.json`, `es.json`, `nl.json`, `glossary.md`), `web/src/components/LanguageContext.tsx`, `web/src/api.ts`, `web/src/utils/currency.ts`, `web/src/components/settings/AccountPreferencesPanel.tsx`, `web/src/components/settings/GeneralSettingsPanel.tsx`, and string extraction across the ~75 non-test TypeScript/TSX files under `web/src/`.
- **Tooling & Verification**: `web/scripts/i18n/check.ts`, `web/package.json` (`i18n:check`), `Makefile` (`check`).
- **Documentation & Changelog**: `CONTRIBUTING.md`, `docs/self-hosting/configuration.md`, `docs/configure/settings.md`, `docs/api.md`, regenerated `README.md`/in-app help bundle, and `changelog.d/Added/ui-internationalization.md`.
