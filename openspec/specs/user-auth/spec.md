# user-auth Specification

## Purpose

Manages household user authentication, account provisioning, and session lifecycle for both web browsers and future native mobile clients without requiring an external email server or reverse-proxy session cookies.

## Requirements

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

### Requirement: Closed registration and admin-managed users
The system SHALL disallow public self-registration and SHALL allow authenticated administrators to create, list, update roles (`admin` or `member`) for, disable or delete, and reset passwords for household user accounts, while preventing an administrator from changing their own role or demoting the last remaining administrator.

#### Scenario: Admin creates a household member
- **WHEN** an authenticated administrator submits a new user email, initial password, and role (`admin` or `member`)
- **THEN** the system creates the account with a bcrypt-hashed password and returns the created user without exposing the password hash

#### Scenario: Admin promotes a member to administrator
- **WHEN** an authenticated administrator sends `PATCH /api/users/{id}` with `{"role": "admin"}` for an existing `member` user
- **THEN** the system updates that user's role to `admin` and returns the updated user record

#### Scenario: Admin demotes another administrator to member
- **WHEN** an authenticated administrator sends `PATCH /api/users/{id}` with `{"role": "member"}` for another `admin` user while at least one other administrator exists
- **THEN** the system updates that user's role to `member` and returns the updated user record

#### Scenario: Admin attempts to change their own role
- **WHEN** an authenticated administrator sends `PATCH /api/users/{id}` targeting their own user ID
- **THEN** the system rejects the request with HTTP 422 without modifying the user's role

#### Scenario: Admin attempts to demote the last remaining administrator
- **WHEN** a request attempts to demote the only remaining `admin` user to `member`
- **THEN** the system rejects the request with HTTP 422 without modifying the user's role

#### Scenario: Non-admin attempts to manage users
- **WHEN** an authenticated non-admin user requests user creation, role update, deletion, or password reset for another user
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

### Requirement: Optional OIDC authentication
When OIDC provider settings are configured, the system SHALL support Authorization Code Flow with PKCE to authenticate users and issue a local session cookie or Bearer token. Requested OIDC scopes SHALL be configurable via `oidc_scopes` (with `OIDC_SCOPES` environment variable fallback), defaulting to `openid profile email`, always ensuring `openid` is included, and deduplicating repeated scope entries. `GET /api/auth/oidc/login` SHALL accept an optional `next` query parameter containing a safe relative in-app path (starting with a single `/` and not `//`, without scheme or host); upon successful cookie-mode OIDC callback, the system SHALL redirect to that validated `next` path joined to the request's resolved deployment prefix (defaulting to the deployment root when absent or invalid), and the web sign-in screen SHALL pass the current basename-aware in-app path as `next` when initiating OIDC sign-in so users scanning `/go/...` QR links return directly to the scanned screen. At root and static-subpath deployments, OIDC callback configuration SHALL continue to use the stable `BASE_URL`. Dynamic-ingress OIDC is not guaranteed because per-session callback URLs generally cannot satisfy fixed identity-provider redirect registration.

#### Scenario: Linked OIDC user signs in
- **WHEN** a user completes OIDC authentication and `(oidc_issuer, oidc_subject)` matches an existing user
- **THEN** the system establishes a local session for that user

#### Scenario: OIDC disabled by default
- **WHEN** no OIDC provider is configured
- **THEN** the system operates normally using local email and password authentication only

#### Scenario: OIDC sign-in preserves a scanned QR path via next
- **WHEN** an unauthenticated user visits `/go/i/42` and initiates OIDC login via `GET /api/auth/oidc/login?next=%2Fgo%2Fi%2F42`
- **THEN** after completing the OIDC callback in cookie mode, the system redirects the browser to `/go/i/42`

#### Scenario: Unsafe external next parameter is ignored on OIDC login
- **WHEN** a client requests `GET /api/auth/oidc/login?next=https://evil.example/phish` or `GET /api/auth/oidc/login?next=//evil.example`
- **THEN** after completing the OIDC callback in cookie mode, the system ignores the unsafe value and redirects to the deployment root

#### Scenario: Static subpath OIDC callback returns beneath the prefix
- **WHEN** OIDC is configured with a stable `BASE_URL` of `https://home.example.com/itemized` and a callback supplies `next=/go/i/42`
- **THEN** the system redirects the browser to `/itemized/go/i/42` and the issued session cookie uses `Path=/itemized`

#### Scenario: OIDC next excludes the ingress token
- **WHEN** a user initiates OIDC sign-in from a trusted dynamic ingress prefix with a logical current path
- **THEN** the browser requests the OIDC login endpoint under that prefix while the `next` value remains a logical app-relative path without the ingress token

#### Scenario: Custom OIDC scopes are requested
- **WHEN** `oidc_scopes` (or `OIDC_SCOPES`) is set to `profile email entitlements email`
- **THEN** the authorization redirect requests `openid profile email entitlements` (ensuring `openid` and removing duplicates)

#### Scenario: Empty OIDC scopes fall back to defaults
- **WHEN** neither `oidc_scopes` nor `OIDC_SCOPES` is configured
- **THEN** the authorization redirect requests `openid profile email`

### Requirement: OIDC email linking is restricted
The system SHALL link an OIDC identity to an existing account by email only when the ID token asserts `email_verified` as true, the account has no linked identity and a member did not set its email address.

#### Scenario: Unverified email matches an account
- **WHEN** an unlinked identity signs in with an existing account's email and `email_verified` is false or absent
- **THEN** sign-in is refused and the account stays unlinked

#### Scenario: Member took someone else's address
- **WHEN** a verified identity signs in with an address a member set on their own account
- **THEN** sign-in is refused

#### Scenario: Account already linked
- **WHEN** another identity signs in with a linked account's email
- **THEN** sign-in is refused and the existing link stays

#### Scenario: Already linked identity
- **WHEN** a linked identity signs in without `email_verified`
- **THEN** sign-in succeeds, matched on issuer and subject

### Requirement: Users can link their own account
The system SHALL let a signed-in user link an identity after entering their current password, and SHALL complete the link only in that user's browser session.

#### Scenario: Link from Settings
- **WHEN** a user enters their password, signs in at the provider and returns with the same session
- **THEN** the identity is linked, replacing any earlier one

#### Scenario: Callback without that session
- **WHEN** the callback arrives without a session of the user who started linking
- **THEN** nothing is linked

#### Scenario: Recovery under forced OIDC
- **WHEN** `OIDC_RECOVERY` is true
- **THEN** password sign-in works even if forced OIDC is saved in settings

### Requirement: Forced OIDC authentication
The system SHALL support an administrator-configurable `oidc_force` setting (defaulting to `false`, with `OIDC_FORCE` environment variable fallback) that, when OIDC is configured and `oidc_force` is enabled, enforces OIDC-only authentication by exposing `oidc_force: true` on `GET /api/auth/status` and rejecting all non-OIDC login requests on `POST /api/auth/login` (both cookie and Bearer modes) with HTTP 403.

#### Scenario: Local password login rejected when Force OIDC is active
- **WHEN** OIDC is configured (`oidc_issuer` and `oidc_client_id` are set), `oidc_force` is `true`, and a client submits valid or invalid credentials to `POST /api/auth/login` (cookie or bearer mode)
- **THEN** the system rejects the request with HTTP 403 and does not issue a session cookie or Bearer token

#### Scenario: OIDC login continues to work when Force OIDC is active
- **WHEN** OIDC is configured and `oidc_force` is `true`
- **THEN** `GET /api/auth/oidc/login` and `GET /api/auth/oidc/callback` authenticate users via the OIDC provider and issue a local session as normal

#### Scenario: Enabling Force OIDC requires OIDC configuration
- **WHEN** an administrator sends `PATCH /api/settings` with `oidc_force` set to `true` while OIDC issuer or client ID is not configured (neither persisted nor included in the same request)
- **THEN** the system rejects the request with HTTP 422 and does not enable `oidc_force`

#### Scenario: Clearing OIDC configuration disables Force OIDC
- **WHEN** an administrator clears `oidc_issuer` or `oidc_client_id` via `PATCH /api/settings` while `oidc_force` was enabled
- **THEN** the system automatically resets `oidc_force` to `false` (or reports `oidc_force: false` on `/api/auth/status`) so local login is not locked out without a working OIDC provider

#### Scenario: Auth status advertises Force OIDC state
- **WHEN** a client requests `GET /api/auth/status`
- **THEN** the response includes `"oidc_force": true` if and only if OIDC is configured and `oidc_force` is enabled, and `"oidc_force": false` otherwise

### Requirement: Dual-mode session validation and logout
All protected API endpoints SHALL accept either a valid session cookie or a valid `Authorization: Bearer <token>` header backed by persisted session records, logout SHALL revoke the active session, an administrator password reset SHALL revoke all active sessions for that user, and a user changing their own password SHALL revoke all other active sessions for that user.

#### Scenario: Request authenticated via Bearer token
- **WHEN** a client calls a protected `/api/*` endpoint with a valid `Authorization: Bearer <token>` header and no cookies
- **THEN** the system authenticates the request as the session's user

#### Scenario: Logout revokes session
- **WHEN** an authenticated user calls the logout endpoint
- **THEN** the system deletes the current session record so the cookie or Bearer token is no longer accepted

#### Scenario: Admin password reset revokes target user sessions
- **WHEN** an administrator resets another user's password
- **THEN** all persisted sessions for that user are deleted so previously issued cookies and Bearer tokens are immediately rejected with HTTP 401

#### Scenario: Self password change revokes other sessions
- **WHEN** an authenticated user changes their own password via account settings
- **THEN** all other persisted sessions for that user are deleted while the user's current session remains valid

### Requirement: Password changes revoke OAuth tokens
The system SHALL revoke a user's OAuth codes and tokens in the same transaction as a password change or an admin password reset. Logout SHALL NOT revoke them.

#### Scenario: Admin resets a password
- **WHEN** an admin resets a user's password
- **THEN** that user's OAuth access and refresh tokens are rejected

#### Scenario: Logout
- **WHEN** a user signs out of the web app
- **THEN** their connected clients keep working

### Requirement: Login rate limiting
The system SHALL rate-limit authentication attempts on `POST /api/auth/login` per client IP address and per normalized email address so repeated attempts are rejected with HTTP 429 Too Many Requests. When `TRUST_PROXY=true` is configured, the system SHALL derive the client IP from `X-Forwarded-For` (rightmost non-private IP, falling back to `X-Real-IP`, then `RemoteAddr`); otherwise it SHALL use `RemoteAddr` directly so spoofed forwarding headers cannot bypass IP rate limiting.

#### Scenario: Excessive login attempts from one IP are throttled
- **WHEN** a client IP exceeds the configured login attempt rate limit
- **THEN** subsequent requests to `POST /api/auth/login` from that IP are rejected with HTTP 429 until the rate-limit window replenishes

#### Scenario: Excessive login attempts against one account are throttled
- **WHEN** repeated login attempts target the same email address across different IPs or headers
- **THEN** subsequent requests for that email address are rejected with HTTP 429 until the rate-limit window replenishes

#### Scenario: Reverse-proxied client IP respected when TRUST_PROXY is enabled
- **WHEN** `TRUST_PROXY=true` is set and requests arrive from the same reverse proxy `RemoteAddr` with distinct client IPs in `X-Forwarded-For`
- **THEN** rate-limit buckets are tracked per forwarded client IP rather than locking out all users behind the proxy

#### Scenario: Forwarding headers ignored when TRUST_PROXY is disabled
- **WHEN** `TRUST_PROXY` is unset or `false` and a client sends varying `X-Forwarded-For` headers
- **THEN** the server ignores `X-Forwarded-For` and rate-limits based on `RemoteAddr`

### Requirement: Request body limits and sanitized API errors
The system SHALL enforce a maximum JSON request body size on API endpoints and SHALL return generic, sanitized error messages on internal or upstream failures rather than raw database, filesystem, or transport error strings.

#### Scenario: Oversized JSON request body rejected
- **WHEN** a client sends a JSON payload exceeding the server's maximum allowed request body size
- **THEN** the system rejects the request with HTTP 413 Request Entity Too Large (or HTTP 400 if decoding fails on the size limit)

#### Scenario: Internal error does not leak raw SQLite or transport details
- **WHEN** an unexpected database or upstream transport error occurs during an API request
- **THEN** the server logs the detailed error internally and returns a generic error message to the client

### Requirement: Per-user theme preference
Each user account SHALL persist a `theme` preference (`system`, `light`, or `dark`), defaulting to `system` for all existing and newly created accounts. Serialized user responses across authentication and user endpoints SHALL include `theme`. Authenticated users SHALL be able to update their `theme` via `PATCH /api/auth/account` independently of email or password changes, and invalid values SHALL be rejected with HTTP 422.

#### Scenario: Newly created user defaults to system theme
- **WHEN** a new user account is created via first-run setup, admin user creation, or OIDC auto-provisioning
- **THEN** the persisted user record has `theme` set to `"system"` and the API response includes `"theme": "system"`

#### Scenario: Existing users receive system theme on migration
- **WHEN** the database migration runs against an existing database containing users created prior to theme support
- **THEN** all existing user records default to `"theme": "system"`

#### Scenario: Authenticated user updates theme preference without changing email or password
- **WHEN** an authenticated user sends `PATCH /api/auth/account` with `{"theme": "light"}` (or `{"theme": "dark"}` or `{"theme": "system"}`)
- **THEN** the system persists the new `theme` value on that user's profile, preserves their existing email, password, and active sessions, and returns HTTP 200 with the updated user object containing the new `theme`

#### Scenario: Invalid theme value is rejected
- **WHEN** an authenticated user sends `PATCH /api/auth/account` with `{"theme": "sepia"}`
- **THEN** the system rejects the request with HTTP 422 and leaves the user's stored `theme` unchanged

### Requirement: Per-user quick actions preference
Each user account SHALL persist a boolean `quick_actions_enabled` preference defaulting to `true` for all existing and newly created accounts. Serialized user responses across authentication and user endpoints SHALL include `quick_actions_enabled`. Authenticated users SHALL be able to update `quick_actions_enabled` via `PATCH /api/auth/account` independently of email, password, or theme changes.

#### Scenario: Newly created user defaults to quick actions enabled
- **WHEN** a new user account is created via first-run setup, admin user creation, or OIDC auto-provisioning
- **THEN** the persisted user record has `quick_actions_enabled` set to `true` and the serialized user response includes `"quick_actions_enabled": true`

#### Scenario: Existing users default to quick actions enabled on migration
- **WHEN** the database migration runs against an existing database containing users created prior to this preference
- **THEN** all existing user records default to `quick_actions_enabled = true`

#### Scenario: User toggles quick actions preference via account endpoint
- **WHEN** an authenticated user sends `PATCH /api/auth/account` with `{"quick_actions_enabled": false}`
- **THEN** the system persists `quick_actions_enabled = false` without requiring email, password, or theme fields and returns HTTP 200 with the updated user record

### Requirement: Personal API tokens for Bearer authentication
Each authenticated user SHALL be able to create, list, and revoke named Personal API Tokens (`itm_...`) via `GET /api/auth/tokens`, `POST /api/auth/tokens`, and `DELETE /api/auth/tokens/{id}` (disabled with HTTP 403 in demo mode). Tokens SHALL be stored as SHA-256 hashes with a short visible prefix, optional `expires_at`, and `last_used_at` tracking, returned in plaintext only once upon creation, and accepted as `Authorization: Bearer <token>` on all protected `/api/*` endpoints and the MCP endpoint at `/mcp`.

#### Scenario: Creating a Personal API Token reveals the secret once
- **WHEN** an authenticated user sends `POST /api/auth/tokens` with `{"name": "Home Assistant"}` (and optional `expires_in_days`)
- **THEN** the system creates the token record storing only its SHA-256 hash and visible prefix, returns HTTP 201 with both the token metadata and the plaintext `itm_...` `token` string, and subsequent `GET /api/auth/tokens` calls return only metadata (never the plaintext secret or hash)

#### Scenario: Authenticating API requests with a Personal API Token
- **WHEN** a client sends a protected `/api/*` request with `Authorization: Bearer <itm_token>` for a non-expired token
- **THEN** the system authenticates the request as the owning user (enforcing that user's `admin`/`member` role), updates `last_used_at`, and serves the request normally

#### Scenario: API token authenticates MCP endpoint
- **WHEN** a client sends a request to `/mcp` with `Authorization: Bearer <itm_token>` for a non-expired token
- **THEN** the system authenticates the request as the owning user (enforcing that user's `admin`/`member` role) and serves the MCP request

#### Scenario: Revoking or expiring a Personal API Token rejects further use
- **WHEN** the owning user deletes a token via `DELETE /api/auth/tokens/{id}` or the token passes its `expires_at` timestamp
- **THEN** subsequent requests bearing that token are rejected with HTTP 401 Unauthorized

#### Scenario: Users cannot view or revoke another user's Personal API Tokens
- **WHEN** user B lists `GET /api/auth/tokens` or sends `DELETE /api/auth/tokens/{id}` for a token owned by user A
- **THEN** user A's token is not included in user B's list and user B's delete request is rejected with HTTP 404 Not Found

#### Scenario: Blank name or invalid expiration is rejected
- **WHEN** a user sends `POST /api/auth/tokens` with an empty/whitespace name or non-positive `expires_in_days`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity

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

### Requirement: Interactive-only restrictions apply to Personal API Tokens
Despite the general acceptance of `itm_...` Personal API Tokens on protected `/api/*` endpoints, endpoints designated as interactive-only SHALL reject Personal API Token authentication with HTTP 403 Forbidden in local, Home Assistant, and Demo authentication modes. Interactive-only restrictions SHALL include sensitive custom-field reveal (`GET /api/products/{id}?include_sensitive=true`) and category custom-field definition mutations.

#### Scenario: Personal API Token is rejected on an interactive-only endpoint
- **WHEN** a client authenticated with a valid `itm_...` Personal API Token owned by an authorized user calls a protected endpoint restricted to interactive sessions
- **THEN** the system rejects the request with HTTP 403 Forbidden without performing the operation or returning restricted data

#### Scenario: Interactive authentication is unaffected by token-class restrictions
- **WHEN** a user authenticated with a browser session cookie, local bearer session, Demo Mode, or trusted Home Assistant Ingress header calls an interactive-only endpoint
- **THEN** the system authenticates the request as that user and processes it normally

### Requirement: Per-user language preference
The system SHALL persist `users.language` (`""` to inherit default, or a normalized code in `en`, `de`, `fr`, `es`, `nl`) and include it on `User` payloads. `PATCH /api/auth/account` SHALL accept an optional `language` field in local and Home Assistant modes: omitting leaves it unchanged, `""` resets to inherit, valid codes/BCP-47 tags persist normalized, and unsupported non-empty values return HTTP `422 Unprocessable Entity`.

#### Scenario: User saves and resets language preference
- **WHEN** an authenticated user sends `PATCH /api/auth/account` with `{"language": "es-MX"}`
- **THEN** the server persists and returns `user.language: "es"`, and a subsequent `PATCH /api/auth/account` with `{"language": ""}` resets `user.language` to `""`

#### Scenario: Omitting language leaves preference untouched
- **WHEN** a user with `language: "fr"` sends `PATCH /api/auth/account` with `{"theme": "dark"}` (omitting `language`)
- **THEN** `user.language` remains `"fr"`

#### Scenario: Home Assistant user can update language preference
- **WHEN** a user authenticated under `AUTH_MODE=home_assistant` sends `PATCH /api/auth/account` with `{"language": "nl"}`
- **THEN** the server persists and returns `user.language: "nl"` while continuing to reject email/password changes

#### Scenario: Unsupported language value is rejected
- **WHEN** an authenticated user sends `PATCH /api/auth/account` with `{"language": "xx"}`
- **THEN** the server responds HTTP `422 Unprocessable Entity` and leaves the existing `user.language` unchanged

### Requirement: Auth status exposes effective default language for pre-auth screens
`GET /api/auth/status` SHALL include `default_language` set to the instance's effective normalized default language code (`"en"`, `"de"`, `"fr"`, `"es"`, or `"nl"`), or `""` when configured for auto/browser detection, so unauthenticated Login and first-run Setup views render in the configured default language.

#### Scenario: Unauthenticated auth status exposes configured default language
- **WHEN** `DEFAULT_LANGUAGE=fr` is set (or an admin saves `default_language: "fr"`) and an unauthenticated visitor loads `GET /api/auth/status`
- **THEN** the response includes `"default_language": "fr"` and the Login/Setup screens render in French (unless overridden locally)

### Requirement: Opt-in OIDC admin group role mapping
The system SHALL support `oidc_groups_claim` (`OIDC_GROUPS_CLAIM`) and `oidc_admin_group` (`OIDC_ADMIN_GROUP`), both empty by default. When `oidc_admin_group` is empty, role mapping SHALL be disabled with existing behavior unchanged. When non-empty, the system SHALL match the exact trimmed group string (without comma splitting) against the configured claim (defaulting to `groups`), assigning `admin` on match and `member` otherwise; access gating stays in the IdP.

#### Scenario: Role mapping disabled by default
- **WHEN** `oidc_admin_group` and `OIDC_ADMIN_GROUP` are empty and an OIDC user signs in
- **THEN** group claims are not inspected and existing users keep their current role unchanged

#### Scenario: Exact admin group match grants admin role
- **WHEN** `oidc_admin_group` is `CN=Itemized Admins,OU=Groups,DC=example,DC=com` and the user's claim contains that exact string
- **THEN** the system assigns the user the `admin` role without splitting the configured value on commas

#### Scenario: Non-matching user receives member role without blocking login
- **WHEN** `oidc_admin_group` is `itemized-admins` and an IdP-authenticated user only belongs to `itemized-users` (or has no matching groups claim in a valid response)
- **THEN** the system permits OIDC login (assuming the user exists or auto-provisioning is enabled) and assigns the `member` role

#### Scenario: Empty groups claim defaults to groups
- **WHEN** `oidc_admin_group` is `itemized-admins` and `oidc_groups_claim` is empty
- **THEN** the system reads the `groups` claim

### Requirement: OIDC group claim extraction and UserInfo fallback
When `oidc_admin_group` is configured, the system SHALL inspect the verified ID token first and fall back to the provider's UserInfo endpoint only when the claim is absent, verifying that UserInfo `sub` matches the ID token `sub`. Claim lookup SHALL check the exact top-level key before dot-separated nested object traversal and accept a JSON string array or single string. If the UserInfo request fails, OIDC authentication SHALL fail instead of falling back to `member`.

#### Scenario: Claim present in ID token skips UserInfo
- **WHEN** the verified ID token contains the configured claim (as a string array or single string)
- **THEN** the system resolves groups from the ID token without calling the UserInfo endpoint

#### Scenario: Claim absent from ID token falls back to UserInfo
- **WHEN** the verified ID token does not contain the configured claim and the provider's UserInfo endpoint returns a matching `sub` with that claim
- **THEN** the system resolves groups from the UserInfo response

#### Scenario: Nested and URI-namespaced claim keys are supported
- **WHEN** `oidc_groups_claim` is `realm_access.roles` for a nested JSON object or `https://example.com/roles` for a literal top-level key containing dots
- **THEN** the system extracts the group values from the matching claim

#### Scenario: UserInfo subject mismatch or transport failure fails authentication
- **WHEN** the configured claim is absent from the ID token and the UserInfo request fails or returns a different `sub`
- **THEN** `GET /api/auth/oidc/callback` rejects the login with HTTP 401 and does not demote or create a session for the user

### Requirement: OIDC role synchronization and last-admin protection
When `oidc_admin_group` is configured, the system SHALL synchronize the user's role on every OIDC login (existing linked, newly email-linked, and newly auto-provisioned users), writing to the database only when the role changes. On an empty database, the first OIDC user SHALL NOT be auto-promoted unless they match `oidc_admin_group`. If synchronization would demote the last remaining `admin` user, the system SHALL retain `admin` and log a warning.

#### Scenario: Existing member promoted and admin demoted on subsequent login
- **WHEN** `oidc_admin_group` is configured and an existing linked `member` signs in with the admin group, or an existing linked `admin` signs in without it while another `admin` exists
- **THEN** the system promotes the member to `admin` and demotes the removed admin to `member`

#### Scenario: Email-linked existing user receives synced role on first OIDC login
- **WHEN** an existing local user matches by email on OIDC login and `oidc_admin_group` is configured
- **THEN** the system links `(oidc_issuer, oidc_subject)` and synchronizes the user's role according to the admin group

#### Scenario: Last remaining admin is not demoted
- **WHEN** the only remaining `admin` user signs in via OIDC without matching `oidc_admin_group`
- **THEN** the system keeps that user's role as `admin`, logs a warning, and allows the login to succeed

#### Scenario: First OIDC user on empty database is not auto-promoted without admin group
- **WHEN** the database has zero users, `oidc_auto_provision` is enabled, `oidc_admin_group` is `itemized-admins`, and the first user signs in without `itemized-admins`
- **THEN** the system creates the user with the `member` role

### Requirement: OIDC scope and group settings mode restrictions
The system SHALL expose `oidc_scopes`, `oidc_groups_claim`, and `oidc_admin_group` on `GET /api/settings` and accept normalized updates on `PATCH /api/settings` (collapsing scope whitespace and trimming claim/group values). In `AUTH_MODE=home_assistant`, updating these keys SHALL return HTTP 403. In demo mode, these settings SHALL be disabled and ignored.

#### Scenario: Settings API round-trips normalized scope and group fields
- **WHEN** an administrator sends `PATCH /api/settings` with `oidc_scopes: "  openid   groups  email "`, `oidc_groups_claim: " entitlements "`, and `oidc_admin_group: " itemized-admins "`
- **THEN** `GET /api/settings` returns `oidc_scopes: "openid groups email"`, `oidc_groups_claim: "entitlements"`, and `oidc_admin_group: "itemized-admins"`

#### Scenario: Home Assistant mode rejects scope and group setting mutations
- **WHEN** `AUTH_MODE=home_assistant` and a request sends `PATCH /api/settings` containing `oidc_scopes`, `oidc_groups_claim`, or `oidc_admin_group`
- **THEN** the system rejects the request with HTTP 403

#### Scenario: Demo mode ignores scope and group settings
- **WHEN** demo mode is active
- **THEN** `GET /api/settings` returns empty/default OIDC settings and `PATCH /api/settings` does not persist `oidc_scopes`, `oidc_groups_claim`, or `oidc_admin_group`

### Requirement: Per-user default printer preference
The system SHALL persist a nullable `users.default_printer_id` column (`INTEGER REFERENCES printers(id) ON DELETE SET NULL`) and include `default_printer_id` (`number | null`) on `User` payloads. `PATCH /api/auth/account` SHALL accept a tri-state optional `default_printer_id` field in both `local` and `home_assistant` modes: omitting the field leaves it unchanged, `null` clears it to inherit the household default, and a positive integer validates that the printer exists, is enabled, and is allowed by `DisableNetworkPrinters` (returning HTTP `403 Forbidden` for a disallowed network printer and HTTP `422 Unprocessable Entity` for missing, disabled, or invalid values). `GET /api/auth/status` SHALL include `default_printer_id` (the household default printer ID or `null`) and `available_printers` (sanitized `{ id, name, driver, label_width_mm, label_height_mm }` records for enabled, policy-allowed printers, **omitting `endpoint`**) **only** for authenticated users (and in demo mode), never for unauthenticated responses. In demo mode, `PATCH /api/auth/account` continues to return HTTP `403 Forbidden` while the web UI updates local client state with a demo notice matching `quick_actions_enabled` and `language`.

#### Scenario: Member updates and clears personal default printer
- **WHEN** an authenticated `member` sends `PATCH /api/auth/account` with `{ "default_printer_id": <id> }` for an enabled, allowed printer and later sends `{ "default_printer_id": null }`
- **THEN** the first request persists `users.default_printer_id` and returns the updated `user`, and the second clears it back to `null` (inheriting the household default)

#### Scenario: Omitting default_printer_id preserves existing preference
- **WHEN** a user sends `PATCH /api/auth/account` updating `theme` or `language` without including `default_printer_id`
- **THEN** `users.default_printer_id` remains unchanged

#### Scenario: Unauthenticated auth status hides printer list and household default
- **WHEN** an unauthenticated client requests `GET /api/auth/status` on a standard instance
- **THEN** the response omits `available_printers` and `default_printer_id` (while still returning `default_label_print_mode` and `printers_enabled`)

#### Scenario: Authenticated auth status returns sanitized available_printers without endpoints
- **WHEN** an authenticated `member` or `admin` (or a demo-mode client) requests `GET /api/auth/status`
- **THEN** the response includes `default_printer_id` and `available_printers` listing only enabled, policy-allowed printers with `id`, `name`, `driver`, `label_width_mm`, and `label_height_mm`, and never includes `endpoint`

#### Scenario: Deleting a printer clears users.default_printer_id via foreign key
- **WHEN** a user has `default_printer_id` pointing to Printer A and an admin deletes Printer A
- **THEN** `users.default_printer_id` is automatically set to `NULL` by SQLite `ON DELETE SET NULL`

#### Scenario: Home Assistant mode allows updating personal default printer
- **WHEN** `AUTH_MODE=home_assistant` and an authenticated user sends `PATCH /api/auth/account` with `{ "default_printer_id": <id> }`
- **THEN** the server persists and returns the updated `user.default_printer_id` without rejecting it as Home Assistant-managed
