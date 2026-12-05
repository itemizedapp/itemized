# Proposal

## Why

Home Assistant users running itemized behind Supervisor Ingress via `itemized-ha-app` currently have to create and log into a separate itemized account even though Home Assistant already authenticates them, and printed QR label deep links (`/app/<slug>/go/i/42`) do not route inside the HA app-panel iframe. Adding an opt-in Home Assistant mode removes redundant sign-in friction while keeping non-HA deployments and standard `TRUST_INGRESS_HEADER` semantics strictly isolated and secure.

## What Changes

- Add an opt-in `AUTH_MODE` environment variable (`local` default, `home_assistant`), `HA_TRUSTED_PROXIES` (default `172.30.32.2/32`), and optional `HA_APP_SLUG` (validated path segment).
- When `AUTH_MODE=home_assistant`:
  - Trust `X-Remote-User-Id`, `X-Remote-User-Name`, `X-Remote-User-Display-Name`, `X-Remote-User-Groups`, and `X-Ingress-Path` **only** when the direct TCP peer IP (`r.RemoteAddr`, never `X-Forwarded-For`) matches `HA_TRUSTED_PROXIES`.
  - Disable local password setup, local login, logout, OIDC endpoints/settings, and admin user creation/role-edit/password-reset with HTTP 403, while preserving `Authorization: Bearer itm_...` Personal API Tokens from any client.
  - Reject mutating header-authenticated requests carrying `Sec-Fetch-Site: cross-site` with HTTP 403.
  - Auto-provision and per-request sync (write-on-change only) users via an additive `user_identities` table plus `display_name` and `username` columns on `users`, mapping `system-admin` in `X-Remote-User-Groups` to `admin` and all others to `member` (without auto-promoting a non-admin first user on an empty DB, and bypassing `ErrLastAdmin` on HA demotion).
  - Use stateless per-request header authentication (no `itemized_session` cookie) and expose `auth_mode` on `GET /api/auth/status`.
  - Derive default `base_url` as `<proto>://<host>/app/<HA_APP_SLUG>` when `HA_APP_SLUG` is set and neither `BASE_URL` env nor explicit SQLite `base_url` override is configured.
- In `AUTH_MODE=local`, count local-capable accounts (`password_hash NOT LIKE '!%'`) for first-run setup so switching back from `home_assistant` on an HA-only database does not lock out administrator setup.
- Update the frontend to display `display_name || username || email`, hide Logout/OIDC/local-account forms in HA mode (while keeping Theme, Quick Actions, API Tokens, Notifications, and stale-user deletion), show an HA-access-required view if opened unauthenticated, and implement one-way inbound HA app-panel routing (`home-assistant/subscribe-properties` -> React Router `navigate`).

## Capabilities

### New Capabilities
<!-- None; all changes extend existing auth, ingress, label printing, UI, and documentation specs. -->

### Modified Capabilities
- `user-auth`: Add opt-in `AUTH_MODE=home_assistant` trusted-header authentication, `user_identities` provisioning, change-only role/profile sync, disabled local/OIDC auth endpoints, Bearer API token preservation, CSRF check, and local-capable setup count safeguard.
- `subpath-ingress`: Restrict trusted `X-Ingress-Path` to `HA_TRUSTED_PROXIES` in HA mode, add HA panel `base_url` derivation via `HA_APP_SLUG`, and add HA app-panel `home-assistant/subscribe-properties` inbound deep-link routing.
- `label-printing`: Ensure QR label payloads in HA mode encode `<ha-origin>/app/<HA_APP_SLUG>/go/{i,p,l}/<id>` by default (or the configured canonical `base_url` override) and never include `/api/hassio_ingress/<token>`.
- `web-ui`: Adapt Auth, Layout, Account, and Users & SSO views for `auth_mode === "home_assistant"`.
- `documentation`: Document `AUTH_MODE`, `HA_TRUSTED_PROXIES`, `HA_APP_SLUG`, HA mode behavior, and `itemized-ha-app` wrapper setup in the configuration reference and self-hosting docs.

## Impact

- Backend: `cmd/itemized/main.go`, `internal/auth/auth.go`, `internal/api/server.go`, `internal/basepath/basepath.go`, `internal/db/migrations/013_home_assistant_identities.sql`
- Frontend: `web/src/api.ts`, `web/src/hooks/useHomeAssistantPanel.ts`, `web/src/App.tsx`, `web/src/components/Layout.tsx`, `web/src/pages/AuthPage.tsx`, `web/src/pages/SettingsPage.tsx`, `web/src/components/settings/AccountPreferencesPanel.tsx`, `web/src/components/settings/UsersSsoPanel.tsx`
- Tests: `internal/auth/auth_test.go`, `internal/api/ha_mode_test.go`, `internal/api/subpath_test.go`, `web/src/hooks/useHomeAssistantPanel.test.tsx`, `web/src/App.test.tsx`, `web/src/components/Layout.test.tsx`, `web/src/pages/SettingsPage.test.tsx`
- Docs & Changelog: `docs/self-hosting/configuration.md`, `docs/self-hosting/README.md`, `docs/configure/accounts-and-sso.md`, generated `README.md` and `web/src/generated/help/index.ts`, `changelog.d/Added/home-assistant-mode.md`
