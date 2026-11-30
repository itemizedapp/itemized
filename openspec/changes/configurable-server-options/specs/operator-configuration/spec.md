# Spec Delta

## Purpose

Defines how an operator configures and constrains an Itemized server instance: explicit server options, environment variable mappings, feature switches, operator-managed settings, the capabilities report consumed by clients, and hooks that let an embedding program drive notifications and provision the first administrator.

## ADDED Requirements

### Requirement: Explicit per-instance server options
Every server instance SHALL take its operator configuration from explicit options supplied when it is constructed, and SHALL NOT read process environment variables after construction. When several instances run in one process, each SHALL follow only its own options. With default options, an instance SHALL behave as before this capability existed.

#### Scenario: Two instances in one process use different options
- **WHEN** one process constructs instance A with printing `disabled` and instance B with default options, each backed by its own database
- **THEN** printer endpoints on instance A are rejected as disabled while the same endpoints on instance B behave normally

#### Scenario: Default options preserve existing behavior
- **WHEN** an instance is constructed with default options against an existing database
- **THEN** printing, OIDC, settings editing, and open first-run setup behave exactly as they did before this capability

#### Scenario: Environment changes after construction have no effect
- **WHEN** an embedding program constructs an instance and later changes a process environment variable such as `LLM_API_KEY` or `BASE_URL`
- **THEN** the instance continues to use the values from its options and stored settings, ignoring the changed environment

### Requirement: Environment variable mapping for the standalone server
The standalone server binary SHALL read environment variables once at startup and translate them into server options. The mapping SHALL include `PRINTING`, `DISABLE_OIDC`, `SETUP_TOKEN`, `MANAGED_SETTINGS`, and `TZ`, alongside the existing variables. The server SHALL refuse to start when an option variable has an invalid value, and SHALL log which variable is wrong.

#### Scenario: Valid environment variables configure options
- **WHEN** the server starts with `PRINTING=disabled`, `DISABLE_OIDC=true`, and `SETUP_TOKEN=abc123…`
- **THEN** the instance runs with printing disabled, OIDC disabled, and the `token` setup policy using that token

#### Scenario: Invalid printing mode prevents startup
- **WHEN** the server starts with `PRINTING=sometimes`
- **THEN** the process exits with a non-zero status and logs that `PRINTING` must be `enabled`, `browser_only`, or `disabled`

#### Scenario: No new variables keeps defaults
- **WHEN** the server starts without `PRINTING`, `DISABLE_OIDC`, `SETUP_TOKEN`, or `MANAGED_SETTINGS`
- **THEN** printing is `enabled`, OIDC is available, setup is `open`, and no settings are operator-managed

### Requirement: Operator-managed settings
An operator SHALL be able to mark setting groups `llm` and `base_url` as operator-managed and supply their values. For a managed group, the operator values SHALL be authoritative over stored settings, and the API SHALL reject attempts to change them with HTTP 403. Secret values SHALL never be returned.

#### Scenario: Managed LLM configuration overrides stored settings
- **WHEN** the `llm` group is managed with provider `openai-compatible`, a base URL, model, and API key, and the database still holds a different stored `llm_provider`
- **THEN** classification requests use the operator-managed configuration and `GET /api/auth/status` reports `llm_enabled: true`

#### Scenario: Admin cannot change a managed setting
- **WHEN** an admin sends `PATCH /api/settings` containing `llm_api_key` or `llm_base_url` while the `llm` group is managed
- **THEN** the system responds with HTTP 403 naming the managed group and does not persist any field from the request

#### Scenario: Settings response marks managed fields without secrets
- **WHEN** an admin calls `GET /api/settings` while the `llm` group is managed
- **THEN** the response lists `llm` among managed groups, includes the provider and model, reports `llm_has_api_key: true`, and never includes the API key or the managed base URL

#### Scenario: Standalone server manages groups from environment
- **WHEN** the server starts with `MANAGED_SETTINGS=llm,base_url` and `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY`, `LLM_BASE_URL`, and `BASE_URL` set
- **THEN** those environment values are authoritative for the `llm` and `base_url` groups instead of acting as fallbacks

#### Scenario: Unknown managed group prevents startup
- **WHEN** the server starts with `MANAGED_SETTINGS=llm,colors`
- **THEN** the process exits with a non-zero status and logs that `colors` is not a supported managed setting group

### Requirement: Capabilities report
`GET /api/auth/status` SHALL include a `capabilities` object, available without authentication, that reports `printing` (`enabled`, `browser_only`, or `disabled`), `oidc` (boolean), `managed_settings` (list of group names), and `setup` (`open`, `token`, or `disabled`). It SHALL contain no secrets.

#### Scenario: Capabilities reflect operator options
- **WHEN** a client calls `GET /api/auth/status` on an instance with printing `disabled`, OIDC disabled, the `llm` group managed, and the `token` setup policy
- **THEN** the response includes `capabilities` equal to `{"printing": "disabled", "oidc": false, "managed_settings": ["llm"], "setup": "token"}`

#### Scenario: Default capabilities
- **WHEN** a client calls `GET /api/auth/status` on an instance with default options
- **THEN** `capabilities` reports `printing: "enabled"`, `oidc: true`, `managed_settings: []`, and `setup: "open"`

### Requirement: On-demand notification run for an instance
An embedding program SHALL be able to trigger one evaluation of due daily digests for a specific instance at a given time, with the same outcomes and same-day deduplication as the built-in scheduler. An embedding program SHALL also be able to construct an instance without starting the built-in scheduler.

#### Scenario: External loop drives digests
- **WHEN** an embedding program constructs an instance without the built-in scheduler and triggers a run at a time past a user's `digest_time` in the household timezone
- **THEN** that user's due digests are dispatched once, and a second run on the same local date dispatches nothing new

### Requirement: Programmatic initial administrator provisioning
An embedding program SHALL be able to create the initial administrator account for an instance from code, with the same validation and hashing as interactive setup. This SHALL work under every setup policy and SHALL fail without changes once any user exists.

#### Scenario: Provisioning creates the first admin
- **WHEN** an embedding program provisions an administrator with a valid email and password on an instance with zero users and the `disabled` setup policy
- **THEN** the account is created with the `admin` role and `GET /api/auth/status` reports `initialized: true`

#### Scenario: Provisioning after initialization fails
- **WHEN** an embedding program attempts to provision an administrator on an instance that already has a user
- **THEN** the operation returns an "already initialized" error and creates no account
