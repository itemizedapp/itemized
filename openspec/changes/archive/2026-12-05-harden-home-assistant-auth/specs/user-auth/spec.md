# Spec Delta

## MODIFIED Requirements

### Requirement: Opt-in Home Assistant trusted-header authentication
When `AUTH_MODE=home_assistant` is configured, the system SHALL authenticate browser requests exclusively from Home Assistant Supervisor trusted headers (`X-Remote-User-Id`, `X-Remote-User-Name`, `X-Remote-User-Display-Name`, `X-Remote-User-Groups`) when and only when the direct TCP peer IP (`RemoteAddr`, ignoring `X-Forwarded-For`) belongs to `HA_TRUSTED_PROXIES` (defaulting to `172.30.32.2/32`). Requests presenting a valid `Authorization: Bearer <itm_token>` Personal API Token SHALL continue to authenticate as that token's owner from any peer IP and take precedence over header auth. Any other Bearer token, including a legacy local session token, SHALL be rejected with HTTP 401 and SHALL NOT fall back to trusted-header authentication. Local password login, first-run setup, logout, OIDC login/callback/settings, and admin user creation, role-editing, or password-reset endpoints SHALL be disabled with HTTP 403, while `GET /api/users` and `DELETE /api/users/{id}` (for non-self users) remain available to administrators. Header-authenticated requests SHALL be stateless (issuing no `itemized_session` cookies or session rows), SHALL reject mutating `/api/*` requests carrying `Sec-Fetch-Site: cross-site` with HTTP 403, SHALL provision and sync users via `user_identities` keyed by `(provider='home_assistant', subject=X-Remote-User-Id)` with mutable `username` and `display_name`, and SHALL map `system-admin` in `X-Remote-User-Groups` to `admin` and all other users to `member` on every request (updating stored role/profile only on change, bypassing `ErrLastAdmin` on HA demotion, and never auto-promoting a non-admin first user on an empty database). `GET /api/auth/status` SHALL expose `"auth_mode": "local" | "home_assistant"`.

#### Scenario: Spoofed Home Assistant headers from untrusted peer IP are rejected
- **WHEN** `AUTH_MODE=home_assistant` and a client outside `HA_TRUSTED_PROXIES` (including with a forged `X-Forwarded-For: 172.30.32.2`) sends `X-Remote-User-Id` and `X-Remote-User-Groups: system-admin` without a Bearer token
- **THEN** protected `/api/*` endpoints return HTTP 403, `GET /api/auth/status` returns `user: null` and `auth_mode: "home_assistant"`, and no user record is created

#### Scenario: Trusted Supervisor request provisions HA admin and non-admin users accurately
- **WHEN** `AUTH_MODE=home_assistant` and an empty database receives its first trusted Ingress request from `172.30.32.2` with `X-Remote-User-Id: user-nonadmin` and `X-Remote-User-Groups: system-users`
- **THEN** the system provisions the user with role `member` (not auto-promoted to `admin`), stores the `user_identities` mapping, and returns `display_name` and `username` on the user object
- **AND** when a subsequent trusted request arrives with `X-Remote-User-Id: user-admin` and `X-Remote-User-Groups: system-admin`, the system provisions that user with role `admin`

#### Scenario: Role and profile changes in Home Assistant sync on the next request
- **WHEN** an existing HA-provisioned `admin` user sends a trusted Ingress request whose `X-Remote-User-Groups` no longer includes `system-admin` (even if they were the last itemized admin) or whose `X-Remote-User-Display-Name` changed
- **THEN** the system updates the user's `role` to `member` (and/or updated `display_name`/`username`) immediately without raising `ErrLastAdmin`
- **AND** subsequent requests with unchanged headers perform no unnecessary user write

#### Scenario: Personal API Tokens continue working from HA Core and external clients
- **WHEN** `AUTH_MODE=home_assistant` and a client outside `172.30.32.2` (or inside the hassio network) sends `Authorization: Bearer itm_...` to `/api/summary`
- **THEN** the system authenticates the request as the token's owning user and returns HTTP 200

#### Scenario: Legacy local session bearer token is rejected in HA mode
- **WHEN** `AUTH_MODE=home_assistant` and a client sends an `Authorization: Bearer <token>` whose value is a valid persisted local session token but does not begin with `itm_`
- **THEN** protected `/api/*` endpoints return HTTP 401, `GET /api/auth/status` returns `user: null`, and the token is not accepted as a Personal API Token

#### Scenario: Non-itm bearer token does not fall back to trusted headers
- **WHEN** `AUTH_MODE=home_assistant` and a trusted Supervisor peer sends a non-`itm_` Bearer token together with valid `X-Remote-User-*` headers
- **THEN** the system rejects the request with HTTP 401 instead of authenticating from the headers

#### Scenario: Local login, OIDC, and user role mutation endpoints return 403 in HA mode
- **WHEN** `AUTH_MODE=home_assistant` and a client calls `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/oidc/login`, `POST /api/users`, `PATCH /api/users/{id}`, or `POST /api/users/{id}/reset-password`
- **THEN** the system rejects the request with HTTP 403

#### Scenario: Cross-site mutating request under header auth is rejected
- **WHEN** `AUTH_MODE=home_assistant` and a trusted-peer mutating request (`POST`, `PUT`, `PATCH`, or `DELETE`) without a Bearer token includes `Sec-Fetch-Site: cross-site`
- **THEN** the system rejects the request with HTTP 403

#### Scenario: Account preferences update in HA mode permits theme and quick actions only
- **WHEN** an HA-authenticated user sends `PATCH /api/auth/account` with `{"theme": "dark", "quick_actions_enabled": false}`
- **THEN** the system persists those preferences and returns HTTP 200
- **AND** if the request attempts to change `email` or `new_password`, the system rejects the request with HTTP 403
