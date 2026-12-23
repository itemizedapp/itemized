# Design

## Context

See [proposal.md](proposal.md) for motivation and capability scope, and `specs/` for behavioral requirements. Existing repository patterns directly shape the implementation:

- **Per-user preferences**: `users.theme` and `users.quick_actions_enabled` live directly on the `users` table (`internal/auth/auth.go`), updated through `PATCH /api/auth/account` in both local and Home Assistant authentication modes.
- **Authoritative environment overrides**: `BASE_URL` and `DISABLE_UPDATE_CHECK` in `internal/api/server.go` / `internal/api/updates.go` establish the `env > db > default` precedence, `*_source` reporting on `GET /api/settings`, `409 Conflict` rejection on conflicting `PATCH /api/settings` calls, and `DisableEnvFallback` isolation for embedded `app.New` instances (`app/app.go`).
- **Env var doc verification**: `internal/docsverify/envvars_test.go` parses `os.Getenv` / `os.LookupEnv` / `s.getSetting` across `cmd/` and `internal/` and requires every variable to appear in `docs/self-hosting/configuration.md`.
- **Frontend boot & preferences**: `web/src/components/ThemeContext.tsx` mirrors user preferences in `localStorage` (`itemized_theme`) for flicker-free boot and local-only Demo Mode switching. `web/embed.go` embeds `web/dist` into the single Go binary.
- **Locale-aware formatting**: `web/src/utils/currency.ts` (`formatMinorUnits`, `formatUnitPrice`) and `web/src/components/products/PriceHistoryChart.tsx` already use `Intl.NumberFormat` / `Intl.DateTimeFormat` with `undefined` (browser locale); `GeneralSettingsPanel.tsx` and `Layout.tsx` call `.toLocaleString()` / `.toLocaleTimeString()`.
- **Existing tests**: ~1,967 text/role/label assertions live across `web/src/**/*.test.*`, expecting English strings synchronously during render.

## Goals / Non-Goals

**Goals:**
- Support Tier 1 locales (`en`, `de`, `fr`, `es`, `nl`) with zero external runtime dependencies or CDN calls inside the single embedded binary.
- Keep existing Vitest suites green without rewriting assertions by keeping `en.json` synchronously loaded as the default catalog.
- Make `PATCH /api/auth/account` safe for partial updates while supporting explicit reset back to `"inherit default"` (`""`).
- Guarantee zero missing keys or broken `{{placeholder}}` interpolations across locales via `make check`.
- Keep translations fresh with LLM passes guided by an in-repo glossary while preserving single-copyright-holder status in `CONTRIBUTING.md`.

**Non-Goals:**
- Translating `docs/`, `web/src/generated/help/`, backend Go error strings, push notification digests, printed label templates/fonts, or demo seed data in v1.
- RTL stylesheet mirroring or runtime mounting of external custom locale directories in v1.
- Changing household currency/timezone semantics (UI language controls linguistic formatting, not which currency or timezone the household uses).

## Decisions

### 1. Canonical Tier 1 locale registry and BCP-47 normalization
- Define a single contractual registry of Tier 1 locales in both Go (e.g., `internal/domain/language.go` or alongside `currency.go`) and TypeScript (`web/src/i18n/languages.ts`): `en`, `de`, `fr`, `es`, `nl`.
- Normalization trims whitespace, lowercases, replaces `_` with `-`, splits on `-`, and checks the primary subtag against the supported set (so `de-DE`, `de_AT`, and `DE` all normalize to `"de"`).
- **Error semantics differ intentionally between operator env and API input**:
  - `DEFAULT_LANGUAGE` env var with an unsupported value logs a startup/resolution warning once (without failing startup) and falls back to unset so a typo in Docker Compose doesn't brick the container.
  - `PATCH /api/settings` and `PATCH /api/auth/account` with an unsupported non-empty value return HTTP `422 Unprocessable Entity` so callers receive immediate feedback.
- **Alternative considered**: Accepting arbitrary BCP-47 tags without an allowlist. Rejected because the UI only bundles Tier 1 catalogs and returning unvalidated tags complicates fallback and parity checks.

### 2. Database schema and API contract
- **SQLite migration** `internal/db/migrations/024_user_language.sql`:
  ```sql
  ALTER TABLE users ADD COLUMN language TEXT NOT NULL DEFAULT '';
  ```
  `""` explicitly means "inherit instance/browser default".
- **Instance default storage**: Reuse the existing `settings` table under key `default_language` (no new table).
- **`PATCH /api/auth/account` uses `*string` for `language`**:
  - Unlike `theme` (a plain `string` where `""` means "omitted"), `language` must distinguish between **omitted** (leave existing preference untouched) and **explicitly empty `""`** (reset to inherit default).
  - Using `Language *string` in the request struct and passing it into `auth.Service.UpdateAccount` keeps partial updates (such as saving only `theme` or `quick_actions_enabled`) completely safe.
  - Allowed in Home Assistant mode alongside `theme` and `quick_actions_enabled`.
- **`GET /api/settings`** adds:
  - `default_language`: effective normalized code (`"en" | "de" | "fr" | "es" | "nl"`) or `""` when auto/browser.
  - `default_language_source`: `"env" | "db" | "auto"`.
  - `default_language_configured`: persisted SQLite value (`""` when unset).
- **`PATCH /api/settings`**:
  - Validates non-empty values against the Tier 1 set (`422` otherwise).
  - Mirrors `base_url`: when `DEFAULT_LANGUAGE` env var is validly set and `!s.DisableEnvFallback`, returns `409 Conflict` if the normalized request value differs from the env value; accepts identical normalized values without persisting.
- **`GET /api/auth/status`**:
  - Adds `default_language` (effective code or `""`) in both normal and demo mode responses so pre-auth Login and Setup screens localize before login.
- **Embedded isolation**:
  - `resolveDefaultLanguage` checks `!s.DisableEnvFallback` before reading `os.Getenv("DEFAULT_LANGUAGE")`, matching `BASE_URL` and `DISABLE_UPDATE_CHECK`.
- **Single-source env var check**: Read `os.Getenv("DEFAULT_LANGUAGE")` cleanly inside `internal/api/` and document it in `docs/self-hosting/configuration.md` so `internal/docsverify/envvars_test.go` passes.

### 3. Frontend i18n architecture (`i18next` + `react-i18next`)
- **Why `i18next` + `react-i18next` over a custom map**: Handles CLDR pluralization (`_one` / `_other`, and future Slavic/multi-plural locales), safe `{{variable}}` interpolation, fallback chains, React hook re-rendering, and TypeScript key typing out of the box.
- **Bundling & offline safety**:
  - `web/src/locales/en.json` is imported synchronously and registered as `resources.en.translation` with `fallbackLng: "en"` and `lng: "en"` default. Tests and first paint never wait on async JSON fetches.
  - Non-English catalogs (`de.json`, `fr.json`, `es.json`, `nl.json`) are loaded via Vite dynamic imports (`import("../locales/de.json")`, etc.), producing separate hashed chunks inside `web/dist/assets/` that `web/embed.go` embeds into the Go binary.
- **`LanguageContext` (`web/src/components/LanguageContext.tsx`)**:
  - Mirrors `ThemeContext.tsx`.
  - Stores preference in `localStorage` under `itemized_language` (`""` / absent means inherit default).
  - Resolves effective language using the exact precedence order defined in `specs/ui-internationalization/spec.md`:
    1. Authenticated `user.language` (or `localStorage` in Demo Mode / pre-auth boot cache)
    2. Server `authStatus.default_language` (which already reflects `DEFAULT_LANGUAGE` env > `settings.default_language`)
    3. `navigator.languages` / `navigator.language` (primary subtag match against Tier 1)
    4. `"en"`
  - Calls `i18next.changeLanguage(resolved)` (after awaiting the lazy loader for non-English chunks) and updates `document.documentElement.lang = resolved`.
  - Exposes `{ preference, resolvedLanguage, setPreference, setInstanceDefault }` (or reads `default_language` from `AuthStatus` passed into the provider).
- **Pre-auth boot**: On initial mount before `/api/auth/status` resolves, `localStorage["itemized_language"]` prevents a flash of English for returning users. Once `/api/auth/status` resolves:
  - In Demo Mode, keep the visitor's `localStorage` override (falling back to `authStatus.default_language` -> browser -> `en`).
  - Outside Demo Mode when authenticated, reconcile with `user.language` (updating `localStorage` to match the account's persisted setting across devices).
  - When unauthenticated, use `authStatus.default_language` -> browser -> `en`.

### 4. `Intl` formatting and price input notes
- Thread `resolvedLanguage` into:
  - `formatMinorUnits(minorUnits, currencyCode, locale)` and `formatUnitPrice(unitPriceMinorUnits, unit, currencyCode, locale)` in `web/src/utils/currency.ts`.
  - `PriceHistoryChart.tsx` axis/tooltip date formatters.
  - `Layout.tsx` demo countdown `toLocaleTimeString`.
  - `GeneralSettingsPanel.tsx` `update_checked_at` `toLocaleString`.
  - Unit labels via `t("units.<unit>")` (keeping canonical unit codes unchanged in API payloads).
- **Note on `parsePriceInputToMinorUnits`**: Currently accepts `.` as the decimal separator (and math expressions). Accepting comma decimals (`12,99`) cleanly without breaking math expressions is a useful follow-up or minor localized enhancement, but is kept conservative in v1 to avoid altering numeric parsing semantics silently; document this explicitly as a deferred enhancement or optional check during implementation.

### 5. LLM-maintained translations, glossary, and `make check` parity script
- **Domain glossary (`web/src/locales/glossary.md`)**: Documents exact meaning, context, and preferred translations for recurring itemized concepts (`Product` vs. `Item` vs. `Variant`, `Location`, `Category`, `Consume`, `Spoiled`, `Open`, `Due` / `Due Soon` / `Overdue`, `Store`, `Shopping Mode`, `Put Away`, `Quick Actions`, `In Stock`, `Audit`). Every LLM translation or update pass reads this glossary so terminology stays consistent and community wording fixes never regress.
- **Automated parity check (`web/scripts/i18n/check.ts`)**:
  - Exposed via `npm run i18n:check` in `web/package.json` and added to the `check:` target in `Makefile` (`check: docs-check i18n-check release-check test`, or inside `web` `check`).
  - Flattens JSON keys across `en.json` and every non-English Tier 1 file (`de.json`, `fr.json`, `es.json`, `nl.json`).
  - Fails on: invalid JSON, missing keys relative to `en.json`, extra/obsolete keys not in `en.json`, empty string values for non-empty English strings, or mismatched `{{placeholder}}` token sets.
  - Handles `i18next` plural suffixes (`_zero`, `_one`, `_two`, `_few`, `_many`, `_other`) gracefully so languages with different plural categories do not trigger false failures.
- **TypeScript key safety**: Add `web/src/i18n/i18next.d.ts` augmenting `i18next`'s `CustomTypeOptions` with `typeof en` so invalid keys fail `tsc --noEmit`.

### 6. Contributor policy alignment
- Update `CONTRIBUTING.md` to clearly explain that itemized remains single-copyright-holder and does not accept external translation PRs, while welcoming GitHub Issues reporting awkward phrasing, mistranslations, or requests for additional languages.
- This aligns issue-based feedback directly with the glossary + LLM workflow and avoids contributors wasting time on PRs that would be closed.

## Risks / Trade-offs

- **Text expansion in German/French causing clipping or wrapping** -> Mitigate by using responsive flex/grid wrapping where buttons or badges have tight widths and performing a Playwright visual spot-check on key screens in `de`.
- **Large extraction diff across ~75 TS/TSX files** -> Mitigate by grouping extraction into 4 domain batches in `tasks.md` and running `cd web && npm test` after each batch to catch regressions immediately.
- **Key drift as future OpenSpec changes add UI text** -> Mitigate with `i18n:check` in `make check` and `tsc --noEmit` typed keys, plus noting `glossary.md` in `docs/contributing/` so future LLM passes keep catalogs in lockstep.
- **Stale `localStorage` language after switching accounts on a shared browser** -> Mitigate by reconciling `localStorage` from `user.language` whenever `GET /api/auth/status` returns an authenticated non-demo user.
- **Unsupported `DEFAULT_LANGUAGE` typo on a self-hosted server** -> Mitigate by logging a clear warning and falling back to unset/auto instead of crashing startup; API calls still return strict `422`.

## Migration Plan

1. Apply additive SQLite migration `024_user_language.sql` (`ALTER TABLE users ADD COLUMN language TEXT NOT NULL DEFAULT ''`). Existing users inherit the instance/browser default (English for English browsers), so behavior is unchanged on upgrade.
2. Operators may optionally set `DEFAULT_LANGUAGE` (`en`, `de`, `fr`, `es`, or `nl`) or pick a default in **Settings -> Admin -> General**.
3. Rollback: Rolling back the binary leaves the additive `users.language` column harmlessly unused in SQLite, and removing `DEFAULT_LANGUAGE` restores default behavior.
