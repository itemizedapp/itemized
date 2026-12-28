# Spec Delta

## MODIFIED Requirements

### Requirement: Document language attribute and Intl formatting synchronization
Whenever the resolved UI language changes, the application SHALL update `<html lang="...">` to the resolved BCP-47 code and synchronize `Intl.NumberFormat`, `Intl.DateTimeFormat`, `Intl.DisplayNames` currency labels, locale-aware decimal displays (percentages, label dimensions, file-size limits), and `localeCompare` list collation with that locale while honoring the household currency and timezone.

#### Scenario: Switching language updates HTML lang and formatted output
- **WHEN** the resolved UI language switches from `en` to `de` on an instance configured with currency `EUR`
- **THEN** `document.documentElement.lang` is set to `"de"`, prices format using German locale conventions (such as comma decimals with `€`), and dates/times use German month and clock conventions

#### Scenario: Currency options, numeric badges, and list sorting follow active UI locale
- **WHEN** the active UI language is `pl` or `sv`
- **THEN** currency dropdown options use localized names from `Intl.DisplayNames` (falling back to English labels if unavailable), non-integer trend percentages, label mm dimensions, and file-size limits use comma decimals via `formatDecimalNumber`, and store/location/category dropdowns sort using the active UI locale in `localeCompare`

## ADDED Requirements

### Requirement: Local calendar date formatting for UTC timestamps
RFC3339 timestamps shown in API token metadata and notification target lists (`created_at`, `last_used_at`, `expires_at`) SHALL be formatted as `YYYY-MM-DD` in the viewer's local calendar timezone rather than slicing the UTC prefix. Date-only `YYYY-MM-DD` strings SHALL be returned unchanged.

#### Scenario: Evening local viewer sees local date for UTC timestamp
- **WHEN** a user in a negative UTC offset views an API token or notification target created at an RFC3339 UTC timestamp representing the next UTC calendar day
- **THEN** the UI renders the viewer's local `YYYY-MM-DD` date instead of the UTC calendar date

#### Scenario: Date-only string is preserved without timezone shift
- **WHEN** `formatLocalDateISO` receives `"2026-12-25"` (no time component)
- **THEN** it returns `"2026-12-25"` unchanged regardless of the local timezone
