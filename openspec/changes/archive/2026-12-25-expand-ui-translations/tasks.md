# Tasks

## 1. Backend Language Normalization, API, UPC, and LLM

- [x] 1.1 Update `internal/domain/language.go` with the 18 canonical codes (`en`, `de`, `fr`, `es`, `nl`, `it`, `pt-BR`, `pl`, `sv`, `nb`, `da`, `fi`, `cs`, `ja`, `zh-CN`, `zh-TW`, `ko`, `tr`), deterministic BCP-47 regional/script/alias normalization (`zh-TW`, `zh-CN`, `pt-BR`, `nb` aliasing `no`/`nn`), and a `PrimaryLanguageSubtag` helper; update `internal/domain/language_test.go` and verify `go test ./internal/domain/...` passes.
- [x] 1.2 Replace hardcoded supported-language error strings in `internal/api/server.go` (lines 1190 and 1509) with values built from `strings.Join(domain.SupportedLanguages, ", ")`; extend `internal/api/language_test.go` to cover regional tags, aliases, and dynamic `422` error messaging, and verify `go test ./internal/api/...` passes.
- [x] 1.3 Update `internal/upc/upc.go` to map normalized household language codes to primary ISO 639-1 OpenFoodFacts field keys (`pt-BR` -> `pt`, `zh-CN`/`zh-TW` -> `zh`) and check `product_name_nb`/`generic_name_nb` before `product_name_no`/`generic_name_no` for `nb`; add tests in `internal/upc/upc_test.go` and verify `go test ./internal/upc/...` passes.
- [x] 1.4 Expand `languageDisplayName` and `buildNamingConventionRules` in `internal/llm/llm.go` for all 13 new locales with natural capitalization rules (omitting Title Case/capitalization rules for CJK) and localized comma-inverted grocery examples; update `internal/llm/llm_test.go` and verify `go test ./internal/llm/...` passes.

## 2. Frontend i18n Registry, Lazy Loaders, and CLDR Parity Checker

- [x] 2.1 Update `web/src/i18n/languages.ts` to list all 18 `SUPPORTED_LANGUAGES` in the same order as Go and mirror the exact BCP-47 regional/script/alias normalization rules; update `web/src/i18n/index.ts` to register lazy dynamic imports for all 17 non-English locales.
- [x] 2.2 Upgrade `web/scripts/i18n/check.ts` to validate all 17 non-English catalogs against `en.json` using `new Intl.PluralRules(locale).resolvedOptions().pluralCategories` for plural base keys (requiring every CLDR plural category and rejecting stray/missing/empty keys and placeholder mismatches).
- [x] 2.3 Update `web/src/components/LanguageContext.test.tsx` to replace the `"ja-JP"` unsupported-language sentinel with a genuinely unsupported tag (e.g., `"vi-VN"`) and add unit tests covering `pt-BR`, `zh-CN`, `zh-TW`, `nb` (`no`/`nn`), and representative new locales; verify `cd web && npx vitest run src/components/LanguageContext.test.tsx` passes.

## 3. Domain Glossary and Existing Romance Plural Alignment

- [x] 3.1 Extend `web/src/locales/glossary.md` with register/conciseness guidelines and canonical domain terminology for all 13 new languages (`it`, `pt-BR`, `pl`, `sv`, `nb`, `da`, `fi`, `cs`, `ja`, `zh-CN`, `zh-TW`, `ko`, `tr`) and confirm no untranslated technical terms or brand casing rules conflict.
- [x] 3.2 Add the 31 CLDR `_many` plural entries to existing `web/src/locales/fr.json` and `web/src/locales/es.json` so both satisfy `Intl.PluralRules` parity checks cleanly, keeping placeholder tokens identical to `en.json`.

## 4. Generate and QA-Verify New Locale Catalogs

- [x] 4.1 Generate Romance and Nordic catalogs (`it.json`, `pt-BR.json`, `sv.json`, `nb.json`, `da.json`, `fi.json`) in `web/src/locales/` following `glossary.md` (including `_many` for `it`/`pt-BR`) and verify each JSON parses with full parity via `make i18n-check` (once remaining stubs/locales are checked or per-batch target).
- [x] 4.2 Generate Slavic and Turkish catalogs (`pl.json`, `cs.json`, `tr.json`) in `web/src/locales/` following `glossary.md` (including `_one`/`_few`/`_many`/`_other` CLDR plural forms for `pl` and `cs`) and confirm valid JSON and placeholder parity.
- [x] 4.3 Generate CJK catalogs (`ja.json`, `zh-CN.json`, `zh-TW.json`, `ko.json`) in `web/src/locales/` following `glossary.md` (using `_other` for plural bases and keeping Simplified vs. Traditional Chinese terminology distinct) and verify `make i18n-check` exits 0 across all 18 locales.
- [x] 4.4 Run a consistency and mobile-conciseness QA pass across the 13 new catalogs (and spot-check `de`, `fr`, `es`, `nl` against the updated glossary), confirming lowercase `itemized` wordmark usage, preserved acronyms/env vars/placeholders, and concise button/tab/badge labels; re-run `make i18n-check` to verify status 0.

## 5. Documentation and Integration Verification

- [x] 5.1 Update `docs/api.md` (and any other documentation mentioning the 5-language list) to reflect the 18 supported locales, canonical BCP-47 regional/alias normalization, and `pt-BR`/`zh-CN`/`zh-TW`/`nb` OpenFoodFacts mapping, keeping lowercase `itemized` outside sentence starts and adhering to user-guide word limits and front matter rules for any `docs/` files edited.
- [x] 5.2 Run full verification: `go test ./...`, `go vet ./...`, `gopls check` on modified/all Go files, `make i18n-check`, `cd web && npm test`, `make docs-build` (without regenerating screenshots), `make docs-check`, and `make build` (rebuilding `web/dist` and `./itemized`).

## 6. Changelog Fragment

- [x] 6.1 Add `changelog.d/Added/expand-ui-translations.md` following `.agents/rules/changelog.md` summarizing the 13 added languages and canonical BCP-47 normalization, and verify `make release-check` passes.

## Workflow follow-up

- Archive the change with `/openspec-archive-change` after implementation and review pass.
