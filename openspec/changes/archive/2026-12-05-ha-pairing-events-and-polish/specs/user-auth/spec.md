## ADDED Requirements

### Requirement: Browser pairing flow for Personal API Token issuance
When demo mode is inactive, the system SHALL support a browser-mediated pairing flow (`POST /api/auth/pairing`, `POST /api/auth/pairing/poll`, `GET /api/auth/pairing/{code}`, `POST /api/auth/pairing/{code}/approve`, `POST /api/auth/pairing/{code}/deny`) that lets an external client request a short-lived pairing code, lets an authenticated user approve or deny it in the browser, and issues a standard `itm_...` Personal API Token returned once to the polling client.

#### Scenario: Starting a pairing request returns a user code and poll secret
- **WHEN** an unauthenticated client sends `POST /api/auth/pairing` with `{"client_name": "Home Assistant"}` while demo mode is inactive
- **THEN** the system creates a bounded, short-lived pending pairing entry with a formatted `user_code`, a high-entropy `poll_secret`, and `verification_path: "/pair/<user_code>"`, and returns HTTP 201

#### Scenario: Polling before user action returns pending status
- **WHEN** the client sends `POST /api/auth/pairing/poll` with the matching `poll_secret` before approval or denial
- **THEN** the system returns HTTP 200 with `{"status": "pending"}` and no token

#### Scenario: Approving a pairing request mints a Personal API Token for one-time pickup
- **WHEN** an authenticated user sends `POST /api/auth/pairing/{code}/approve` (passing `Sec-Fetch-Site` checks in Home Assistant mode)
- **THEN** the system creates a Personal API Token (`itm_...`) owned by that user via the standard token store and marks the pairing approved
- **AND** the next `POST /api/auth/pairing/poll` with the matching `poll_secret` returns HTTP 200 with `{"status": "approved", "token": "itm_...", "token_name": "..."}` once and immediately removes the pairing entry

#### Scenario: Denying or expiring a pairing request never issues a token
- **WHEN** an authenticated user sends `POST /api/auth/pairing/{code}/deny` or the pending pairing TTL expires
- **THEN** `POST /api/auth/pairing/poll` reports `"denied"` or `"expired"` without issuing a token and cleans up the pairing entry

#### Scenario: Unauthenticated approval or invalid poll secret is rejected
- **WHEN** an unauthenticated client calls `GET /api/auth/pairing/{code}`, `POST /api/auth/pairing/{code}/approve`, or `POST /api/auth/pairing/{code}/deny`, or a client polls with a wrong `poll_secret`
- **THEN** the system rejects the request with HTTP 401 or HTTP 403 and does not reveal pending pairing state or mint a token

#### Scenario: Pairing endpoints are rate-limited and disabled in demo mode
- **WHEN** `POST /api/auth/pairing` or `POST /api/auth/pairing/poll` exceeds per-IP rate limits, or any pairing endpoint is called while demo mode is active
- **THEN** rate-limited requests return HTTP 429 and demo-mode requests return HTTP 403

### Requirement: Auth status advertises pairing availability and App slug
`GET /api/auth/status` SHALL include `"pairing_enabled": true` when demo mode is inactive (and `false` in demo mode), and SHALL include `"ha_app_slug"` set to the configured `HA_APP_SLUG` when `AUTH_MODE=home_assistant` and `HA_APP_SLUG` is non-empty.

#### Scenario: Auth status in Home Assistant App mode includes pairing flag and slug
- **WHEN** `AUTH_MODE=home_assistant`, `HA_APP_SLUG=727c692a_itemized`, demo mode is inactive, and a client requests `GET /api/auth/status`
- **THEN** the response includes `"pairing_enabled": true` and `"ha_app_slug": "727c692a_itemized"`

#### Scenario: Auth status in demo mode disables pairing
- **WHEN** demo mode is active and a client requests `GET /api/auth/status`
- **THEN** the response includes `"pairing_enabled": false` and omits `"ha_app_slug"`
