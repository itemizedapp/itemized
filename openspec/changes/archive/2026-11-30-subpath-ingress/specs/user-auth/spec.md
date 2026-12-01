# Spec Delta

## MODIFIED Requirements

### Requirement: Local email and password authentication
The system SHALL authenticate users via email and password verified against bcrypt hashes, including hashes migrated from the legacy application. When issuing or clearing a browser session cookie, the system SHALL use the validated resolved deployment prefix as the cookie `Path`, with `/` remaining the default at the origin root, and Home Assistant Ingress SHALL NOT bypass this authentication.

#### Scenario: Web login issues session cookie
- **WHEN** a browser submits valid credentials to the login endpoint
- **THEN** the system creates a persisted session and sets an `HttpOnly`, `SameSite=Lax` session cookie

#### Scenario: Session cookie path follows the deployment prefix
- **WHEN** a browser logs in at `/`, `/itemized`, or a trusted Home Assistant ingress `/api/hassio_ingress/<token>` prefix
- **THEN** the session cookie uses `Path=/`, `Path=/itemized`, or `Path=/api/hassio_ingress/<token>` respectively while retaining `HttpOnly`, `SameSite=Lax`, and the existing conditional `Secure` behavior

#### Scenario: Logout clears the deployment cookie path
- **WHEN** a browser logs out at a non-root deployment prefix
- **THEN** the system clears the session cookie using the same resolved `Path` used to set it

#### Scenario: API client login issues Bearer token
- **WHEN** a client requests token-based login with valid credentials
- **THEN** the system creates a persisted session and returns an opaque Bearer token for use in `Authorization: Bearer <token>` headers at any deployment prefix

#### Scenario: Invalid credentials rejected
- **WHEN** a client submits an unknown email or incorrect password
- **THEN** the system rejects the request with HTTP 401 without revealing whether the email exists

#### Scenario: Home Assistant ingress requires itemized login
- **WHEN** a request arrives through Home Assistant Ingress without a valid itemized session cookie or Bearer token
- **THEN** the system requires normal itemized local authentication and does not authenticate from ingress headers, `X-Remote-User-*`, Home Assistant users, or auto-provisioned accounts

### Requirement: Optional OIDC authentication
When OIDC provider settings are configured, the system SHALL support Authorization Code Flow with PKCE to authenticate users and issue a local session cookie or Bearer token. `GET /api/auth/oidc/login` SHALL accept an optional `next` query parameter containing a safe relative in-app path (starting with a single `/` and not `//`, without scheme or host); upon successful cookie-mode OIDC callback, the system SHALL redirect to that validated `next` path joined to the request's resolved deployment prefix (defaulting to the deployment root when absent or invalid), and the web sign-in screen SHALL pass the current basename-aware in-app path as `next` when initiating OIDC sign-in so users scanning `/go/...` QR links return directly to the scanned screen. At root and static-subpath deployments, OIDC callback configuration SHALL continue to use the stable `BASE_URL`. Dynamic-ingress OIDC is not guaranteed because per-session callback URLs generally cannot satisfy fixed identity-provider redirect registration.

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
