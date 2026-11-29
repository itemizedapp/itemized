# Design

## Context

See `proposal.md` for motivation. Currently `web/scripts/docs/screenshots.ts` builds `./cmd/itemized` and starts a temporary local server with `DEMO_MODE=true` so the SQLite database is populated with sample household data and requests are automatically authenticated as the seeded admin user. To hide demo chrome, the script currently injects `HIDE_DEMO_BANNER_CSS` (`[data-testid="demo-banner"] { display: none !important; }`).

However, when `authStatus.demo_mode` is `true`, the frontend renders additional demo-only UI beyond the global countdown banner:
- `SettingsPage.tsx` renders an amber `"Demo mode is active: ..."` notice banner (without `data-testid="demo-banner"`).
- `AccountPreferencesPanel.tsx` renders `"Disabled in demo mode"`, disables email/password inputs and the **Update Account** button, and displays demo-specific Appearance copy (`"Changes apply locally in this demo session."`).
- `NotificationsCard.tsx` renders `"Disabled in demo mode"`, skips querying `/api/notifications/*`, and disables device enrollment, test notification, and digest schedule controls.
- `Layout.tsx` hides the sidebar sign-out button in demo mode.

## Goals / Non-Goals

**Goals:**
- Capture all standard documentation and in-app Help screenshots (`docs/assets/*.png`) with zero demo-mode banners, inline `"Disabled in demo mode"` indicators, demo-session helper copy, or demo-disabled controls.
- Keep `DEMO_MODE=true` runtime behavior and backend sandboxing completely unchanged for actual users and `demo.itemizedapp.com`.
- Keep screenshot capture deterministic, self-contained, and reproducible via `make docs-screenshots`.

**Non-Goals:**
- Changing production or demo-mode UI behavior in `web/src/` or backend behavior in `internal/` / `cmd/`.
- Adding a separate non-demo CLI seeding command or test-only auth bypass in the Go binary.

## Decisions

### 1. Intercept `/api/auth/status` in Playwright instead of hiding elements with CSS
- **Choice**: Register a helper on both Playwright `BrowserContext` instances (desktop and mobile) in `web/scripts/docs/screenshots.ts` using `context.route("**/api/auth/status", ...)` that forwards the real request via `route.fetch()`, parses the JSON body, sets `demo_mode: false`, deletes `demo_reset_at`, and fulfills the response. Remove `HIDE_DEMO_BANNER_CSS`.
- **Rationale**: Setting `demo_mode: false` at the API boundary causes the entire React application (`Layout`, `SettingsPage`, `AccountPreferencesPanel`, `NotificationsCard`, etc.) to render its authentic normal-household UI—eliminating both top banners, inline `"Disabled in demo mode"` badges, demo-session copy, and disabled control states in one place with zero production code changes.
- **Alternatives considered**:
  - *CSS hiding (`data-testid` on the Settings banner)*: Only removes the yellow banner while leaving `"Disabled in demo mode"` badges, demo copy, and greyed-out buttons visible in `settings.png` and `settings-notifications.png`.
  - *Two-phase server launch (seed with `DEMO_MODE=true`, restart without `DEMO_MODE` and log in)*: The demo seed inserts a non-usable placeholder password hash (`demoDisabledPasswordHash`), so logging in without `DEMO_MODE=true` would require mutating the SQLite database or adding a test-only auth backdoor in Go.

### 2. Mock read-only `/api/notifications/*` GET responses during screenshot capture
- **Choice**: In the same Playwright context helper, intercept `GET /api/notifications/config`, `GET /api/notifications/preferences`, and `GET /api/notifications/targets` and fulfill them with deterministic, realistic household JSON:
  - `/api/notifications/config`: `{ enabled: true, vapid_public_key: "BDocsScreenshotPlaceholderKey", timezone: "Local" }`
  - `/api/notifications/preferences`: `{ digest_time: "08:30", expiration_enabled: true, shopping_list_enabled: true, timezone: "Local" }`
  - `/api/notifications/targets`: `{ targets: [{ id: 1, channel: "web_push", label: "iPhone", created_at: "2026-11-20T09:00:00Z", last_used_at: "2026-11-28T08:30:00Z", last_error: null }] }`
- **Rationale**: When `demoMode` is `false`, `NotificationsCard` enables its three `useQuery` hooks, which hit endpoints that return HTTP 403 when the backend runs with `DEMO_MODE=true`. Mocking these three read-only GET responses prevents 403 errors and lets `settings-notifications.png` showcase enabled controls, an enrolled device, and active daily digest preferences matching `docs/configure/push-notifications.md`.
- **Alternatives considered**:
  - *Returning an empty `targets: []` list*: Also works cleanly, but leaves **Send Test Notification** disabled; including one sample enrolled device (`iPhone`) enables both **Enable on This Device** (since the browser's local endpoint hash won't match) and **Send Test Notification**, giving a more complete visual reference.

### 3. Keep `user.email` (`demo@itemizedapp.com`) untouched or leave backend user payload intact
- **Choice**: Keep the rest of the `/api/auth/status` payload (including `user`) unchanged from the live server response so all screenshot routes remain consistent with the seeded database.

## Risks / Trade-offs

- **Future Settings screenshots hitting other demo-blocked GET endpoints** → If `screenshots.ts` later adds captures for `/settings?tab=api-tokens` (which calls `GET /api/tokens`, blocked in `DEMO_MODE=true`), the same Playwright route helper will need a mock for `/api/tokens`. Currently `screenshots.ts` only captures `/settings`, `/settings?tab=notifications`, and `/settings?tab=printing` (whose GET endpoints `/api/printers` and `/api/label-templates` are allowed in demo mode).
- **Mocked notification payload drift** → Keep the mocked JSON fields aligned with `NotificationConfig`, `NotificationPreferences`, and `NotificationTarget` in `web/src/api.ts`; TypeScript types can be imported or mirrored in `screenshots.ts` to catch field renames at type-check time.
