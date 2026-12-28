# Design

## Context

See `proposal.md` - Why for motivation. Today `itemized` supports 5 locales (`en`, `de`, `fr`, `es`, `nl`) with:

- `internal/domain/language.go` and `web/src/i18n/languages.ts` normalizing tags by splitting on `-` and taking only the primary subtag.
- `internal/api/server.go` returning hardcoded `"en, de, fr, es, nl"` validation errors.
- `internal/upc/upc.go` building OpenFoodFacts field keys directly from the normalized code (`product_name_<lang>` / `generic_name_<lang>`).
- `internal/llm/llm.go` switching over the 5 codes in `languageDisplayName` and `buildNamingConventionRules`.
- `web/src/i18n/index.ts` lazily loading `de`, `fr`, `es`, `nl` while bundling `en` synchronously.
- `web/scripts/i18n/check.ts` enforcing exact key presence for every `en.json` key (including `_one`), while allowing extra CLDR plural variants whose base exists in `en.json`.
- `web/src/locales/en.json` containing 1,861 keys (6,821 words), including 31 plural key pairs (`_one` / `_other`, 62 keys).

## Goals / Non-Goals

**Goals:**
- Support 18 canonical LTR locales end to end across React UI, `Intl` formatting, Go API validation, OpenFoodFacts lookup, and LLM product naming.
- Preserve exact BCP-47 regional/script identity for `pt-BR`, `zh-CN`, and `zh-TW`, and unify Norwegian variants under `nb`.
- Keep `check.ts` aligned with runtime `i18next` v4 CLDR plural resolution via `Intl.PluralRules`.
- Keep future translation work consistent through an expanded `web/src/locales/glossary.md` created before generating new JSON catalogs.

**Non-Goals:**
- Right-to-left (`he`, `ar`) layout support or `dir="rtl"` CSS mirroring.
- Splitting `pt-PT` out from `pt-BR` or adding `en-GB`.
- External runtime custom locale directory mounts or database-stored translations.
- Localizing offline Help/docs, Go API error strings, push notification digests, label templates, or demo seed data.

## Decisions

### 1. Canonical 18-locale roster and display order

Both `domain.SupportedLanguages` (Go) and `SUPPORTED_LANGUAGES` (TypeScript) SHALL list these 18 codes in the same order:

| Code | Native Name | Region / Script | `Intl.PluralRules` Categories (Node ICU) |
| --- | --- | --- | --- |
| `en` | English | Default / fallback | `one`, `other` |
| `de` | Deutsch | Existing | `one`, `other` |
| `fr` | Français | Existing | `one`, `many`, `other` |
| `es` | Español | Existing | `one`, `many`, `other` |
| `nl` | Nederlands | Existing | `one`, `other` |
| `it` | Italiano | Europe | `one`, `many`, `other` |
| `pt-BR` | Português (Brasil) | Americas / Lusophone | `one`, `many`, `other` |
| `pl` | Polski | Europe (Slavic) | `one`, `few`, `many`, `other` |
| `sv` | Svenska | Nordic | `one`, `other` |
| `nb` | Norsk bokmål | Nordic | `one`, `other` |
| `da` | Dansk | Nordic | `one`, `other` |
| `fi` | Suomi | Nordic | `one`, `other` |
| `cs` | Čeština | Europe (Slavic) | `one`, `few`, `many`, `other` |
| `ja` | 日本語 | East Asia (CJK) | `other` |
| `zh-CN` | 简体中文 | East Asia (Simplified) | `other` |
| `zh-TW` | 繁體中文 | East Asia (Traditional) | `other` |
| `ko` | 한국어 | East Asia (CJK) | `other` |
| `tr` | Türkçe | Eurasia | `one`, `other` |

*Alternative considered:* Pure 2-letter drop-in (`pt`, `zh`, `no`). Rejected because Simplified vs. Traditional Chinese cannot share one script cleanly, `pt-BR` vs. `pt-PT` diverges noticeably in everyday UI vocabulary, and CLDR/`Intl` standardize Norwegian Bokmål as `nb`.

### 2. Shared deterministic BCP-47 normalization algorithm

Go (`internal/domain/language.go`) and TypeScript (`web/src/i18n/languages.ts`) SHALL implement identical matching rules:

1. Trim whitespace, lowercase, and replace `_` with `-`.
2. Split into subtags on `-`; return unsupported/null if empty.
3. Apply explicit regional/script/alias rules on the normalized tag before falling back to the primary subtag:
   - **Traditional Chinese (`zh-TW`):** exact or prefix match for `zh-tw`, `zh-hk`, `zh-mo`, `zh-hant` (e.g., `zh-Hant`, `zh-Hant-TW`, `zh-Hant-HK`).
   - **Simplified Chinese (`zh-CN`):** `zh` alone, `zh-cn`, `zh-sg`, `zh-hans`, or any other `zh-*` tag not matched above.
   - **Portuguese (`pt-BR`):** `pt` alone, `pt-br`, `pt-pt`, or any `pt-*` tag.
   - **Norwegian (`nb`):** `nb`, `no`, `nn`, or any `nb-*` / `no-*` / `nn-*` tag.
4. Otherwise, match the primary subtag against the 14 standard 2-letter codes (`en`, `de`, `fr`, `es`, `nl`, `it`, `pl`, `sv`, `da`, `fi`, `cs`, `ja`, `ko`, `tr`).
5. Return the canonical-cased code (`pt-BR`, `zh-CN`, `zh-TW`, or lowercase 2-letter code).

`internal/api/server.go` lines 1190 and 1509 will construct `422` error messages from `strings.Join(domain.SupportedLanguages, ", ")` so messages cannot drift.

*Alternative considered:* Sharing a JSON config file loaded by both Go and TS. Rejected as unnecessary build complexity for an 18-entry table backed by mirroring unit tests in both languages.

### 3. CLDR-aware plural parity validation in `web/scripts/i18n/check.ts`

Today `check.ts` demands every literal key from `en.json` exist in every target locale, which would force bogus `_one` keys into no-plural CJK locales (`ja`, `zh-CN`, `zh-TW`, `ko`) and would not catch missing `_few`/`_many` keys in `pl` or `cs`.

Updated validation rules:
- Identify plural bases in `en.json` (any key ending in `_zero`, `_one`, `_two`, `_few`, `_many`, or `_other` whose sibling base is shared by plural keys).
- For **non-plural keys**: require an exact 1:1 key match against `en.json` (no missing keys, no stray keys).
- For **plural base keys**: compute `const requiredCategories = new Intl.PluralRules(locale).resolvedOptions().pluralCategories` and require `<base>_<cat>` to exist and be non-empty for every required category. Reject stray keys whose base does not exist in `en.json`, and allow only valid CLDR plural suffixes for that base.
- Check `{{placeholder}}` parity for every present plural variant against the representative `en.json` key for that base.

**Note on Romance `_many`:** Node ICU's `Intl.PluralRules` returns `["one", "many", "other"]` for `fr`, `es`, `it`, and `pt-BR` (CLDR uses `many` for million-scale nouns such as `1 000 000 d'articles`). Existing `fr.json` and `es.json` currently contain only `_one` and `_other` for all 62 plural entries (31 bases). During implementation, add the 31 `_many` entries to `fr.json`, `es.json`, `it.json`, and `pt-BR.json` (using natural phrasing or matching `_other`) so `check.ts` stays strictly aligned with `Intl.PluralRules` with zero locale-specific exceptions.

*Alternative considered:* Hardcoding plural suffix overrides in `check.ts` or copying `_one` into CJK files. Rejected because `Intl.PluralRules` directly mirrors `i18next` v4 runtime resolution.

### 4. OpenFoodFacts localized field mapping (`internal/upc/upc.go`)

Add a small helper `domain.PrimaryLanguageSubtag(code string) string` (or handle mapping inside `internal/upc/upc.go`) so OpenFoodFacts lookups query valid ISO 639-1 keys:
- `pt-BR` -> `pt` (`product_name_pt`, `generic_name_pt`)
- `zh-CN` / `zh-TW` -> `zh` (`product_name_zh`, `generic_name_zh`)
- `nb` -> check `product_name_nb` first, then `product_name_no`, before falling back to `product_name` (same precedence for `generic_name_nb` -> `generic_name_no` -> `generic_name` -> `categories`).
- All other supported codes use their 2-letter code directly (`it`, `pl`, `sv`, `da`, `fi`, `cs`, `ja`, `ko`, `tr`, plus existing `en`, `de`, `fr`, `es`, `nl`).

### 5. Household-language LLM naming rules (`internal/llm/llm.go`)

Expand `languageDisplayName` to recognize all 18 canonical codes and expand `buildNamingConventionRules` with concise language-specific rules and 2–3 realistic comma-inverted grocery examples per locale:
- Latin-script languages (`it`, `pt-BR`, `pl`, `sv`, `nb`, `da`, `fi`, `cs`, `tr`): specify natural noun/adjective capitalization (avoid forcing English Title Case).
- CJK languages (`ja`, `zh-CN`, `zh-TW`, `ko`): omit capitalization instructions, specify the appropriate script (Japanese, Simplified Chinese, Traditional Chinese, Hangul), and provide natural comma-inverted examples preserving the generic item/dish noun first.

### 6. Glossary-first translation workflow

Extend `web/src/locales/glossary.md` with columns/rules for all 13 new languages (register, button conciseness, and all core domain terms) *before* generating the 13 locale JSON files. Generate catalogs in logical batches (Romance/Nordics, Slavic/Turkish, CJK), running `make i18n-check` after each batch, then run a dedicated consistency/conciseness QA pass verifying glossary alignment, untranslated technical tokens (`itemized`, `DEFAULT_LANGUAGE`, `UPC`, `EAN`, `QR`, `ZPL`, `TSPL`, `IPP`, `CUPS`, `OIDC`, `SSO`, `PWA`, `API`), and placeholder integrity.

### 7. Test sentinel updates

`web/src/components/LanguageContext.test.tsx` (lines 33 and 46) currently uses `"ja-JP"` to assert unsupported-language behavior. Update those assertions to a genuinely unsupported tag (e.g., `"vi-VN"` or `"zz-ZZ"`) and add coverage for `pt-BR`, `zh-CN`, `zh-TW`, `nb` aliasing `no`/`nn`, `it`, `pl`, `sv`, `da`, `fi`, `cs`, `ja`, `ko`, and `tr`.

## Risks / Trade-offs

- **Day-2 maintenance tax across 18 catalogs** -> Every future PR adding UI strings must update all 17 non-English catalogs to pass `make i18n-check`. Mitigated by keeping the roster at 18 high-impact locales, maintaining `glossary.md` for consistent LLM passes, and keeping `check.ts` fast and strict.
- **Label wrapping/overflow in compact mobile UI** -> Longer words (especially Finnish, Polish, German) or CJK line-breaking can clip tabs/badges. Mitigated by instructing concise imperatives/nouns in `glossary.md` and conducting a length/QA pass during implementation.
- **Norwegian `nb` vs. `no` ecosystem split** -> Browsers, servers, and OpenFoodFacts vary between `nb`, `no`, and `nn`. Mitigated by normalizing all Norwegian tags to `nb` while trying both `*_nb` and `*_no` in OpenFoodFacts lookups.
- **Binary size growth** -> Adding 13 ~100 KB catalogs adds ~1.3 MB uncompressed (~350 KB gzipped) to the embedded Go binary. Acceptable because Vite splits each locale into a lazy-loaded chunk fetched only when active.

## Migration Plan

No database schema migration or data backfill is required. Existing `users.language` and `settings.default_language` values (`""`, `en`, `de`, `fr`, `es`, `nl`) remain valid as stored. Rolling back simply reverts the binary; any user or household newly set to one of the 13 added codes would fall back to English on an older build.
