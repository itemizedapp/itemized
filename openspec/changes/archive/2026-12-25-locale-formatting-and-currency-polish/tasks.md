# Tasks

## 1. Expanded Currencies and Localized Currency Labels

- [x] 1.1 Add `PLN`, `CZK`, `CNY`, `TWD`, and `TRY` (minor units `2`) to `SupportedCurrencies` in `internal/domain/price.go`; add/extend unit tests in `internal/domain/price_test.go` verifying normalization and minor-unit lookup, and confirm `go test ./internal/domain/...` passes.
- [x] 1.2 Add `PLN`, `CZK`, `CNY`, `TWD`, and `TRY` to `SUPPORTED_CURRENCIES` in `web/src/utils/currency.ts` and add `formatCurrencyOptionLabel(option, locale?)` using cached `Intl.DisplayNames` with graceful fallback to `option.label`; update `web/src/components/settings/GeneralSettingsPanel.tsx` to use `formatCurrencyOptionLabel(c, resolvedLanguage)`. Add tests in `web/src/utils/currency.test.ts` and verify `cd web && npx vitest run src/utils/currency.test.ts` passes.

## 2. Locale-Aware Decimal Formatting

- [x] 2.1 Replace raw `.toFixed(1)` displays with `formatDecimalNumber(..., { minimumFractionDigits: 1, maximumFractionDigits: 1 })` in `web/src/components/products/PriceHistorySection.tsx`, `web/src/components/settings/LabelPrintingPanel.tsx` (rendered mm dimensions only, keeping internal numeric conversions unchanged), and `web/src/components/CustomFieldsInputs.tsx` (`formatFileSizeLimit`); add/update unit tests and verify affected Vitest suites pass.

## 3. Active-Locale List Collation

- [x] 3.1 Pass the active UI locale (`resolvedLanguage` or `resolveActiveLocale()`) into `.localeCompare(..., locale, { sensitivity: "base" })` in `web/src/components/shopping/StoreSelect.tsx`, `web/src/components/HierarchySelect.tsx`, `web/src/pages/TaxonomyPages.tsx`, and `web/src/components/settings/GeneralSettingsPanel.tsx` (including the active locale in `useMemo` dependencies where applicable); add/update tests confirming locale-aware sorting and verify Vitest passes.

## 4. Local Calendar Date Formatting for UTC Timestamps

- [x] 4.1 Add `formatLocalDateISO(isoTimestamp: string): string` in `web/src/utils/dueDate.ts` (preserving date-only `YYYY-MM-DD` strings unchanged and falling back safely on invalid input) and use it instead of `.slice(0, 10)` in `web/src/components/settings/ApiTokensPanel.tsx` and `web/src/components/NotificationsCard.tsx`; add unit tests in `web/src/utils/dueDate.test.ts` and verify `cd web && npx vitest run src/utils/dueDate.test.ts` passes.

## 5. Verification

- [x] 5.1 Run full verification: `go test ./...`, `go vet ./...`, `gopls check` on modified/all Go files, `make i18n-check`, `cd web && npm test`, `make docs-build` (without regenerating screenshots), `make docs-check`, and `make build` (rebuilding `web/dist` and `./itemized`).

## 6. Changelog Fragment

- [x] 6.1 Add `changelog.d/Added/locale-formatting-and-currency-polish.md` following `.agents/rules/changelog.md` summarizing the 5 new currencies, `Intl.DisplayNames` currency labels, locale-aware decimals/collation, and local calendar dates for UTC timestamps, and verify `make release-check` passes.

## Workflow follow-up

- Archive the change with `/openspec-archive-change` after implementation and review pass.
