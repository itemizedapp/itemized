# demo-mode Specification

## Purpose

Provides an opt-in, zero-friction public demo runtime for Itemized with automatic administrator authentication bypass, deterministic sample household inventory seeding, periodic hourly resets, outbound network sandboxing, rate-limited UPC lookups, and a visible reset-countdown banner in the web UI.

## Requirements

### Requirement: Demo mode activation and interval configuration
The system SHALL activate demo mode when the `DEMO_MODE` environment variable is set to `true` (case-insensitive) and remain in standard authenticated mode otherwise. When demo mode is active, the system SHALL use `DEMO_RESET_INTERVAL` as the reset interval (parsed as a Go duration) and SHALL default to `1h` when unset or invalid.

#### Scenario: Standard mode when DEMO_MODE is unset or false
- **WHEN** the server starts with `DEMO_MODE` unset or set to `false`
- **THEN** normal authentication, setup, settings, printer, and persistence behaviors apply unchanged and `GET /api/auth/status` reports `demo_mode: false`

#### Scenario: Demo mode enabled with default interval
- **WHEN** the server starts with `DEMO_MODE=true` and `DEMO_RESET_INTERVAL` unset
- **THEN** the database is seeded on startup and the next reset boundary is aligned to the next 1-hour wall-clock boundary

#### Scenario: Demo mode enabled with custom interval
- **WHEN** the server starts with `DEMO_MODE=true` and `DEMO_RESET_INTERVAL=15m`
- **THEN** the next reset boundary is aligned to the next 15-minute wall-clock boundary

### Requirement: Automatic demo administrator authentication bypass
When demo mode is active, the system SHALL bypass login and first-run setup by automatically authenticating every request to protected `/api/*` endpoints and `/go/*` QR redirect routes as a seeded demo administrator account (`demo@itemizedapp.com`). `GET /api/auth/status` SHALL return `initialized: true`, `demo_mode: true`, `demo_reset_at` (RFC3339 UTC timestamp of the next scheduled reset), and the seeded demo administrator as `user`.

#### Scenario: Unauthenticated visitor opens the application in demo mode
- **WHEN** a browser with no session cookie calls `GET /api/auth/status` in demo mode
- **THEN** the server responds with HTTP 200 containing `demo_mode: true`, `demo_reset_at`, `initialized: true`, and `user` with role `admin`

#### Scenario: Unauthenticated API request succeeds as demo admin
- **WHEN** a client sends `GET /api/products` or `GET /api/settings` with no cookie or bearer token in demo mode
- **THEN** the server authorizes the request as the demo administrator and returns HTTP 200

#### Scenario: Unauthenticated QR redirect succeeds in demo mode
- **WHEN** a client requests `GET /go/p/{id}` with no session cookie in demo mode
- **THEN** the server redirects directly to `/products/{id}` instead of `/login`

#### Scenario: Auth mutation endpoints are disabled in demo mode
- **WHEN** a client calls `POST /api/auth/login`, `POST /api/auth/setup`, `POST /api/auth/logout`, `GET /api/auth/oidc/login`, `GET /api/auth/oidc/callback`, or `PATCH /api/auth/account` in demo mode
- **THEN** the server rejects the request with HTTP 403 and a clear demo-mode error message (or returns a no-op response for logout without clearing demo access)

### Requirement: Periodic database reset and deterministic relative-date seeding
When demo mode is active, the system SHALL reset the database to a clean seeded state on startup and whenever the current UTC time reaches or passes `demo_reset_at`. Reset checks SHALL execute lazily before handling incoming HTTP requests (synchronized so concurrent requests wait cleanly and only one reset runs per boundary) as well as via a background ticker, ensuring reliable resets even under serverless CPU throttling. All seeded item dates SHALL be computed relative to the current UTC date at reset time.

#### Scenario: Lazy reset triggered on first request after interval boundary
- **WHEN** a visitor modifies inventory data in demo mode and a request arrives at or after `demo_reset_at`
- **THEN** the system wipes and re-seeds the database in a single transaction before serving the request, advances `demo_reset_at` to the next interval boundary, and returns fresh seeded data

#### Scenario: Seeded dataset exercises core inventory views
- **WHEN** the demo database is seeded
- **THEN** it contains hierarchical locations (including at least one freezer), hierarchical categories, three sample stores, products with multi-size variants and barcodes, a product with custom per-item names enabled (`use_item_names`) and named items across active and consumed states, items across In Stock, Due Soon, Overdue, Opened, and Consumed states (supporting rolling-average due dates and multi-year price history), products on the Shopping List via both low-stock thresholds and manual flagging, a sample printer, and demo household users

#### Scenario: Search index stays synchronized after reset
- **WHEN** the demo database resets and re-seeds
- **THEN** full-text trigram search (`GET /api/products?q=...`) immediately returns matching seeded products

#### Scenario: Demo reset preserves Leftovers and named items with updated relative dates
- **WHEN** a visitor modifies or deletes seeded `Leftovers` items in demo mode and a reset runs at a later UTC date
- **THEN** the database restores the `Leftovers` product (`use_item_names = true`) and its sample named items across `Refrigerator`, `Freezer`, and consumed history with dates recomputed relative to the reset UTC date

### Requirement: Standardized LLM product naming for demo sample data
All seeded product names in demo mode SHALL follow Itemized's standardized comma-inverted Title Case LLM naming convention (`Item`, `Item, Variety`, or `Item, Variety, Detail`), omitting brands, sizes, packaging, and store-department prefixes, using plural for countable items and singular for uncountable/mass nouns.

#### Scenario: Seeded product names follow the LLM naming convention
- **WHEN** the demo database is seeded
- **THEN** every seeded product name conforms to the standardized `Item`, `Item, Variety`, or `Item, Variety, Detail` convention (such as `Milk, Whole`, `Spinach, Baby`, `Beans, Black`, `Oil, Olive, Extra Virgin`, and `Paper Towels`)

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

### Requirement: Rate-limited UPC lookup in demo mode
When demo mode is active, `POST /api/upc/lookup` SHALL remain enabled and SHALL enforce a rate limit of 5 requests per minute.

#### Scenario: UPC lookup within rate limit succeeds
- **WHEN** a visitor makes up to 5 calls to `POST /api/upc/lookup` within a 1-minute window in demo mode
- **THEN** the server processes the lookup normally

#### Scenario: UPC lookup exceeding rate limit returns HTTP 429
- **WHEN** more than 5 calls to `POST /api/upc/lookup` occur within a 1-minute window in demo mode
- **THEN** the server rejects the excess request with HTTP 429 and a descriptive rate-limit error message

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

#### Scenario: Settings AI panel shows read-only status without exposing API key in demo mode
- **WHEN** an administrator views **Settings → AI & Classification** in demo mode while `LLM_PROVIDER` and `LLM_API_KEY` are configured via environment variables
- **THEN** all LLM fields and the Save AI Settings button are disabled/read-only, the panel displays `"Configured via environment (read-only in demo mode)"`, the Base URL field displays `"Managed by environment"` placeholder with an empty value, and the API key input remains empty without rendering the secret value

### Requirement: Demo mode custom item naming example
When seeding the demo database, the system SHALL seed a `Leftovers` product with `use_item_names = true` (category `Food`, default location `Refrigerator`, `default_due_days = 4`, `default_due_days_on_freeze = 90`, `label_print_mode = "per_item"`) and named items spanning due-soon `Refrigerator`, frozen `Freezer`, and consumed history, while storing `NULL` in `items.name` for unnamed items.

#### Scenario: Seeded Leftovers product and named items span inventory states
- **WHEN** the demo database is seeded
- **THEN** product `Leftovers` exists with `use_item_names = true`, category `Food`, default location `Refrigerator`, `default_due_days = 4`, `default_due_days_on_freeze = 90`, and `label_print_mode = "per_item"`
- **AND** `Leftovers` has an unconsumed due-soon item `"Chicken Tortilla Soup"` in `Refrigerator`, an unconsumed frozen item `"Beef Chili"` in `Freezer`, and a consumed item `"Roasted Vegetable Lasagna"` in consumed history

#### Scenario: Searching by active demo item name returns Leftovers
- **WHEN** a visitor queries `GET /api/products?q=Tortilla+Soup&status=all` in demo mode
- **THEN** the response returns `Leftovers` with its `name` unchanged and `use_item_names: true`
- **AND** querying for the consumed dish (`GET /api/products?q=Lasagna&status=all`) does not match `Leftovers`

#### Scenario: Unnamed seeded items store null names
- **WHEN** the demo database is seeded
- **THEN** every seeded item without a custom item name stores SQL `NULL` (not an empty string) in `items.name`

### Requirement: Realistic multi-store price history and unit-price variant showcase in demo mode
When seeding the demo database, the system SHALL seed three stores (`Neighborhood Market` with aisle layout rules, `Valley Bulk Club`, and `Corner Co-op`), valid canonical measurement units across all measured products and variants, multi-size variants on 13 store-bought products (leaving `Salsa, Fresh` variantless and `Leftovers` unpriced), and consumed historical purchases spanning over one year across all 14 store-bought products while preserving active inventory states.

#### Scenario: Three demo stores and multi-range price history across all store-bought products
- **WHEN** the demo database is seeded and `GET /api/products/{id}/price-history` is queried across `range=all`, `range=1y`, and `range=3m`
- **THEN** three stores (`Neighborhood Market`, `Valley Bulk Club`, and `Corner Co-op`) exist and every store-bought product returns priced purchases spanning more than `365` days with distinct entry sets across `all`, `1y`, and `3m`
- **AND** fast-moving staples return at least `2` priced entries in `3m`, slower-moving pantry and cleaning items (`Oil, Olive, Extra Virgin` and `Soap, Dish`) return `1` priced entry in `3m` with at least `2` in `1y` and `all`, and `Leftovers` remains unpriced

#### Scenario: Multi-size variants and canonical units compute normalized unit prices
- **WHEN** the demo database is seeded
- **THEN** all measured products and variants use valid canonical measurement units (including `"fl_oz"` on `Stock, Chicken`, `Water, Sparkling`, and `Soap, Dish`, and `"ct"` on `Paper Towels`) and all 14 store-bought products compute non-null normalized unit prices with `comparison_basis: "unit_price"`
- **AND** 13 store-bought products include at least two distinct-size variants (including `Spinach, Baby` with `5 oz` and `16 oz` variants, `Pasta, Whole Grain` mixing `16 oz` and `500 g` variants on one comparable axis, and `Yogurt, Greek` transitioning from `32 oz` to `24 oz` to show shrinkflation), while `Salsa, Fresh` has zero variants and resolves unit prices from its `16 oz` product measurement

#### Scenario: Shopping list items trigger cross-store deal hints in demo mode
- **WHEN** a visitor loads the Shopping List for `Neighborhood Market` in demo mode
- **THEN** `Coffee, Whole Bean`, `Paper Towels`, and `Water, Sparkling` each include a `cheaper_store` hint pointing to `Valley Bulk Club` with at least `10%` normalized unit-price savings

#### Scenario: Historical purchases preserve active inventory counts and rolling-average due dates
- **WHEN** the demo database is seeded
- **THEN** all historical price-history entries are seeded with `consumed_on_date` set, active counts for Overdue, Due Soon, Opened, Low Stock, and Shopping List states remain intact, and `Milk, Whole`'s three most recent consumed items preserve realistic purchase-to-due intervals for rolling-average due dates

### Requirement: Custom field image uploads disabled in demo mode
When `DEMO_MODE=true`, the server SHALL reject `POST /api/custom-field-images` with HTTP 403 Forbidden and a clear demo-mode error message without storing any blob or metadata row. `GET /api/auth/status` SHALL report `media_uploads_enabled: false` (and `media_max_file_size` in bytes) so the web UI can disable image upload controls with a demo-mode notice.

#### Scenario: Image upload endpoint rejects requests in demo mode
- **WHEN** a visitor sends `POST /api/custom-field-images` with a valid PNG while `DEMO_MODE=true`
- **THEN** the server responds HTTP 403 Forbidden with `"disabled in demo mode"` and persists neither metadata nor image bytes

#### Scenario: Auth status reports media upload availability and limit
- **WHEN** a client calls `GET /api/auth/status`
- **THEN** the response includes `media_uploads_enabled` (`false` in demo mode or when no media store is configured, `true` otherwise) and `media_max_file_size` (configured max upload size in bytes)

### Requirement: Update checks are disabled in demo mode
When `DEMO_MODE=true`, the server SHALL NOT start the background update checker, SHALL NOT generate an `instance_id`, SHALL report `update_check_enabled: false` and `update_check_source: "managed"` on `GET /api/settings`, SHALL omit `update_available` from `GET /api/auth/status`, and SHALL reject `POST /api/settings/update-check` and conflicting `update_check_enabled` updates.

#### Scenario: Demo mode suppresses update checks and indicator
- **WHEN** the server runs with `DEMO_MODE=true`
- **THEN** no outbound check-in occurs across hourly database resets, `GET /api/auth/status` omits `update_available`, and `GET /api/settings` reports `update_check_enabled: false` and `update_check_source: "managed"`

### Requirement: Local-only language switching in demo mode
When `DEMO_MODE=true`, visitors SHALL be able to select a UI language in **Settings -> Account** for their browser session. Changes SHALL be stored exclusively in browser `localStorage` (`itemized_language`), SHALL immediately update the UI and `<html lang>` attribute, SHALL NOT invoke `PATCH /api/auth/account`, and SHALL display a local-session notice matching theme behavior.

#### Scenario: Demo visitor switches language locally
- **WHEN** `demo_mode` is `true` and a visitor selects `Español` in **Settings -> Account**
- **THEN** the UI switches immediately to Spanish, `localStorage["itemized_language"]` is set to `"es"`, no `PATCH /api/auth/account` request is made, and a flash notice confirms the preference is updated locally for this browser

### Requirement: Household language locked in demo mode
When `DEMO_MODE=true`, the server SHALL ignore SQLite `default_language` rows and reject conflicting `PATCH /api/settings` `default_language` updates (`403 Forbidden` when unlocked by env, `409 Conflict` when locked by `DEFAULT_LANGUAGE`). With `DEFAULT_LANGUAGE` unset, `GET /api/settings` SHALL report `default_language: ""`, `default_language_source: "demo"`, and `default_language_configured: ""`, while `GET /api/auth/status` returns `default_language: ""`.

#### Scenario: Demo mode defaults to auto and blocks household language changes
- **WHEN** `DEMO_MODE=true` with `DEFAULT_LANGUAGE` unset (even if SQLite contains `default_language: "de"`)
- **THEN** `GET /api/settings` returns `default_language: ""`, `default_language_source: "demo"`, and `default_language_configured: ""`, `GET /api/auth/status` returns `default_language: ""`, `PATCH /api/settings` with `{"default_language": "fr"}` returns HTTP `403 Forbidden`, and `PATCH /api/settings` updating another allowed field succeeds

#### Scenario: Explicit DEFAULT_LANGUAGE still applies in demo mode
- **WHEN** `DEMO_MODE=true` and `DEFAULT_LANGUAGE=de` (or `DEFAULT_LANGUAGE=auto`) is set in the environment
- **THEN** `GET /api/settings` returns `default_language_source: "env"` with `default_language: "de"` (or `""` for `auto`) and `PATCH /api/settings` rejects conflicting `default_language` updates with HTTP `409 Conflict`
