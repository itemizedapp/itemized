# Tasks

## 1. OpenFoodFacts Localized Lookup

- [x] 1.1 Add `LookupWithLanguage(ctx, barcode, lang)` to `internal/upc/upc.go` (delegating `Lookup` with `""`) that normalizes `lang` via `domain.NormalizeLanguageCode` and prefers non-empty `product_name_<lang>` and `generic_name_<lang>` fields before falling back to `product_name` / `generic_name` / `categories`. Add unit tests in `internal/upc/` covering localized preference, blank/missing fallback, and empty/unsupported language; verify `go test ./internal/upc/...` passes.
- [x] 1.2 Wire `handleUPCLookup` in `internal/api/workflows.go` to pass `s.resolveDefaultLanguage(r.Context()).Language` (never `users.language`) to `s.UPC.LookupWithLanguage`, and add an API test verifying household `default_language` is honored while per-user `users.language` is ignored; verify `go test ./internal/api/...` passes.

## 2. Household-Language LLM Naming & Reclassification

- [x] 2.1 Add `Language string` to `llm.ClassifyContext`, add `ReclassifyNamesWithLanguage` (delegating `ReclassifyNames` with `""`), and replace the English-only naming block in `internal/llm/llm.go` with `buildNamingConventionRules(lang)` supporting explicit Tier 1 languages (`en`, `de`, `fr`, `es`, `nl`) with natural capitalization and localized examples plus `auto` (`""`) preserving the language of `existing_products`/`categories` or the input title. Add unit tests in `internal/llm/` verifying prompt text for `de`, `fr`, `es`, `nl`, `en`, and `auto`; verify `go test ./internal/llm/...` passes.
- [x] 2.2 Wire `handleUPCClassify` (`internal/api/workflows.go`) and `handleReclassifySuggest` (`internal/api/catalog.go`) to pass `s.resolveDefaultLanguage(ctx).Language` (never `users.language`), and add API tests confirming household `default_language` is forwarded even when the authenticated user has a different `users.language`; verify `go test ./internal/api/...` passes.

## 3. Multilingual Receipt Parsing

- [x] 3.1 Add `Language string` to `llm.ReceiptParseInput`, update `buildReceiptPrompt` in `internal/llm/receipt.go` with optional `Household language:` line and European comma-decimal guidance (`10,99` → `1099`, `1,44 kg` → `1.44`), update `parseFlexibleFloat` in `internal/llm/llm.go` to accept unambiguous comma-decimal strings (single `,`, zero `.`), and expand `receiptMeasurementUnitAliases` / `normalizeReceiptMeasurementUnit` (stripping trailing periods) with Tier 1 unit abbreviations (`stk`, `st`, `stück`, `stck`, `stuks`, `stuk`, `pce`, `pc`, `pièce`, `ud`, `uds`, `unidad`, `gramm`, `gramo`, `kilogramm`, `kilogramo`, `kilo`, `litro`, etc.). Add unit tests in `internal/llm/` covering prompts, comma-decimal parsing (and rejecting ambiguous `"1,234.56"`/`"1,2,3"`), and Tier 1 unit normalization; verify `go test ./internal/llm/...` passes.
- [x] 3.2 Wire `loadReceiptInput` in `internal/api/receipt.go` to set `Language: s.resolveDefaultLanguage(ctx).Language` and verify receipt API tests pass via `go test ./internal/api/...`.

## 4. UI Label Alignment ("Household Language")

- [x] 4.1 Update `settings.general.defaultLanguage` across all 5 Tier 1 locale files (`web/src/locales/en.json`: `"Household Language"`, `de.json`: `"Haushaltssprache"`, `fr.json`: `"Langue du foyer"`, `es.json`: `"Idioma del hogar"`, `nl.json`: `"Huishoudtaal"`), keeping the JSON key, `default_language`, and `DEFAULT_LANGUAGE` unchanged, and update `web/src/pages/SettingsPage.test.tsx` combobox queries to `"Household Language"`. Verify `cd web && npm run i18n:check && npm test` passes.

## 5. Documentation

- [x] 5.1 Update `docs/configure/upc-and-ai.md`, `docs/configure/settings.md`, and `docs/self-hosting/configuration.md` to refer consistently to **Household Language** (keeping `DEFAULT_LANGUAGE` / `default_language`) and explain how OpenFoodFacts lookup, LLM naming/reclassification, and receipt parsing follow it (preserving catalog/input language when set to **Auto**). Keep `audience: user` guides under 600 words with leading screenshots, lowercase `itemized` outside sentence starts, and existing `capabilities:` / `screens:` front matter; verify `make docs-build && make docs-check` passes.

## 6. Integration Verification

- [x] 6.1 Run `go test ./...`, `go vet ./...`, `gopls check` on all modified/added Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), `cd web && npm run i18n:check && npm test`, `make docs-build` (without regenerating screenshots), `make docs-check`, and `make build` (rebuilding `web/dist` and `./itemized`), fixing any reported diagnostics or failures.

## 7. Changelog

- [x] 7.1 Update `changelog.d/Added/llm-household-language.md` following `.agents/rules/changelog.md` to reference **Household Language** alongside household-language OpenFoodFacts lookup, LLM product naming/reclassification, and multilingual receipt parsing (no SQLite migration or new env vars required), and verify `make release-check` passes.
