# Design

## Context

See `proposal.md` — Why for motivation. Currently `notification_preferences` stores one `digest_time` column shared by both Expiration and Shopping List digests, `internal/notify/scheduler.go` checks that single time daily against every active user, `internal/api/notifications.go` reads/writes `digest_time`, `app.NotificationScheduleSnapshot` reports only `DigestTimes []string` and `EarliestDigest string`, and `web/src/components/NotificationsCard.tsx` exposes one `<input type="time">` shared by both toggles.

Constraints:
- Preserve existing users' notification preferences cleanly across the SQLite upgrade.
- Keep `internal/` private while updating `itemized/app` in lockstep.
- Keep existing `itemized/app` callers reading `DigestTimes` / `EarliestDigest` working while exposing weekday-aware schedule details additively.
- Support all 18 UI locales under `web/src/locales/` without adding redundant weekday translation keys.

## Goals / Non-Goals

**Goals:**
- Independent `HH:MM` send time and weekday set per digest (`expiration` and `shopping_list`) stored per user in SQLite and exposed via `/api/notifications/preferences`.
- Clean canonical weekday encoding (`0..6`, Sunday = `0` .. Saturday = `6`) matching Go `time.Weekday` and JS `Date.getDay()`.
- Predictable enabled/empty-days synchronization on both server and UI that preserves custom day selections across enable/disable cycles.
- Fixed Monday–Sunday UI toggle order (`[1, 2, 3, 4, 5, 6, 0]`) decoupled from the wire format, localized with `Intl.DateTimeFormat`.
- Weekday-aware `DigestSchedules` on `NotificationScheduleSnapshot` (in both `internal/notify` and `itemized/app`).

**Non-Goals:**
- Legacy `digest_time` REST API compatibility (clean replacement confirmed; no known direct API callers).
- Per-user timezones (household timezone resolution stays unchanged).
- Multiple send times per day for the same digest.
- Locale-dependent week-start switching in the UI (bare app language codes like `en`, `es`, `fr` do not carry region subtags to distinguish Monday-start vs Sunday-start locales).

## Decisions

### 1. Database Schema & Migration (`028_per_digest_schedules.sql`)
Extend `notification_preferences` with four columns, backfill from `digest_time`, and drop `digest_time`:

```sql
ALTER TABLE notification_preferences ADD COLUMN expiration_digest_time TEXT NOT NULL DEFAULT '08:30';
ALTER TABLE notification_preferences ADD COLUMN shopping_list_digest_time TEXT NOT NULL DEFAULT '08:30';
ALTER TABLE notification_preferences ADD COLUMN expiration_days TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]';
ALTER TABLE notification_preferences ADD COLUMN shopping_list_days TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]';

UPDATE notification_preferences
SET expiration_digest_time = digest_time,
    shopping_list_digest_time = digest_time;

ALTER TABLE notification_preferences DROP COLUMN digest_time;
```

- Existing `expiration_enabled`, `shopping_list_enabled`, `expiration_last_sent_date`, `shopping_list_last_sent_date`, and `updated_at` remain intact.
- Both enabled and disabled existing rows receive `[0,1,2,3,4,5,6]` so re-enabling a previously disabled digest works with all 7 days immediately.
- **Alternative considered**: 7-bit integer bitmask (`127`). Rejected in favor of canonical JSON text arrays (`"[0,1,2,3,4,5,6]"`) for readability when inspecting SQLite directly and straightforward parity with the JSON API.
- **Alternative considered**: Recreating the table instead of `DROP COLUMN`. Modern SQLite (bundled via `modernc.org/sqlite`) supports `ALTER TABLE ... DROP COLUMN` cleanly when the column has no index, FK, or check constraint referencing it, keeping the migration concise.

### 2. Weekday Representation & Validation
- Wire format and SQLite JSON array use integers `0..6` (`0` = Sunday .. `6` = Saturday), matching Go `time.Weekday` and JS `Date.getDay()`.
- Add `ErrInvalidDigestDays = errors.New("digest days must contain integers between 0 (Sunday) and 6 (Saturday)")` and `ValidateDigestDays(days []int) ([]int, error)` in `internal/notify/notify.go`:
  - Rejects any integer `< 0` or `> 6` with `ErrInvalidDigestDays` (mapped to HTTP `422`).
  - Deduplicates and sorts valid entries ascending so persisted and returned slices are canonical (e.g., `[5, 6, 5]` → `[5, 6]`).
  - Accepts an empty slice `[]int{}` (representing no active days).
- Reuse `ValidateDigestTime(string)` for both `expiration_digest_time` and `shopping_list_digest_time` (mapped to HTTP `422` on invalid `HH:MM`).
- **Alternative considered**: String slugs `["sun","mon",...,"sat"]`. Rejected because Go `time.Weekday` and JS `Date.getDay()` converge on `0..6` integers with Sunday = `0`.

### 3. API Shape & Enabled / Empty-Days Synchronization
Clean replacement on `GET` and `PATCH /api/notifications/preferences`:

```json
{
  "expiration_enabled": true,
  "expiration_digest_time": "08:30",
  "expiration_days": [0, 1, 2, 3, 4, 5, 6],
  "shopping_list_enabled": true,
  "shopping_list_digest_time": "17:00",
  "shopping_list_days": [5, 6],
  "timezone": "America/New_York"
}
```

Synchronization rules in `PATCH /api/notifications/preferences` (and `Store.UpdatePreferences`):
1. If `*_days` is explicitly provided as `[]`, force `*_enabled = false`.
2. If `*_enabled` is explicitly set to `true` while stored `*_days` is empty and `*_days` was omitted in the request, restore all 7 days `[0,1,2,3,4,5,6]`.
3. If `*_enabled` is set to `false` without clearing `*_days`, preserve stored `*_days` so re-enabling later restores the user's prior custom day selection (even across reloads).
4. If neither `*_days` nor `*_enabled` changes, leave both as stored.
5. `Preferences` defaults (for users with no row yet) are `08:30`, `enabled: false`, and `[0,1,2,3,4,5,6]` for both digests.

- **Alternative considered**: Returning HTTP `422` when `enabled: true` and `days: []` are both sent. Rejected in favor of coercing `enabled` to `false` so empty days consistently mean disabled per issue #55 acceptance criteria.

### 4. Independent Scheduler Evaluation
In `internal/notify/scheduler.go`, `RunOnceAt` evaluates each digest independently in the resolved household timezone (`localNow := now.In(loc)`):
- `weekday := int(localNow.Weekday())`
- `needExp`: `pref.ExpirationEnabled && containsDay(pref.ExpirationDays, weekday) && isDueWindow(localNow, pref.ExpirationDigestTime) && (pref.ExpirationLastSentDate == nil || *pref.ExpirationLastSentDate != todayStr)`
- `needShop`: `pref.ShoppingListEnabled && containsDay(pref.ShoppingListDays, weekday) && isDueWindow(localNow, pref.ShoppingListDigestTime) && (pref.ShoppingListLastSentDate == nil || *pref.ShoppingListLastSentDate != todayStr)`
- `ListActivePreferences` returns users with at least one target and at least one digest that is enabled with a non-empty day set (`(p.expiration_enabled = 1 AND p.expiration_days != '[]') OR (p.shopping_list_enabled = 1 AND p.shopping_list_days != '[]')`).
- `DigestSnapshot` is loaded lazily once per tick only when at least one user needs a digest.
- Existing `catchUpGraceWindow` (2 hours), `disable_due_date` exclusion, empty-digest skipping, and per-topic `MarkDigestSent` deduplication remain unchanged.

### 5. Weekday-Aware `NotificationScheduleSnapshot`
Add `DigestSchedule` in both `internal/notify` and `itemized/app`:

```go
type DigestSchedule struct {
    Time string `json:"time"` // HH:MM
    Days []int  `json:"days"` // sorted unique 0..6
}

type NotificationScheduleSnapshot struct {
    Timezone        string           `json:"timezone"`
    ActiveUserCount int              `json:"active_user_count"`
    EarliestDigest  string           `json:"earliest_digest"`
    DigestTimes     []string         `json:"digest_times"`
    DigestSchedules []DigestSchedule `json:"digest_schedules"`
}
```

In `Store.NotificationSchedule`:
- Query all rows where `(expiration_enabled = 1 AND expiration_days != '[]') OR (shopping_list_enabled = 1 AND shopping_list_days != '[]')`.
- Collect each enabled digest's `(time, days)` (ignoring empty `days`).
- Group by `time`, unioning weekday sets into sorted unique `0..6` slices.
- Sort `DigestSchedules` ascending by `Time`; derive `DigestTimes` from those keys and `EarliestDigest` from `DigestTimes[0]` (or `""`).
- Count distinct `user_id` values with at least one active digest (enabled and non-empty days) as `ActiveUserCount`.
- External schedulers can continue reading `DigestTimes`/`EarliestDigest` unchanged or inspect `DigestSchedules` to compute exact next wake-up timestamps and skip dormant days.

### 6. Web UI & i18n (`NotificationsCard.tsx`)
- Render **Expiring & Overdue Items** and **Shopping List / Low Stock** as two independent schedule rows, each containing:
  - Enable checkbox, title, and description
  - Compact 7-day toggle button group ordered **Monday–Sunday** (`const DISPLAY_WEEKDAYS = [1, 2, 3, 4, 5, 6, 0]`)
  - Independent `<input type="time">` picker
- Generate button labels and accessible names via `Intl.DateTimeFormat(i18n.language, { weekday: "narrow" })` and `{ weekday: "long" }` anchored to a known UTC Sunday–Saturday reference week (`Date.UTC(2023, 0, 1 + day)` formatted in `timeZone: "UTC"` so client timezone offsets never shift weekday labels).
- Toggle state transitions in the UI:
  - Unchecking the digest checkbox sets `enabled = false` while keeping its `days` array intact.
  - Unchecking the last remaining day sets `days = []` and automatically sets `enabled = false`.
  - Checking the digest checkbox restores `days` if non-empty, or restores all 7 days `[0,1,2,3,4,5,6]` if `days` was empty.
  - Clicking a day pill while the digest is disabled enables that digest and selects the clicked day (or toggles it if already in a preserved non-empty selection).
- Keep `aria-pressed` on each day toggle button and `aria-label` set to the full localized weekday name (scoped cleanly within its digest section).
- Render an inline amber warning banner (matching existing amber notice styling with `role="alert"` and `AlertTriangle` icon) inside the Daily Digest Schedule section when `!demoMode`, `targetsData !== undefined` (avoiding a flash during initial fetch), `targets.length === 0`, and `expirationEnabled || shoppingListEnabled`. Explain that no push notifications will be sent until at least one device is enrolled (e.g., via **Enable on This Device**); automatically clear the warning once a device is enrolled or both digests are disabled.
- Add minimal new copy keys under `notifications.*` in `web/src/locales/en.json` and the 17 sibling locale files (e.g., per-digest send time / days labels, `notifications.noDevicesWarning`, and updated non-daily description copy).

## Risks / Trade-offs

- **Breaking change on REST API**: Callers still sending/reading `digest_time` on `/api/notifications/preferences` will see it removed. → Mitigation: Accepted explicitly because no external direct API callers are expected; document the new schema and upgrade note in `changelog.d/Added/per-digest-schedules.md` and `docs/configure/push-notifications.md`.
- **SQLite migration on older databases**: Existing rows have `digest_time` values that differ from `'08:30'`. → Mitigation: Run `UPDATE ... SET expiration_digest_time = digest_time, shopping_list_digest_time = digest_time` before `DROP COLUMN digest_time`, and cover the migration with a unit test starting from the pre-`028` schema.
- **Timezone/weekday boundary**: Near midnight UTC, `localNow.Weekday()` differs from `now.UTC().Weekday()`. → Mitigation: Compute `weekday` strictly from `localNow := now.In(loc)` after `ResolveLocation(ctx)`, and test a cross-midnight UTC vs. household timezone case.
- **Corrupted/unexpected JSON in `*_days` column**: Hand-edited DB values could fail JSON unmarshaling. → Mitigation: Return a clear error on scan/parse or normalize carefully via a shared helper so invalid rows do not silently panic.
- **Locale completeness across 18 files**: New keys added only to `en.json` would miss translations in other locales. → Mitigation: Update all 18 files under `web/src/locales/` and use `Intl.DateTimeFormat` for weekday labels so no weekday translation keys are duplicated.

## Migration Plan

1. Deploy the new binary/image; `db.Open` automatically runs `028_per_digest_schedules.sql` inside a transaction before serving requests.
2. Existing users retain their exact previous `digest_time` on both Expiration and Shopping List digests, and active digests continue firing every day (`[0,1,2,3,4,5,6]`).
3. Rollback note: Because `digest_time` is dropped by migration `028`, rolling back to an older binary requires restoring the pre-migration SQLite backup (standard for destructive column migrations).
