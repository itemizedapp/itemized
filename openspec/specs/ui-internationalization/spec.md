# ui-internationalization Specification

## Purpose

Localizes the itemized React web interface and locale-aware number, currency, date, and time formatting into a curated Tier 1 set of languages with deterministic per-user and instance default resolution, automated parity checks, and an LLM-maintained glossary workflow.

## Requirements

### Requirement: Supported languages and embedded lazy-loaded catalogs
The web app SHALL support 18 locales: `en`, `de`, `fr`, `es`, `nl`, `it`, `pt-BR`, `pl`, `sv`, `nb`, `da`, `fi`, `cs`, `ja`, `zh-CN`, `zh-TW`, `ko`, and `tr`. English (`en`) SHALL be bundled synchronously as the fallback and default test catalog. Non-English catalogs SHALL load lazily from chunks embedded in the Go binary without external CDN requests, and missing keys SHALL fall back to English.

#### Scenario: Active non-English locale loads lazily from embedded assets
- **WHEN** a user selects German (`de`) or Japanese (`ja`) in the web application served by the standalone Go binary
- **THEN** the browser fetches only that embedded translation chunk, displays localized UI text, and does not request any external CDN or third-party origin

#### Scenario: Missing key falls back to English
- **WHEN** a translation key is absent from a non-English catalog at runtime
- **THEN** the UI renders the English string from `en` rather than an empty string or raw key path

### Requirement: Deterministic language resolution precedence and BCP-47 normalization
Language tags SHALL be normalized (trimmed, lowercased, `_` to `-`) by matching canonical regional/script aliases (`zh-TW`, `zh-CN`, `pt-BR`, `nb`) before matching primary subtags against the 18 supported locales. Precedence SHALL be: (1) user's saved language, (2) `DEFAULT_LANGUAGE` env var (when enabled), (3) admin `settings.default_language`, (4) `navigator.languages` / `navigator.language`, and (5) `en`.

#### Scenario: User preference overrides instance default and env var
- **WHEN** `DEFAULT_LANGUAGE=de` is set on the server and an authenticated user saves `language: "fr"` in their account preferences
- **THEN** that user sees the UI in French (`fr`) while other users with no personal preference continue to see German (`de`)

#### Scenario: Browser language is used when neither user nor instance default is set
- **WHEN** a user has no saved language preference, no `DEFAULT_LANGUAGE` env var or admin default is configured, and the browser reports `navigator.languages = ["nl-BE", "en-US"]`
- **THEN** the UI resolves to Dutch (`nl`)

#### Scenario: Regional, script, and alias tags resolve canonically
- **WHEN** the browser or API provides `zh-Hant-HK`, `zh-HK`, `zh-MO`, `zh-Hans-SG`, `zh`, `pt-PT`, `pt`, `no-NO`, or `nn-NO` with no overriding user or instance default
- **THEN** the resolver normalizes them to `zh-TW`, `zh-TW`, `zh-TW`, `zh-CN`, `zh-CN`, `pt-BR`, `pt-BR`, `nb`, and `nb` respectively

#### Scenario: Unsupported browser language falls back to English
- **WHEN** a user has no saved preference, no instance default is configured, and the browser reports `navigator.languages = ["vi-VN"]`
- **THEN** the UI resolves to English (`en`)

### Requirement: Document language attribute and Intl formatting synchronization
Whenever the resolved UI language changes, the application SHALL update `<html lang="...">` to the resolved BCP-47 code and synchronize `Intl.NumberFormat`, `Intl.DateTimeFormat`, `Intl.DisplayNames` currency labels, locale-aware decimal displays (percentages, label dimensions, file-size limits), and `localeCompare` list collation with that locale while honoring the household currency and timezone.

#### Scenario: Switching language updates HTML lang and formatted output
- **WHEN** the resolved UI language switches from `en` to `de` on an instance configured with currency `EUR`
- **THEN** `document.documentElement.lang` is set to `"de"`, prices format using German locale conventions (such as comma decimals with `€`), and dates/times use German month and clock conventions

#### Scenario: Currency options, numeric badges, and list sorting follow active UI locale
- **WHEN** the active UI language is `pl` or `sv`
- **THEN** currency dropdown options use localized names from `Intl.DisplayNames` (falling back to English labels if unavailable), non-integer trend percentages, label mm dimensions, and file-size limits use comma decimals via `formatDecimalNumber`, and store/location/category dropdowns sort using the active UI locale in `localeCompare`

### Requirement: Automated translation parity verification and domain glossary
The repository SHALL include an in-repo domain glossary covering all supported languages for LLM-assisted translation maintenance and an automated check invoked by `make check` that fails if any non-English locale file contains invalid JSON, is missing a non-plural key from `en`, omits a CLDR plural category required by `Intl.PluralRules(locale)`, contains stray/obsolete keys not in `en`, has empty values, or omits/alters any `{{placeholder}}` interpolation variable relative to `en`.

#### Scenario: Parity check fails on missing key or mismatched placeholder
- **WHEN** a locale file omits a key defined in `en`, omits a required CLDR plural form (such as `_few` or `_many` for `pl` or `cs`), or changes `{{count}}` to `{{total}}`
- **THEN** `make check` fails with a diagnostic naming the affected locale and key

#### Scenario: Parity check passes when all Tier 1 catalogs match
- **WHEN** `ja`, `zh-CN`, `zh-TW`, and `ko` provide `_other` (without requiring `_one`) for plural bases, `pl` and `cs` provide `_one`/`_few`/`_many`/`_other`, and all 17 non-English catalogs contain valid JSON with matching non-plural keys and interpolation placeholders
- **THEN** the i18n parity check exits with status 0

### Requirement: Explicit v1 localization scope boundaries
In v1, internationalization SHALL cover React web UI chrome, accessible labels, unit labels, and `Intl` number/currency/date/time formatting. Documentation pages and offline in-app Help, backend Go API validation/error messages, server-side push notification digests, printed label templates/fonts, demo seed data, right-to-left (RTL) layouts, and runtime external custom locale directory mounts SHALL remain outside v1 scope (staying English or deferred until a future change).

#### Scenario: In-app Help remains English in v1
- **WHEN** a user with UI language set to French (`fr`) opens `/help`
- **THEN** the surrounding application shell and navigation chrome render in French while the embedded User Guide article body remains in English

### Requirement: Locale-aware decimal and math expression parsing
Frontend numeric and price inputs—including `parsePriceInputToMinorUnits`, `evaluateMathExpression`, `NumberInput`, `OptionalNumberInput`, `measurementToPayload`, and numeric category custom fields—SHALL accept both `.` and `,` as decimal separators (without thousands separators) while rejecting malformed inputs, multiple separators in a single number, or fractional digits exceeding currency minor-unit precision.

#### Scenario: Comma-decimal price and math expression parsing
- **WHEN** a user enters `"10,99"`, `",50"`, or `"19,98/2"` in a price input for a two-decimal currency
- **THEN** `parsePriceInputToMinorUnits` returns `1099`, `50`, and `999` respectively, and `evaluateMathExpression("19,98/2")` returns `9.99`

#### Scenario: Rejecting thousands separators and excess precision
- **WHEN** a user enters `"1,234.56"`, `"1.234,56"`, `"1,2,3"`, `"1,234"` (for a two-decimal currency), or `"500,5"` (for a zero-decimal currency like `JPY`)
- **THEN** `parsePriceInputToMinorUnits` returns `"invalid"` and `evaluateMathExpression` returns `null` for multi-separator tokens

#### Scenario: Comma-decimal entry in NumberInput, OptionalNumberInput, and numeric custom fields
- **WHEN** a user enters `"1,5"` or `"3/2"` into a decimal `NumberInput`, `OptionalNumberInput` (such as measurement value), or numeric category custom field
- **THEN** the input parses `1.5`, emits canonical numeric/dot-decimal values (`1.5` or `"1.5"`) to callbacks and API payloads, and `measurementToPayload` / `serializeCustomFieldsDraft` accept comma decimals defensively

### Requirement: Locale-formatted editable numeric drafts, placeholders, and measurements
Editable price drafts (`minorUnitsToInputString`, `resolvePriceDraftOnBlur`), `NumberInput` and `OptionalNumberInput` displayed drafts, measurement displays (`formatMeasurement`, `formatCompactMeasurement`), and localized price input placeholders SHALL format decimal numbers using the active UI locale's decimal separator (derived via `Intl.NumberFormat` with `useGrouping: false`), while `OptionalNumberInput` keeps its emitted `value` canonical (`.` decimal) for callers.

#### Scenario: Price drafts and on-blur normalization follow active UI locale
- **WHEN** the active UI locale is German (`de`) and currency is `EUR`
- **THEN** `minorUnitsToInputString(1099, "EUR")` returns `"10,99"`, `resolvePriceDraftOnBlur("19,98 / 2", "EUR")` returns `"9,99"`, `resolvePriceDraftOnBlur("10.99", "EUR")` returns `"10,99"`, and `resolvePriceDraftOnBlur("4.9", "EUR")` returns `"4,9"` (while in `en`, `"4.9"` remains `"4.9"` and `"4,9"` becomes `"4.9"`)

#### Scenario: NumberInput and OptionalNumberInput display locale decimal while emitting canonical values
- **WHEN** the active UI locale is German (`de`) and `OptionalNumberInput` with `allowDecimal` receives `value="1.5"`
- **THEN** the input displays `"1,5"`, accepts typing `"2,25"` or `"2.25"`, commits `"2.25"` to `onChange`, and displays `"2,25"` on blur or Enter

#### Scenario: Measurements and localized placeholders use active locale decimal separator without grouping
- **WHEN** the active UI locale is German (`de`), French (`fr`), Spanish (`es`), or Dutch (`nl`)
- **THEN** `formatMeasurement` renders `1.5 l` as `"1,5 l"` and `1500 g` as `"1500 g"`, `formatCompactMeasurement(1.44, "kg")` renders `"1,44 kg"`, and localized price placeholders show comma-decimal examples (`4,99`, `9,99/3`)

### Requirement: Explicit auto locking via DEFAULT_LANGUAGE=auto
When `DEFAULT_LANGUAGE` is set to `auto` (case-insensitive, trimmed), the server SHALL treat it as an authoritative environment configuration resolving to `default_language: ""` and `default_language_source: "env"`, overriding any SQLite `default_language` value, rejecting conflicting `PATCH /api/settings` updates with HTTP `409 Conflict`, and preserving browser auto-detection and `auto` AI/UPC behavior.

#### Scenario: DEFAULT_LANGUAGE=auto overrides SQLite setting and locks PATCH
- **WHEN** SQLite `settings.default_language` is `"fr"` and `DEFAULT_LANGUAGE=auto` (or `AUTO`) is set in the environment
- **THEN** `GET /api/settings` returns `default_language: ""`, `default_language_source: "env"`, and `default_language_configured: "fr"`, `GET /api/auth/status` returns `default_language: ""`, `PATCH /api/settings` with `{"default_language": "de"}` returns HTTP `409 Conflict`, and `PATCH /api/settings` with `{"default_language": ""}` succeeds as a no-op without modifying SQLite

### Requirement: Local calendar date formatting for UTC timestamps
RFC3339 timestamps shown in API token metadata and notification target lists (`created_at`, `last_used_at`, `expires_at`) SHALL be formatted as `YYYY-MM-DD` in the viewer's local calendar timezone rather than slicing the UTC prefix. Date-only `YYYY-MM-DD` strings SHALL be returned unchanged.

#### Scenario: Evening local viewer sees local date for UTC timestamp
- **WHEN** a user in a negative UTC offset views an API token or notification target created at an RFC3339 UTC timestamp representing the next UTC calendar day
- **THEN** the UI renders the viewer's local `YYYY-MM-DD` date instead of the UTC calendar date

#### Scenario: Date-only string is preserved without timezone shift
- **WHEN** `formatLocalDateISO` receives `"2026-12-25"` (no time component)
- **THEN** it returns `"2026-12-25"` unchanged regardless of the local timezone
