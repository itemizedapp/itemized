# Design

## Context

See [proposal.md](proposal.md) for motivation and scope. Existing behavior lives in:

- `internal/updates/store.go`: persists `instance_id`, `update_check_enabled`, `update_latest_version`, `update_release_url`, and `update_checked_at` in SQLite `settings` (no migrations).
- `internal/updates/checker.go`: runs `Start(ctx)` with `DefaultInitialDelay = 60 * time.Second`, calls `checkIfDue(ctx)`, then unconditionally enters `time.NewTicker(interval)` (24 hours).
- `workers/updates/src/index.ts`: upserts check-ins on `PRIMARY KEY (day, instance_hash)` overwriting `version`, `os`, `arch`, and `install_method` in place, and caches `GET /stats` in `caches.default` with `Cache-Control: public, max-age=3600`.
- `PRIVACY.md`: documents the 1-hour edge cache on `https://updates.itemizedapp.com/stats`.

## Goals / Non-Goals

**Goals:**
- Ensure fresh installs, upgrades (including from legacy caches without `update_checked_version`), and rollbacks check in after the existing 60-second initial delay regardless of when the previous version checked in.
- Keep same-version restarts and crash loops throttled within the 24-hour freshness window.
- Prevent same-version restarts from pushing the next scheduled check out to a fresh 24 hours from boot.
- Reduce `GET /stats` edge cache latency from 1 hour to 5 minutes (`max-age=300`).

**Non-Goals:**
- Reducing or removing `DefaultInitialDelay` (kept at 60 seconds).
- Triggering re-checks on `install_method`, OS, or arch changes (version-only tracking).
- Refactoring `GET /stats` D1 breakdown queries into a single query (unnecessary at current scale).
- Adding any SQLite or D1 schema migrations, or exposing `update_checked_version` in `/api/settings` (internal scheduler state only).

## Decisions

### 1. Persist `update_checked_version` in SQLite `settings`
- Add `SettingUpdateCheckedVersion = "update_checked_version"` to `internal/updates/store.go` and `CheckedVersion string` to `CachedStatus`.
- Read `update_checked_version` in `ReadCachedStatus` and write it atomically inside `saveCachedStatus`'s existing transaction alongside `update_latest_version`, `update_release_url`, and `update_checked_at`.
- Because `saveCachedStatus` only executes after `CheckNow` gets a 2xx valid stable response, failed/offline/timed-out post-upgrade checks leave `update_checked_version` untouched so the next tick or restart retries.
- Normalize versions before storing/comparing via a small helper (e.g., `normalizeVersion`): trim whitespace, strip a single leading `v`/`V`, and compare case-insensitively (`strings.EqualFold`) so formatting differences like `"v1.18.0"` vs `"1.18.0"` do not cause spurious checks.
- **Alternative considered:** Resetting `update_checked_at` on upgrade or tracking `install_method`. Rejected because comparing against the persisted `update_checked_version` is minimal, self-healing on rollback, and avoids extra keys or migration hooks.

### 2. Version-aware `checkIfDue` and `interval - age` scheduling
- Change `checkIfDue(ctx)` to return `(nextWait time.Duration)` (or `(skipped bool, remaining time.Duration)`):
  - If disabled, dev version, or `ctx.Err() != nil`: return `interval` (same as today; `Start` proceeds to the steady `interval` ticker).
  - Read `cached := c.CachedStatus(ctx)`.
  - Skip the outbound call **only** when:
    1. `cached.LatestVersion != ""`
    2. `cached.CheckedAt != ""` parses as RFC 3339 with `age := c.now().Sub(checkedAt.UTC())` satisfying `0 <= age && age < interval`
    3. `cached.CheckedVersion != ""` and `normalizeVersion(cached.CheckedVersion) == normalizeVersion(c.AppVersion)`
  - When skipped, return `remaining = interval - age`.
  - Otherwise, call `_, _ = c.CheckNow(ctx)` and return `interval`.
- In `Start(ctx)`, if `nextWait > 0 && nextWait < interval`, wait on a cancellable `time.NewTimer(nextWait)` (returning immediately on `ctx.Done()`) and call `c.checkIfEnabled(ctx)` before entering `time.NewTicker(interval)`.
- **Alternative considered:** Always ticking from `checked_at` on every tick. Unnecessary because once a check runs on schedule, a steady `interval` ticker matches `checked_at + interval` closely enough without extra DB parses.

### 3. Lower `GET /stats` edge cache TTL to 5 minutes (`max-age=300`)
- Update `Cache-Control` in `handleStats` in `workers/updates/src/index.ts` from `"public, max-age=3600"` to `"public, max-age=300"`.
- Update the matching assertion in `workers/updates/src/index.test.ts` and the wording in `PRIVACY.md` (`edge-cached for 5 minutes`).
- **Quota rationale:** `/stats` is requested by humans/dashboards rather than self-hosted instances, and `caches.default` caches per Cloudflare PoP. At 288 cache misses/day/PoP with 6 D1 read queries over current-month rows, D1 free tier (5M rows read/day) has wide headroom.
- **No double-counting:** The Worker already upserts `checkins` on `PRIMARY KEY (day, instance_hash)` and overwrites `version` in place, so an immediate post-upgrade check-in updates DAU/MAU breakdowns cleanly without inflating counts.

## Risks / Trade-offs

- **One-time burst on upgrade to this release** → Existing instances have no `update_checked_version`, so they check in once at `t+60s` after upgrading. Same-day upsert deduplicates rows and normal traffic is spread out across upgrade times.
- **Clock skew on self-hosted hosts** → If `age < 0` (clock moved backward), the `0 <= age` guard triggers a check rather than waiting indefinitely; `remaining` is only used when `0 < age < interval`.
- **Repeated checks if `AppVersion` is malformed or flips case** → Normalization strips whitespace and leading `v`/`V` and compares case-insensitively.
- **Worker edge cache consistency** → `caches.default` is per-PoP, so different regions can see up to 5 minutes of variance (down from 1 hour).

## Migration Plan

1. No SQLite or D1 schema migrations are required.
2. Deploying the updated Worker (`workers/updates/**`) immediately switches `GET /stats` to `max-age=300`.
3. Client upgrades automatically perform one check-in at `t+60s` (since `update_checked_version` is absent) and populate the key for subsequent restarts.
4. Rollback: reverting either the client binary or Worker commit leaves the extra `update_checked_version` row harmlessly ignored by older binaries.
