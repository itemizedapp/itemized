# Proposal

## Why

Non-English households using itemized's Tier 1 UI localization still receive default-language OpenFoodFacts product titles, English-biased LLM product names and reclassification suggestions, and English-only receipt unit parsing (GitHub issue #86). Aligning OpenFoodFacts lookup, LLM naming, and receipt parsing strictly to the household's configured `default_language` produces native, consistent catalog names and more reliable European receipt matching without fragmenting shared household inventory across per-user languages.

## What Changes

- **Household-only language resolution**:
  - `handleUPCLookup`, `handleUPCClassify`, `handleReclassifySuggest`, and `loadReceiptInput` pass only the household's resolved `default_language` (`DEFAULT_LANGUAGE` env > admin `settings.default_language`), never individual `users.language`.
- **Localized OpenFoodFacts lookup (`internal/upc`)**:
  - Add `LookupWithLanguage(ctx, barcode, lang)` (keeping `Lookup` delegating with `""`). When a Tier 1 `default_language` is set, prefer `product_name_<lang>` and `generic_name_<lang>` over generic `product_name` / `generic_name`, falling back cleanly when absent.
- **Household-language LLM classification & bulk reclassification (`internal/llm/llm.go`)**:
  - Add `Language` to `ClassifyContext` and add `ReclassifyNamesWithLanguage` (keeping `ReclassifyNames` delegating with `""`).
  - When `default_language` is set (`en`, `de`, `fr`, `es`, `nl`), instruct the model to output standardized comma-inverted generic names (`Base Item`, `Base Item, Variety`, `Base Item, Variety, Detail`) in that language with natural per-language capitalization and concise localized examples.
  - When `default_language` is unset (`auto`), instruct the model to match the language of `existing_products` and `categories` (or the input product title / `current_name` when the catalog is empty) instead of translating into English.
- **Multilingual receipt parsing (`internal/llm/receipt.go`)**:
  - Add `Language` to `ReceiptParseInput` and instruct vision models on non-English receipts and European comma decimals (`10,99`, `1,44 kg`) while keeping JSON output in minor-unit integers and standard dot floats.
  - Update `parseFlexibleFloat` to parse unambiguous comma-decimal strings (single comma, no dot, e.g., `"1,44"` → `1.44`).
  - Expand `receiptMeasurementUnitAliases` (stripping trailing periods on short unit tokens) to cover common Tier 1 European receipt abbreviations (`Stk`, `St`, `Stück`, `Stck`, `stuks`, `stuk`, `pce`, `pc`, `pièce`, `ud`, `uds`, `unidad`, `Gramm`, `Kilogramm`, `Kilo`, `Litro`, etc.).
- **UI label alignment ("Household Language")**:
  - Relabel **Settings → Admin → General** Instance Configuration's **Default Language** selector to **Household Language** across all 5 Tier 1 locales (`en`: `"Household Language"`, `de`: `"Haushaltssprache"`, `fr`: `"Langue du foyer"`, `es`: `"Idioma del hogar"`, `nl`: `"Huishoudtaal"`), matching **Household Timezone**. Keep the API field `default_language`, environment variable `DEFAULT_LANGUAGE`, and JSON translation key `settings.general.defaultLanguage` unchanged.
- **Documentation & changelog**:
  - Update `docs/configure/upc-and-ai.md`, `docs/configure/settings.md`, and `docs/self-hosting/configuration.md` to refer consistently to **Household Language** and explain how OpenFoodFacts lookup, LLM naming, and receipt parsing follow it (preserving catalog/input language on **Auto**).
  - Add `changelog.d/Added/llm-household-language.md` following `.agents/rules/changelog.md`.

## Capabilities

### New Capabilities
*(none)*

### Modified Capabilities
- `upc-and-classification`: Adds household-language localized OpenFoodFacts lookup and household-language-aware LLM product naming/reclassification (including `auto` catalog/input language preservation and ignoring per-user `users.language`).
- `receipt-price-scanning`: Adds household language and comma-decimal prompt guidance, unambiguous comma-decimal string parsing, and Tier 1 receipt unit aliases.
- `web-ui`: Relabels the Admin General Settings **Default Language** selector to **Household Language** across all 5 Tier 1 locales (keeping `default_language`, `DEFAULT_LANGUAGE`, and `settings.general.defaultLanguage` unchanged).
- `documentation`: Updates `docs/configure/upc-and-ai.md`, `docs/configure/settings.md`, and `docs/self-hosting/configuration.md` to refer consistently to **Household Language** and document how it drives OpenFoodFacts lookup, LLM naming, and receipt matching.

## Impact

- **Backend**: `internal/upc/upc.go` (+ `upc_test.go`), `internal/llm/llm.go`, `internal/llm/receipt.go` (+ unit tests), `internal/api/workflows.go`, `internal/api/catalog.go`, `internal/api/receipt.go` (+ API tests).
- **Frontend & Locales**: `web/src/locales/{en,de,fr,es,nl}.json` (`settings.general.defaultLanguage` label text only) and `web/src/pages/SettingsPage.test.tsx`.
- **Database / Env**: No SQLite migrations and no new environment variables.
- **Documentation & Changelog**: `docs/configure/upc-and-ai.md`, `docs/configure/settings.md`, `docs/self-hosting/configuration.md` (rebuilt via `make docs-build` without regenerating screenshots), and `changelog.d/Added/llm-household-language.md`.
