# Tasks

## 1. Shared Locale Number Utility

- [x] 1.1 Create `web/src/utils/numberFormat.ts` with `resolveActiveLocale`, cached `getDecimalSeparator` (using `Intl.NumberFormat.formatToParts(1.1)`), `formatDecimalNumber` (`useGrouping: false`), `formatCanonicalNumericStringForLocale`, and `parseDecimalString` (accepting single `.` or `,` without thousands separators), and add `web/src/utils/numberFormat.test.ts` verifying `en`, `de`, `fr`, `es`, and `nl` behavior (`cd web && npm test -- src/utils/numberFormat.test.ts`).

## 2. Currency Input Parsing and Draft Formatting

- [x] 2.1 Update `web/src/utils/currency.ts` to reuse `resolveActiveLocale`, accept both `.` and `,` in `parsePriceInputToMinorUnits` (rejecting multiple separators and excess minor-unit precision), format `minorUnitsToInputString` with `getDecimalSeparator`, and normalize decimal separators on blur in `resolvePriceDraftOnBlur` while preserving entered precision for plain decimals and evaluating math expressions; update `web/src/utils/currency.test.ts` for `en` and `de` cases (`cd web && npm test -- src/utils/currency.test.ts`).

## 3. Numeric and Math Inputs

- [x] 3.1 Update `PLAIN_NUMBER_RE`, `evaluateMathExpression`, `NumberInput`, and `OptionalNumberInput` in `web/src/components/NumberInput.tsx` to accept both `.` and `,` without thousands separators, subscribe to `useTranslation()` so displayed drafts use the active locale decimal separator, and keep `OptionalNumberInput` emitted `value` canonical (`.` decimal); add comma-decimal, math expression (`19,98/2`), multi-separator rejection, and locale-switching tests to `web/src/components/NumberInput.test.tsx` (`cd web && npm test -- src/components/NumberInput.test.tsx`).

## 4. Measurements, Price History, and Numeric Custom Fields

- [x] 4.1 Update `formatMeasurement` and `measurementToPayload` in `web/src/components/MeasurementFields.tsx` (plus defensive `parseDecimalString` in `ReceiptMatchModal.tsx`'s `measurementNumericValue`) and `formatCompactMeasurement` in `web/src/components/products/PriceHistoryChart.tsx` to format values using the active locale decimal separator with `useGrouping: false` and parse comma decimals defensively; add unit tests covering `de`/`fr`/`es`/`nl` formatting and comma-decimal payload serialization (`cd web && npm test -- src/components/MeasurementFields.test.tsx src/components/products/PriceHistoryChart.test.tsx`).
- [x] 4.2 Replace `<input type="number" step="any">` for numeric category custom fields in `web/src/components/CustomFieldsInputs.tsx` with `OptionalNumberInput allowDecimal`, update `serializeCustomFieldsDraft` to use `parseDecimalString`, and verify comma-decimal entry and serialization with unit tests (`cd web && npm test -- src/components/CustomFieldsInputs.test.tsx`).

## 5. Localized Price Placeholders

- [x] 5.1 Update `itemEdit.pricePlaceholder` and `shopping.form.pricePlaceholderMinor` in `web/src/locales/de.json`, `web/src/locales/fr.json`, `web/src/locales/es.json`, and `web/src/locales/nl.json` to use comma-decimal examples (`4,99`, `9,99/3`), leaving `en.json` unchanged, and verify parity with `cd web && npm run i18n:check`.

## 6. Verification

- [x] 6.1 Run frontend and repository verification: `cd web && npm run i18n:check && npm test`, `go test ./...`, `go vet ./...`, `gopls check` on Go files, `make docs-build` (without regenerating screenshots), `make docs-check`, and `make build`, confirming all checks exit 0.

## 7. Changelog Fragment

- [x] 7.1 Add `changelog.d/Added/locale-decimal-entry.md` describing locale-aware decimal entry and measurement formatting (following `.agents/rules/changelog.md`) and verify with `make release-check`.
