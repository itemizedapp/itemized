# Tasks

## 1. Updates Worker Implementation

- [x] 1.1 Add a UTC day-offset helper in `workers/updates/src/index.ts` that uses `Date.UTC` to return `{ day, month }` strings for arbitrary integer day offsets (`D`, `D-1`, `D-3`, `D-4`), and verify `npm run typecheck` passes under `workers/updates/`.
- [x] 1.2 Update `handleStats` in `workers/updates/src/index.ts` so `dau` queries `COUNT(DISTINCT instance_hash) FROM checkins WHERE day IN (?, ?)` on UTC days `2..31` and `Math.max(count(today), count(yesterday))` on UTC day `1`, verifying the response preserves `Cache-Control: public, max-age=300` and existing fields.
- [x] 1.3 Add the single-query `new_2d` / `dropped_2d` computation in `handleStats` (`MIN(day) IN (D-1, D)` and `MAX(day) IN (D-4, D-3)` within the current UTC month) returning `null` for both on UTC days `1..4`, include top-level `new_2d` and `dropped_2d` in the `GET /stats` JSON response, and verify zero raw identifiers or hashes appear.

## 2. Worker Unit Tests

- [x] 2.1 Extend `createMockD1` in `workers/updates/src/index.test.ts` to execute the 2-day `COUNT(DISTINCT instance_hash)` DAU query and the `MIN(day)` / `MAX(day)` churn aggregation query, and update existing `/stats` assertions to include `new_2d` and `dropped_2d`.
- [x] 2.2 Add unit tests in `workers/updates/src/index.test.ts` covering: 2-day DAU deduplication across `today` and `yesterday`, UTC day-1 month-boundary `MAX` safeguard (no cross-month double-counting), `new_2d` and `dropped_2d` accuracy including exclusion of the `D-2` grace day and `D-5` older churned instances, and `null` values for both fields on UTC days `1..4`; verify `cd workers/updates && npm test && npm run typecheck` passes.

## 3. Privacy Documentation

- [x] 3.1 Update the public aggregate statistics bullet in `PRIVACY.md` to mention `new_2d` and `dropped_2d` (with `dropped_2d` described as instances that stopped checking in and both suppressed to `null` during UTC days `1..4`) alongside `dau` and `mau`, and verify no wording contradicts the monthly salted unlinkability guarantee.

## 4. Verification

- [x] 4.1 Run `cd workers/updates && npm test && npm run typecheck` and verify all Worker tests and TypeScript checks pass with zero errors.
- [x] 4.2 Run `go test ./...`, `go vet ./...`, `gopls check` on Go files, `make docs-build`, `make docs-check`, and `make build`, and verify all commands succeed with no errors (without regenerating screenshots).

## 5. Changelog Fragment

- [x] 5.1 Add `changelog.d/Changed/update-stats-rolling-dau-and-churn.md` summarizing the updated `GET /stats` 2-day `dau` window (with day-1 month-boundary safeguard) and new `new_2d` / `dropped_2d` aggregate metrics following `.agents/rules/changelog.md`, and run `make release-check` to validate fragment formatting.
