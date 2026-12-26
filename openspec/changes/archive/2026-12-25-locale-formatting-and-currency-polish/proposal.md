# Proposal

## Why

Expanding `itemized` to 18 languages surfaced four concrete locale gaps: five newly added language communities (`pl`, `cs`, `zh-CN`, `zh-TW`, `tr`) cannot select their home currency (`PLN`, `CZK`, `CNY`, `TWD`, `TRY`), currency dropdown names are hardcoded in English, three UI displays still render raw dot-decimal `.toFixed(1)` strings, alphabetical sorters pass `undefined` to `localeCompare` instead of the active UI locale, and API token / notification timestamps slice UTC RFC3339 strings with `.slice(0, 10)`, causing off-by-one dates for negative UTC offsets. Fixing these completes the 18-locale experience without changing the unambiguous `YYYY-MM-DD` date convention or adding any new translation keys.

## What Changes

- Add 5 ISO-4217 two-decimal currencies (`PLN`, `CZK`, `CNY`, `TWD`, `TRY`) to both backend (`internal/domain/price.go`) and frontend (`web/src/utils/currency.ts`), bringing supported currencies from 17 to 22.
- Localize currency dropdown names in **Settings → General** via `Intl.DisplayNames` using the active UI language (falling back gracefully to the existing English label when unavailable).
- Replace the 3 remaining raw `.toFixed(1)` displays (`PriceHistorySection.tsx` trend percentage, `LabelPrintingPanel.tsx` millimeter dimensions, and `CustomFieldsInputs.tsx` file-size limits) with locale-aware `formatDecimalNumber`.
- Pass the active UI locale into `localeCompare` sorters (`StoreSelect.tsx`, `HierarchySelect.tsx`, `TaxonomyPages.tsx`, and `GeneralSettingsPanel.tsx` timezone list) so collation follows the selected UI language rather than the browser OS locale.
- Format UTC RFC3339 timestamps (`created_at`, `last_used_at`, `expires_at`) as local calendar `YYYY-MM-DD` via a shared `formatLocalDateISO` helper in `web/src/utils/dueDate.ts` (preserving date-only `YYYY-MM-DD` strings unchanged) across `ApiTokensPanel.tsx` and `NotificationsCard.tsx`.

## Capabilities

### New Capabilities
<!-- None; all changes refine existing currency and internationalization capabilities. -->

### Modified Capabilities
- `store-and-price-tracking`: Expand the supported ISO-4217 household currency set to include `PLN`, `CZK`, `CNY`, `TWD`, and `TRY`.
- `ui-internationalization`: Extend `Intl` synchronization to cover localized currency option names via `Intl.DisplayNames`, locale-aware decimal formatting for percentage/dimension/file-size displays, and active-locale `localeCompare` collation; add local calendar `YYYY-MM-DD` formatting for UTC RFC3339 timestamps.

## Impact

- **Backend:** `internal/domain/price.go` and Go unit tests (no schema migration, no API shape change).
- **Frontend:** `web/src/utils/currency.ts`, `web/src/utils/dueDate.ts`, `web/src/components/settings/GeneralSettingsPanel.tsx`, `web/src/components/products/PriceHistorySection.tsx`, `web/src/components/settings/LabelPrintingPanel.tsx`, `web/src/components/CustomFieldsInputs.tsx`, `web/src/components/shopping/StoreSelect.tsx`, `web/src/components/HierarchySelect.tsx`, `web/src/pages/TaxonomyPages.tsx`, `web/src/components/settings/ApiTokensPanel.tsx`, `web/src/components/NotificationsCard.tsx`, and unit tests.
- **Translations:** Zero new locale JSON keys required (currency names come dynamically from `Intl.DisplayNames`).
- **Explicitly unchanged:** `YYYY-MM-DD` remains the standard date display format; CJK label-printer font embedding remains deferred.
