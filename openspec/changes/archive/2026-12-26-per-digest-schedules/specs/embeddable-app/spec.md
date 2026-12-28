# Spec Delta

## MODIFIED Requirements

### Requirement: External notification scheduling integration
`app.Instance` SHALL expose `RunNotifications(ctx, now)` and `NotificationSchedule(ctx)` and support `Config.OnNotificationPrefsChanged` without spawning a background goroutine per instance. `NotificationScheduleSnapshot` SHALL return `Timezone`, `ActiveUserCount`, `EarliestDigest`, `DigestTimes` (sorted distinct union of enabled times), and `DigestSchedules` (sorted by `Time`, each with unioned active weekdays `0`–`6`).

#### Scenario: Preference and timezone updates notify the embedder hook
- **WHEN** a user updates `PATCH /api/notifications/preferences` or an admin updates `timezone` via `PATCH /api/settings`
- **THEN** the instance invokes `Config.OnNotificationPrefsChanged` with the updated `NotificationScheduleSnapshot` (resolved timezone, active user count, enabled digest times, and weekday-aware `DigestSchedules`)

#### Scenario: Per-digest schedules aggregate by time and union active weekdays
- **WHEN** a user enables expiration at `08:30` on `[1,3,5]` and shopping list at `17:00` on `[5,6]`, and a second user enables shopping list at `17:00` on `[0,6]`
- **THEN** `NotificationSchedule(ctx)` returns `ActiveUserCount: 2`, `EarliestDigest: "08:30"`, `DigestTimes: ["08:30", "17:00"]`, and `DigestSchedules: [{Time: "08:30", Days: [1,3,5]}, {Time: "17:00", Days: [0,5,6]}]`
