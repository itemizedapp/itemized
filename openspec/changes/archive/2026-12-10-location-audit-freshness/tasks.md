# Tasks

## 1. Database, Location Metadata & Instance Setting

- [x] 1.1 Add additive SQLite migration under `internal/db/migrations/` adding nullable `last_audited_at TEXT` to `locations`, and verify `go test ./internal/db/...` passes.
- [x] 1.2 Extend `Location` in `internal/api/catalog.go` to expose `last_audited_at` and direct unconsumed `item_count` on `GET /api/locations` and `GET /api/locations/{id}`, and update `handleInventoryApply` in `internal/api/workflows.go` to stamp `locations.last_audited_at` inside the audit transaction (including zero-change clean audits), verified by Go API tests.
- [x] 1.3 Add `audit_interval_days` instance setting (default `90`, valid `0..3650`, HTTP 422 on invalid input) in `internal/api/server.go`, exposing it on `GET /api/settings`, `PATCH /api/settings`, and `GET /api/auth/status` (including demo mode), verified by Go settings and auth-status tests.
- [x] 1.4 Update `docs/api.md` for `Location.last_audited_at`, `Location.item_count`, and `audit_interval_days` in `/api/settings` and `/api/auth/status`, verifying API doc contract checks pass.

## 2. Frontend Settings, Locations UI & Direct Audit Launch

- [x] 2.1 Update TypeScript `Location`, `AppSettings`, and `AuthStatus` interfaces in `web/src/api.ts`, and add `defaultLocationId` support to `openScanner` in `web/src/components/Layout.tsx` and `web/src/components/ScannerDrawer.tsx` so opening Audit mode from a location pre-selects that location (verifying with `Scanner.test.tsx`).
- [x] 2.2 Add the **Location Audit Interval (days)** input (default `90`, `0` to disable) to `web/src/components/settings/GeneralSettingsPanel.tsx`, verifying with `web/src/pages/SettingsPage.test.tsx`.
- [x] 2.3 Render audit freshness (`Audited today` / `Audited Xd ago`, `Never audited` only when `item_count > 0`), overdue badges, the `/locations` overdue summary callout, and direct **Audit** buttons on `/locations` and `/locations/:id` in `web/src/pages/TaxonomyPages.tsx` (also invalidating `["locations"]` after Audit apply in `ScannerDrawer.tsx`), verifying with `web/src/pages/TaxonomyPages.test.tsx`.
- [x] 2.4 Update user/config docs (`docs/use/locations-and-categories.md`, `docs/use/barcode-scanning.md`, `docs/configure/settings.md`) and run `make docs-build` to verify docs checks pass.

## 3. Verification & Changelog

- [x] 3.1 Run `go test ./...`, `go vet ./...`, `gopls check` on modified/all Go files, and `make check`, confirming all Go, frontend, API doc contract, and documentation checks pass with zero errors.
- [x] 3.2 Add a changelog fragment at `changelog.d/Added/location-audit-freshness.md` following `.agents/rules/changelog.md` (including an indented `Upgrade note:` line for the additive SQLite migration and `audit_interval_days` setting) and verify with `make release-check`.
