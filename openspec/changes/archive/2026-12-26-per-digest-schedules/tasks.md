# Tasks

## 1. Database Migration

- [x] 1.1 Add `internal/db/migrations/028_per_digest_schedules.sql` to add `expiration_digest_time`, `shopping_list_digest_time`, `expiration_days`, and `shopping_list_days` to `notification_preferences`, backfill existing `digest_time` values into both new time columns (with `[0,1,2,3,4,5,6]` days), and drop `digest_time`; verify via a migration unit test starting from the pre-`028` schema (`go test ./internal/db/...`).

## 2. Notification Store and Scheduler (`internal/notify`)

- [x] 2.1 Update `Preferences`, add `DigestSchedule` and `NotificationScheduleSnapshot.DigestSchedules`, add `ErrInvalidDigestDays` / `ValidateDigestDays`, and update `GetPreferences`, `UpdatePreferences` (including empty-day disabling, restoring all 7 days when re-enabling from empty, and preserving prior days on checkbox disable), `ListActivePreferences`, and `NotificationSchedule` in `internal/notify/notify.go`; verify unit tests in `internal/notify/notify_test.go` pass (`go test ./internal/notify/...`).
- [x] 2.2 Update `Scheduler.RunOnceAt` in `internal/notify/scheduler.go` to evaluate Expiration and Shopping List independently against their own send time, allowed weekday set in the resolved household timezone, catch-up grace window, and same-day deduplication; add and verify tests in `internal/notify/notify_test.go` covering independent times, weekday filtering, UTC vs. household weekday boundary, empty-day suppression, same-day deduplication, and `DigestSchedules` aggregation (`go test ./internal/notify/...`).

## 3. REST API and Embedded `app` Facade

- [x] 3.1 Update `handleGetNotificationPreferences` and `handleUpdateNotificationPreferences` in `internal/api/notifications.go` to replace `digest_time` with `expiration_digest_time`, `expiration_days`, `shopping_list_digest_time`, and `shopping_list_days` (returning HTTP `422` for invalid times or out-of-range weekdays and invoking `OnNotificationPrefsChanged`); update and verify tests in `internal/api/notifications_test.go` and `internal/api/notification_schedule_test.go` (`go test ./internal/api/...`).
- [x] 3.2 Update `app.DigestSchedule` and `app.NotificationScheduleSnapshot` mapping (in `NotificationSchedule` and `OnNotificationPrefsChanged`) in `app/app.go`; update and verify tests in `app/app_test.go` covering per-digest `DigestTimes` and grouped `DigestSchedules` (`go test ./app/...`).

## 4. Web UI and Internationalization

- [x] 4.1 Update `NotificationPreferences` in `web/src/api.ts` and update `web/src/components/NotificationsCard.tsx` to render independent Expiration and Shopping List time pickers and compact 7-day toggle pill groups ordered Monday–Sunday (`[1,2,3,4,5,6,0]`) with localized `Intl.DateTimeFormat` labels, `aria-label`, `aria-pressed`, and full enabled/days sync behavior (unchecking all days disables the digest; re-enabling from empty restores all 7 days; disabling via checkbox preserves prior selection).
- [x] 4.2 Add new per-digest schedule UI copy keys to `web/src/locales/en.json` and update all 17 sibling locale files under `web/src/locales/`, then update and verify Vitest tests in `web/src/components/NotificationsCard.test.tsx` (`npm --prefix web test`) covering independent times, Monday–Sunday order, toggling days, unchecking all days, re-enabling behavior, and saving preferences.
- [x] 4.3 Show an inline warning banner in `web/src/components/NotificationsCard.tsx` when `!demoMode`, enrolled targets have loaded as empty, and at least one digest is enabled (clearing once a device is enrolled or both digests are disabled); add `notifications.noDevicesWarning` across all 18 locale files under `web/src/locales/` and verify with `npm --prefix web test` and `make i18n-check`.

## 5. Documentation

- [x] 5.1 Update `docs/configure/push-notifications.md` to document independent per-digest send times and weekday selections (keeping it an `audience: user` guide under 1,000 words, retaining the leading screenshot, using lowercase `itemized` outside sentence starts, and preserving `capabilities:` and `screens:` front matter); verify with `make docs-build && make docs-check`.

## 6. Verification and Changelog

- [x] 6.1 Run `go test ./...`, `go vet ./...`, `gopls check` on modified/all Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), `npm --prefix web test`, `make docs-build` (without regenerating screenshots), `make docs-check`, and `make build` (rebuilding `web/dist` and `./itemized`), fixing all reported diagnostics and noting any 800+ word doc warnings.
- [x] 6.2 Add `changelog.d/Added/per-digest-schedules.md` following `.agents/rules/changelog.md`, including an indented `Upgrade note:` describing SQLite migration `028_per_digest_schedules.sql` (preserving existing `digest_time` across both digests and defaulting active digests to all 7 days) and the replacement of `digest_time` on `/api/notifications/preferences`.
