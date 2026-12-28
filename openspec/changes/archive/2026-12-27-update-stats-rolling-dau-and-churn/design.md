# Design

## Context

See `proposal.md` for motivation. Currently, `workers/updates/migrations/0001_initial.sql` defines `checkins` with columns `(day, month, instance_hash, version, os, arch, install_method)`, `PRIMARY KEY (day, instance_hash)`, and index `idx_checkins_month (month)`.

Each `instance_hash` is `hex(SHA256(instance_id + ":" + YYYY-MM + ":" + SECRET_SALT))`. Because of this:
- Within a single UTC month, `instance_hash` is stable across days, so `MIN(day)` and `MAX(day)` accurately track when an instance first appeared and last checked in during that month.
- Across a UTC month boundary, `instance_hash` rotates and becomes cryptographically unlinkable, and `day` is date-only (`YYYY-MM-DD`) with no timestamp column.

## Goals / Non-Goals

**Goals:**
- Eliminate the midnight UTC `dau` reset by aggregating over `today` and `yesterday` (UTC).
- Expose `new_2d` and `dropped_2d` aggregate counts on `GET /stats` without false-positive drops from normal 24-hour drift or month-rollover spikes.
- Require zero D1 schema migrations, zero Go client changes, and preserve backwards compatibility for existing `GET /stats` fields.

**Non-Goals:**
- Cross-month instance linking or rolling-window salts (would violate the monthly unlinkability guarantee in `PRIVACY.md`).
- Adding timestamp/hourly columns (e.g., `last_seen_at`) to `checkins`.
- Adding client-side headers (e.g., `first_checkin`).
- Rendering an HTML stats dashboard inside the Worker.

## Decisions

### 1. UTC day-offset helper
Add a small helper in `workers/updates/src/index.ts` that derives `{ day, month }` for integer UTC day offsets by subtracting `deltaDays * 86_400_000` (or using `Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - deltaDays)`), producing `D` (`0`), `D-1` (`1`), `D-3` (`3`), and `D-4` (`4`). Using `Date.UTC` avoids DST ambiguity and cleanly handles month/year rollovers and leap years.

### 2. Two-day `dau` with day-1 month-boundary safeguard
- When `yesterday.month === today.month` (UTC days `2..31`):
  ```sql
  SELECT COUNT(DISTINCT instance_hash) AS count
  FROM checkins
  WHERE day IN (?, ?)
  ```
  bound to `(yesterday.day, today.day)`.
- When `yesterday.month !== today.month` (UTC day `1`):
  Query `SELECT COUNT(*) AS count FROM checkins WHERE day = ?` for `today.day` and `yesterday.day` separately and compute `Math.max(todayCount, yesterdayCount)`.
- **Why not `COUNT(DISTINCT instance_hash)` on day 1?** Because Dec 31 and Jan 1 use different salts, every returning instance has two distinct hashes and would be double-counted (~2x spike).
- **Why not a true rolling 24h window?** That requires adding a `last_seen_at` column and migration, while `today + yesterday` requires zero schema changes and absorbs 24-hour timer drift.

### 3. Single-query `new_2d` and `dropped_2d` with 1-day grace buffer and 4-day warm-up
- When `now.getUTCDate() <= 4`: skip the churn query and return `new_2d: null, dropped_2d: null`.
- When `now.getUTCDate() >= 5`: run one D1 query using `idx_checkins_month`:
  ```sql
  SELECT
    COALESCE(SUM(CASE WHEN first_day IN (?, ?) THEN 1 ELSE 0 END), 0) AS new_2d,
    COALESCE(SUM(CASE WHEN last_day IN (?, ?) THEN 1 ELSE 0 END), 0) AS dropped_2d
  FROM (
    SELECT instance_hash, MIN(day) AS first_day, MAX(day) AS last_day
    FROM checkins
    WHERE month = ?
    GROUP BY instance_hash
  )
  ```
  bound to `(d1.day, d0.day, d4.day, d3.day, today.month)`.
- **Grace buffer rationale**: Using `last_day IN (D-4, D-3)` instead of `IN (D-3, D-2)` keeps `D-2` as a grace day. Even at `00:01 UTC`, an instance whose `last_day` is `D-3` has missed at least 48+ hours (two full 24-hour check-in cycles), avoiding transient false-positive drops from minor timer drift across midnight UTC.
- **Warm-up rationale**: Waiting until UTC day `5` ensures `D-4` is at least day `1` of the current month, so both `new_2d` and `dropped_2d` are evaluated strictly within one month's hash space and come online together without rollover spikes.

### 4. Backwards-compatible `/stats` JSON shape
Keep `generated_at`, `day`, `month`, `dau`, `mau`, and `breakdowns` unchanged, and add top-level `new_2d` and `dropped_2d` (`number | null`). Retain `Cache-Control: public, max-age=300` and `Access-Control-Allow-Origin: *`, with zero raw identifiers or hashes.

## Risks / Trade-offs

- **Day-1 `dau` is a conservative floor** → On UTC day 1, `MAX(count(today), count(yesterday))` undercounts any brand-new day-1 instances until day 1 surpasses yesterday's total; acceptable trade-off to avoid a ~2x spike without cross-month linking.
- **Days `1..4` return `null` for `new_2d`/`dropped_2d`** → Intentional privacy trade-off so monthly salt rotation never emits bogus "+N new / 0 dropped" metrics.
- **`dropped_2d` is noisy for ephemeral deployments** → It captures all instances that stopped checking in (uninstalls, ephemeral Docker test runs without persistent storage, >48h outages, and admin opt-outs). `PRIVACY.md` and consumers should treat it as "stopped checking in" rather than confirmed uninstalls.
