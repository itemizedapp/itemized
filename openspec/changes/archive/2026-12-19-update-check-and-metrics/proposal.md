# Proposal

## Why

Self-hosted operators of itemized have no built-in notification when a new stable release is available, and maintainers have no privacy-respecting way to measure active instances (DAU/MAU) or understand which versions, architectures, and install methods are in use. A piggybacked update check lets instances fetch the latest stable release metadata while sending minimal, hashed-at-the-edge technical metadata—giving users actionable upgrade visibility in exchange for anonymous operational metrics.

## What Changes

- **Privacy-respecting update check client (`internal/updates`)**:
  - Generates a random RFC 4122 UUIDv4 `instance_id` lazily and persists it in the existing SQLite `settings` table only when update checks are enabled (instances booted with `DISABLE_UPDATE_CHECK=true` never create an ID).
  - Runs a background goroutine in the standalone server (`cmd/itemized/main.go`)—never in Demo Mode or embedded `app.New` instances—with a cancellable initial delay (60s), a 24-hour ticker, and a 3-second per-request timeout that fails silently for air-gapped environments.
  - Sends strictly technical metadata via `X-Itemized-*` headers (`X-Itemized-Instance-Id`, `X-Itemized-Version`, `X-Itemized-OS`, `X-Itemized-Arch`, `X-Itemized-Install-Method`, plus `User-Agent: itemized/<version>`) to `GET https://updates.itemizedapp.com/latest.json`; skips check-ins for `dev`/empty versions.
  - Detects `install_method` deterministically (`ha_app`, `docker`, `binary`) using HA mode signals (`/data/options.json`, `AUTH_MODE=home_assistant`, `HA_APP_SLUG`), a baked container marker file (`/etc/itemized-container` in `Dockerfile`, with `/.dockerenv` and `/run/.containerenv` fallbacks), and `binary` fallback.
  - Compares stable SemVer releases only (`major.minor.patch`), ignoring prerelease tags; persists cached update metadata (`update_latest_version`, `update_release_url`, `update_checked_at`) in `settings` so restarts retain status and avoid bursty check-ins while immediately clearing when the running version catches up.
- **Kill-switch and Admin API**:
  - Adds unprefixed `DISABLE_UPDATE_CHECK` environment variable matching existing configuration conventions, with precedence `managed` (embedded/demo) > `env` (`DISABLE_UPDATE_CHECK=true`) > `db` (`settings.update_check_enabled`) > `default` (enabled).
  - Extends `GET /api/settings` with `app_version`, `update_check_enabled`, `update_check_source`, `update_latest_version`, `update_release_url`, and `update_checked_at`; extends `PATCH /api/settings` to toggle `update_check_enabled` (returning `409 Conflict` when locked by `env` or `managed`).
  - Adds admin-only `POST /api/settings/update-check` to trigger an immediate check when enabled.
  - Extends `GET /api/auth/status` with admin-only `update_available` (`latest_version`, `release_url`) when enabled, not in Demo Mode, and a newer stable version is available.
- **Admin-only Web UI**:
  - Adds a subtle sidebar footer update indicator/pill visible only to admins when a newer stable release is available and not dismissed for that specific version in browser `localStorage` (`itemized_dismissed_update_version`).
  - Adds an **Updates & Version** card in **Settings → Admin → General** showing current version, update status (with release link even if the sidebar badge was dismissed), last-checked timestamp, manual **Check now** button, opt-out toggle (locked with explanatory text when env- or operator-managed), and link to `PRIVACY.md`.
- **Open-source Cloudflare Worker + D1 receiver (`workers/updates/`)**:
  - Lives in this repository under `workers/updates/` for single-repo auditability, with `observability = { enabled = false }` in `wrangler.toml` and zero IP/network-metadata reading, logging, or storage.
  - Exposes `GET /latest.json` (returning latest stable release metadata and asynchronously recording check-ins via `ctx.waitUntil` using monthly salted SHA-256 hashes `SHA256(uuid + ":" + YYYY-MM + ":" + SECRET_SALT)` keyed on `(day, instance_hash)`).
  - Exposes Bearer-authenticated `PUT /internal/release` (constant-time token comparison, rejects prereleases) updated directly by `.github/workflows/docker-publish.yml` after stable multi-arch images are pushed.
  - Exposes public cached `GET /stats` returning aggregated DAU, MAU, and current-month distinct-instance breakdowns by `version`, `install_method`, `os`, and `arch`.
  - Adds path-filtered `.github/workflows/deploy-update-worker.yml` for transparent CI testing, D1 migrations, and Wrangler deployment.
- **Transparency & documentation**:
  - Adds root `PRIVACY.md` documenting exact fields transmitted, non-collected data, IP stripping, disabled Workers Logs/Traces, monthly salted hashing, direct source links, and opt-out instructions.
  - Updates `docs/self-hosting/configuration.md`, `docs/architecture.md`, `docs/contributing/packages.md`, `docs/api.md`, and self-hosting guides to satisfy `internal/docsverify` drift tests.

## Capabilities

### New Capabilities
- `update-checks`: Piggybacked update check client, SQLite settings persistence and kill-switch precedence, manual check endpoint, open-source Cloudflare Worker + D1 receiver (`/latest.json`, `/internal/release`, `/stats`), CI/CD release/deploy workflows, and transparent privacy guarantees.

### Modified Capabilities
- `self-hosted-deployment`: Adds optional `DISABLE_UPDATE_CHECK` authoritative environment variable and bakes `/etc/itemized-container` into the official `Dockerfile`.
- `embeddable-app`: Ensures embedded `app.New` instances disable background update checks, report `update_check_source: "managed"`, and ignore `DISABLE_UPDATE_CHECK` when `DisableEnvFallback` is `true`.
- `demo-mode`: Disables update checks and omits `update_available` when `DEMO_MODE=true`.
- `web-ui`: Adds admin-only sidebar update indicator with per-version `localStorage` dismissal and the **Updates & Version** card in **Settings → Admin → General**.
- `documentation`: Adds root `PRIVACY.md` and keeps `DISABLE_UPDATE_CHECK` and `internal/updates` documented in lockstep with `internal/docsverify`.

## Impact

- **New Go package**: `internal/updates` (client, lazy `instance_id` persistence, SemVer comparison, install method detection, background checker, unit tests).
- **Backend & embedding**: `cmd/itemized/main.go`, `internal/api/server.go` (plus optional `internal/api/updates.go`), `app/app.go`, `Dockerfile`.
- **Frontend**: `web/src/api.ts`, `web/src/components/Layout.tsx`, `web/src/components/settings/GeneralSettingsPanel.tsx`, and Vitest specs.
- **Worker & CI/CD**: `workers/updates/` (`package.json`, `tsconfig.json`, `wrangler.toml`, `migrations/0001_initial.sql`, `src/index.ts`, tests), `.github/workflows/deploy-update-worker.yml`, `.github/workflows/docker-publish.yml`.
- **Database**: No SQLite migration required (reuses existing `settings` table). D1 migration `workers/updates/migrations/0001_initial.sql` for the Cloudflare Worker.
- **Documentation & changelog**: `PRIVACY.md`, `docs/self-hosting/configuration.md`, `docs/self-hosting/README.md`, `docs/architecture.md`, `docs/contributing/packages.md`, `docs/api.md`, regenerated `README.md`/help bundle, and `changelog.d/Added/update-check-and-metrics.md`.
