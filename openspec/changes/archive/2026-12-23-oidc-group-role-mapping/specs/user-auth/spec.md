# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
