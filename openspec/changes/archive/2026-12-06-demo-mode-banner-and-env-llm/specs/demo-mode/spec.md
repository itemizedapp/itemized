# Spec Delta

## MODIFIED Requirements

### Requirement: Outbound network sandboxing for printers, OIDC, and LLM
When demo mode is active, the system SHALL prevent visitors from initiating arbitrary outbound network connections through printer, OIDC, or visitor-supplied LLM configuration. Unconfigured LLM endpoints SHALL make no outbound calls; when `LLM_*` environment variables are set, visitors MAY invoke only the operator-configured provider.

#### Scenario: Printer test and label printing do not open network connections
- **WHEN** a visitor triggers `POST /api/printers/{id}/test` or any `print-label` action in demo mode
- **THEN** the system performs no TCP or HTTP/IPP network I/O and returns a clear demo-mode notice indicating label printing is disabled in demo mode

#### Scenario: Label templates remain viewable and editable
- **WHEN** a visitor views or updates a label template via `/api/label-templates` in demo mode
- **THEN** template validation and persistence succeed normally until the next hourly reset

#### Scenario: OIDC and LLM settings are locked and disabled
- **WHEN** a visitor calls `PATCH /api/settings` with OIDC or LLM fields in demo mode while no `LLM_*` environment variables are set
- **THEN** OIDC and LLM configuration values are not persisted, `GET /api/auth/status` reports `oidc_enabled: false`, `oidc_force: false`, `llm_enabled: false`, and `receipt_scan_enabled: false`, and `POST /api/upc/classify` returns `enabled: false` without making outbound LLM calls

#### Scenario: OIDC and LLM settings mutations are ignored when env LLM is configured
- **WHEN** `LLM_*` environment variables are set in demo mode and a visitor calls `PATCH /api/settings` with OIDC or LLM fields (including `llm_base_url` or `llm_api_key`)
- **THEN** OIDC and LLM settings mutations are ignored, `GET /api/auth/status` keeps `oidc_enabled: false` and `oidc_force: false`, and `GET /api/settings` retains the environment-configured `llm_provider`, `llm_model`, and `llm_receipt_model`

### Requirement: Demo mode banner and UI adaptations
When `GET /api/auth/status` indicates `demo_mode: true`, the web UI SHALL display a full-width top-of-window banner above the `itemized` logo and header on desktop and mobile (including above the open mobile drawer and absorbing `env(safe-area-inset-top)` on mobile), hide Logout, and keep Settings AI inputs read-only without exposing any API key.

#### Scenario: Demo banner displays reset countdown
- **WHEN** the web UI loads with `demo_mode: true` and a `demo_reset_at` timestamp on either a desktop (`>= 1024px`) or mobile (`< 1024px`) viewport
- **THEN** a full-width top banner is visible across all pages at the very top of the window above both the `itemized` brand logo and `<header>` (remaining above the `itemized` logo when the mobile navigation drawer is open), displaying demo mode status and a live countdown (and/or reset time) until `demo_reset_at`

#### Scenario: Non-demo mode preserves fixed mobile header layout
- **WHEN** the web UI loads with `demo_mode: false` on a mobile viewport
- **THEN** no demo banner is rendered and the mobile `<header>` retains its fixed top positioning and safe-area inset layout

#### Scenario: Logout control is hidden in demo mode
- **WHEN** the web UI renders the navigation sidebar with `demo_mode: true`
- **THEN** the Logout button is not rendered

#### Scenario: UI refreshes data after reset boundary passes
- **WHEN** the client clock passes `demo_reset_at` while a visitor has the demo open
- **THEN** the frontend invalidates cached queries (including `auth-status`) so the banner updates to the new `demo_reset_at` and displayed inventory reflects the freshly reset dataset

#### Scenario: Settings AI panel shows read-only status without exposing API key in demo mode
- **WHEN** an administrator views **Settings → AI & Classification** in demo mode while `LLM_PROVIDER` and `LLM_API_KEY` are configured via environment variables
- **THEN** all LLM fields and the Save AI Settings button are disabled/read-only, the panel displays `"Configured via environment (read-only in demo mode)"`, the Base URL field displays `"Managed by environment"` placeholder with an empty value, and the API key input remains empty without rendering the secret value

## ADDED Requirements

### Requirement: Environment-configured LLM in demo mode
When `DEMO_MODE=true`, the system SHALL resolve LLM configuration exclusively from environment variables (`LLM_PROVIDER`, `LLM_MODEL`, `LLM_RECEIPT_MODEL`, `LLM_BASE_URL`, `LLM_API_KEY`) and ignore any `llm_*` rows in SQLite. `GET /api/auth/status` SHALL report `llm_enabled` and `receipt_scan_enabled` from those environment variables.

#### Scenario: Env-configured LLM enables classification and receipt scanning in demo mode
- **WHEN** the server runs with `DEMO_MODE=true`, `LLM_PROVIDER=openai`, `LLM_MODEL=gpt-4o-mini`, `LLM_RECEIPT_MODEL=gpt-4o`, and `LLM_API_KEY=secret-key`
- **THEN** `GET /api/auth/status` reports `llm_enabled: true` and `receipt_scan_enabled: true`, and `POST /api/upc/classify`, `POST /api/products/reclassify/suggest`, `POST /api/shopping/cart/match-receipt`, and `POST /api/shopping/cart/apply-receipt` are active using the environment-configured provider

#### Scenario: SQLite settings rows cannot override demo LLM configuration
- **WHEN** `DEMO_MODE=true` and SQLite `settings` contains `llm_provider`, `llm_model`, `llm_receipt_model`, `llm_base_url`, or `llm_api_key` rows
- **THEN** those database values are ignored and only the process environment variables determine LLM availability and provider configuration

### Requirement: Demo LLM API key protection and rate limiting
In demo mode, the system SHALL prevent extracting `LLM_API_KEY` or `LLM_BASE_URL` from any UI or API response, block cross-host HTTP redirects on outbound LLM calls, return only sanitized generic errors, and enforce a shared 5-requests-per-minute per-IP rate limit across LLM endpoints.

#### Scenario: API key and base URL cannot be extracted from settings or error responses in demo mode
- **WHEN** `DEMO_MODE=true` with `LLM_PROVIDER`, `LLM_BASE_URL=https://internal-llm.local/v1`, and `LLM_API_KEY=demo-secret-key` set in the environment
- **THEN** `GET /api/settings` returns `llm_has_api_key: true` and `llm_base_url: ""` with no `llm_api_key` field
- **AND** when an upstream LLM call fails during classification or receipt matching, the HTTP response contains only a generic sanitized error (`"classification unavailable"` or `"receipt matching failed"`) with no API key, base URL, or upstream body

#### Scenario: Cross-host HTTP redirects are blocked for outbound LLM requests
- **WHEN** an outbound LLM request receives an HTTP 3xx redirect pointing to a different host
- **THEN** the LLM HTTP client rejects the redirect before sending `Authorization`, `x-api-key`, or `x-goog-api-key` headers to the redirect target

#### Scenario: Demo LLM endpoints enforce per-IP rate limit of 5 requests per minute
- **WHEN** a visitor in demo mode sends more than 5 combined requests within 1 minute to `POST /api/upc/classify`, `POST /api/products/reclassify/suggest`, and `POST /api/shopping/cart/match-receipt` from the same client IP
- **THEN** the first 5 requests are processed normally and the 6th request is rejected with HTTP 429 without counting against the `POST /api/upc/lookup` rate limit
