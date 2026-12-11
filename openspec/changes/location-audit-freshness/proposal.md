# Proposal

## Why

Items without expiration dates never appear in `Due Soon` or `Overdue` alerts, so physical storage locations gradually drift out of sync with reality unless audited periodically. Tracking when each location was last audited—and letting households configure an audit cadence—keeps inventory validation anchored naturally to Location Audits without nagging users about undated items.

## What Changes

- Track an optional `last_audited_at` UTC timestamp on `locations`, stamped automatically inside `POST /api/workflows/inventory/apply` whenever an Inventory Audit completes for a location (including 0-change clean audits).
- Expose `last_audited_at` and direct in-stock `item_count` on `Location` API responses (`GET /api/locations`, `GET /api/locations/{id}`).
- Add a configurable household `audit_interval_days` instance setting (default `90`, `0..3650`, where `0` disables overdue audit badges and callouts) editable under **Settings → General** and exposed via `GET /api/settings` and `GET /api/auth/status`.
- Surface audit freshness on `/locations` and `/locations/:id`—showing `Audited Xd ago` / `Audited today` when audited, `Never audited` and overdue badges only on locations with `item_count > 0` (avoiding noise on empty container folders), a top callout on `/locations` when populated locations are overdue, and a direct **Audit** button that launches Scanner `Inventory` mode pre-selected to that location.
- Explicitly exclude any undated/"ghost item" filters or nagging indicators from Inventory status views.

## Capabilities

### New Capabilities
<!-- No standalone new capability needed; extends inventory-catalog, barcode-scanning, and web-ui. -->

### Modified Capabilities
- `inventory-catalog`: Persist `locations.last_audited_at`, expose `last_audited_at` and direct in-stock `item_count` on `Location` payloads, and add the `audit_interval_days` instance setting (default `90`, `0` disables reminders).
- `barcode-scanning`: Stamp `locations.last_audited_at` when Inventory Audit reconciliation applies (including clean audits) and allow launching Scanner `Inventory` mode pre-selected to a target location.
- `web-ui`: Render audit freshness status, overdue badges, overdue summary callout, and direct **Audit** actions on `/locations` and `/locations/:id`, plus the `audit_interval_days` control under **Settings → General**.

## Impact

- **Database**: Additive SQLite migration adding nullable `last_audited_at` on `locations`.
- **Backend API**: `internal/api/catalog.go`, `internal/api/workflows.go`, `internal/api/server.go`, plus tests in `internal/api/api_test.go`, `internal/api/workflows_test` / `internal/api/api_test.go`.
- **Frontend**: `web/src/api.ts`, `web/src/components/Layout.tsx`, `web/src/components/ScannerDrawer.tsx`, `web/src/pages/TaxonomyPages.tsx`, `web/src/components/settings/GeneralSettingsPanel.tsx`, and associated Vitest suites.
- **Docs**: `docs/api.md`, `docs/use/locations-and-categories.md`, `docs/use/barcode-scanning.md`, `docs/configure/settings.md`.
