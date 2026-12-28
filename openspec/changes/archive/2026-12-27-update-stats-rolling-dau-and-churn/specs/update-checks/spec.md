# Spec Delta

## MODIFIED Requirements

### Requirement: Privacy-respecting Cloudflare Worker and D1 receiver
An open-source Cloudflare Worker + D1 receiver SHALL live in this repository under `workers/updates/` with `observability = { enabled = false }` in `wrangler.toml` and SHALL never read, log, or store `CF-Connecting-IP` or other client network metadata.
- `GET /latest.json` SHALL return the latest stable release JSON (`Cache-Control: no-store`, or HTTP `404` when uninitialized) even when no `X-Itemized-*` headers are sent. When valid `X-Itemized-Instance-Id` (strict UUIDv4), valid non-`dev` `X-Itemized-Version`, and allowlisted `X-Itemized-Install-Method` (`docker`, `ha_app`, `binary`) with length-bounded `os`/`arch` are present, it SHALL asynchronously record the check-in via `ctx.waitUntil` using `instance_hash = hex(SHA256(instance_id + ":" + YYYY-MM + ":" + SECRET_SALT))` (UTC month) upserted on `PRIMARY KEY (day, instance_hash)` so same-day restarts are idempotent and cross-month correlation is impossible.
- `PUT /internal/release` SHALL require a Bearer token verified with constant-time comparison against the configured Wrangler secret, validate stable SemVer fields (`version`, `tag`, `release_url`, `published_at`) while rejecting prereleases containing `-`, and upsert the single-row `release_metadata` table.
- `GET /stats` SHALL be a public JSON endpoint cached via Cloudflare edge caching with `Cache-Control: public, max-age=300` returning aggregated counts with zero raw identifiers or hashes:
  - `dau`: distinct `instance_hash` count across `day` and `day - 1` (UTC) when both fall in the same UTC month (UTC days `2..31`), or `max(count(day), count(day - 1))` on the 1st of a UTC month so monthly salt rotation never double-counts returning instances.
  - `mau`: distinct `instance_hash` count for the current UTC month.
  - `new_2d`: count of current-month `instance_hash` values whose `MIN(day)` is in `{day - 1, day}` on UTC days `5..31`, or `null` on UTC days `1..4`.
  - `dropped_2d`: count of current-month `instance_hash` values whose `MAX(day)` is in `{day - 4, day - 3}` on UTC days `5..31`, or `null` on UTC days `1..4`.
  - `breakdowns`: current-month distinct-instance breakdowns by `version`, `install_method`, `os`, and `arch` (using each `instance_hash`'s latest check-in).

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
- **THEN** the Worker returns HTTP `200` with `Cache-Control: public, max-age=300` containing aggregated `dau`, `mau`, `new_2d`, `dropped_2d`, and breakdown maps with zero raw identifiers or hashes

#### Scenario: DAU spans today and yesterday without double-counting the same instance
- **WHEN** instance A checks in on both `2026-12-18` and `2026-12-19`, instance B checks in only on `2026-12-18`, and `GET /stats` is requested on `2026-12-19`
- **THEN** `dau` is `2`

#### Scenario: DAU avoids double-counting across a UTC month boundary on day 1
- **WHEN** instances A and B check in on `2026-12-31`, instance A checks in on `2027-01-01` (with a new monthly salted hash), and `GET /stats` is requested on `2027-01-01`
- **THEN** `dau` is `2` (`max(1, 2)`), not `3`

#### Scenario: New and dropped 2-day counts reflect first-seen and grace-buffered silent instances
- **WHEN** `GET /stats` is requested on `2026-12-27` with instances whose `(first_day, last_day)` in `2026-12` include:
  - continuing instance `(2026-12-10, 2026-12-27)`
  - grace-day instance `(2026-12-10, 2026-12-25)` (absent only on `D-1` and `D`)
  - dropped instance `(2026-12-10, 2026-12-24)` (last seen on `D-3`)
  - dropped instance `(2026-12-10, 2026-12-23)` (last seen on `D-4`)
  - older churned instance `(2026-12-10, 2026-12-22)` (last seen on `D-5`)
  - new instance `(2026-12-26, 2026-12-26)` (first seen on `D-1`)
  - new instance `(2026-12-27, 2026-12-27)` (first seen on `D`)
- **THEN** `new_2d` is `2` and `dropped_2d` is `2` (the `D-2` grace-day instance and `D-5` older churned instance are excluded)

#### Scenario: New and dropped 2-day counts return null during UTC days 1 through 4
- **WHEN** `GET /stats` is requested on any UTC date from the 1st through the 4th of a month (e.g., `2027-01-01` or `2027-01-04`)
- **THEN** both `new_2d` and `dropped_2d` are `null`
