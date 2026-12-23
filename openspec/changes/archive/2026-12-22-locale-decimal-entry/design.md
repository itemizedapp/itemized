# Design

## Context

See `proposal.md` for motivation. The active UI locale is per-user (`i18n.resolvedLanguage || i18n.language`), matching `formatMinorUnits` and `formatUnitPrice` in `web/src/utils/currency.ts`. All backend API payloads and SQLite columns continue using standard JSON numbers and integer minor units, so all locale formatting and dual-separator parsing live strictly in the React frontend.

Several callers of `OptionalNumberInput` (`MeasurementFields.tsx`, `CartReviewModal.tsx`, `ReceiptMatchModal.tsx`, `PurchaseItemForm.tsx`, `ItemEditModal.tsx`, `AddItemModal.tsx`, `ScannerDrawer.tsx`, `ProductFormPage.tsx`) parse the string prop directly with `Number(...)`. Keeping `OptionalNumberInput`'s emitted value canonical avoids risky cross-cutting churn across those callers.

## Goals / Non-Goals

**Goals:**
- Accept both `,` and `.` as unambiguous decimal separators across prices, math expressions, measurements, `NumberInput`, `OptionalNumberInput`, and numeric category custom fields.
- Format editable price drafts, `NumberInput`/`OptionalNumberInput` drafts, `formatMeasurement`, `formatCompactMeasurement`, and non-English price placeholders with the active UI locale's decimal separator (`useGrouping: false`).
- Keep `OptionalNumberInput`'s `value` prop / `onChange` payload canonical (dot-decimal strings) and preserve existing English unit test expectations (including `resolvePriceDraftOnBlur("4.9", "USD") === "4.9"`).

**Non-Goals:**
- Thousands separators in editable inputs or measurements (would make `,` ambiguous across locales).
- Converting admin printer geometry `<input type="number">` fields in `LabelPrintingPanel.tsx`.
- Any backend Go API or database schema changes.
- Translating unit abbreviations inside `formatMeasurement` beyond locale number formatting (tracked separately if needed; `formatCompactMeasurement` already calls `formatUnitLabel`).

## Decisions

### 1. Shared locale-number utility (`web/src/utils/numberFormat.ts`)
Create a small, dependency-light module reused across currency, inputs, measurements, price history, and custom fields:
- `resolveActiveLocale(locale?: string): string | undefined` — shared helper returning the explicit override or `i18n.resolvedLanguage || i18n.language` (reused by `currency.ts`, removing duplicate logic).
- `getDecimalSeparator(locale?: string): string` — derives the decimal separator via `Intl.NumberFormat(resolveActiveLocale(locale)).formatToParts(1.1).find((p) => p.type === "decimal")?.value ?? "."`, cached per locale key in a small `Map`.
- `formatDecimalNumber(value: number, options?: { locale?: string; maximumFractionDigits?: number; minimumFractionDigits?: number }): string` — formats using `Intl.NumberFormat(..., { useGrouping: false, ... })`.
- `formatCanonicalNumericStringForLocale(canonical: string, locale?: string): string` — replaces `.` with the active locale's decimal separator without altering precision or adding grouping.
- `parseDecimalString(raw: string): number | null` — trims, validates against `/^-?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/`, replaces `,` with `.`, and returns a finite `Number` (or `null` otherwise).

*Alternative considered:* Hardcoding a list of comma locales (`new Set(["de", "fr", "es", "nl"])`). Rejected because `Intl.NumberFormat.formatToParts(1.1)` automatically scales when future languages are added.

### 2. Price parsing and draft formatting (`web/src/utils/currency.ts`)
- `parsePriceInputToMinorUnits`: match plain decimals with `/^(\d+)(?:[.,](\d*))?$|^()[.,](\d+)$/`. Single `.` or `,` is accepted; multiple separators (`1,234.56`, `1.234,56`, `1,2,3`) fail the regex and return `"invalid"`; fractional digit count `> exp` returns `"invalid"`; zero-minor currencies remain integer-only for plain inputs. Math expressions delegate to `evaluateMathExpression`.
- `minorUnitsToInputString(minorUnits, currencyCode, locale?)`: use `getDecimalSeparator(locale)` instead of hardcoded `"."`.
- `resolvePriceDraftOnBlur(raw, currencyCode, locale?)`:
  - Empty input → return `raw`.
  - Math expression → evaluate and format via `minorUnitsToInputString(parsed, currencyCode, locale)` when valid; otherwise return `raw`.
  - Valid plain decimal → replace `[.,]` with `getDecimalSeparator(locale)` on the trimmed string, preserving the entered precision (e.g., `"4.9"` stays `"4.9"` in `en` and becomes `"4,9"` in `de`; `"10.99"` becomes `"10,99"` in `de`). Invalid drafts remain untouched.

*Alternative considered:* Zero-padding plain decimals on blur (e.g., `"4.9"` → `"4.90"`). Rejected because existing `currency.test.ts` explicitly expects `resolvePriceDraftOnBlur("4.9", "USD")` to stay `"4.9"`.

### 3. Dual-separator `NumberInput` and `OptionalNumberInput` (`web/src/components/NumberInput.tsx`)
- `PLAIN_NUMBER_RE = /^-?\d*[.,]?\d*$/`.
- `normalizeNumericString(raw)` already handles both `0.5` and `0,5` cleanly (`/^(-?)0+(?=\d)/` strips `00,5` → `0,5` and `02` → `2` without disturbing `0,5` or `0.5`).
- `evaluateMathExpression`: match number tokens with `/^(?:\d+(?:[.,]\d*)?|[.,]\d+)/` and replace `,` with `.` before `Number(...)`. Multi-separator tokens such as `1,234.56` leave `.56` unconsumed and fail `pos !== input.length`, returning `null`.
- Both `NumberInput` and `OptionalNumberInput` subscribe to `useTranslation()` so changes to `i18n.resolvedLanguage` update displayed drafts cleanly.
- `NumberInput` formats committed numeric values into `draft` using `formatCanonicalNumericStringForLocale(String(n), lang)`.
- `OptionalNumberInput` keeps `value` and `onChange` canonical (`.` decimal strings such as `"1.5"`). While typing a plain decimal like `"1,"` or `"1,5"`, `draft` preserves the typed separator (with leading zeros stripped) and commits canonical `"1"` / `"1.5"` via `onChange`; on blur, Enter, ArrowUp, or ArrowDown, `draft` formats to the active locale's decimal separator.

*Alternative considered:* Emitting localized strings from `OptionalNumberInput`. Rejected because 7+ callers pass `value` straight to `Number(...)`, which returns `NaN` on `"1,5"`.

### 4. Measurements and price history (`web/src/components/MeasurementFields.tsx`, `web/src/components/products/PriceHistoryChart.tsx`)
- `measurementToPayload` uses `parseDecimalString(draft.value)` instead of `Number(draft.value)` defensively.
- `formatMeasurement(entity, locale?)`: for `HasMeasurement`, formats numeric values via `formatDecimalNumber(val, { locale, maximumFractionDigits: 4 })`; for `MeasurementDraft`, parses via `parseDecimalString` and formats via `formatDecimalNumber` (falling back to `formatCanonicalNumericStringForLocale(trimmed, locale)` for partial drafts). The collapsed summary badge in `MeasurementFields` reuses locale-aware formatting as well.
- `formatCompactMeasurement(value, unit, locale?)` formats with `formatDecimalNumber(value, { locale, maximumFractionDigits: 2 })` + `formatUnitLabel(unit)`.
- In `ReceiptMatchModal.tsx`, `measurementNumericValue` uses `parseDecimalString(draft.value)` defensively (small 1-line hardening alongside `measurementToPayload`).

### 5. Numeric category custom fields (`web/src/components/CustomFieldsInputs.tsx`)
- Replace `<input type="number" step="any" ... />` for `f.field_type === "number"` with `<OptionalNumberInput allowDecimal ... />`, preserving `aria-label`, `required`, `placeholder`, `className`, `value`, and `onChange`.
- Update `serializeCustomFieldsDraft` to use `parseDecimalString(trimmed)` instead of `Number(trimmed)`.

### 6. Localized price placeholders (`web/src/locales/{de,fr,es,nl}.json`)
- Update `itemEdit.pricePlaceholder` and `shopping.form.pricePlaceholderMinor` in `de.json`, `fr.json`, `es.json`, and `nl.json` from `4.99` / `9.99/3` to `4,99` / `9,99/3`. Leave `en.json` unchanged.

## Risks / Trade-offs

- **Ambiguity of `1,234` in English vs. European locales** → Mitigated by strictly disallowing thousands separators in all editable inputs and measurement displays (`useGrouping: false`); `1,234` parses as decimal `1.234` in `NumberInput`/`OptionalNumberInput` and is rejected as excess precision (`> 2` fractional digits) in two-decimal currency inputs.
- **Draft flicker while typing trailing separator (e.g., `"1,"` or `"1."`)** → Mitigated in `OptionalNumberInput` and `NumberInput` by updating `draft` directly to the normalized typed text while typing and syncing to canonical locale-formatted string only on external `value` changes, blur, Enter, or arrow-key stepping.
- **Stale displayed separator after switching UI language** → Mitigated by subscribing `NumberInput` and `OptionalNumberInput` to `useTranslation()` and re-formatting `draft` when `i18n.resolvedLanguage` changes (when the draft represents the currently committed value).
- **Existing tests under English locale** → Default test locale is `en` (`.` decimal), so existing assertions continue passing unchanged; new tests explicitly exercise `de` / `fr` / `es` / `nl`.
