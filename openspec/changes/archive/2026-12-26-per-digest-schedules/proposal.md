# Proposal

## Why

Currently each user has a single daily `digest_time` shared by both the Expiration and Shopping List push digests, and both fire every day of the week when non-empty. Users often shop on specific days (for example, Friday evening or Saturday morning) and want shopping list reminders on those days at a shopping-relevant time while keeping expiration digests on their own daily or custom schedule (GitHub issue #55).

## What Changes

- **BREAKING**: Replace the single `digest_time` field on `GET`/`PATCH /api/notifications/preferences` with per-digest send times (`expiration_digest_time`, `shopping_list_digest_time` in 24-hour `HH:MM`) and per-digest weekday arrays (`expiration_days`, `shopping_list_days` as unique integers `0..6` where `0` = Sunday .. `6` = Saturday). Validate times and weekday bounds with HTTP `422`, and synchronize empty day sets with `*_enabled` (empty days disable the digest; re-enabling from an empty day set restores all 7 days; disabling via checkbox preserves prior selected days).
- Add SQLite migration `028_per_digest_schedules.sql` to add the four per-digest columns, backfill existing rows by copying `digest_time` into both `expiration_digest_time` and `shopping_list_digest_time` with `[0,1,2,3,4,5,6]` days, and drop `digest_time`.
- Update `internal/notify` store and `Scheduler.RunOnceAt` to evaluate Expiration and Shopping List digests independently against their own send time, allowed weekday set, catch-up grace window, and same-day deduplication in the resolved household timezone.
- Extend `NotificationScheduleSnapshot` (in both `internal/notify` and `itemized/app`) so `DigestTimes` and `EarliestDigest` reflect the distinct sorted union of enabled per-digest times, and add `DigestSchedules` (`{Time, Days}` grouped by `Time`) so external schedulers can compute exact weekday-aware wake-up timestamps without waking instances on inactive days.
- Update the Settings → Notifications card (`NotificationsCard.tsx`) with independent time pickers and compact 7-day toggle controls ordered Monday–Sunday (`[1,2,3,4,5,6,0]`) using localized `Intl.DateTimeFormat` labels, an inline warning banner when at least one digest is enabled while no devices are enrolled, plus corresponding locale bundle updates and user documentation.

## Capabilities

### New Capabilities

_(None.)_

### Modified Capabilities

- `push-notifications`: Replace the shared daily `digest_time` with independent per-digest send times and weekday selections across persistence, API validation/sync, scheduler evaluation, and the Settings → Notifications UI.
- `embeddable-app`: Extend `NotificationScheduleSnapshot` (returned by `NotificationSchedule` and emitted to `OnNotificationPrefsChanged`) with per-digest time aggregation and weekday-aware `DigestSchedules`.

## Impact

- **Database**: `internal/db/migrations/028_per_digest_schedules.sql` (`notification_preferences` schema migration and backfill).
- **Backend**: `internal/notify/notify.go`, `internal/notify/scheduler.go`, `internal/api/notifications.go`, `app/app.go`, plus Go tests (`internal/notify/notify_test.go`, `internal/api/notifications_test.go`, `internal/api/notification_schedule_test.go`, `app/app_test.go`).
- **Frontend & i18n**: `web/src/api.ts`, `web/src/components/NotificationsCard.tsx`, `web/src/components/NotificationsCard.test.tsx`, and `web/src/locales/*.json`.
- **Docs**: `docs/configure/push-notifications.md` (and rebuilt generated docs via `make docs-build` during implementation).
- **Dependencies**: No new third-party dependencies.
