# Design

## Context

See `proposal.md` for motivation. In the current codebase:
- `internal/api/server.go` (`baseURL` and `getSetting`) resolves `settings.base_url` from SQLite ahead of `os.Getenv("BASE_URL")`.
- `internal/notify/notify.go` (`Store.GetBaseURL`) reads only `settings.base_url` from SQLite and ignores `BASE_URL`.
- `GeneralSettingsPanel.tsx` initializes its `baseUrl` state from `GET /api/settings`'s resolved `base_url` (which collapses env, DB, and request-derived values into one string) and sends `base_url` on every `PATCH /api/settings` submission, even when only `currency_code` or `due_date_average_count` changed.
- `baseURL()` falls back to `r.Host` without consulting `X-Forwarded-Host`, so behind a reverse proxy or Home Assistant Ingress without `BASE_URL` set, `r.Host` reflects the upstream container host rather than the public host.

## Goals / Non-Goals

**Goals:**
- Make `BASE_URL` environment configuration strictly authoritative over SQLite `settings.base_url`.
- Prevent accidental persistence of request-derived (or rotating Ingress) URLs into SQLite.
- Expose clear source/override metadata (`base_url_source`, `base_url_configured`) to the UI and make the field read-only when env-managed.
- Unify `base_url` resolution across API handlers and `internal/notify`.
- Safely clean up previously polluted `/api/hassio_ingress/` values in existing SQLite databases.

**Non-Goals:**
- Home Assistant authentication, trusted headers, app-panel routing, or slug discovery (handled separately in `home-assistant-mode`).
- Changing env-over-DB behavior for unrelated settings (`llm_*`, `oidc_*`) unless separately requested.

## Decisions

### 1. Precedence: `BASE_URL` env > explicit DB `settings.base_url` > request-derived fallback
- **Choice**: Resolve `BASE_URL` env first; if empty, check SQLite `settings.base_url`; if empty, derive from request headers (`X-Forwarded-Proto` + sanitized `X-Forwarded-Host` when `TrustProxy=true`, else `r.TLS`/`r.Host`) + static `s.BasePath` (never `X-Ingress-Path`).
- **Rationale**: Matches standard 12-factor / Docker Compose / HA add-on expectations where environment configuration is the operator's source of truth and immediately resolves silent env-ignored bugs on existing databases.
- **Alternatives considered**:
  - *Keep DB-wins and only fix UI dirty-checking*: Would leave already-polluted databases broken and still make `BASE_URL` edits in Docker Compose appear to do nothing whenever a DB row exists.
  - *Introduce a second `PUBLIC_URL` env var*: Adds configuration clutter without fixing existing `BASE_URL` setups.

### 2. API metadata & conflict protection
- **Choice**: `GET /api/settings` returns:
  - `base_url`: effective normalized URL (trailing `/` trimmed).
  - `base_url_source`: `"env" | "db" | "request"`.
  - `base_url_configured`: persisted SQLite value (`""` if absent).
  On `PATCH /api/settings`:
  - Trim whitespace and trailing `/`.
  - Reject values containing `/api/hassio_ingress/` with HTTP 422.
  - If `BASE_URL` env is set and `req["base_url"]` is present with a normalized value that differs from the env value, return HTTP 409 Conflict (`"base_url is managed by the BASE_URL environment variable"`). If omitted or identical, allow the rest of the PATCH to proceed.
  - If `BASE_URL` is unset and `req["base_url"]` is `""`, delete the `settings.base_url` row (or store `""`) so resolution cleanly falls back to `"request"`.
- **Rationale**: Returning 409 on conflicting edits fails loudly for API clients, while tolerating omitted or identical values avoids breaking legacy callers.

### 3. `X-Forwarded-Host` sanitization on request-derived fallback
- **Choice**: When `TrustProxy=true`, take the first comma-separated host from `X-Forwarded-Host`, validate that it contains no whitespace, path separators (`/` or `\`), `?`, `#`, or control characters, and use it before `r.Host`.
- **Rationale**: Ensures reverse proxies (including HA Core/Ingress when `TRUST_PROXY=true`) surface the browser-facing host rather than `localhost:8080` or `172.30.33.x:8080`, while guarding against host header injection.

### 4. Shared resolution helper for `internal/notify`
- **Choice**: Update `notify.Store.GetBaseURL` to check `strings.TrimRight(strings.TrimSpace(os.Getenv("BASE_URL")), "/")` before querying SQLite `settings.base_url`.
- **Rationale**: Eliminates the divergence where VAPID subscriber generation ignored `BASE_URL`.

### 5. UI dirty tracking and read-only env indicator
- **Choice**: In `GeneralSettingsPanel.tsx`:
  - Track `baseUrlDirty` state reset whenever `settings` loads.
  - When `settings.base_url_source === "env"`, disable the Base URL input, show `settings.base_url`, render `"Managed by BASE_URL environment variable"`, and omit `base_url` from the PATCH body.
  - Otherwise, bind the input to `base_url_configured`, display `settings.base_url` as the `placeholder`, and include `base_url` in the PATCH body only when `baseUrlDirty` is true.
- **Rationale**: Saving currency or rolling-average settings never writes a derived placeholder into SQLite, and admins can clear a prior override by emptying the field.

### 6. Safe cleanup migration & startup warning
- **Choice**:
  - Migration `012_clean_ingress_base_url.sql`: `DELETE FROM settings WHERE key = 'base_url' AND value LIKE '%/api/hassio_ingress/%';`.
  - Startup check in `cmd/itemized/main.go` (or server init): if `BASE_URL` env is non-empty and SQLite `settings.base_url` exists with a different normalized value, log a clear warning that `BASE_URL` overrides the stored DB value.
- **Rationale**: Fixes broken Ingress databases automatically without deleting legitimate manual URLs, and makes the env-over-DB transition transparent in logs.

## Risks / Trade-offs

- **Docker user who previously set `BASE_URL` in Compose AND overrode it in UI** → Startup warning logs the shadowed DB value, DB row is preserved non-destructively (not deleted), and `Upgrade note:` in the changelog calls out the precedence fix.
- **Tests or scripts calling `PATCH /api/settings` with `base_url` while `BASE_URL` env is set** → Returning 409 only when the submitted value differs from env (and updating any internal tests accordingly) avoids gratuitous breakage.

## Migration Plan

1. Deploy new binary/container; migration `012_clean_ingress_base_url.sql` deletes any polluted `/api/hassio_ingress/` `settings.base_url` rows automatically.
2. If `BASE_URL` env is configured and differs from an existing non-ingress `settings.base_url` row, startup logs a notice while using `BASE_URL`.
3. Rollback requires no destructive schema reversal because migration 012 only removes invalid rotating ingress tokens and preserves valid rows.
