# Proposal

## Why

Following up on `ui-internationalization` (#78), tracked in GitHub issue [#87](https://github.com/itemizedapp/itemized/issues/87): currency display formatting already uses `Intl.NumberFormat` with the active UI locale (e.g., `10,99 €` in German), but numeric input parsing (`parsePriceInputToMinorUnits`, `PLAIN_NUMBER_RE`, `evaluateMathExpression`, `measurementToPayload`, and numeric category custom fields) and decimal display formatting (`minorUnitsToInputString`, `NumberInput`/`OptionalNumberInput` drafts, `formatMeasurement`, `formatCompactMeasurement`, and non-English price placeholders) still assume `.` as the decimal separator. Users in comma-decimal locales (`de`, `fr`, `es`, `nl`) cannot type `10,99`, `1,5`, or `19,98/2` naturally, and editable inputs and measurements show inconsistent dot decimals alongside comma-formatted currency totals.

## What Changes

- Add a shared frontend locale-number utility (`web/src/utils/numberFormat.ts`) deriving the active UI locale's decimal separator via `Intl.NumberFormat(locale).formatToParts(1.1)`, formatting decimals with `useGrouping: false`, and parsing unambiguous single-separator (`.` or `,`) decimal strings.
- Update `parsePriceInputToMinorUnits`, `minorUnitsToInputString`, and `resolvePriceDraftOnBlur` in `web/src/utils/currency.ts` to accept both `.` and `,` (without thousands separators), format editable price drafts with the active locale separator, and normalize only the decimal separator on blur for valid plain prices (preserving entered precision, e.g., `"4.9"` stays `"4.9"` in `en` and becomes `"4,9"` in `de`) while resolving math expressions via `minorUnitsToInputString`.
- Update `PLAIN_NUMBER_RE`, `normalizeNumericString`, `evaluateMathExpression`, `NumberInput`, and `OptionalNumberInput` in `web/src/components/NumberInput.tsx` so both `.` and `,` parse in plain numbers and math expressions (e.g., `19,98/2`, `1,5`), while displayed drafts use the active UI locale separator and `OptionalNumberInput` continues emitting canonical dot-decimal strings (`"1.5"`) to callers so existing `Number(...)` callers and API payloads remain unaffected.
- Update `formatMeasurement` and `measurementToPayload` in `web/src/components/MeasurementFields.tsx` and `formatCompactMeasurement` in `web/src/components/products/PriceHistoryChart.tsx` to format decimal numbers with the active locale separator (`useGrouping: false`) and accept `,` defensively in `measurementToPayload`.
- Convert numeric category custom fields in `web/src/components/CustomFieldsInputs.tsx` from native `<input type="number" step="any">` to `OptionalNumberInput allowDecimal` and accept `,` defensively in `serializeCustomFieldsDraft` (leaving admin printer geometry inputs in `LabelPrintingPanel.tsx` unchanged).
- Update price placeholders in `web/src/locales/{de,fr,es,nl}.json` to show comma-decimal examples (`4,99`, `9,99/3`).
- Add unit tests covering comma-decimal entry, math expressions, locale-formatted drafts, measurements, and numeric custom fields, plus a `changelog.d/Added/locale-decimal-entry.md` fragment.

## Capabilities

### New Capabilities

<!-- None -->

### Modified Capabilities

- `ui-internationalization`: Extend locale-aware formatting and input parsing requirements to cover dual-separator (`.` and `,`) decimal and math expression entry, locale-formatted editable numeric/price drafts, measurements, numeric custom fields, and localized price placeholders.

## Impact

- **Frontend code:** `web/src/utils/numberFormat.ts` (new), `web/src/utils/currency.ts`, `web/src/components/NumberInput.tsx`, `web/src/components/MeasurementFields.tsx`, `web/src/components/products/PriceHistoryChart.tsx`, `web/src/components/CustomFieldsInputs.tsx`, and `web/src/locales/{de,fr,es,nl}.json`.
- **Tests:** `web/src/utils/numberFormat.test.ts` (new), `web/src/utils/currency.test.ts`, `web/src/components/NumberInput.test.tsx`, `web/src/components/MeasurementFields.test.tsx`, `web/src/components/products/PriceHistoryChart.test.tsx` (or new test), and `web/src/components/CustomFieldsInputs.test.tsx` (or existing test).
- **APIs / Database / Backend:** None; JSON payloads and SQLite storage continue using standard numeric values and integer minor units.
- **Out of scope:** Thousands separators in editable inputs or measurements (to keep `,` unambiguous) and native `<input type="number">` printer geometry controls in `LabelPrintingPanel.tsx`.
