# Proposal

## Why

Pairing `itemized-hass` (and other external clients) with `itemized` currently requires users to navigate into **Settings -> API Tokens**, manually generate and copy an `itm_...` token, and guess the App's internal Docker hostname (`http://<slug-with-dashes>:8080`). Meanwhile, Home Assistant waits up to 5 minutes between polls to see inventory or shopping-list edits made in the UI, and the web UI still exposes browser Web Push setup and OS-only theme detection inside Home Assistant Ingress panels.

## What Changes

- Add a browser-based pairing / device-code flow (`POST /api/auth/pairing`, `POST /api/auth/pairing/poll`, `GET /api/auth/pairing/{code}`, `POST /api/auth/pairing/{code}/approve`, `POST /api/auth/pairing/{code}/deny`) and a path-based web approval screen (`/pair/:code` and `/pair`) that issues a standard revocable `itm_...` Personal API Token upon explicit user approval.
- Expose `pairing_enabled` and (when `AUTH_MODE=home_assistant` and `HA_APP_SLUG` is configured) `ha_app_slug` on `GET /api/auth/status` so the web UI can surface the internal Docker URL and HACS link without duplicating configuration.
- Add a household-wide authenticated invalidation SSE stream at `GET /api/events` emitting `inventory.changed` and `shopping_list.changed` events, and advertise `events.stream: true` on `GET /api/integrations`.
- Polish the Home Assistant Ingress web experience:
  - Display a Home Assistant integration helper (derived internal URL `http://<slug-with-dashes>:8080` and 1-click HACS installation link) on **Settings -> API Tokens** when running as the HA App.
  - Display a Home Assistant guidance banner on **Settings -> Notifications** explaining that browser Web Push is unreliable under rotating Ingress paths and Companion App WebViews and steering users toward Home Assistant notifications.
  - Synchronize the `system` theme preference with optional dark-mode state delivered by Home Assistant `home-assistant/properties` panel messages (falling back to `prefers-color-scheme: dark` when absent).

## Capabilities

### New Capabilities

_(None — all changes extend existing durable capabilities.)_

### Modified Capabilities

- `user-auth`: Add browser-mediated pairing / device-code flow for Personal API Token issuance and expose `pairing_enabled` and `ha_app_slug` on `GET /api/auth/status`.
- `integration-discovery`: Advertise `events.stream: true` on `GET /api/integrations` and add the authenticated `GET /api/events` SSE invalidation stream.
- `subpath-ingress`: Extend Home Assistant `home-assistant/properties` panel handling to support `/pair/:code` deep links and optional dark-mode state sync.
- `web-ui`: Add the `/pair/:code` approval screen, HA App helper on API Tokens settings, HA guidance banner on Notifications settings, and HA panel dark-mode tracking for `system` theme.

## Impact

- Backend Go API (`internal/api/`): new pairing store and handlers, general SSE broker and `GET /api/events` endpoint wired into mutation handlers, updates to `handleAuthStatus` and `handleIntegrations`.
- Frontend React app (`web/src/`): new `PairPage` route (`/pair` and `/pair/:code`), updates to `ApiTokensPanel`, `NotificationsCard`, `SettingsPage`, `useHomeAssistantPanel`, and `ThemeContext`.
- Downstream consumers: `itemized-hass` consumes the pairing endpoints, `GET /api/events`, and `events.stream` capability with graceful fallback for older servers.
