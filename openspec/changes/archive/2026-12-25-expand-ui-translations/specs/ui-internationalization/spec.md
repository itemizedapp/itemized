# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: Tier 1 supported languages and embedded lazy-loaded catalogs`
- TO: `### Requirement: Supported languages and embedded lazy-loaded catalogs`

## MODIFIED Requirements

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

### Requirement: Automated translation parity verification and domain glossary
The repository SHALL include an in-repo domain glossary covering all supported languages for LLM-assisted translation maintenance and an automated check invoked by `make check` that fails if any non-English locale file contains invalid JSON, is missing a non-plural key from `en`, omits a CLDR plural category required by `Intl.PluralRules(locale)`, contains stray/obsolete keys not in `en`, has empty values, or omits/alters any `{{placeholder}}` interpolation variable relative to `en`.

#### Scenario: Parity check fails on missing key or mismatched placeholder
- **WHEN** a locale file omits a key defined in `en`, omits a required CLDR plural form (such as `_few` or `_many` for `pl` or `cs`), or changes `{{count}}` to `{{total}}`
- **THEN** `make check` fails with a diagnostic naming the affected locale and key

#### Scenario: Parity check passes when all Tier 1 catalogs match
- **WHEN** `ja`, `zh-CN`, `zh-TW`, and `ko` provide `_other` (without requiring `_one`) for plural bases, `pl` and `cs` provide `_one`/`_few`/`_many`/`_other`, and all 17 non-English catalogs contain valid JSON with matching non-plural keys and interpolation placeholders
- **THEN** the i18n parity check exits with status 0
