## ADDED Requirements

### Requirement: Browser pairing approval view
The web application SHALL provide `/pair/:code` (and `/pair` fallback) routes for authenticated users to review a pending pairing request's client name and verification code and click **Approve** or **Deny**, displaying clear completion, denial, or expired/invalid status without exposing the generated token in the browser.

#### Scenario: Authenticated user approves a pairing request from the panel or browser
- **WHEN** an authenticated user navigates to `/pair/ABCD-1234` (directly or via `/app/<slug>/pair/ABCD-1234`), sees `"Home Assistant"` and code `ABCD-1234`, and clicks **Approve**
- **THEN** the application calls `POST /api/auth/pairing/ABCD-1234/approve` and displays a confirmation instructing the user to return to their client setup

#### Scenario: Authenticated user denies or visits an expired pairing code
- **WHEN** an authenticated user clicks **Deny** on `/pair/ABCD-1234` or opens an unknown/expired pairing code
- **THEN** the application calls `POST /api/auth/pairing/ABCD-1234/deny` (for active codes) or displays an actionable expired/not-found message with no approval option

#### Scenario: Unauthenticated user visits a pairing link in local mode
- **WHEN** an unauthenticated user visits `/pair/ABCD-1234` in `local` auth mode
- **THEN** the application presents the sign-in screen and returns to `/pair/ABCD-1234` once authentication completes

### Requirement: Home Assistant integration helper on API Tokens settings
When `GET /api/auth/status` reports `auth_mode: "home_assistant"` and a non-empty `ha_app_slug`, the **API Tokens** panel in Settings SHALL display a Home Assistant connection card showing the internal Docker URL (`http://<slug-with-dashes>:8080`) with a copy button and a direct link to install the `itemized-hass` integration via HACS.

#### Scenario: HA App user opens API Tokens settings
- **WHEN** `auth_mode` is `"home_assistant"` and `ha_app_slug` is `"727c692a_itemized"` and a user opens **Settings -> API Tokens**
- **THEN** the panel displays `http://727c692a-itemized:8080` as a copyable server URL alongside a link to add `itemizedapp/itemized-hass` in HACS

#### Scenario: Non-HA deployments do not show the HA App helper
- **WHEN** `auth_mode` is `"local"` or `ha_app_slug` is empty
- **THEN** the **API Tokens** panel omits the internal App URL helper card

### Requirement: Home Assistant guidance on Notifications settings
When `auth_mode` is `"home_assistant"`, **Settings -> Notifications** SHALL display an informational notice explaining that browser Web Push is unreliable inside Home Assistant Ingress and Companion App WebViews and recommending Home Assistant Companion notifications via `itemized-hass`.

#### Scenario: HA App user opens Notifications settings
- **WHEN** `auth_mode` is `"home_assistant"` and a user opens **Settings -> Notifications**
- **THEN** an informational callout is shown above the Web Push controls explaining why Home Assistant notifications via `itemized-hass` are recommended

### Requirement: Home Assistant panel dark-mode synchronization for system theme
When the user's theme preference is `"system"` and the embedded Home Assistant panel supplies a `darkMode` boolean via validated `home-assistant/properties` updates, the web application SHALL resolve `"system"` using Home Assistant's dark-mode setting instead of OS `prefers-color-scheme`, while continuing to honor explicit `"light"` and `"dark"` user preferences.

#### Scenario: System theme follows Home Assistant dark-mode toggle
- **WHEN** a user has theme `"system"` inside a Home Assistant panel whose validated `home-assistant/properties` message reports `darkMode: true` while the OS prefers light mode
- **THEN** the web application renders in dark mode and switches back to light mode if Home Assistant posts `darkMode: false`

#### Scenario: Explicit Light or Dark preference overrides Home Assistant dark mode
- **WHEN** a user explicitly selects `"light"` or `"dark"` in Settings while running inside a Home Assistant panel
- **THEN** the application keeps the user's explicit choice regardless of Home Assistant's `darkMode` property
