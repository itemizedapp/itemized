# Tasks

## 1. Database Cleanup Migration and Startup Notice

- [x] 1.1 Add `internal/db/migrations/012_clean_ingress_base_url.sql` to delete `settings` rows where `key = 'base_url' AND value LIKE '%/api/hassio_ingress/%'` and add migration tests verifying polluted ingress rows are removed while valid `settings.base_url` rows are preserved.
- [x] 1.2 Add a startup check in `cmd/itemized/main.go` (or `internal/api/server.go`) that logs a clear notice when `BASE_URL` env is non-empty and differs from a stored SQLite `settings.base_url` row, and verify with a startup/server test.

## 2. Backend Precedence, Proxy Host Derivation, and Notifications Parity

- [x] 2.1 Update `internal/api/server.go` (`baseURL`, `resolveBaseURL`) so precedence is `BASE_URL` env > SQLite `settings.base_url` > request-derived fallback (`X-Forwarded-Proto` and sanitized `X-Forwarded-Host` when `TRUST_PROXY=true`, else request scheme and `Host`, plus static `BASE_PATH`, never `X-Ingress-Path`), trimming trailing slashes; verify with unit tests in `internal/api/subpath_test.go`.
- [x] 2.2 Update `handleGetSettings` and `handleUpdateSettings` in `internal/api/server.go` to return `base_url_source` (`"env" | "db" | "request"`) and `base_url_configured`, reject `/api/hassio_ingress/` values with HTTP 422, reject conflicting `base_url` updates when `BASE_URL` env is set with HTTP 409, allow clearing `settings.base_url` via `""` when unmanaged, and verify with `internal/api/api_test.go` tests.
- [x] 2.3 Update `internal/notify/notify.go` (`Store.GetBaseURL`) to check `BASE_URL` env before SQLite `settings.base_url` (trimming trailing slashes) and add a unit test in `internal/notify/notify_test.go` confirming VAPID subscriber hostname uses `BASE_URL` env when SQLite has no `base_url` row.

## 3. Frontend General Settings UI

- [x] 3.1 Update `AppSettings` in `web/src/api.ts` and `web/src/components/settings/GeneralSettingsPanel.tsx` so `base_url_source === "env"` renders the Base URL input read-only with `"Managed by BASE_URL environment variable"` and omits `base_url` from `PATCH /api/settings`, while unmanaged mode binds to `base_url_configured`, displays derived `base_url` as placeholder, and only sends `base_url` when edited.
- [x] 3.2 Update `web/src/pages/SettingsPage.test.tsx` to cover env-managed read-only rendering, dirty-only submission when saving currency or rolling-average count, and clearing an override; verify with `cd web && npm test`.

## 4. Documentation and Final Verification

- [x] 4.1 Update `docs/self-hosting/configuration.md`, `docs/self-hosting/README.md`, and `docs/configure/troubleshooting.md` to document authoritative `BASE_URL` precedence, UI read-only behavior when env-managed, and avoiding `/api/hassio_ingress/` URLs, then run `make docs-build` and `make docs-check` to regenerate `README.md` and `web/src/generated/help/index.ts`.
- [x] 4.2 Run full backend, frontend, and static verification: `go test ./...`, `go vet ./...`, `gopls check` on all modified Go files, `cd web && npm test`, and `make docs-check`, confirming all checks pass with zero diagnostics.
- [x] 4.3 Add `changelog.d/Fixed/fix-base-url-precedence.md` following `.agents/rules/changelog.md` with an indented `Upgrade note:` describing the `BASE_URL` env-over-DB precedence change and automatic cleanup of stored `/api/hassio_ingress/` values, and validate with `make release-check`.
