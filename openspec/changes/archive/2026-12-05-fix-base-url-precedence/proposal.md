# Proposal

## Why

Today, itemized stores `base_url` in SQLite with higher priority than the `BASE_URL` environment variable, and the General settings UI always submits `base_url` whenever any general setting (such as currency or due-date averaging) is saved. As a result, saving unrelated settings silently freezes a request-derived URL—or an accidentally pasted Home Assistant Ingress URL—into SQLite and causes subsequent `BASE_URL` environment variable changes to appear to do nothing.

## What Changes

- **BREAKING** Change `base_url` precedence so the `BASE_URL` environment variable is authoritative over the SQLite `settings.base_url` value, with request-derived URLs used only as a non-persisted fallback.
- Normalize `base_url` by trimming trailing slashes and rejecting values containing `/api/hassio_ingress/` with HTTP 422.
- Honor sanitized `X-Forwarded-Host` (when `TRUST_PROXY=true`) alongside `X-Forwarded-Proto` and static `BASE_PATH` (never `X-Ingress-Path`) when deriving the request fallback URL.
- Update `internal/notify` (`Store.GetBaseURL`) to use the same `BASE_URL`-first resolution instead of reading SQLite directly.
- Expose `base_url_source` (`"env" | "db" | "request"`) and `base_url_configured` (the explicit SQLite override, or `""`) from `GET /api/settings`, and reject conflicting `base_url` updates on `PATCH /api/settings` with HTTP 409 when `BASE_URL` is managed by the environment.
- Update the General settings panel so env-managed `base_url` renders as read-only with a `"Managed by BASE_URL environment variable"` notice, and unmanaged `base_url` shows the derived URL as a placeholder, only PATCHes `base_url` when edited, and allows clearing the override.
- Add a conservative SQLite migration to remove previously persisted `/api/hassio_ingress/` values from `settings.base_url` without touching legitimate user-configured URLs, and log a startup notice if a SQLite `base_url` row is shadowed by `BASE_URL`.

## Capabilities

### New Capabilities
<!-- None; all changes extend or refine existing capabilities. -->

### Modified Capabilities
- `subpath-ingress`: Enforce `BASE_URL` env > SQLite > request-derived precedence, `X-Forwarded-Host` support when `TRUST_PROXY=true`, trailing-slash normalization, rejection of `/api/hassio_ingress/` values, and `notify.Store.GetBaseURL` parity.
- `self-hosted-deployment`: Define authoritative `BASE_URL` environment precedence, `GET /api/settings` source metadata, HTTP 409 guard on conflicting UI edits, startup shadowed-row logging, and SQLite cleanup of polluted ingress URLs.
- `web-ui`: Update General settings behavior so env-managed `base_url` is read-only and unmanaged edits only persist `base_url` when explicitly modified.
- `documentation`: Document authoritative `BASE_URL` precedence and UI read-only behavior in the configuration reference and self-hosting handbook.

## Impact

- Backend: `internal/api/server.go`, `internal/notify/notify.go`, `cmd/itemized/main.go`, `internal/db/migrations/012_clean_ingress_base_url.sql`
- Frontend: `web/src/api.ts`, `web/src/components/settings/GeneralSettingsPanel.tsx`
- Tests: `internal/api/subpath_test.go`, `internal/api/api_test.go`, `internal/notify/notify_test.go`, `web/src/pages/SettingsPage.test.tsx`
- Docs & Changelog: `docs/self-hosting/configuration.md`, `docs/self-hosting/README.md`, `docs/configure/troubleshooting.md`, generated `README.md` and `web/src/generated/help/index.ts`, `changelog.d/Fixed/fix-base-url-precedence.md`
