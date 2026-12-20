# Design

## Context

See [proposal.md](proposal.md) for motivation and scope. Existing codebase patterns directly shape this design:

- Instance-level state is stored in the `settings(key, value, updated_at)` table (`internal/db/migrations/001_initial.sql`); `internal/notify/notify.go` (`EnsureVAPIDKeys`) establishes the lazy, transaction-guarded generation pattern for instance-scoped values.
- All 25 existing environment variables are unprefixed (`PORT`, `DB_PATH`, `BASE_URL`, `DEMO_MODE`, etc.) and enforced against `docs/self-hosting/configuration.md` by an AST drift test in `internal/docsverify/envvars_test.go`.
- `BASE_URL` in `internal/api/server.go` establishes the `managed > env > db > request/default` precedence and `409 Conflict` lock semantics in `PATCH /api/settings` and `GeneralSettingsPanel.tsx`.
- All standalone background goroutines live in `cmd/itemized/main.go` governed by a single `bgCtx, bgCancel` canceled before `httpServer.Shutdown`. Embedded instances (`app/app.go`) never spawn background loops.
- Release versions come from embedded `web/package.json` via `web.AppVersion()` (`web/embed.go`), not `-ldflags`.
- `internal/docsverify/packages_test.go` enforces that every `internal/*` package is listed in `docs/architecture.md` and `docs/contributing/packages.md`.

## Goals / Non-Goals

**Goals:**
- Provide zero-config stable update notifications for self-hosted admins without breaking air-gapped deployments or blocking startup/shutdown.
- Measure privacy-respecting DAU/MAU and coarse runtime breakdowns (`version`, `os`, `arch`, `install_method`) with cryptographic month-boundary unlinkability and zero IP/log retention.
- Keep client code, Worker source, Wrangler config, and `PRIVACY.md` in one repository for end-to-end auditability.
- Reuse existing `settings` storage, precedence rules, and shutdown plumbing with zero SQLite migrations.

**Non-Goals:**
- Auto-updating binaries or containers.
- Tracking prerelease/RC update channels (stable `major.minor.patch` only for now).
- Collecting inventory counts, user counts, hostnames, reverse-proxy URLs, or error/crash reports.
- Running update checks in Demo Mode (`DEMO_MODE=true`) or embedded multi-tenant `app.New` instances.

## Decisions

### 1. Client architecture (`internal/updates`)
- **State in `settings` table:**
  - `instance_id` — RFC 4122 UUIDv4 generated via `crypto/rand` (no new direct dependency needed) inside a transaction that re-checks `SELECT value FROM settings WHERE key = 'instance_id'` before inserting. Created lazily only when a check is actually permitted to run.
  - `update_check_enabled` — `"true"` / `"false"` (absent defaults to enabled).
  - `update_latest_version`, `update_release_url`, `update_checked_at` — cached metadata persisted across restarts so upgrades/restarts keep the UI consistent and avoid hammering the Worker during crash loops (skip startup check if `update_checked_at` is within the last 24h; manual "Check now" bypasses cache freshness).
- **Scheduler lifecycle:** Started only in `cmd/itemized/main.go` inside the `!demoMode` branch alongside `notify.Scheduler`. Uses a `time.NewTimer` for a 60s initial delay (selectable against `bgCtx.Done()`), then a `24h` `time.NewTicker`. Every request uses `context.WithTimeout(ctx, 3*time.Second)` and a dedicated `http.Client{Timeout: 3 * time.Second}`. Re-reads `update_check_enabled` from SQLite on each tick.
- **Alternative considered:** Memory-only cache. Rejected because container restarts lose the banner and crash-loops would generate repeated requests.

### 2. Metadata transport & install-method detection
- **Headers over query params:** Send `X-Itemized-Instance-Id`, `X-Itemized-Version`, `X-Itemized-OS`, `X-Itemized-Arch`, `X-Itemized-Install-Method`, and `User-Agent: itemized/<version>` on `GET https://updates.itemizedapp.com/latest.json`. Keeping the URL static prevents intermediate corporate/LAN HTTP proxies from recording `instance_id` in access logs.
- **Deterministic `install_method` priority:**
  1. `ha_app`: `AUTH_MODE=home_assistant` OR non-empty `HA_APP_SLUG` OR `/data/options.json` exists. (Intentionally avoids reading `SUPERVISOR_TOKEN` via `os.Getenv` so `internal/docsverify/envvars_test.go` stays clean and minimal.)
  2. `docker`: `/etc/itemized-container` marker baked into `Dockerfile` (`touch /etc/itemized-container`), falling back to `/.dockerenv` or `/run/.containerenv` for Podman/K8s/Unraid images.
  3. `binary`: fallback.
- **Version source:** Use existing `srv.AppVersion` populated from `web.AppVersion()`. Skip check-ins when empty or `"dev"`.
- **SemVer comparison:** Minimal zero-dependency parser supporting `major.minor.patch` plus optional `-prerelease` suffix on the *current* version (so `1.18.0-rc.1 < 1.18.0`), while rejecting any *latest* payload containing a prerelease suffix.

### 3. Kill-switch precedence & API contract
- Mirror `resolveBaseURL` in `internal/api/server.go`:
  - `managed`: `s.UpdateChecker == nil` (true for Demo Mode and embedded `app.New` instances unless explicitly wired).
  - `env`: `!s.DisableEnvFallback && strings.EqualFold(strings.TrimSpace(os.Getenv("DISABLE_UPDATE_CHECK")), "true")`.
  - `db`: `settings.update_check_enabled` (`"true"` / `"false"`).
  - `default`: enabled (`true`).
- `GET /api/settings` exposes `app_version`, `update_check_enabled`, `update_check_source`, `update_latest_version`, `update_release_url`, `update_checked_at`.
- `PATCH /api/settings` treats `update_check_enabled` identically to `base_url`: returns `409 Conflict` when attempting to change it under `"env"` or `"managed"` (accepts omitted or matching boolean values).
- `POST /api/settings/update-check` (admin-only): runs `CheckNow(ctx)` synchronously (bounded by the 3s timeout), returns `409 Conflict` when disabled/env-locked/managed, and returns the updated settings snapshot on completion.
- `GET /api/auth/status`: only populates `update_available: { latest_version, release_url }` when `currentUser != nil && currentUser.Role == "admin"` and `!s.DemoMode` and enabled and `latest > current`.

### 4. Cloudflare Worker + D1 receiver (`workers/updates/`)
- **Monorepo placement:** `workers/updates/` with isolated `package.json`, `tsconfig.json`, `wrangler.toml`, `migrations/0001_initial.sql`, `src/index.ts`, and unit tests. `Dockerfile` only copies `cmd/`, `internal/`, and `web/`, so the Worker adds zero container build overhead.
- **Privacy configuration:** `wrangler.toml` explicitly sets:
  ```toml
  [observability]
  enabled = false
  ```
  The Worker never accesses `CF-Connecting-IP`, `cf` request metadata, or `User-Agent` beyond ignoring them.
- **D1 schema (`0001_initial.sql`):**
  ```sql
  CREATE TABLE IF NOT EXISTS release_metadata (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    version TEXT NOT NULL,
    tag TEXT NOT NULL,
    release_url TEXT NOT NULL,
    published_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS checkins (
    day TEXT NOT NULL,
    month TEXT NOT NULL,
    instance_hash TEXT NOT NULL,
    version TEXT NOT NULL,
    os TEXT NOT NULL,
    arch TEXT NOT NULL,
    install_method TEXT NOT NULL,
    PRIMARY KEY (day, instance_hash)
  );

  CREATE INDEX IF NOT EXISTS idx_checkins_month ON checkins (month);
  ```
- **Hashing:** Web Crypto `crypto.subtle.digest("SHA-256", ...)` over `${instanceId}:${utcMonth}:${env.SECRET_SALT}` encoded as lowercase hex. Monthly salt rotation via `YYYY-MM` breaks cross-month linkability with zero cron jobs.
- **Endpoints:**
  - `GET /latest.json`: reads `release_metadata` (returns `Cache-Control: no-store`). Schedules check-in upsert in `ctx.waitUntil(...)` only when headers pass strict UUIDv4, non-`dev` SemVer, bounded length (`<= 32` chars for `os`/`arch`), and `install_method` allowlist (`docker | ha_app | binary`).
  - `PUT /internal/release`: verifies Bearer token against `env.RELEASE_PUBLISH_TOKEN` using constant-time byte comparison (`crypto.subtle.timingSafeEqual` or equivalent fixed-length XOR loop). Validates stable `major.minor.patch` SemVer (rejecting `-`) and HTTPS `release_url`, then upserts row `id = 1`.
  - `GET /stats`: checks `caches.default` first; on miss, queries D1 for current UTC day `dau`, current UTC month `mau`, and distinct-instance breakdowns (picking each `instance_hash`'s latest `day` row in the current month) for `version`, `install_method`, `os`, and `arch`. Stores response in `caches.default` with `Cache-Control: public, max-age=3600`.
- **CI/CD split:**
  - `.github/workflows/deploy-update-worker.yml`: path-filtered to `workers/updates/**`; runs unit tests on PRs and deploys (D1 migrations + `wrangler deploy`) on `main` pushes using `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
  - `.github/workflows/docker-publish.yml`: in the existing `release` job (guarded by `!contains(inputs.tag || github.ref_name, '-')`, after `build-and-push`), sends `PUT https://updates.itemizedapp.com/internal/release` with `secrets.UPDATE_WORKER_PUBLISH_TOKEN` (skipping cleanly when unset, matching `CLOUDFLARE_PAGES_DEPLOY_HOOK`).

### 5. Admin-only Web UI
- **Sidebar footer (`web/src/components/Layout.tsx`):** When `user.role === "admin"`, `!demoMode`, `updateAvailable` is present, and `localStorage.getItem("itemized_dismissed_update_version") !== updateAvailable.latest_version`, display a compact pill/card above the Settings link showing `v<latest>` available, clicking through to `/settings?tab=general`, plus an `X` button storing that exact `latest_version` in `localStorage`.
- **Settings → Admin → General (`web/src/components/settings/GeneralSettingsPanel.tsx`):** Add a second card (**Updates & Version**) displaying running version, update status + release link (unaffected by sidebar dismissal), formatted last-checked timestamp, **Check now** button, opt-out checkbox/toggle (locked with reason string when `source` is `"env"` or `"managed"`), and a link to `PRIVACY.md` on GitHub.

## Risks / Trade-offs

- **Proxy or corporate firewall blocks `updates.itemizedapp.com`** → 3s timeout, silent failure, cached previous state preserved, zero impact on app UX.
- **Clock skew on self-hosted instances** → Server uses its own UTC clock for `day`/`month` bucketing; client only uses `update_checked_at` for local 24h freshness.
- **Stale `release_metadata` if `UPDATE_WORKER_PUBLISH_TOKEN` is unset** → `docker-publish.yml` logs a clear warning/skip message matching the existing Pages hook; Worker returns `404` and clients fail silently until seeded.
- **D1 growth over time** → One row per active instance per UTC day is tiny (~100 bytes/row). Optional future cleanup can drop rows older than 90–365 days without touching the privacy design.
- **Cross-day DAU spike during initial rollout** → Expected and accurate; `PRIMARY KEY (day, instance_hash)` guarantees restarts never double-count.
- **Direct exposure of `latest.json` caching** → Serving `latest.json` with `Cache-Control: no-store` ensures `GET /latest.json` always reaches the Worker for check-in counting rather than being absorbed by browser/proxy caches.

## Migration Plan

1. No SQLite database migration required; upgrading existing instances automatically introduces the lazy keys in `settings`.
2. Provision Cloudflare D1 database, apply `workers/updates/migrations/0001_initial.sql`, set Wrangler secrets (`SECRET_SALT`, `RELEASE_PUBLISH_TOKEN`), and configure GitHub Actions secrets (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `UPDATE_WORKER_PUBLISH_TOKEN`).
3. Deploy Worker before cutting the first release containing the Go client so `GET /latest.json` is live.
4. Rollback: set `DISABLE_UPDATE_CHECK=true` or roll back the container image; no DB schema changes to unwind.
