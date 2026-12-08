# Proposal

## Why

1. All backend packages currently live under `internal/` and read process-global environment variables (`BASE_URL`, `TRUST_PROXY`, `OIDC_*`, `LLM_*`) and the container's local timezone (`TZ`) directly. This prevents external Go binaries from embedding isolated `itemized` instances with programmatic configuration and shared or hardened outbound HTTP clients.
2. Operators embedding `itemized` programmatically need policy controls to supply an operator-managed, read-only LLM configuration without persisting credentials in SQLite, to restrict printing to `browser_pdf` (blocking outbound LAN/network printer connections), and to inject custom `*http.Client` instances across every outbound HTTP path—including OIDC discovery and token exchange.
3. Daily push notification digests currently evaluate solely against the container's local timezone (`TZ`), leaving households unable to configure their own IANA timezone in Settings and preventing external schedulers from evaluating per-instance digests on demand.

## What Changes

- **Public `app` Embedding Package (`app/`)**:
  - Add a thin public Go package (`app/doc.go`, `app/app.go`, `app/app_test.go`) exporting `OpenDB`, `CheckpointAndClose`, `Config`, `LLMConfig`, `NotificationScheduleSnapshot`, and `Instance` (`Handler()`, `RunNotifications(ctx, now)`, `NotificationSchedule(ctx)`, and `UserCount(ctx)`).
  - Keep `internal/` packages private behind the `app` facade while allowing external Go modules to embed full `itemized` instances with per-instance configuration and lifecycle control.
- **Per-Instance Environment & Base-URL Isolation (`internal/api/`, `internal/notify/`, `internal/auth/`)**:
  - Support `BaseURLOverride`, `DisableEnvFallback`, and explicit `TrustProxy` on `api.Server` and `notify.Store` (including Web Push VAPID `mailto`/subscriber derivation), eliminating cross-instance bleed from process environment variables when embedded.
  - Add an injectable `HTTPClient` field to `auth.OIDCManager` (via `oidc.ClientContext`) alongside the existing injectable clients on `llm.Classifier`, `upc.Client`, and `notify.WebPushChannel`.
- **Operator-Managed LLM Policy (`internal/api/`, `web/src/components/settings/`)**:
  - Add `LLMOverride *llm.Config` on `api.Server`: when set, `PATCH /api/settings` ignores/blocks `llm_*` mutations, `GET /api/settings` sets `llm_managed: true` while blanking `llm_provider`, `llm_model`, `llm_receipt_model`, and `llm_base_url` (and reporting `llm_has_api_key` cleanly), and `GET /api/auth/status` continues to reflect `llm_enabled` and `receipt_scan_enabled` from the override.
  - Update `AiClassificationPanel.tsx` to render a read-only operator-managed state when `llm_managed` is `true`.
- **Browser-PDF-Only Printer Policy (`internal/api/`, `web/src/components/settings/`)**:
  - Add `DisableNetworkPrinters` on `api.Server`: rejects non-`browser_pdf` drivers across printer creation, updates, media auto-detection, test prints, and print dispatch (including pre-existing non-`browser_pdf` rows in an imported SQLite database) and updates `hasPrinters` accordingly.
  - Expose `network_printers_enabled` (via `GET /api/auth/status` or `GET /api/printers` / `GET /api/settings`) so `LabelPrintingPanel.tsx` filters driver choices to `browser_pdf` only when network printers are disabled.
- **Household IANA Timezone & On-Demand Digest Evaluation (`internal/notify/`, `internal/api/`, `web/src/components/settings/`)**:
  - Add an optional persisted `timezone` IANA setting in SQLite `settings` (validated with `time.LoadLocation`), editable in `GeneralSettingsPanel.tsx` alongside currency and due-date averaging, with resolution precedence: persisted `settings.timezone` -> configured `DefaultTimezone` -> container local `TZ`.
  - Expose the resolved `timezone` in `GET /api/settings`, `GET /api/notifications/config`, `GET /api/notifications/preferences`, and `PATCH /api/notifications/preferences`.
  - Refactor `notify.Scheduler` to expose `RunOnceAt(ctx, now)` evaluating digest windows in the resolved household timezone, and add an optional `OnNotificationPrefsChanged` callback triggered when notification preferences or household timezone change.

## Capabilities

### New Capabilities

- `embeddable-app`: Public `itemized/app` Go embedding facade with per-instance isolation, lifecycle helpers (`OpenDB`, `CheckpointAndClose`, `UserCount`), outbound HTTP client injection (including OIDC), operator policy controls, and on-demand notification evaluation.

### Modified Capabilities

- `push-notifications`: Support an optional persisted household IANA `timezone` setting (with configured default and container `TZ` fallback) used by notification API responses and digest evaluation, plus notification schedule inspection/callback hooks for external schedulers.
- `upc-and-classification`: Support an operator-managed `LLMOverride` mode that keeps `llm_enabled` and `receipt_scan_enabled` active while locking `llm_*` settings read-only, omitting provider/model/base URL metadata from `GET /api/settings` (`llm_managed: true`), and rendering an operator-managed read-only UI state.
- `label-printing`: Support a `DisableNetworkPrinters` policy that restricts printer creation, updates, testing, media detection, and print dispatch (including existing database rows) to `browser_pdf` and filters Settings driver options accordingly.

## Impact

- **Backend**:
  - New public package: `app/doc.go`, `app/app.go`, `app/app_test.go`.
  - Existing internal packages: `internal/api/server.go`, `internal/api/workflows.go`, `internal/api/catalog.go`, `internal/api/receipt.go`, `internal/api/notifications.go`, `internal/auth/oidc.go`, `internal/notify/notify.go`, `internal/notify/scheduler.go`, and corresponding tests.
- **Frontend**:
  - `web/src/api.ts`, `web/src/components/settings/GeneralSettingsPanel.tsx`, `web/src/components/settings/AiClassificationPanel.tsx`, `web/src/components/settings/LabelPrintingPanel.tsx`, `web/src/pages/SettingsPage.tsx`, and unit tests.
- **Documentation & Release Metadata**:
  - `docs/configure/settings.md`, `docs/configure/push-notifications.md`, `docs/api.md`, regenerated `web/src/generated/help/index.ts`, and `changelog.d/Added/embeddable-app-package.md`.
