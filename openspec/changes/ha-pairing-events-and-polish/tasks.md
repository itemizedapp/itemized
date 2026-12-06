# Tasks

## 1. Browser Pairing API and Auth Status Metadata

- [x] 1.1 Implement the bounded in-memory pairing store and HTTP handlers (`POST /api/auth/pairing`, `POST /api/auth/pairing/poll`, `GET /api/auth/pairing/{code}`, `POST /api/auth/pairing/{code}/approve`, `POST /api/auth/pairing/{code}/deny`) in `internal/api/pairing.go` with per-IP rate limiting, demo-mode 403 rejection, `Sec-Fetch-Site` enforcement via `authed`, and one-time `itm_...` token pickup; verify with unit and HTTP handler tests covering happy path, denial, expiration, invalid `poll_secret`, rate limiting, and HA trusted-header approval (`go test ./internal/api/...`).
- [x] 1.2 Extend `GET /api/auth/status` in `internal/api/server.go` to return `pairing_enabled` and (when `AUTH_MODE=home_assistant` and `HA_APP_SLUG` is non-empty) `ha_app_slug`; verify with tests in `internal/api/ha_mode_test.go` and `internal/api/api_test.go`.

## 2. Household Event Stream (`GET /api/events`)

- [x] 2.1 Add the authenticated `GET /api/events` SSE endpoint and broker (`internal/api/event_broker.go` or extending `internal/api/shopping_broker.go`), wire `inventory.changed` and `shopping_list.changed` emissions into inventory, taxonomy, and shopping-list mutation handlers, and advertise `"events.stream": true` on `GET /api/integrations` (`internal/api/integrations.go`); verify with unit/integration tests covering auth enforcement, keepalive/connection framing, mutation event delivery, and `/api/integrations` capability assertions (`go test ./internal/api/...`).

## 3. Browser Pairing Screen and Home Assistant Web UI Polish

- [x] 3.1 Add `web/src/pages/PairPage.tsx` and `/pair` + `/pair/:code` routes in `web/src/App.tsx` (preserving target route across `local`-mode login), and update `web/src/api.ts` types for `AuthStatus` (`pairing_enabled`, `ha_app_slug`); verify with Vitest component/route tests covering approve, deny, invalid/expired codes, and unauthenticated local redirect.
- [x] 3.2 Update `web/src/components/settings/ApiTokensPanel.tsx` to display the copyable internal App URL (`http://<slug-with-dashes>:8080`) and 1-click HACS installation link when `authMode === "home_assistant"` and `haAppSlug` is present, and update `web/src/components/NotificationsCard.tsx` (and `SettingsPage.tsx`) to display the Home Assistant notifications guidance banner when `authMode === "home_assistant"`; verify with Vitest tests for both `home_assistant` and `local` modes.
- [x] 3.3 Update `web/src/hooks/useHomeAssistantPanel.ts` and `web/src/components/ThemeContext.tsx` (plus `web/src/App.tsx`) to forward optional `darkMode` / `themes.darkMode` state from validated `home-assistant/properties` messages to `system` theme resolution while preserving explicit `light`/`dark` choices and OS `prefers-color-scheme` fallback; verify with unit tests in `useHomeAssistantPanel.test.tsx` and theme tests.
- [x] 3.4 Update `docs/self-hosting/README.md`, `docs/configure/accounts-and-sso.md`, and regenerate embedded help (`web/src/generated/help/index.ts`) if applicable to document browser pairing and `GET /api/events`; verify with docs/help build checks.

## 4. Verification and Changelog

- [x] 4.1 Run Go verification (`go test ./...`, `go vet ./...`, and `gopls check` on Go files) and frontend verification (`cd web && npm test -- --run && npm run build`) and confirm all checks pass with zero errors.
- [x] 4.2 Add a changelog fragment at `changelog.d/Added/ha-pairing-events-and-polish.md` following `.agents/rules/changelog.md` and verify formatting with `make release-check`.
