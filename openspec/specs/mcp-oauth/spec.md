# mcp-oauth Specification

## Purpose

TBD Purpose. Update Purpose after archive.

## Requirements

### Requirement: OAuth is opt-in
The system SHALL serve OAuth endpoints and accept OAuth access tokens only when `MCP_OAUTH_ENABLED` is true, an `https` Base URL is configured, and neither demo mode nor Home Assistant mode is active.

#### Scenario: Disabled by default
- **WHEN** `MCP_OAUTH_ENABLED` is unset
- **THEN** no OAuth route or metadata document is served and `/mcp` authentication is unchanged

#### Scenario: No configured Base URL
- **WHEN** OAuth is enabled without a configured `https` Base URL
- **THEN** the OAuth routes answer 404, `/mcp` rejects OAuth tokens and the system logs the reason

#### Scenario: Base URL saved at runtime
- **WHEN** an admin saves an `https` Base URL while the server runs
- **THEN** OAuth works without a restart

#### Scenario: Base URL changed
- **WHEN** the Base URL changes after clients were authorized
- **THEN** their access and refresh tokens are rejected

### Requirement: Discovery
The system SHALL publish protected resource metadata (RFC 9728) and authorization server metadata (RFC 8414) derived from the configured Base URL.

#### Scenario: Unauthenticated MCP request
- **WHEN** a client calls `/mcp` without credentials
- **THEN** the system returns 401 with a `WWW-Authenticate` header naming the protected resource metadata URL

#### Scenario: Subpath deployment
- **WHEN** the Base URL includes a subpath
- **THEN** both the subpath-relative and the host-root well-known forms resolve

### Requirement: Manual client management
The system SHALL let a signed-in user create OAuth clients with a name and redirect URIs, SHALL generate the ID and secret, and SHALL NOT offer automatic registration.

#### Scenario: Create a client
- **WHEN** a user creates a client
- **THEN** the secret is shown once and only its hash is stored

#### Scenario: Insecure redirect URI
- **WHEN** a redirect URI is neither `https` nor `http` on a loopback address
- **THEN** the system refuses it

#### Scenario: Management with a token
- **WHEN** a client is listed, created or deleted with an API token or OAuth token
- **THEN** the system rejects the request

#### Scenario: No registration
- **WHEN** a client reads the authorization server metadata
- **THEN** it has no registration endpoint and lists `client_secret_post` and `client_secret_basic`

#### Scenario: Wrong secret
- **WHEN** a token request carries a wrong or missing secret
- **THEN** the system answers `invalid_client`

### Requirement: Authorization with consent
The system SHALL issue an authorization code only after a signed-in user approves the request, and SHALL require PKCE with `S256`.

#### Scenario: Signed-out user
- **WHEN** an authorization request arrives without a web session
- **THEN** the user signs in through the existing login and returns to the consent screen

#### Scenario: Consent screen content
- **WHEN** the consent screen is shown
- **THEN** it names the client, the redirect host and the signed-in user

#### Scenario: Approval with a token
- **WHEN** an approval is submitted with an API token, an OAuth token or from another origin
- **THEN** the system rejects it

#### Scenario: Another user's client
- **WHEN** a signed-in user is asked to approve a client they did not create
- **THEN** the system refuses and issues no code

#### Scenario: Unregistered redirect URI
- **WHEN** the redirect URI does not match the client's registration (loopback ports may differ)
- **THEN** the system shows an error and does not redirect

#### Scenario: Missing PKCE
- **WHEN** a request has no `S256` code challenge
- **THEN** the system rejects it

### Requirement: Token lifecycle
The system SHALL issue access tokens valid for one hour and rotating refresh tokens that expire after 30 days without use, bound to the MCP resource and stored only as signatures.

#### Scenario: Refresh
- **WHEN** a client exchanges a valid refresh token
- **THEN** it receives a new pair

#### Scenario: Repeated refresh within the grace period
- **WHEN** a rotated refresh token is used again within 30 seconds
- **THEN** the client receives a new pair

#### Scenario: Reused refresh token
- **WHEN** a rotated refresh token is used after the grace period
- **THEN** the system revokes every token of that grant

#### Scenario: Reused authorization code
- **WHEN** an authorization code is exchanged twice
- **THEN** the second exchange fails and the grant is revoked

#### Scenario: Request without a resource
- **WHEN** a client authorizes without the `resource` parameter
- **THEN** its tokens are bound to the MCP resource

#### Scenario: Another resource
- **WHEN** a client asks for a resource other than the MCP URL
- **THEN** the system rejects the request

### Requirement: Revocation
The system SHALL let a user delete their own clients, SHALL let an admin list and delete any user's, and SHALL remove clients and tokens when the user is deleted.

#### Scenario: Delete a client
- **WHEN** a user deletes a client
- **THEN** its next request is rejected with 401

#### Scenario: Admin deletes another user's client
- **WHEN** an admin deletes a member's client
- **THEN** it is rejected with 401 and the account stays

#### Scenario: Member targets another user
- **WHEN** a member tries to list or delete another user's client
- **THEN** the system rejects it

#### Scenario: Deleted user
- **WHEN** an admin deletes a user
- **THEN** that user's clients and tokens are removed
