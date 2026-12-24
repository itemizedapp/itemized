# Tasks

## 1. Version-Aware Startup Update Check (`internal/updates`)

- [x] 1.1 Add `SettingUpdateCheckedVersion = "update_checked_version"` and `CachedStatus.CheckedVersion` in `internal/updates/store.go`, read it in `ReadCachedStatus`, and persist it atomically in `saveCachedStatus` alongside `update_latest_version`, `update_release_url`, and `update_checked_at` (no SQLite migration). Verify `go test ./internal/updates/...` passes.
- [x] 1.2 Add version normalization (trim whitespace, strip leading `v`/`V`, case-insensitive compare) in `internal/updates/checker.go`, persist the normalized `AppVersion` in `CheckNow` only on success, update `checkIfDue` to skip only when `LatestVersion != ""`, `CheckedAt` parses with `0 <= age < interval`, and normalized `CheckedVersion` matches `AppVersion`, and update `Start` so a fresh-cache skip waits the remaining `interval - age` (cancellable on `ctx.Done()`) before checking and entering the steady `interval` ticker. Verify `go test ./internal/updates/...` passes.
- [x] 1.3 Add unit tests in `internal/updates/updates_test.go` covering: fresh install checks after initial delay, upgrade from a same-day check runs immediately after initial delay, legacy cache missing `update_checked_version` runs immediately after initial delay, rollback runs immediately after initial delay, same-version restart with fresh cache skips outbound request and schedules the remaining `interval - age` wait, and failed/offline upgrade check leaves `update_checked_version` unchanged. Verify `go test -race ./internal/updates/...` passes.

## 2. Worker `/stats` Edge Cache TTL and Privacy Doc

- [x] 2.1 Lower `GET /stats` `Cache-Control` header in `workers/updates/src/index.ts` from `public, max-age=3600` to `public, max-age=300` and update the assertion in `workers/updates/src/index.test.ts`. Verify `npm test` passes inside `workers/updates/`.
- [x] 2.2 Update `PRIVACY.md` to state that `https://updates.itemizedapp.com/stats` is edge-cached for 5 minutes (instead of 1 hour) and verify no stale `1 hour` or `3600` reference remains for `/stats`.

## 3. Integration Verification

- [x] 3.1 Run `go test ./...`, `go vet ./...`, `gopls check` on modified Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), Worker unit tests (`npm test` inside `workers/updates/`), `make docs-build` (rebuilding generated docs, in-app help, and `README.md` without regenerating screenshots), `make docs-check`, and `make build` (rebuilding `web/dist` and the `./itemized` binary), fixing any reported diagnostics or failures.

## 4. Changelog

- [x] 4.1 Add `changelog.d/Changed/immediate-upgrade-update-check.md` following `.agents/rules/changelog.md` summarizing immediate post-upgrade update checks and the 5-minute `/stats` cache TTL, and verify with `make release-check`.
