# ui-internationalization Specification

## Purpose

Localizes the itemized React web interface and locale-aware number, currency, date, and time formatting into a curated Tier 1 set of languages with deterministic per-user and instance default resolution, automated parity checks, and an LLM-maintained glossary workflow.

## Requirements

### Requirement: Tier 1 supported languages and embedded lazy-loaded catalogs
The web app SHALL support Tier 1 locales `en`, `de`, `fr`, `es`, and `nl`. English (`en`) SHALL be bundled synchronously as the fallback and default test catalog. Non-English catalogs SHALL load lazily from chunks embedded in the Go binary without external CDN requests, and missing keys SHALL fall back to English.

#### Scenario: Active non-English locale loads lazily from embedded assets
- **WHEN** a user selects German (`de`) in the web application served by the standalone Go binary
- **THEN** the browser fetches only the embedded German translation chunk, displays German UI text, and does not request any external CDN or third-party origin

#### Scenario: Missing key falls back to English
- **WHEN** a translation key is absent from a non-English catalog at runtime
- **THEN** the UI renders the English string from `en` rather than an empty string or raw key path

### Requirement: Deterministic language resolution precedence and BCP-47 normalization
Language tags SHALL be normalized by trimming, lowercasing, and matching the primary BCP-47 subtag against `en`, `de`, `fr`, `es`, and `nl`. Resolution order SHALL be: (1) user's saved language, (2) `DEFAULT_LANGUAGE` env var (when enabled), (3) admin `settings.default_language`, (4) `navigator.languages` / `navigator.language`, and (5) `en`.

#### Scenario: User preference overrides instance default and env var
- **WHEN** `DEFAULT_LANGUAGE=de` is set on the server and an authenticated user saves `language: "fr"` in their account preferences
- **THEN** that user sees the UI in French (`fr`) while other users with no personal preference continue to see German (`de`)

#### Scenario: Browser language is used when neither user nor instance default is set
- **WHEN** a user has no saved language preference, no `DEFAULT_LANGUAGE` env var or admin default is configured, and the browser reports `navigator.languages = ["nl-BE", "en-US"]`
- **THEN** the UI resolves to Dutch (`nl`)

#### Scenario: Unsupported browser language falls back to English
- **WHEN** a user has no saved preference, no instance default is configured, and the browser reports `navigator.languages = ["ja-JP"]`
- **THEN** the UI resolves to English (`en`)

### Requirement: Document language attribute and Intl formatting synchronization
Whenever the resolved UI language changes, the application SHALL update the document root `<html lang="...">` attribute to the resolved BCP-47 code and format currencies, unit prices, numbers, dates, and times using `Intl.NumberFormat` / `Intl.DateTimeFormat` with that resolved locale (while still honoring the household's configured currency code and timezone).

#### Scenario: Switching language updates HTML lang and formatted output
- **WHEN** the resolved UI language switches from `en` to `de` on an instance configured with currency `EUR`
- **THEN** `document.documentElement.lang` is set to `"de"`, prices format using German locale conventions (such as comma decimals with `€`), and dates/times use German month and clock conventions

### Requirement: Automated translation parity verification and domain glossary
The repository SHALL include an in-repo domain glossary documenting canonical itemized terminology for LLM-assisted translation maintenance and an automated check invoked by `make check` that fails if any supported locale file contains invalid JSON, is missing a key present in `en`, contains stray/obsolete keys not present in `en`, or omits/alters any `{{placeholder}}` interpolation variable relative to `en`.

#### Scenario: Parity check fails on missing key or mismatched placeholder
- **WHEN** a locale file omits a key defined in `en` or changes `{{count}}` to `{{total}}`
- **THEN** `make check` fails with a diagnostic naming the affected locale and key

#### Scenario: Parity check passes when all Tier 1 catalogs match
- **WHEN** `en`, `de`, `fr`, `es`, and `nl` all contain valid JSON with matching keys and interpolation placeholders
- **THEN** the i18n parity check exits with status 0

### Requirement: Explicit v1 localization scope boundaries
In v1, internationalization SHALL cover React web UI chrome, accessible labels, unit labels, and `Intl` number/currency/date/time formatting. Documentation pages and offline in-app Help, backend Go API validation/error messages, server-side push notification digests, printed label templates/fonts, demo seed data, right-to-left (RTL) layouts, and runtime external custom locale directory mounts SHALL remain outside v1 scope (staying English or deferred until a future change).

#### Scenario: In-app Help remains English in v1
- **WHEN** a user with UI language set to French (`fr`) opens `/help`
- **THEN** the surrounding application shell and navigation chrome render in French while the embedded User Guide article body remains in English
