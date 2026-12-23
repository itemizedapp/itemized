# Design

## Context

See [proposal.md](proposal.md) for motivation and `specs/` for behavioral requirements. Existing components:

- `s.resolveDefaultLanguage(ctx).Language` (`internal/api/language.go`) already resolves the authoritative household default (`DEFAULT_LANGUAGE` env > `settings.default_language`), returning one of `en`, `de`, `fr`, `es`, `nl`, or `""` (`auto`).
- `upc.Client.Lookup` (`internal/upc/upc.go`) parses `product_name`, `generic_name`, `brands`, `quantity`, `categories`, and `product_type` from Open Facts responses.
- `llm.Classifier` (`internal/llm/llm.go`, `internal/llm/receipt.go`) builds prompts for `ClassifyWithContext`, `ReclassifyNames`, and `ParseReceipt`, called from `internal/api/workflows.go`, `internal/api/catalog.go`, and `internal/api/receipt.go`.

## Goals / Non-Goals

**Goals:**
- Keep shared household catalog naming coherent by using only household `default_language` (never `users.language`).
- Improve OpenFoodFacts hit quality and European receipt unit/decimal parsing for all Tier 1 locales with minimal, backward-compatible Go changes.
- Keep `auto` (`""`) mode safe by explicitly preventing unwanted translation into English.

**Non-Goals:**
- Automatically translating existing catalog products or categories.
- Adding per-user LLM language overrides or custom prompt editors.
- Schema migrations, new environment variables, or structural/API changes (only the UI selector label text changes to **Household Language**).

## Decisions

### 1. Household-only language wiring in `internal/api`
- Call `s.resolveDefaultLanguage(ctx).Language` in:
  - `handleUPCLookup` (`internal/api/workflows.go`) → `s.UPC.LookupWithLanguage(r.Context(), req.Barcode, lang)`
  - `handleUPCClassify` (`internal/api/workflows.go`) → `ClassifyContext{..., Language: lang}`
  - `handleReclassifySuggest` (`internal/api/catalog.go`) → `s.LLM.ReclassifyNamesWithLanguage(ctx, cfg, inputs, candidates, prefixes, lang)`
  - `loadReceiptInput` (`internal/api/receipt.go`) → `ReceiptParseInput{..., Language: lang}`
- **Alternative considered**: Falling back to requesting user's `users.language` when `default_language` is `auto`. Rejected to keep catalog naming strictly household-scoped and avoid silent fragmentation between household members.

### 2. Backward-compatible localized OpenFoodFacts extraction (`internal/upc/upc.go`)
- Add `LookupWithLanguage(ctx, barcode, lang string) (*LookupResult, error)`; keep `Lookup(ctx, barcode)` delegating to `LookupWithLanguage(ctx, barcode, "")`.
- Decode `product` into both typed fields and a raw `map[string]any` (via `json.RawMessage`).
- Normalize `lang` via `domain.NormalizeLanguageCode(lang)`. If valid, look up `product_name_<lang>` before `product_name`, and `generic_name_<lang>` before `generic_name` (falling back to `categories`). Ignore blank/whitespace-only localized strings.
- Keeps existing brand-prefixing logic and redirect security policy completely intact.

### 3. Language-aware naming prompts (`internal/llm/llm.go`)
- Add `Language string \`json:"language,omitempty"\`` to `ClassifyContext`.
- Add `ReclassifyNamesWithLanguage(ctx, cfg, items, existingProducts, commonPrefixes, language)` and delegate `ReclassifyNames` with `""`.
- Replace hardcoded English-only `namingConventionRules` usage with `buildNamingConventionRules(lang string)`:
  - Shared structural rules stay identical (comma-inverted `Item`, `Item, Variety`, `Item, Variety, Detail`, no brands/sizes/department prefixes, preserve dish/product-type noun, plural for countable / singular for mass nouns, mirror household prefixes).
  - For `en` (explicit): keep English Title Case rules and existing English examples.
  - For `de`, `fr`, `es`, `nl`: instruct output in `<Language Name> (<code>)`, use natural capitalization for that language (avoiding forced English Title Case), and supply 3 concise localized examples:
    - `de`: `"Äpfel, Gala"`, `"Milch, Voll"`, `"Senf, Dijon"`
    - `fr`: `"Pommes, Gala"`, `"Lait, entier"`, `"Moutarde, Dijon"`
    - `es`: `"Manzanas, Gala"`, `"Leche, entera"`, `"Mostaza, Dijon"`
    - `nl`: `"Appels, Gala"`, `"Melk, vol"`, `"Mosterd, Dijon"`
  - For `""` (`auto`): explicitly instruct matching the language of `existing_products` and `categories` (or the input title / `current_name` when the catalog is empty), using natural capitalization for that language, and never translating names into English.

### 4. Receipt parsing i18n (`internal/llm/receipt.go`)
- Add `Language string \`json:"language,omitempty"\`` to `ReceiptParseInput`.
- In `buildReceiptPrompt`:
  - Include a `Household language: <Name (code)>` line when `input.Language` normalizes to a Tier 1 code.
  - Add a concise rule noting that non-English receipts may use European comma decimals (`10,99` → `1099` minor units, `1,44 kg` → `measurement_value: 1.44`) and trailing-minus rebates, while JSON numbers must stay standard dot floats and prices/discounts non-negative minor-unit integers.
- In `parseFlexibleFloat` (`internal/llm/llm.go`):
  - When parsing a string value, if `strconv.ParseFloat` fails and the trimmed string contains zero `.` and exactly one `,`, retry `strconv.ParseFloat` after replacing `,` with `.`. (Avoids breaking thousand-separated strings like `"1,234.56"` or `"1,000,000"`.)
- In `normalizeReceiptMeasurementUnit` (`internal/llm/receipt.go`):
  - Strip trailing periods from tokens (so `"stk."`, `"st."`, `"ud."`, `"uds."`, `"gr."` match cleanly) and expand `receiptMeasurementUnitAliases` with common Tier 1 abbreviations for `ct`, `g`, `kg`, `mg`, `ml`, `l`, `cm`, `m`.

### 5. UI label alignment ("Household Language")
- Relabel the Instance Configuration selector from **Default Language** to **Household Language** to match **Household Timezone** and clearly convey that it governs shared household catalog naming, OpenFoodFacts lookup, and receipt matching (not just the UI fallback).
- Update only the string value of `settings.general.defaultLanguage` across all 5 Tier 1 locale files:
  - `en`: `"Household Language"`
  - `de`: `"Haushaltssprache"`
  - `fr`: `"Langue du foyer"`
  - `es`: `"Idioma del hogar"`
  - `nl`: `"Huishoudtaal"`
- Keep the JSON key (`settings.general.defaultLanguage`), API field (`default_language`), and environment variable (`DEFAULT_LANGUAGE`) unchanged to preserve backward compatibility.
- Update `web/src/pages/SettingsPage.test.tsx` combobox queries from `"Default Language"` to `"Household Language"`.

## Risks / Trade-offs

- **OpenFoodFacts sparse/blank localized fields** → Trimmed non-empty check with automatic fallback to `product_name` / `generic_name`.
- **Small local models ignoring `auto` language preservation** → Placing the language rule prominently in the prompt and supplying concrete localized examples when `default_language` is set minimizes drift.
- **Ambiguous `"1,000"` string in `parseFlexibleFloat`** → Unambiguous rule (single comma, no dot) is applied only to measurement/quantity/confidence float fields (`parseFlexibleFloat`), never integer minor-unit prices (`parseFlexibleInt64`).
