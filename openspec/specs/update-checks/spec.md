# update-checks Specification

## Purpose

Provides a privacy-respecting, piggybacked update check that notifies administrators when a newer stable release of itemized is available while collecting minimal, monthly salted and IP-free active-instance metrics through an open-source Cloudflare Worker and D1 receiver.

## Requirements

### Requirement: Lazy instance identifier generation and persistence
The server SHALL persist instance-level update check state in the existing SQLite `settings` table without requiring a database schema migration. It SHALL lazily generate a random RFC 4122 UUIDv4 `instance_id` inside a serialized transaction only when update checks are enabled and a check is executed. When update checks are disabled via `DISABLE_UPDATE_CHECK=true`, admin opt-out, Demo Mode, or embedded mode, the server SHALL NOT generate an `instance_id`.

#### Scenario: First enabled check creates and persists instance_id
- **WHEN** a standalone instance starts with update checks enabled and no `instance_id` in `settings`, and runs its first check
- **THEN** a valid UUIDv4 `instance_id` is stored in `settings` and reused for subsequent checks across restarts

#### Scenario: Disabled instance never generates instance_id
- **WHEN** an instance starts with `DISABLE_UPDATE_CHECK=true` and no `instance_id` exists in `settings`
- **THEN** no `instance_id` row is created in `settings` and no outbound request is made

### Requirement: Non-blocking background update check and silent failure
In standalone non-demo mode only, the server SHALL run a background update checker bound to the server shutdown context. It SHALL wait an initial cancellable delay before its first check, run every 24 hours thereafter, re-read the persisted opt-out setting on every tick, and enforce a 3-second per-request HTTP timeout. Network errors, timeouts, DNS failures, non-2xx responses, and malformed payloads SHALL fail silently without blocking startup, hanging shutdown, or spamming logs.

#### Scenario: Air-gapped instance fails silently
- **WHEN** outbound HTTPS to `https://updates.itemizedapp.com/latest.json` is unreachable or hangs
- **THEN** the request times out within 3 seconds, startup and normal HTTP serving are unaffected, and no error spam is emitted

#### Scenario: Shutdown cancels pending wait or in-flight check
- **WHEN** the server receives `SIGINT` or `SIGTERM` during the initial delay or an in-flight update request
- **THEN** the background goroutine exits immediately upon context cancellation before SQLite closes

#### Scenario: UI opt-out takes effect on next tick without restart
- **WHEN** an administrator disables update checks via `PATCH /api/settings` while the server is running
- **THEN** the next scheduled tick skips outbound requests without requiring a restart

### Requirement: Minimal technical headers and deterministic install method detection
When performing a check against `GET https://updates.itemizedapp.com/latest.json`, the client SHALL send strictly technical metadata via HTTP headers: `X-Itemized-Instance-Id`, `X-Itemized-Version`, `X-Itemized-OS`, `X-Itemized-Arch`, `X-Itemized-Install-Method`, and `User-Agent: itemized/<version>`. It SHALL NOT transmit inventory counts, user counts, hostnames, or database contents, and it SHALL skip check-ins when the application version is empty or `"dev"`. `install_method` SHALL be detected in priority order: `ha_app` (`AUTH_MODE=home_assistant`, non-empty `HA_APP_SLUG`, or presence of `/data/options.json`), `docker` (presence of `/etc/itemized-container`, `/.dockerenv`, or `/run/.containerenv`), and `binary` otherwise. Home Assistant App (`ha_app`) instances SHALL still perform update checks and report newer stable releases when enabled.

#### Scenario: Development build skips outbound check-in
- **WHEN** the server runs with `AppVersion` equal to `"dev"` or `""`
- **THEN** no outbound HTTP request is sent to the update endpoint

#### Scenario: Home Assistant App detected even with local auth mode
- **WHEN** `/data/options.json` exists and `AUTH_MODE` is `"local"`
- **THEN** `X-Itemized-Install-Method` is reported as `"ha_app"` and update checks remain active

#### Scenario: Containerized deployment detected without Docker-specific files
- **WHEN** `/etc/itemized-container` exists (or `/run/.containerenv` on Podman) and HA App signals are absent
- **THEN** `X-Itemized-Install-Method` is reported as `"docker"`

### Requirement: Stable-only SemVer comparison and cached update status
The client SHALL parse stable `major.minor.patch` SemVer values and ignore prerelease release payloads (any version containing `-`) as defense-in-depth. When comparing the running version against the cached or fetched latest stable version, it SHALL treat `1.18.0-rc.1` as older than `1.18.0`. The client SHALL persist `update_latest_version`, `update_release_url`, and `update_checked_at` in `settings` so restarts retain update status and avoid immediate burst requests when the cache is fresh, while comparing against the live running version so upgrading immediately clears the update-available indicator.

#### Scenario: Upgrading clears cached update indicator immediately
- **WHEN** `settings.update_latest_version` is `"1.18.0"` and the container restarts running `"1.18.0"`
- **THEN** `update_available` is omitted immediately even before the next check runs

#### Scenario: Prerelease latest payload is ignored
- **WHEN** the update endpoint returns `{"version": "1.19.0-rc.1", ...}`
- **THEN** the client does not surface it as an available stable update

### Requirement: Kill-switch precedence and Admin update-check API
Effective update-check enablement SHALL follow precedence: `managed` (embedded or Demo Mode) > `env` (`DISABLE_UPDATE_CHECK=true`) > `db` (`settings.update_check_enabled`) > `default` (enabled). `GET /api/settings` (admin-only) SHALL return `app_version`, `update_check_enabled`, `update_check_source` (`"managed"`, `"env"`, `"db"`, or `"default"`), `update_latest_version`, `update_release_url`, and `update_checked_at`. `PATCH /api/settings` SHALL accept boolean `update_check_enabled`, returning HTTP `409 Conflict` if an admin attempts to change it while `update_check_source` is `"env"` or `"managed"` (while tolerating omitted or matching values). `POST /api/settings/update-check` (admin-only) SHALL trigger an immediate check when enabled and return the updated settings snapshot, or return HTTP `409 Conflict` / `403 Forbidden` when disabled, env-locked, or in Demo/managed mode. `GET /api/auth/status` SHALL include `update_available: {"latest_version", "release_url"}` ONLY when the requester is an authenticated administrator, Demo Mode is inactive, update checks are enabled, and a newer stable release is available.

#### Scenario: Environment variable locks admin toggle
- **WHEN** the server starts with `DISABLE_UPDATE_CHECK=true`
- **THEN** `GET /api/settings` returns `update_check_enabled: false` and `update_check_source: "env"`, and `PATCH /api/settings` with `{"update_check_enabled": true}` returns HTTP `409 Conflict`

#### Scenario: Non-admin and unauthenticated callers never see update availability
- **WHEN** an unauthenticated visitor or a `member` user calls `GET /api/auth/status` while a newer stable release is cached
- **THEN** the response omits `update_available`

#### Scenario: Admin manual check refreshes cached metadata
- **WHEN** an administrator calls `POST /api/settings/update-check` while update checks are enabled
- **THEN** the server performs a check against the update endpoint, persists fresh cache values on success, and returns HTTP `200` with updated status fields

### Requirement: Privacy-respecting Cloudflare Worker and D1 receiver
An open-source Cloudflare Worker + D1 receiver SHALL live in this repository under `workers/updates/` with `observability = { enabled = false }` in `wrangler.toml` and SHALL never read, log, or store `CF-Connecting-IP` or other client network metadata.
- `GET /latest.json` SHALL return the latest stable release JSON (`Cache-Control: no-store`, or HTTP `404` when uninitialized) even when no `X-Itemized-*` headers are sent. When valid `X-Itemized-Instance-Id` (strict UUIDv4), valid non-`dev` `X-Itemized-Version`, and allowlisted `X-Itemized-Install-Method` (`docker`, `ha_app`, `binary`) with length-bounded `os`/`arch` are present, it SHALL asynchronously record the check-in via `ctx.waitUntil` using `instance_hash = hex(SHA256(instance_id + ":" + YYYY-MM + ":" + SECRET_SALT))` (UTC month) upserted on `PRIMARY KEY (day, instance_hash)` so same-day restarts are idempotent and cross-month correlation is impossible.
- `PUT /internal/release` SHALL require a Bearer token verified with constant-time comparison against the configured Wrangler secret, validate stable SemVer fields (`version`, `tag`, `release_url`, `published_at`) while rejecting prereleases containing `-`, and upsert the single-row `release_metadata` table.
- `GET /stats` SHALL be a public JSON endpoint returning aggregated `dau` (current UTC day), `mau` (current UTC month), and current-month distinct-instance breakdowns by `version`, `install_method`, `os`, and `arch` (using each `instance_hash`'s latest check-in), cached via Cloudflare edge caching with `Cache-Control: public, max-age=3600`.

#### Scenario: Missing headers still serve latest release metadata
- **WHEN** a client sends `GET /latest.json` with no `X-Itemized-*` headers
- **THEN** the Worker returns HTTP `200` with the current stable release JSON and does not insert a row into `checkins`

#### Scenario: Same-day repeated check-ins are idempotent
- **WHEN** an instance sends two check-ins with the same UUIDv4 on the same UTC day
- **THEN** the `checkins` table contains one row for `(day, instance_hash)` with the latest metadata fields

#### Scenario: Cross-month check-in produces an unlinkable hash
- **WHEN** the same UUIDv4 checks in during `2026-12` and `2027-01`
- **THEN** the stored `instance_hash` values are completely distinct and cannot be linked across months

#### Scenario: Release publish rejects unauthorized and prerelease payloads
- **WHEN** a caller sends `PUT /internal/release` with an invalid Bearer token or a `version` containing `-rc.1`
- **THEN** the Worker returns HTTP `401` (bad token) or HTTP `422` (prerelease) without modifying `release_metadata`

#### Scenario: Public stats endpoint returns aggregated cached counts
- **WHEN** a caller requests `GET /stats`
- **THEN** the Worker returns HTTP `200` with `Cache-Control: public, max-age=3600` containing aggregated `dau`, `mau`, and breakdown maps with zero raw identifiers or hashes

### Requirement: Transparent CI/CD deployment and release publishing
The repository SHALL include a path-filtered `.github/workflows/deploy-update-worker.yml` workflow (`workers/updates/**`) that runs Worker tests and deploys via Wrangler on pushes to `main`. In `.github/workflows/docker-publish.yml`, the `release` job SHALL push stable release metadata to `PUT https://updates.itemizedapp.com/internal/release` using `UPDATE_WORKER_PUBLISH_TOKEN` after the multi-arch container image push succeeds, skipping prerelease tags and skipping gracefully when the secret is unset.

#### Scenario: Stable release tag pushes metadata after image publish
- **WHEN** a stable `v1.18.0` tag workflow completes `build-and-push` and `UPDATE_WORKER_PUBLISH_TOKEN` is configured
- **THEN** the `release` job sends `PUT https://updates.itemizedapp.com/internal/release` with `version: "1.18.0"`, `tag: "v1.18.0"`, `release_url`, and `published_at`

#### Scenario: Prerelease tag does not overwrite latest stable metadata
- **WHEN** a prerelease `v1.19.0-rc.1` tag runs the `release` job
- **THEN** the Worker release-publish step is skipped
