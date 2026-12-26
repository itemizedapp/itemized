# Proposal

## Why

`itemized` currently supports 5 UI and household languages (`en`, `de`, `fr`, `es`, `nl`), leaving large segments of the self-hosted, Home Assistant, and global household community without native-language coverage—especially compared to peers like Grocy. Expanding now to a curated set of 13 additional high-impact left-to-right (LTR) locales (18 total) captures major European, Nordic, and East Asian audiences while keeping ongoing per-PR translation maintenance bounded and deferring right-to-left (RTL) layout work.

## What Changes

- Expand supported UI and household languages from 5 (`en`, `de`, `fr`, `es`, `nl`) to 18 by adding 13 lazy-loaded catalogs:
  - Europe & Nordics: `it` (Italiano), `pt-BR` (Português (Brasil)), `pl` (Polski), `sv` (Svenska), `nb` (Norsk bokmål), `da` (Dansk), `fi` (Suomi), `cs` (Čeština)
  - Asia & Eurasia: `ja` (日本語), `zh-CN` (简体中文), `zh-TW` (繁體中文), `ko` (한국어), `tr` (Türkçe)
- Upgrade BCP-47 language normalization in both Go (`internal/domain/language.go`) and TypeScript (`web/src/i18n/languages.ts`) from primary-subtag-only splitting to deterministic canonical matching supporting regional/script tags and aliases (`pt-BR`, `zh-CN`, `zh-TW`, and `nb` aliasing `no`/`nn`).
- Add a primary-subtag helper for OpenFoodFacts localized lookup (`internal/upc/upc.go`) so regional codes map to OpenFoodFacts field names (`pt-BR` -> `pt`, `zh-CN`/`zh-TW` -> `zh`) and `nb` tries `product_name_nb`/`generic_name_nb` before falling back to `product_name_no`/`generic_name_no`.
- Expand household-language LLM product-naming rules and localized examples (`internal/llm/llm.go`) for all 13 new locales, including CJK-appropriate guidance where capitalization does not apply.
- Replace hardcoded supported-language lists in API `422` validation error messages (`internal/api/server.go`) with values generated dynamically from `domain.SupportedLanguages`.
- Upgrade `web/scripts/i18n/check.ts` to validate all 17 non-English catalogs using `Intl.PluralRules(locale).resolvedOptions().pluralCategories` so Slavic multi-plural forms (`pl`, `cs`), Romance plural forms (`fr`, `es`, `it`, `pt-BR`), and no-plural CJK locales (`ja`, `zh-CN`, `zh-TW`, `ko`) are verified accurately against runtime `i18next` plural resolution.
- Extend `web/src/locales/glossary.md` with canonical terminology and register rules for all 13 new languages before generating and QA-reviewing the new locale JSON files.
- Update `docs/api.md` (and any other doc referencing the supported language list) and update test sentinels that previously treated `ja-JP` as unsupported.

## Capabilities

### New Capabilities
<!-- None; this change expands existing internationalization and UPC/classification capabilities. -->

### Modified Capabilities
- `ui-internationalization`: Expand the supported locale set from 5 to 18 languages, upgrade BCP-47 normalization to preserve regional/script variants and aliases (`pt-BR`, `zh-CN`, `zh-TW`, `nb`), and make automated parity verification CLDR plural-category aware via `Intl.PluralRules`.
- `upc-and-classification`: Expand household-language localized OpenFoodFacts lookup and LLM product-naming/reclassification rules to all 18 supported languages, including primary-subtag mapping for regional codes and `nb`/`no` fallback.

## Impact

- **Frontend:** `web/src/i18n/languages.ts`, `web/src/i18n/index.ts`, `web/scripts/i18n/check.ts`, `web/src/locales/glossary.md`, 13 new `web/src/locales/*.json` files (plus `_many` plural entries for `fr.json`/`es.json` if strict `Intl.PluralRules` enforcement is used), and `web/src/components/LanguageContext.test.tsx`.
- **Backend:** `internal/domain/language.go`, `internal/domain/language_test.go`, `internal/api/server.go`, `internal/api/language_test.go`, `internal/upc/upc.go`, `internal/upc/upc_test.go`, `internal/llm/llm.go`, `internal/llm/llm_test.go`.
- **Docs:** `docs/api.md` and rebuilt docs artifacts via `make docs-build`.
- **Binary size & runtime:** Each non-English catalog is lazy-loaded as its own embedded Vite chunk (~100 KB uncompressed / ~25-30 KB gzipped), adding ~1.3 MB uncompressed (~350 KB gzipped) total to the Go binary with zero extra runtime cost for unused languages.
- **Database & API compatibility:** Zero SQLite migrations; existing saved language codes (`en`, `de`, `fr`, `es`, `nl`, `""`) remain valid and unchanged. Non-breaking API expansion accepting the new BCP-47 codes and aliases.
- **Explicitly deferred:** RTL locales (`he`, `ar`), a separate `pt-PT` catalog, `en-GB`, and remaining long-tail Grocy locales remain out of scope.
