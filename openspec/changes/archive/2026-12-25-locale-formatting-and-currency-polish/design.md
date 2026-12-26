# Design

## Context

See `proposal.md` - Why for motivation. With 18 UI locales now supported, a quick audit identified four small, high-leverage gaps:

- `internal/domain/price.go` and `web/src/utils/currency.ts` support 17 ISO-4217 currencies and omit `PLN`, `CZK`, `CNY`, `TWD`, and `TRY`; dropdown labels are hardcoded in English (`"USD ($) — US Dollar"`).
- `PriceHistorySection.tsx` (line 342), `LabelPrintingPanel.tsx` (lines 917–918, 1023–1030, 1048–1049), and `CustomFieldsInputs.tsx` (lines 143, 147) still call `.toFixed(1)` directly instead of `formatDecimalNumber`.
- `StoreSelect.tsx` (line 42), `HierarchySelect.tsx` (lines 38, 151, 162), `TaxonomyPages.tsx` (line 699), and `GeneralSettingsPanel.tsx` (line 93) pass `undefined` (or omit the locale argument) in `localeCompare`.
- `ApiTokensPanel.tsx` (lines 257–260) and `NotificationsCard.tsx` (lines 383–386) call `.slice(0, 10)` on UTC RFC3339 timestamps (`created_at`, `last_used_at`, `expires_at`), shifting dates forward by one day for users in negative UTC offsets during the evening.

## Goals / Non-Goals

**Goals:**
- Support `PLN`, `CZK`, `CNY`, `TWD`, and `TRY` end to end as 2-decimal ISO-4217 currencies.
- Localize currency dropdown labels automatically with zero new translation keys using `Intl.DisplayNames`.
- Route all user-visible decimal displays identified above through `formatDecimalNumber`.
- Collate dropdown/list sorters using the active UI locale (`resolvedLanguage` / `resolveActiveLocale()`).
- Convert RFC3339 UTC timestamps to local calendar `YYYY-MM-DD` while leaving date-only `YYYY-MM-DD` strings unchanged.

**Non-Goals:**
- Replacing the unambiguous `YYYY-MM-DD` date display convention with regional date patterns (`DD/MM/YYYY` vs `MM/DD/YYYY`).
- Adding a configurable label `date_format` picker UI.
- Embedding CJK TrueType fonts for the label rasterizer (`internal/printer/fonts`).
- Changing numeric internal state conversions (e.g., `Number((pWidthMM / 25.4).toFixed(2))`).

## Decisions

### 1. Expand `SupportedCurrencies` (17 → 22) + `formatCurrencyOptionLabel`

- Add `"PLN": 2`, `"CZK": 2`, `"CNY": 2`, `"TWD": 2`, and `"TRY": 2` to `internal/domain/price.go` (`SupportedCurrencies`).
- Add matching entries to `SUPPORTED_CURRENCIES` in `web/src/utils/currency.ts` with fallback English labels:
  - `PLN`: `"PLN (zł) — Polish Zloty"`
  - `CZK`: `"CZK (Kč) — Czech Koruna"`
  - `CNY`: `"CNY (¥) — Chinese Yuan"`
  - `TWD`: `"TWD (NT$) — New Taiwan Dollar"`
  - `TRY`: `"TRY (₺) — Turkish Lira"`
- Add `formatCurrencyOptionLabel(option: CurrencyOption, locale?: string): string`:
  - Extract the prefix before `" — "` (e.g., `"EUR (€)"`, `"PLN (zł)"`, `"CHF"`).
  - Resolve the display name using a cached `new Intl.DisplayNames([resolvedLocale], { type: "currency" }).of(option.code)` wrapped in a `try/catch` (returning `option.label` if `Intl.DisplayNames` is unavailable or returns empty/unchanged errors).
  - Combine as `${prefix} — ${localizedName}`.
- Render `formatCurrencyOptionLabel(c, resolvedLanguage)` inside `GeneralSettingsPanel.tsx`.

*Alternative considered:* Adding 22 currency name keys across 18 locale JSON files (396 strings). Rejected because browsers and Node already ship CLDR currency names natively via `Intl.DisplayNames`.

### 2. Replace raw `.toFixed(1)` displays with `formatDecimalNumber`

- `PriceHistorySection.tsx`: keep integers clean (`Number.isInteger(absPct) ? String(absPct) : formatDecimalNumber(absPct, { minimumFractionDigits: 1, maximumFractionDigits: 1 })`).
- `LabelPrintingPanel.tsx`: replace `.toFixed(1)` on rendered `label_width_mm`/`label_height_mm` and `previewDimensions.width_mm`/`height_mm` interpolations with `formatDecimalNumber(val, { minimumFractionDigits: 1, maximumFractionDigits: 1 })`.
- `CustomFieldsInputs.tsx`: in `formatFileSizeLimit`, replace `mb.toFixed(1)` and `kb.toFixed(1)` with `formatDecimalNumber(..., { minimumFractionDigits: 1, maximumFractionDigits: 1 })`.

### 3. Active-locale `localeCompare` collation

- Pass `resolveActiveLocale()` (from `web/src/utils/numberFormat.ts`) or `resolvedLanguage` (from `useLanguage()` where already in scope, e.g., `GeneralSettingsPanel.tsx`) to `.localeCompare(b, locale, { sensitivity: "base" })` in:
  - `StoreSelect.tsx` (line 42)
  - `HierarchySelect.tsx` (lines 38, 151, 162)
  - `TaxonomyPages.tsx` (line 699)
  - `GeneralSettingsPanel.tsx` (line 93 — timezone options)
- Note: ensure React `useMemo` hooks that sort include the active locale in their dependency array so changing language re-sorts immediately.

### 4. Local calendar date formatting (`formatLocalDateISO`)

- Add `formatLocalDateISO(isoTimestamp: string): string` to `web/src/utils/dueDate.ts` beside `localTodayISO()`:
  - Trim input; if empty, return `""`.
  - If input matches `/^\d{4}-\d{2}-\d{2}$/` (date-only string with no time component), return it unchanged so pure calendar dates never shift across timezones.
  - Otherwise parse `const d = new Date(trimmed)`; if `Number.isNaN(d.getTime())`, return `trimmed.slice(0, 10)`.
  - Return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`.
- Replace `.slice(0, 10)` on `created_at`, `last_used_at`, and `expires_at` in `ApiTokensPanel.tsx` and `NotificationsCard.tsx` with `formatLocalDateISO(...)`.

## Risks / Trade-offs

- **Old runtime lacking `Intl.DisplayNames`** → Wrapped in `try/catch` falling back to `option.label` so currency selection never crashes.
- **Timezone-dependent tests for `formatLocalDateISO`** → Tests should assert against local `Date` getters (`getFullYear`/`getMonth`/`getDate`) or mock `TZ`/explicit offset timestamps so CI in UTC and developer laptops in EST both pass deterministically.
- **Label dimensions with comma decimals** → Purely display strings passed into i18n interpolation; internal state and API payloads remain canonical numeric millimeters.

## Migration Plan

No database schema migration or data backfill is required. Existing `currency_code` values remain valid; the 5 new codes are purely additive.
