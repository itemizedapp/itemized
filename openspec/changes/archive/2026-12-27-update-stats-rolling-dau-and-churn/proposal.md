# Proposal

## Why

`GET /stats` on the updates worker currently computes `dau` as `COUNT(*) FROM checkins WHERE day = today` (UTC). Because itemized instances check in once every 24 hours, `dau` drops to `0` at `00:00 UTC` and slowly climbs over the course of the day, making it noisy and unhelpful as an active-instance signal. In addition, `/stats` offers no visibility into recent install growth or churn—how many instances newly came online or stopped checking in.

## What Changes

- Update `dau` in `GET /stats` (`workers/updates/src/index.ts`) to span `today` and `yesterday` (UTC):
  - On UTC days `2..31`, count distinct `instance_hash` values across `today` and `yesterday`.
  - On UTC day `1` (when `yesterday` belongs to the prior month's salt), use `MAX(count(today), count(yesterday))` to prevent ~2x double-counting across the monthly hash rotation.
- Add top-level `new_2d` and `dropped_2d` (`number | null`) fields to `GET /stats`:
  - `new_2d`: count of current-month `instance_hash` values whose first seen day (`MIN(day)`) is in `{today - 1, today}`.
  - `dropped_2d`: count of current-month `instance_hash` values whose last seen day (`MAX(day)`) is in `{today - 4, today - 3}` (leaving a 1-day grace buffer on `today - 2` so normal 24-hour drift across midnight UTC does not cause false-positive drops).
  - On UTC days `1..4`, return `null` for both `new_2d` and `dropped_2d` so monthly hash rotation never produces bogus rollover spikes.
- Update `PRIVACY.md` to mention `new_2d` and `dropped_2d` alongside `dau` and `mau` in the public aggregate statistics summary.
- Keep the D1 schema unchanged, keep the Go client unchanged, and preserve monthly salted hash unlinkability.

## Capabilities

### New Capabilities
<!-- None -->

### Modified Capabilities
- `update-checks`: Update `GET /stats` DAU aggregation semantics to cover `today` and `yesterday` (with a day-1 month-boundary safeguard) and add `new_2d` and `dropped_2d` aggregate metrics with `null` warm-up on UTC days `1..4`.

## Impact

- `workers/updates/src/index.ts` (stats query and response JSON)
- `workers/updates/src/index.test.ts` (mock D1 and stats unit tests)
- `PRIVACY.md` (public aggregate statistics description)
- Public `GET /stats` JSON API gains two additive fields (`new_2d`, `dropped_2d`); existing fields remain backwards-compatible.
