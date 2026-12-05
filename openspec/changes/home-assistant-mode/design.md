# Design

## Context

See `proposal.md` for motivation. This change builds on `fix-base-url-precedence`'s `BASE_URL` env > DB > request-derived model and adds an explicit, opt-in `AUTH_MODE=home_assistant` deployment mode tailored for Home Assistant Supervisor Ingress (`itemized-ha-app`).

Key verified Home Assistant platform facts:
- Supervisor Ingress connects from `172.30.32.2` (hassio Docker subnet `172.30.32.0/23`), strips client-supplied `X-Remote-User-*` headers, and sets `X-Remote-User-Id`, `X-Remote-User-Name`, `X-Remote-User-Display-Name`, and `X-Remote-User-Groups` (`system-admin`, `system-users`).
- HA Core sets `X-Ingress-Path`, `X-Forwarded-Proto`, and `X-Forwarded-Host`.
- HA's app panel (`ha-panel-app.ts`) renders `/app/<slug>/...` (always registered) and dedicated sidebar `/<slug>/...` (when enabled), forwarding `{ type: "home-assistant/properties", route: { prefix, path } }` in response to `{ type: "home-assistant/subscribe-properties" }`. `route.path` carries the logical route tail (excluding query parameters).
- Supervisor's `/addons/self/info` endpoint is in `api_bypass` and does **not** require `hassio_api: true` or elevated roles, and Supervisor prefers `SUPERVISOR_SOCKET` (`/run/api/supervisor.sock`) over TCP (`SUPERVISOR_TOKEN`).

## Goals / Non-Goals

**Goals:**
- Seamless zero-login experience inside Home Assistant Ingress while keeping `AUTH_MODE=local` (`TRUST_INGRESS_HEADER=true` alone) completely unchanged.
- Cryptographic/network-boundary safety: forged `X-Remote-User-*` or `X-Ingress-Path` headers from non-Supervisor peers cannot authenticate or alter paths even if port 8080 is published.
- Durable identity keyed by immutable `X-Remote-User-Id`, with mutable `username`/`display_name` and authoritative per-request role sync.
- Working QR quick-action deep links (`https://<ha>/app/<slug>/go/i/42`) inside HA's iframe without hardcoded slugs in itemized.
- Zero-config QR label URLs using `<proto>://<host>/app/<HA_APP_SLUG>` with an optional canonical DB override for LAN-vs-Nabu-Casa households.

**Non-Goals:**
- OIDC inside `AUTH_MODE=home_assistant` (explicitly disabled/hidden).
- Generic reverse-proxy forward-auth (Authelia/Authentik) support.
- Calling HA Core APIs (`/core/api/config`) or requiring `hassio_api: true` / `homeassistant_api: true`.
- Outbound two-way `home-assistant/navigate` sync (deferred beyond v1; one-way inbound handles QR deep links cleanly without back-button history risks).

## Decisions

### 1. Trust boundary: `AUTH_MODE=home_assistant` + `HA_TRUSTED_PROXIES` peer-IP check
- **Choice**: Parse `AUTH_MODE` (`local` default, `home_assistant`; fatal on unknown values) and `HA_TRUSTED_PROXIES` (default `172.30.32.2/32`; fatal on invalid CIDR/IP) at startup. In `home_assistant` mode, accept `X-Remote-User-*` and `X-Ingress-Path` **only** when `stripPort(r.RemoteAddr)` matches `HA_TRUSTED_PROXIES` (never consult `X-Forwarded-For` for this trust check).
- **Rationale**: Even if a user publishes port 8080 on LAN, `RemoteAddr` is the LAN client IP (not `172.30.32.2`), so header spoofing fails closed with HTTP 403.
- **Alternatives considered**: Relying purely on the wrapper leaving port 8080 unpublished was rejected because a single port-mapping toggle would expose unauthenticated admin access.

### 2. Additive identity schema (`user_identities` + `display_name`/`username`)
- **Choice**: Add migration `013_home_assistant_identities.sql`:
  - `CREATE TABLE user_identities (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, provider TEXT NOT NULL, subject TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(provider, subject))` + index on `user_id`.
  - `ALTER TABLE users ADD COLUMN display_name TEXT;`
  - `ALTER TABLE users ADD COLUMN username TEXT;`
  Provisioned HA users get synthetic `email = "ha-<sanitized-id>@home-assistant.local"` (falling back to a short SHA-256 hex suffix if needed for uniqueness/safety) and `password_hash = "!ha-managed"` (never matches bcrypt).
- **Rationale**: Avoids rebuilding the `users` table (referenced by 7 tables via foreign keys), keeps `user.email` non-null for existing queries/JSON consumers, and keeps OIDC columns cleanly separated.
- **Switchback safeguard**: Update `LocalUserCount` (used by `AUTH_MODE=local` setup check) to `SELECT COUNT(1) FROM users WHERE password_hash NOT LIKE '!%'` so switching back to `local` on an HA-only database does not lock out first-run admin setup.

### 3. Per-request change-only role & profile sync
- **Choice**: Map `X-Remote-User-Groups` tokens: `"system-admin"` -> `admin`, else `member`. On every trusted HA request, resolve `(provider='home_assistant', subject=X-Remote-User-Id)`. If missing, provision with that exact role (do **not** auto-promote a non-admin first user on an empty DB). If present, update `(role, username, display_name)` **only** when any value changed, bypassing `ErrLastAdmin` on HA demotion.
- **Rationale**: Keeps HA as the single source of truth with zero SQLite write overhead on steady-state requests.

### 4. Stateless header auth + Bearer token preservation + CSRF guard
- **Choice**:
  - `requireAuthMiddleware` checks `Authorization: Bearer` first (so `itm_...` API tokens work for HA REST sensors/blueprints from any peer IP and identify the token owner). Otherwise, in `home_assistant` mode, authenticate from trusted HA headers with `auth.WithAuth(ctx, user, nil)` (no `sessions` row or `itemized_session` cookie).
  - For mutating `/api/*` requests (`POST`, `PUT`, `PATCH`, `DELETE`) authenticated via HA headers (no Bearer token), reject `Sec-Fetch-Site: cross-site` with HTTP 403 as CSRF defense-in-depth alongside HA's `SameSite=Lax` cookie and unguessable ingress token path.
  - Disable `/api/auth/setup`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/oidc/*`, `POST /api/users`, `PATCH /api/users/{id}`, and `POST /api/users/{id}/reset-password` with HTTP 403. Keep `GET /api/users` and `DELETE /api/users/{id}` (non-self) enabled so HA admins can prune departed or legacy local users (which also cascades their API tokens).

### 5. One-way inbound HA app-panel deep-link routing (A5.1)
- **Choice**: Add `useHomeAssistantPanel` hook inside `BrowserRouter` (active when `window.parent !== window` and `auth_mode === "home_assistant"` or `appBasePath.startsWith("/api/hassio_ingress/")`):
  - Sends `{ type: "home-assistant/subscribe-properties" }` (omitting `handleSafeArea` so HA retains native safe-area padding).
  - Validates `event.source === window.parent && event.origin === window.location.origin && event.data?.type === "home-assistant/properties"`.
  - Sanitizes `event.data.route?.path` (must start with single `/`, no `//`, `\`, or control chars) and calls `navigate(path)` when non-empty and different from `location.pathname`.
  - Unsubscribes on unmount.
- **Rationale**: Solves QR deep links (`/app/<slug>/go/i/42` and `/<slug>/go/i/42`) cleanly with minimal risk of interfering with HA Companion App back-button history.

### 6. HA panel `base_url` derivation (`HA_APP_SLUG`)
- **Choice**: Validate `HA_APP_SLUG` at startup (`^[A-Za-z0-9_-]+$`). In `home_assistant` mode, when `BASE_URL` env and persisted `settings.base_url` are both empty and `HA_APP_SLUG != ""`, `baseURL()` derives `<proto>://<host>/app/<HA_APP_SLUG>` (using `X-Forwarded-Proto` + sanitized `X-Forwarded-Host` when `TrustProxy=true`, else request scheme + `r.Host`).
- **Wrapper (`itemized-ha-app`) contract**:
  - `config.yaml` exposes `auth_mode: list(home_assistant|local)`, keeps `hassio_api: false` and `homeassistant_api: false`, and keeps `base_url` optional/hidden-advanced (exported only if set).
  - `run.sh` fetches `slug` once at startup via `SUPERVISOR_SOCKET` (`/run/api/supervisor.sock` `/addons/self/info`, falling back to `SUPERVISOR_TOKEN` on older Supervisors) and exports `HA_APP_SLUG`, `AUTH_MODE`, `TRUST_INGRESS_HEADER=true`, and `TRUST_PROXY=true`.
  - Households mixing LAN desktop access and mobile scanning over Nabu Casa can optionally enter their Nabu Casa panel URL (`https://<id>.ui.nabu.casa/app/<slug>`) in Settings -> General to pin printed QR labels.

## Risks / Trade-offs

- **Upgrading existing HA add-on installs from local accounts to HA mode** → Inventory data is household-shared and unaffected, and legacy `api_tokens` continue to work so existing HA blueprints do not break; legacy user rows remain visible in Users & SSO for optional deletion by an HA admin.
- **Query strings not forwarded in `ha-panel-app` `route.path`** → QR routes (`/go/{i,p,l}/{id}`) have no query params so deep links work reliably; in-iframe Web Push click targets using `/?status=...` remain noted as unsupported inside HA's panel protocol (users are guided toward itemized's HA blueprints + `notify.mobile_app_*`).
- **Two-way URL bar sync deferred** → Opening `/app/<slug>/go/i/42` routes directly to the item, while subsequent in-app clicks update iframe history only rather than HA's outer address bar; `home-assistant/navigate` can be added incrementally later without breaking changes.

## Migration Plan

1. Ensure `fix-base-url-precedence` (including migration 012) lands first so migration `013_home_assistant_identities.sql` applies cleanly in sequence.
2. Deploy updated itemized image; migration 013 adds `user_identities`, `users.display_name`, and `users.username` non-destructively.
3. `itemized-ha-app` exports `AUTH_MODE=home_assistant`, `TRUST_INGRESS_HEADER=true`, `TRUST_PROXY=true`, and `HA_APP_SLUG` from `SUPERVISOR_SOCKET`.
4. Rollback: setting `AUTH_MODE=local` immediately restores local password login (and `LocalUserCount` allows local admin setup if no local password user exists).
