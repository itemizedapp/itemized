# Tasks

## 1. Backend: Env/Base-URL Isolation & OIDC HTTPClient Injection

- [x] 1.1 Add `BaseURLOverride` and `DisableEnvFallback` to `internal/api.Server` and `internal/notify.Store` (including `Store.GetBaseURL` used by `WebPushChannel.Send` and `Server.resolveBaseURL` / `getSetting`), returning `base_url_source: "managed"` when `BaseURLOverride` is set and rejecting differing `PATCH /api/settings` `base_url` payloads with HTTP `409`; add unit tests in `internal/api` and `internal/notify` verifying process `BASE_URL`, `OIDC_*`, `LLM_*`, and `TRUST_PROXY` env vars do not bleed across isolated instances, and verify with `go test ./internal/api ./internal/notify`.
- [x] 1.2 Add `HTTPClient *http.Client` to `internal/auth.OIDCManager` and thread it via `oidc.ClientContext` in `BeginAuth` and `CompleteAuth` for discovery, token exchange, and ID token verification; add a unit test in `internal/auth/auth_test.go` confirming OIDC HTTP calls route through the injected `HTTPClient`, and verify with `go test ./internal/auth`.

## 2. Backend: Operator-Managed LLMOverride & DisableNetworkPrinters Policy

- [x] 2.1 Add `LLMOverride *llm.Config` to `internal/api.Server`: resolve `llmConfig` exclusively from `LLMOverride` when non-nil, keep `llm_enabled` / `receipt_scan_enabled` active in `GET /api/auth/status`, return `"llm_managed": true` with blanked `llm_provider`, `llm_model`, `llm_receipt_model`, and `llm_base_url` in `GET /api/settings`, and reject `llm_*` updates in `PATCH /api/settings` with HTTP `403`; add unit tests in `internal/api` and verify with `go test ./internal/api`.
- [x] 2.2 Add `DisableNetworkPrinters bool` to `internal/api.Server`: reject non-`browser_pdf` drivers on create, update, test, and detect-media with HTTP `403`, restrict `hasPrinters` and server-side auto-print dispatch to `browser_pdf` (leaving `DELETE /api/printers/{id}` allowed for legacy rows), and expose `network_printers_enabled` in `GET /api/auth/status` and `GET /api/printers`; add unit tests in `internal/api` covering legacy network printer rows and verify with `go test ./internal/api`.

## 3. Backend: Household IANA Timezone & On-Demand Notification Scheduling

- [x] 3.1 Support persisted `timezone` in SQLite `settings` (validated via `time.LoadLocation`, rejecting invalid names and `"Local"` with HTTP `422`, clearing override on `""`), add `DefaultTimezone *time.Location` and `ResolveLocation(ctx)` on `internal/notify.Store` (persisted -> `DefaultTimezone` -> container `TZ`), expose `"timezone"` and `"timezone_configured"` in `GET /api/settings` and resolved `"timezone"` in `/api/notifications/*`, and document the new setting in `docs/configure/settings.md`, `docs/configure/push-notifications.md`, and `docs/api.md`; add unit tests in `internal/api` and `internal/notify` and verify with `go test ./internal/api ./internal/notify`.
- [x] 3.2 Add `(*notify.Scheduler).RunOnceAt(ctx, now)` evaluating digest windows and same-day dedup dates in `ResolveLocation(ctx)`, add `NotificationScheduleSnapshot` / `NotificationSchedule(ctx)` on `notify.Store`, and wire `OnNotificationPrefsChanged` on `api.Server` (invoked on `PATCH /api/notifications/preferences` and `PATCH /api/settings` when `timezone` changes); add unit tests in `internal/notify` and `internal/api` covering non-host timezones and callback delivery, and verify with `go test ./internal/notify ./internal/api`.
- [x] 3.3 Update `notify.LocalTimezoneName()` in `internal/notify/notify.go` to resolve the IANA zone from `/etc/localtime`'s `zoneinfo/` symlink suffix when `time.Local` reports `"Local"` before falling back to `time.Now().Zone()`, add unit tests in `internal/notify/notify_test.go`, and verify with `go test ./internal/notify`.

## 4. Backend: Public `app` Embedding Package

- [x] 4.1 Create `app/doc.go` and `app/app.go` exporting `OpenDB`, `CheckpointAndClose`, `Config`, `LLMConfig`, `NotificationScheduleSnapshot`, and `Instance` (`Handler()`, `RunNotifications(ctx, now)`, `NotificationSchedule(ctx)`, `UserCount(ctx)`), wiring isolated `api.Server`, `notify.Store`, `notify.Dispatcher`, `auth.OIDCManager`, `upc.Client`, and `llm.Classifier` instances with injected `HTTPClient` / `LLMHTTPClient`.
- [x] 4.2 Add `app/app_test.go` covering end-to-end `OpenDB`, `CheckpointAndClose`, `UserCount`, `Handler()` caching, `DisableEnvFallback` + `BaseURL` isolation, `LLMOverride`, `DisableNetworkPrinters`, `HTTPClient` / `LLMHTTPClient` interception, `RunNotifications`, and `OnNotificationPrefsChanged`; verify with `go test ./app`.

## 5. Frontend: Settings UI & Help Bundle Updates

- [x] 5.1 Update `web/src/api.ts` (`AuthStatus`, `AppSettings`, `PrintersResponse`) and `web/src/components/settings/GeneralSettingsPanel.tsx` to treat `base_url_source === "managed"` as read-only (`"Managed by operator"`) and add the Household Timezone input/datalist alongside existing instance settings; add/update Vitest tests and verify with `cd web && npm test -- SettingsPage`.
- [x] 5.2 Update `web/src/components/settings/AiClassificationPanel.tsx` (disabling inputs/save and showing an operator-managed notice when `llm_managed` is `true`) and `web/src/components/settings/LabelPrintingPanel.tsx` (filtering driver options to `browser_pdf` when `network_printers_enabled === false` and defaulting new printers to `browser_pdf`); add/update Vitest tests and regenerate `web/src/generated/help/index.ts` via `make docs-build`, verifying with `cd web && npm test -- SettingsPage` and `make docs-check`.
- [x] 5.3 Update `web/src/components/settings/GeneralSettingsPanel.tsx` and `web/src/components/settings/styles.ts` to use a 2×2 `sm:grid-cols-2` grid, bottom-aligned labels (`flex flex-col justify-between`), uniform `h-10` control height on `INPUT_CLASS`, and a `<select>` dropdown for Household Timezone (`Server default (<tz>)` for `""` + IANA options); update `web/src/pages/SettingsPage.test.tsx` and verify with `cd web && npm test -- SettingsPage`.

## 6. Verification and Changelog

- [x] 6.1 Run full project verification: `go test ./...`, `go vet ./...`, `gopls check` on all Go files (`$(command -v gopls || echo "$(go env GOPATH)/bin/gopls") check $(find . -name '*.go' -not -path './legacy/*' -not -path './web/*')`), `cd web && npm test`, and `make docs-check`, confirming zero failures or diagnostics.
- [x] 6.2 Add changelog fragment `changelog.d/Added/embeddable-app-package.md` following `.agents/rules/changelog.md` (covering the new `app` package, configurable household timezone setting, operator-managed LLM mode, and browser-PDF-only printer policy) and validate with `make release-check`.

## Workflow follow-up

- After leaving explore mode and completing all implementation and verification tasks, run `openspec archive embeddable-app-package` and verify with `make check`.
