# Design

## Context

See [proposal.md](./proposal.md) for motivation. Currently:
- `internal/api/authconfig.go` trusts Supervisor identity headers from `172.30.32.2/32`, whereas HA Core runs on host networking (`172.30.32.1`), which cannot be trusted by IP when optional port `8080` is published. Consequently, `itemized-hass` must authenticate with a standard `itm_...` Personal API Token (`internal/auth/tokens.go`).
- `internal/api/shopping_broker.go` already implements a non-blocking, bounded-buffer, keepalive-enabled SSE broker (`ShoppingBroker`) for `/api/shopping/events`.
- `web/src/hooks/useHomeAssistantPanel.ts` already subscribes to `home-assistant/subscribe-properties`, validates `event.source === window.parent && event.origin === window.location.origin`, and navigates React Router via `route.path`.

## Goals / Non-Goals

**Goals:**
- Provide a zero-copy-paste, explicit-consent browser pairing flow that mints normal revocable `itm_...` tokens without requiring extra Supervisor or network trust assumptions.
- Reuse the `ShoppingBroker` SSE pattern to expose a general household invalidation stream (`GET /api/events`) without coupling Home Assistant to internal DB schemas.
- Keep `GET /api/auth/status`, `GET /api/integrations`, and `ThemeContext` backward-compatible for non-HA deployments and older clients.

**Non-Goals:**
- Changing HA trusted-proxy IP rules (`172.30.32.2/32`) or bypassing token auth for HA Core.
- Removing or breaking the existing `/api/shopping/events` SSE stream used by the shopping UI.
- Introducing persistent DB migrations for pairing codes (pairing state is ephemeral and in-memory by design).

## Decisions

### 1. Ephemeral in-memory pairing store (`internal/api/pairing.go`)
- **Choice**: Store pending/approved/denied pairing requests in an in-memory mutex-guarded map with bounded capacity (e.g., 100 active entries, oldest/expired pruned on insert), a 5-minute pending TTL, and a 60-second pickup TTL after approval.
- **Code & secret format**:
  - `user_code`: 8 characters formatted as `XXXX-XXXX` from an unambiguous uppercase alphabet (`ABCDEFGHJKLMNPQRSTUVWXYZ23456789`), normalized case-insensitively on lookup.
  - `poll_secret`: 32 random bytes (hex/base64url), stored hashed via `auth.HashToken` and compared in constant time; never returned to the browser UI.
- **Security**:
  - `POST /api/auth/pairing` and `POST /api/auth/pairing/poll` are public (for clients that don't have a token yet) and protected by per-IP rate limiting (reusing the existing `RateLimiter` pattern in `internal/api/ratelimit.go`) and rejected with HTTP 403 in `DemoMode`.
  - `GET /api/auth/pairing/{code}`, `POST /api/auth/pairing/{code}/approve`, and `POST /api/auth/pairing/{code}/deny` sit inside the `authed` mux so they require a valid user session or trusted HA Ingress identity (plus existing `Sec-Fetch-Site: cross-site` rejection in HA mode).
  - Approving calls `s.Auth.CreateAPIToken(ctx, user.ID, clientName, nil)` and holds the raw `itm_...` token in memory only until the single successful `POST /api/auth/pairing/poll` pickup (or expiry), then deletes the entry immediately.
- **Alternatives considered**: Persisting pairing codes in SQLite (`014_pairing.sql`) — rejected because pairing lives for <=5 minutes and losing pending codes on container restart is harmless; avoiding a migration keeps upgrades trivial.

### 2. Path-based `/pair/:code` route + local-mode deep-link retention
- **Choice**: Route `/pair/:code` (and `/pair` manual-entry fallback) directly inside `AppRoutes` (`web/src/pages/PairPage.tsx`).
- **Rationale**: `useHomeAssistantPanel` already synchronizes `route.path` from `/app/<slug>/pair/ABCD-1234` without query parameters, and keeping `PairPage` rendered when `!authStatus.user` (or preserving the target path across `AuthPage` sign-in in `local` mode, including passing `next` for OIDC) ensures unauthenticated local-mode browsers land right back on the approval prompt after login.

### 3. General invalidation SSE stream (`GET /api/events`)
- **Choice**: Add an `EventBroker` (or generalize `ShoppingBroker` in `internal/api/shopping_broker.go`) backing `GET /api/events` on the `authed` router, while preserving `/api/shopping/events` unchanged for the Shopping UI.
- **Event contract**: Emit coarse invalidation events (`inventory.changed` and `shopping_list.changed`) with `{ "type": "<event>", "timestamp": "<rfc3339nano>" }` and `: ping\n\n` every 25s. Wire `Publish("inventory.changed")` into product, variant, barcode, item, category, location, and workflow mutation handlers, and `Publish("shopping_list.changed")` into shopping-list, shopping-cart, dismiss, and put-away mutation handlers (and item/product mutations that update low-stock/due counts).
- **Capability flag**: Advertise `"events.stream": true` in `GET /api/integrations` (`internal/api/integrations.go`).
- **Alternatives considered**: Sending full delta payloads over SSE — rejected because clients already fetch normalized state from `/api/summary` and `/api/shopping-list`, and coarse invalidation signals cannot drift out of sync with server filtering.

### 4. HA App metadata on `/api/auth/status` and UI polish
- **Choice**: Include `"pairing_enabled": !s.DemoMode` on `GET /api/auth/status`, and include `"ha_app_slug": s.HAAppSlug` only when `s.isHomeAssistantMode() && s.HAAppSlug != ""`.
- **UI**:
  - `ApiTokensPanel` computes `http://${haAppSlug.replace(/_/g, "-")}:8080` and shows a copyable helper + HACS repo badge/link (`https://my.home-assistant.io/redirect/hacs_repository/?owner=itemizedapp&repository=itemized-hass&category=integration`).
  - `NotificationsCard` accepts `authMode` and renders a clear notice when `authMode === "home_assistant"` steering users to HA Companion notifications.
  - `ThemeContext` exposes an optional `externalDark: boolean | null` (from `useHomeAssistantPanel` reading `data.darkMode ?? data.themes?.darkMode` on validated `home-assistant/properties` messages), overriding `systemDark` only when non-null and preference is `"system"`.

## Risks / Trade-offs

- **[Pairing table/map exhaustion via spam]** -> Bound the in-memory store (max 100 active entries), evict expired entries first, apply per-IP rate limiting on `POST /api/auth/pairing` and `POST /api/auth/pairing/poll`, and reject new starts with HTTP 429/503 if full.
- **[HA panel properties shape variance]** -> HA frontend versions have sent `darkMode` either top-level or under `themes.darkMode`. Reading `typeof data.darkMode === "boolean" ? data.darkMode : typeof data.themes?.darkMode === "boolean" ? data.themes.darkMode : null` and falling back to `prefers-color-scheme` when `null` handles both safely without failing if omitted.
- **[Reverse proxy buffering SSE on `/api/events`]** -> Matching `handleShoppingEvents`, set `Content-Type: text/event-stream`, `Cache-Control: no-cache`, `X-Accel-Buffering: no`, flush immediately with `: connected\n\n`, and send 25s keepalives.
