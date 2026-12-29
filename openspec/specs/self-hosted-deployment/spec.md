# self-hosted-deployment Specification

## Purpose

Packages the Go server and embedded React frontend as a self-contained multi-architecture Docker image ready for homelab deployment and Unraid Community Apps.

## Requirements

### Requirement: Authoritative BASE_URL environment precedence
When the `BASE_URL` environment variable is set (non-empty after trimming whitespace and trailing slashes), it SHALL take precedence over any persisted `base_url` row in SQLite across all settings, QR label, OIDC callback, and notification readers. `GET /api/settings` SHALL return `base_url` (effective normalized value), `base_url_source` (`"env"`, `"db"`, or `"request"`), and `base_url_configured` (the explicit persisted SQLite override, or `""` when unset). When `BASE_URL` is set in the environment, `PATCH /api/settings` SHALL reject attempts to set `base_url` to a different value with HTTP 409 Conflict (while allowing requests that omit `base_url` or pass the identical normalized value). On startup, the server SHALL log a notice when a persisted SQLite `base_url` value differs from `BASE_URL`, and a database migration SHALL remove previously persisted `base_url` values containing `/api/hassio_ingress/` without altering other user-configured URLs.

#### Scenario: BASE_URL environment variable overrides a persisted database setting
- **WHEN** SQLite contains `settings.base_url = "https://old.example.com"` and the server starts with `BASE_URL=https://new.example.com/`
- **THEN** the server logs a startup notice that `BASE_URL` overrides the persisted setting, QR labels and `GET /api/settings` use `"https://new.example.com"`, `base_url_source` is `"env"`, and `base_url_configured` remains `"https://old.example.com"`

#### Scenario: Conflicting UI or API update while BASE_URL is env-managed is rejected
- **WHEN** `BASE_URL=https://new.example.com` is set and an administrator sends `PATCH /api/settings` with `{"base_url": "https://other.example.com"}`
- **THEN** the system responds with HTTP 409 Conflict and does not alter settings

#### Scenario: Unrelated settings update succeeds while BASE_URL is env-managed
- **WHEN** `BASE_URL=https://new.example.com` is set and an administrator sends `PATCH /api/settings` updating `currency_code` or `due_date_average_count` (omitting `base_url` or sending the matching env value)
- **THEN** the update succeeds with HTTP 200 and preserves the env-managed `base_url`

#### Scenario: Clearing persisted base_url reverts to request-derived fallback
- **WHEN** `BASE_URL` is unset and an administrator sends `PATCH /api/settings` with `{"base_url": ""}`
- **THEN** the persisted override is cleared and `GET /api/settings` reports `base_url_source: "request"` and `base_url_configured: ""`

#### Scenario: Migration cleans stored ingress URLs while preserving valid URLs
- **WHEN** migrations run against a database whose `settings.base_url` contains `http://homeassistant.local/api/hassio_ingress/token123`
- **THEN** that `settings.base_url` row is deleted by the migration
- **AND** when `settings.base_url` contains `https://pantry.example.com`, the row is preserved intact

### Requirement: Single-container embedded deployment
The application SHALL compile the React frontend into static assets embedded inside the Go server binary and run as a single container serving both the UI and API on one HTTP port (default `8080`). The same image and binary SHALL serve the SPA and API at `/` by default and SHALL also work beneath a static public subpath or a Home Assistant Ingress dynamic prefix without rebuilding the frontend or binary.

#### Scenario: Container serves SPA and API from one port
- **WHEN** the container starts with a mounted `/data` volume
- **THEN** the server initializes `/data/itemized.db` (applying any pending schema migrations automatically), serves the React SPA at `/`, serves JSON endpoints at `/api/*`, and responds `200 OK` on `GET /up`

#### Scenario: Same image serves a static subpath
- **WHEN** the same image is started with `BASE_PATH=/itemized` behind a reverse proxy that exposes `https://home.example.com/itemized` and either preserves or strips that prefix
- **THEN** the server serves the SPA, API, and health checks correctly under `/itemized`, and `/itemized/up` reports healthy

#### Scenario: Same image serves Home Assistant Ingress
- **WHEN** the same image is started with `TRUST_INGRESS_HEADER=true` and Home Assistant forwards requests from a dynamic `/api/hassio_ingress/<token>` prefix in `X-Ingress-Path`
- **THEN** the server serves the SPA, API, and health checks correctly for that prefix without a rebuild

#### Scenario: Root deployment remains unchanged
- **WHEN** the container is started with neither new environment variable set
- **THEN** root-relative routing, assets, cookies, and health checks behave as before, and unprefixed `/up` health checks continue to work

### Requirement: Multi-architecture container image
The repository SHALL include a multi-stage `Dockerfile` producing `linux/amd64` and `linux/arm64` images with a `PUID`/`PGID` privilege-drop entrypoint that ensures the data directory is writable and runs `/usr/local/bin/itemized` as a non-root user.

#### Scenario: Data persists across container upgrades
- **WHEN** the container is recreated against the same `/data` bind mount
- **THEN** all SQLite inventory data, users, printers, and custom label templates remain intact

#### Scenario: Container runs as non-root user
- **WHEN** the container is built and started with default settings against a fresh bind-mounted `/data` directory (including Unraid's `0755 nobody:users` directory)
- **THEN** the entrypoint ensures the database directory is owned by `PUID:PGID` and drops privileges so `/usr/local/bin/itemized` runs under a non-root UID/GID with write access to `/data`

#### Scenario: Explicit non-root Docker --user invocation remains supported
- **WHEN** the container is launched with an explicit non-root `--user <uid>:<gid>`
- **THEN** the entrypoint skips `chown` and privilege drop and executes `/usr/local/bin/itemized` directly under the provided UID/GID

### Requirement: Configurable media directory and max upload file size
The server SHALL support optional `MEDIA_PATH` and `MEDIA_MAX_FILE_SIZE` environment variables. `MEDIA_PATH` SHALL specify the local filesystem directory for stored custom field images and SHALL default to `<dirname(DB_PATH)>/media` (which resolves to `/data/media` when using the default `DB_PATH=/data/itemized.db`). `MEDIA_MAX_FILE_SIZE` SHALL accept human-readable byte sizes (`B`, `KB`/`K`, `MB`/`M`, `GB`/`G`, `KiB`, `MiB`, `GiB`, or bare integer bytes, case-insensitive), SHALL default to `5MB`, and SHALL cause server startup to fail with a clear error when set to an invalid or non-positive value. When the container entrypoint runs as `root`, it SHALL create and `chown` the resolved `MEDIA_PATH` directory to `PUID:PGID` alongside the database directory.

#### Scenario: Default media path derives from DB_PATH
- **WHEN** the server starts with `DB_PATH=/data/itemized.db` and `MEDIA_PATH` unset
- **THEN** custom field image blobs are stored under `/data/media` without requiring additional configuration

#### Scenario: Custom MEDIA_PATH overrides default location
- **WHEN** the server starts with `DB_PATH=/data/itemized.db` and `MEDIA_PATH=/mnt/photos/itemized`
- **THEN** custom field image blobs are written to and read from `/mnt/photos/itemized`

#### Scenario: Human-readable MEDIA_MAX_FILE_SIZE values are parsed
- **WHEN** the server starts with `MEDIA_MAX_FILE_SIZE` set to `"10MB"`, `"2MiB"`, `"500kb"`, or `"2097152"`
- **THEN** the server parses the limit accurately (decimal for `KB`/`MB`/`GB`/`K`/`M`/`G`, binary for `KiB`/`MiB`/`GiB`, exact bytes for bare integers) and enforces it on `POST /api/custom-field-images`

#### Scenario: Invalid MEDIA_MAX_FILE_SIZE fails fast on startup
- **WHEN** the server starts with `MEDIA_MAX_FILE_SIZE=0`, `MEDIA_MAX_FILE_SIZE=-5MB`, or `MEDIA_MAX_FILE_SIZE=abc`
- **THEN** the server logs a descriptive error and exits non-zero before serving requests

#### Scenario: Container entrypoint prepares custom MEDIA_PATH ownership
- **WHEN** the Docker container starts as `root` with `PUID=1000`, `PGID=1000`, and `MEDIA_PATH=/mnt/media`
- **THEN** `docker-entrypoint.sh` creates `/mnt/media` if missing and ensures it is owned by `1000:1000` before launching `/usr/local/bin/itemized` as the non-root user

### Requirement: Optional DISABLE_UPDATE_CHECK environment variable and container marker
The server SHALL support an optional, unprefixed `DISABLE_UPDATE_CHECK` environment variable (case-insensitive `"true"`) that disables outbound update checks and locks the admin UI toggle to off (`update_check_source: "env"`). The official `Dockerfile` SHALL create a static `/etc/itemized-container` marker file so containerized deployments (Docker, Podman, Kubernetes, and Unraid) are deterministically identified as `docker` (unless superseded by Home Assistant App signals).

#### Scenario: DISABLE_UPDATE_CHECK=true disables checks and locks Settings
- **WHEN** the container starts with `DISABLE_UPDATE_CHECK=true`
- **THEN** no `instance_id` is generated, no outbound update requests are sent, and `GET /api/settings` reports `update_check_enabled: false` and `update_check_source: "env"`

#### Scenario: Official container image carries container marker file
- **WHEN** the server runs inside the official Docker image without Home Assistant App signals
- **THEN** `/etc/itemized-container` exists and install-method detection resolves to `"docker"`

### Requirement: Authoritative DEFAULT_LANGUAGE environment variable
The server SHALL support an optional `DEFAULT_LANGUAGE` env var accepting supported Tier 1 language codes or BCP-47 tags (`en`, `de`, `fr`, `es`, `nl`). When valid (and env fallback is enabled), it SHALL override SQLite `settings.default_language`, report `default_language_source: "env"`, and reject conflicting `PATCH /api/settings` values with HTTP `409 Conflict`. When unset, source SHALL be `"db"` or `"auto"`. Unsupported env values SHALL log a warning and behave as unset.

#### Scenario: DEFAULT_LANGUAGE overrides database setting and locks PATCH
- **WHEN** the server runs with `DEFAULT_LANGUAGE=de-DE` while SQLite contains `default_language = "fr"`
- **THEN** `GET /api/auth/status` returns `default_language: "de"`, `GET /api/settings` returns `default_language: "de"`, `default_language_source: "env"`, and `default_language_configured: "fr"`, and `PATCH /api/settings` with `{"default_language": "es"}` returns HTTP `409 Conflict`

#### Scenario: Matching value on PATCH is accepted without persisting
- **WHEN** the server runs with `DEFAULT_LANGUAGE=de` and an admin sends `PATCH /api/settings` with `{"default_language": "de"}`
- **THEN** the server responds HTTP `200 OK` without overwriting or persisting a conflicting `default_language` row in SQLite

#### Scenario: Unsupported DEFAULT_LANGUAGE logs warning and falls back cleanly
- **WHEN** the server starts with `DEFAULT_LANGUAGE=klingon`
- **THEN** the server starts normally, logs a warning mentioning `DEFAULT_LANGUAGE`, and resolves `default_language` as if the env var were unset (`"db"` if SQLite has a valid value, otherwise `"auto"`)

#### Scenario: Unsupported default_language on PATCH returns HTTP 422
- **WHEN** `DEFAULT_LANGUAGE` is unset and an admin sends `PATCH /api/settings` with `{"default_language": "zz"}`
- **THEN** the server responds HTTP `422 Unprocessable Entity` and does not persist the invalid value

### Requirement: Baseline HTTP security headers and Content Security Policy
The server SHALL emit `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `X-Frame-Options: SAMEORIGIN` on HTTP responses. SPA HTML responses SHALL emit a `Content-Security-Policy` without script `'unsafe-inline'`, allowing `'wasm-unsafe-eval'`, `blob:`/`data:` previews, and `frame-ancestors 'self'` for Home Assistant ingress. Theme initialization SHALL load from an external `./theme-init.js` script rewritten for subpaths and ingress.

#### Scenario: SPA shell emits CSP and baseline security headers
- **WHEN** a client requests the SPA shell at `/` or beneath a configured subpath or trusted ingress prefix
- **THEN** the response includes `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: SAMEORIGIN`, and a `Content-Security-Policy` header with `frame-ancestors 'self'`, `'wasm-unsafe-eval'`, and no `'unsafe-inline'` in `script-src`
- **AND** the HTML loads `./theme-init.js` rewritten to the active base path rather than an inline `<script>` block

#### Scenario: Custom field images retain stricter CSP
- **WHEN** an authenticated client fetches an uploaded custom field image from `GET /api/custom-field-images/{id}`
- **THEN** the response preserves `Content-Security-Policy: default-src 'none'` alongside `X-Content-Type-Options: nosniff`

### Requirement: Optional TRUSTED_PROXIES CIDR configuration
The server SHALL support an optional `TRUSTED_PROXIES` environment variable accepting a comma-separated list of IP addresses or CIDR prefixes used to verify reverse-proxy peers and peel trusted `X-Forwarded-For` hops for rate limiting. Invalid entries SHALL cause server startup to fail with a clear error, and `TRUSTED_PROXIES` SHALL be documented in `docs/self-hosting/configuration.md` and ignored when `DisableEnvFallback` is `true`.

#### Scenario: Invalid TRUSTED_PROXIES fails fast on startup
- **WHEN** the server starts with a malformed `TRUSTED_PROXIES` value such as `not-a-cidr`
- **THEN** the server logs a descriptive error referencing `TRUSTED_PROXIES` and exits non-zero before serving requests

#### Scenario: Embedded instance ignores TRUSTED_PROXIES env var
- **WHEN** an embedded server is created with `DisableEnvFallback: true` while `TRUSTED_PROXIES` is set in the process environment
- **THEN** the embedded instance does not inherit `TRUSTED_PROXIES` from the environment
