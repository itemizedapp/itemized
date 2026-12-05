# Spec Delta

## MODIFIED Requirements

### Requirement: First-run administrator setup
When `AUTH_MODE` is `local` (the default) and no local-capable user accounts exist in the database (accounts with a valid local password hash, excluding non-local sentinel hashes such as `!ha-managed`), the system SHALL present a first-run setup flow that creates the initial administrator account and disables the setup flow immediately afterward. When `AUTH_MODE` is `home_assistant`, first-run setup SHALL be disabled (`POST /api/auth/setup` returns HTTP 403) and users SHALL be provisioned from trusted Home Assistant headers instead.

#### Scenario: Initial setup on an empty database
- **WHEN** `AUTH_MODE` is `local`, a client accesses the application, and zero local-capable users exist
- **THEN** the system allows creating an account with email and password and assigns it the `admin` role
- **AND** subsequent requests to the setup endpoint are rejected with HTTP 403 or 404

#### Scenario: Switching back from Home Assistant mode does not lock out local setup
- **WHEN** a database contains only Home Assistant-provisioned users (no local passwords) and the operator switches `AUTH_MODE` back to `local`
- **THEN** `GET /api/auth/status` reports `initialized: false` and `POST /api/auth/setup` allows creating a local administrator account

#### Scenario: Setup disabled in Home Assistant mode
- **WHEN** `AUTH_MODE=home_assistant` and a client sends `POST /api/auth/setup` even on an empty database
- **THEN** the system rejects the request with HTTP 403

### Requirement: Local email and password authentication
When `AUTH_MODE` is `local` (the default), the system SHALL authenticate users via email and password verified against bcrypt hashes, including hashes migrated from the legacy application. When issuing or clearing a browser session cookie, the system SHALL use the validated resolved deployment prefix as the cookie `Path`, with `/` remaining the default at the origin root, and Home Assistant Ingress (`TRUST_INGRESS_HEADER=true` alone) SHALL NOT bypass this authentication.

#### Scenario: Web login issues session cookie
- **WHEN** `AUTH_MODE` is `local` and a browser submits valid credentials to the login endpoint
- **THEN** the system creates a persisted session and sets an `HttpOnly`, `SameSite=Lax` session cookie

#### Scenario: Session cookie path follows the deployment prefix
- **WHEN** `AUTH_MODE` is `local` and a browser logs in at `/`, `/itemized`, or a trusted Home Assistant ingress `/api/hassio_ingress/<token>` prefix
- **THEN** the session cookie uses `Path=/`, `Path=/itemized`, or `Path=/api/hassio_ingress/<token>` respectively while retaining `HttpOnly`, `SameSite=Lax`, and the existing conditional `Secure` behavior

#### Scenario: Logout clears the deployment cookie path
- **WHEN** `AUTH_MODE` is `local` and a browser logs out at a non-root deployment prefix
- **THEN** the system clears the session cookie using the same resolved `Path` used to set it

#### Scenario: API client login issues Bearer token
- **WHEN** `AUTH_MODE` is `local` and a client requests token-based login with valid credentials
- **THEN** the system creates a persisted session and returns an opaque Bearer token for use in `Authorization: Bearer <token>` headers at any deployment prefix

#### Scenario: Invalid credentials rejected
- **WHEN** `AUTH_MODE` is `local` and a client submits an unknown email or incorrect password
- **THEN** the system rejects the request with HTTP 401 without revealing whether the email exists

#### Scenario: Home Assistant ingress requires itemized login
- **WHEN** `AUTH_MODE` is `local` (or unset) and a request arrives through Home Assistant Ingress without a valid itemized session cookie or Bearer token
- **THEN** the system requires normal itemized local authentication and does not authenticate from ingress headers, `X-Remote-User-*`, Home Assistant users, or auto-provisioned accounts

## ADDED Requirements

### Requirement: Opt-in Home Assistant trusted-header authentication
When `AUTH_MODE=home_assistant` is configured, the system SHALL authenticate browser requests exclusively from Home Assistant Supervisor trusted headers (`X-Remote-User-Id`, `X-Remote-User-Name`, `X-Remote-User-Display-Name`, `X-Remote-User-Groups`) when and only when the direct TCP peer IP (`RemoteAddr`, ignoring `X-Forwarded-For`) belongs to `HA_TRUSTED_PROXIES` (defaulting to `172.30.32.2/32`). Requests presenting a valid `Authorization: Bearer <itm_token>` Personal API Token SHALL continue to authenticate as that token's owner from any peer IP and take precedence over header auth. Local password login, first-run setup, logout, OIDC login/callback/settings, and admin user creation, role-editing, or password-reset endpoints SHALL be disabled with HTTP 403, while `GET /api/users` and `DELETE /api/users/{id}` (for non-self users) remain available to administrators. Header-authenticated requests SHALL be stateless (issuing no `itemized_session` cookies or session rows), SHALL reject mutating `/api/*` requests carrying `Sec-Fetch-Site: cross-site` with HTTP 403, SHALL provision and sync users via `user_identities` keyed by `(provider='home_assistant', subject=X-Remote-User-Id)` with mutable `username` and `display_name`, and SHALL map `system-admin` in `X-Remote-User-Groups` to `admin` and all other users to `member` on every request (updating stored role/profile only on change, bypassing `ErrLastAdmin` on HA demotion, and never auto-promoting a non-admin first user on an empty database). `GET /api/auth/status` SHALL expose `"auth_mode": "local" | "home_assistant"`.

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
