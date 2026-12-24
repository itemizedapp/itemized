# Proposal

## Why

When an admin upgrades itemized shortly after a routine check-in, the startup update check is skipped because the cached `update_checked_at` timestamp is less than 24 hours old and the client does not record which running version produced it. As a result, adoption metrics stay stale for 24 to 48 hours after an upgrade, compounded by a 1-hour edge cache on `GET /stats`.

## What Changes

- **Version-aware startup update check (`internal/updates`)**:
  - Persist `update_checked_version` in the existing SQLite `settings` table alongside `update_latest_version`, `update_release_url`, and `update_checked_at` (no schema migration required).
  - Keep the 60-second cancellable initial delay before the startup check so crash-looping containers and startup traffic remain throttled.
  - Only skip the startup check when the cache is fresh (`< 24h`) **and** the normalized `update_checked_version` matches the running `AppVersion`, so fresh installs, upgrades (including from releases without `update_checked_version`), and rollbacks check in after the initial delay while same-version restarts remain throttled.
  - Align the first post-skip background wait to the remaining cache freshness (`interval - age`) rather than starting a fresh 24-hour ticker from restart, preventing repeated same-version restarts from stretching check-ins up to 48 hours.
  - Track version changes only (do not trigger re-checks on `install_method` changes).
- **Shorter `/stats` edge cache (`workers/updates` and `PRIVACY.md`)**:
  - Lower `GET /stats` Cloudflare edge caching from `Cache-Control: public, max-age=3600` (1 hour) to `Cache-Control: public, max-age=300` (5 minutes) so post-upgrade check-ins show up promptly on public aggregate stats without meaningfully increasing D1 read load.
  - Update `PRIVACY.md` to document the 5-minute edge cache TTL on `https://updates.itemizedapp.com/stats`.

## Capabilities

### New Capabilities

### Modified Capabilities
- `update-checks`: Persist `update_checked_version`, trigger startup checks when the running version differs from the last successfully checked version (while keeping same-version restarts throttled and the 60-second initial delay), align post-skip scheduling to `interval - age`, and lower `GET /stats` `Cache-Control` from `max-age=3600` to `max-age=300`.

## Impact

- **Go client**: `internal/updates/store.go`, `internal/updates/checker.go`, `internal/updates/updates_test.go`.
- **Cloudflare Worker**: `workers/updates/src/index.ts`, `workers/updates/src/index.test.ts`.
- **Documentation & changelog**: `PRIVACY.md`, `changelog.d/Changed/immediate-upgrade-update-check.md`.
- **Database**: No SQLite migration required (adds one lazy key, `update_checked_version`, in existing `settings` table). No D1 schema change required; Worker already upserts check-ins on `(day, instance_hash)`.
- **APIs**: No breaking API changes; `GET /stats` response body is unchanged (only `Cache-Control` changes from `public, max-age=3600` to `public, max-age=300`).
