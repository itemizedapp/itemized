# Spec Delta

## MODIFIED Requirements

### Requirement: First-run administrator setup
When no user accounts exist in the database, the system SHALL present a first-run setup flow that creates the initial administrator account and disables the setup flow immediately afterward. The flow SHALL follow the operator's setup policy: `open` (default) allows anyone to complete setup, `token` requires a valid one-time setup token, and `disabled` rejects interactive setup so that the initial administrator can only be provisioned by the operator.

#### Scenario: Initial setup on an empty database
- **WHEN** a client accesses the application and zero users exist under the `open` setup policy
- **THEN** the system allows creating an account with email and password and assigns it the `admin` role
- **AND** subsequent requests to the setup endpoint are rejected with HTTP 403 or 404

#### Scenario: Token setup succeeds with the correct token
- **WHEN** zero users exist under the `token` setup policy and a client submits `POST /api/auth/setup` with a valid email, password, and `setup_token` matching the operator's configured token
- **THEN** the system creates the account with the `admin` role and rejects all later setup requests with HTTP 403

#### Scenario: Token setup rejects a missing or wrong token
- **WHEN** zero users exist under the `token` setup policy and a client submits `POST /api/auth/setup` without a `setup_token` or with a non-matching one
- **THEN** the system responds with HTTP 403 using a generic message that does not reveal whether a token is configured or how close the guess was, and creates no account

#### Scenario: Setup token attempts are rate limited
- **WHEN** a client repeatedly submits `POST /api/auth/setup` with wrong setup tokens
- **THEN** the system applies the same per-client rate limiting used for login and responds with HTTP 429 once the limit is exceeded

#### Scenario: Disabled setup policy rejects interactive setup
- **WHEN** zero users exist under the `disabled` setup policy and a client submits `POST /api/auth/setup`
- **THEN** the system responds with HTTP 403 and creates no account

## ADDED Requirements

### Requirement: Operator-disabled OIDC
When the operator disables OIDC, the system SHALL treat OIDC as unconfigured regardless of stored OIDC settings: `GET /api/auth/status` SHALL report `oidc_enabled: false` and `oidc_force: false`, the OIDC login and callback endpoints SHALL respond with HTTP 404, and `PATCH /api/settings` SHALL reject OIDC fields with HTTP 403.

#### Scenario: Stored OIDC settings are ignored when disabled
- **WHEN** the database holds a complete OIDC configuration with `oidc_force` enabled and the operator has disabled OIDC
- **THEN** `GET /api/auth/status` reports `oidc_enabled: false` and `oidc_force: false`, and local email and password login remains available

#### Scenario: OIDC endpoints are unavailable when disabled
- **WHEN** a client requests `GET /api/auth/oidc/login` on an instance where the operator has disabled OIDC
- **THEN** the system responds with HTTP 404 and makes no outbound request to any identity provider

#### Scenario: OIDC settings cannot be changed when disabled
- **WHEN** an admin sends `PATCH /api/settings` containing `oidc_issuer` on an instance where the operator has disabled OIDC
- **THEN** the system responds with HTTP 403 and does not persist any field from the request
