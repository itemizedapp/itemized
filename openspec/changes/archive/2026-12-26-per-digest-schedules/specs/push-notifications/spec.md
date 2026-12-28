# Spec Delta

## MODIFIED Requirements

### Requirement: Per-user notification preferences
Each authenticated user SHALL retrieve (`GET`) and update (`PATCH`) their per-digest schedules at `/api/notifications/preferences`: independent `expiration_digest_time` and `shopping_list_digest_time` (`HH:MM`, default `08:30`), `expiration_days` and `shopping_list_days` (unique integers `0`–`6`, Sun–Sat, default `[0,1,2,3,4,5,6]`), and `expiration_enabled`/`shopping_list_enabled` (default `false`). Existing `digest_time` rows SHALL migrate to both times with all 7 days.

#### Scenario: User updates their digest preferences
- **WHEN** an authenticated user submits `PATCH /api/notifications/preferences` with `{"expiration_digest_time": "08:00", "expiration_days": [0,1,2,3,4,5,6], "expiration_enabled": true, "shopping_list_digest_time": "17:30", "shopping_list_days": [6,5], "shopping_list_enabled": true}`
- **THEN** the system persists those preferences for that user only and returns the normalized preferences (`shopping_list_days: [5,6]`)
- **AND** other users' notification preferences remain unchanged

#### Scenario: Invalid digest time is rejected
- **WHEN** an authenticated user submits `PATCH /api/notifications/preferences` with `expiration_digest_time` or `shopping_list_digest_time` not matching valid 24-hour `HH:MM` (e.g., `"25:99"` or `"8:30 AM"`), or with any weekday integer outside `0`–`6` (e.g., `[-1]` or `[7]`)
- **THEN** the system responds with HTTP `422` and does not modify stored preferences

#### Scenario: Empty weekday set disables its digest
- **WHEN** an authenticated user submits `PATCH /api/notifications/preferences` with `{"shopping_list_days": [], "shopping_list_enabled": true}`
- **THEN** the system persists `shopping_list_days: []` and coerces `shopping_list_enabled` to `false`

#### Scenario: Re-enabling from empty weekday set restores all seven days
- **WHEN** a user has `shopping_list_enabled: false` and `shopping_list_days: []` and submits `PATCH /api/notifications/preferences` with `{"shopping_list_enabled": true}` (omitting `shopping_list_days`)
- **THEN** the system persists `shopping_list_enabled: true` and restores `shopping_list_days` to `[0,1,2,3,4,5,6]`

#### Scenario: Disabling via toggle preserves selected weekdays
- **WHEN** a user has `shopping_list_enabled: true` and `shopping_list_days: [5,6]`, submits `{"shopping_list_enabled": false}`, and later submits `{"shopping_list_enabled": true}`
- **THEN** `shopping_list_days` remains `[5,6]` throughout and is restored when re-enabled

#### Scenario: Existing preferences migrate cleanly from legacy digest_time
- **WHEN** a database containing a `notification_preferences` row with `digest_time = "09:45"`, `expiration_enabled = 1`, and `shopping_list_enabled = 0` applies migration `028_per_digest_schedules.sql`
- **THEN** the migrated row has `expiration_digest_time = "09:45"`, `shopping_list_digest_time = "09:45"`, `expiration_days = "[0,1,2,3,4,5,6]"`, `shopping_list_days = "[0,1,2,3,4,5,6]"`, `expiration_enabled = 1`, and `shopping_list_enabled = 0`

### Requirement: Separate daily digest notifications for expiration and shopping list
The system SHALL evaluate expiration and shopping list digests independently using the resolved household timezone, dispatching each enabled digest once the current weekday in that timezone is included in that digest's day-of-week set and the current local time reaches or passes that digest's send time within the catch-up grace window. Up to two separate notifications are sent per user when non-empty: an expiration digest (for overdue or due-soon products, deep-linking to `/?status=overdue` or `/?status=due_soon`) and a shopping list digest (for products on the shopping list, deep-linking to `/?status=shopping_list`). Items belonging to products with `disable_due_date = true` SHALL be excluded from overdue and due-soon expiration digests even if a legacy item row retains a stored `due_on_date` (while remaining eligible for shopping list digests).

#### Scenario: Independent times fire separately on the same day
- **WHEN** a user has at least one enrolled target, `expiration_enabled` is `true` at `08:00` on all days, `shopping_list_enabled` is `true` at `17:00` on all days, and both digests have items
- **THEN** evaluating at `08:00` dispatches only the expiration notification
- **AND** evaluating later at `17:00` dispatches only the shopping list notification without re-sending the expiration notification

#### Scenario: Digest is skipped on unselected weekdays and honors household weekday
- **WHEN** the host runs in `UTC`, the household timezone is `"America/New_York"` (`UTC-5` in winter), and a user has `shopping_list_enabled = true`, `shopping_list_digest_time = "20:00"`, and `shopping_list_days = [5]` (Friday)
- **THEN** evaluating at Saturday `01:00 UTC` (Friday `20:00` local) dispatches the shopping list notification
- **AND** evaluating at Friday `01:00 UTC` (Thursday `20:00` local) does not send the shopping list notification

#### Scenario: Both digests fire as separate notifications when both have items
- **WHEN** a user has at least one enrolled target, both `expiration_enabled` and `shopping_list_enabled` are `true` for the current weekday and time `08:30`, the resolved household clock reaches `08:30`, and there are 2 due-soon items and 3 shopping-list products
- **THEN** the system dispatches two separate notifications (one for expiration and one for shopping list) to all of that user's targets

#### Scenario: Disabled-due-date products are excluded from expiration digests
- **WHEN** a product has `disable_due_date = true` and an unconsumed legacy item with an overdue or due-soon `due_on_date`
- **THEN** the expiration digest omits that product and skips sending an expiration notification if no other products are overdue or due soon
- **AND** if the product is low stock or manually pinned, it continues to appear in the shopping list digest

#### Scenario: Digest evaluation honors household timezone over host TZ
- **WHEN** the host process runs in `UTC` while the household timezone is `"America/New_York"` (`UTC-5` in winter) and a user's `expiration_digest_time` is `"08:30"`
- **THEN** evaluating digests at `08:30 UTC` (`03:30` local) does not send the digest, and evaluating at `13:30 UTC` (`08:30` local) dispatches the digest

#### Scenario: Empty digest is skipped
- **WHEN** a user's `expiration_enabled` is `true` and `shopping_list_enabled` is `true`, and both are due with 0 overdue and 0 due-soon items but 2 shopping-list products
- **THEN** the system skips the expiration notification and sends only the shopping list notification

#### Scenario: Restart-safe deduplication prevents duplicate same-day sends
- **WHEN** a user's expiration digest has already been sent for today's local date in the resolved household timezone and the server restarts later the same day
- **THEN** the system does not send a second expiration digest for that user on the same local date

#### Scenario: User with no enrolled targets is skipped
- **WHEN** a user has `expiration_enabled = true` but zero enrolled targets
- **THEN** the system does not attempt delivery or fail the scheduler loop

### Requirement: PWA Service Worker push handling and Settings UI
The web application SHALL register a minimal Service Worker at the runtime deployment base (`/sw.js` at root) and look it up within that runtime scope. The Service Worker SHALL display incoming push payloads and open or focus the payload's deep-link URL on click without caching fetch requests, resolving notification icons and logical click targets against `self.registration.scope`. The Settings page (for all authenticated roles) SHALL provide a **Notifications** card for device enrollment/removal (hiding the **Enable on This Device** button when the current browser/device already has an active push subscription matching one of the user's enrolled targets), test sends, independent digest toggles, per-digest send time pickers, compact 7-day toggle controls ordered Monday–Sunday (`[1,2,3,4,5,6,0]` with localized `Intl.DateTimeFormat` labels), an inline warning when a digest is enabled with zero enrolled devices, and inline guidance for non-HTTPS origins or iOS Safari tabs outside the Home Screen.

#### Scenario: Enabled digest with no enrolled devices shows warning
- **WHEN** `demoMode` is `false`, `GET /api/notifications/targets` has resolved with zero enrolled devices, and at least one digest (`expiration_enabled` or `shopping_list_enabled`) is enabled in Settings → Notifications
- **THEN** the Notifications card displays an inline warning explaining that no push notifications will be sent until a device is enrolled
- **AND** the warning is hidden once a device is enrolled or both digests are disabled

#### Scenario: Unchecking all days disables the digest and re-enabling restores valid days
- **WHEN** a user unchecks every weekday toggle for the Shopping List digest in Settings → Notifications
- **THEN** the Shopping List checkbox automatically unchecks
- **AND** re-checking the Shopping List checkbox restores all 7 weekdays selected (or restores the prior selection when disabled via the checkbox directly)

#### Scenario: Independent weekday controls are ordered Monday through Sunday
- **WHEN** a user views the Daily Digest Schedule section in Settings → Notifications
- **THEN** both Expiration and Shopping List show separate time inputs and 7 weekday toggle buttons ordered Monday through Sunday with accessible full weekday labels and `aria-pressed` state

#### Scenario: Clicking a push notification opens the matching view
- **WHEN** the user taps a delivered expiration push notification whose payload URL is `/?status=due_soon`
- **THEN** the Service Worker focuses an existing `itemized` window (navigating it to `/?status=due_soon`) or opens a new window at `/?status=due_soon`

#### Scenario: Service Worker registration uses the runtime deployment scope
- **WHEN** the app runs at `/`, `/itemized`, or a trusted dynamic ingress prefix
- **THEN** registration and lookup use the Service Worker script URL and scope derived from that runtime base, and the script response retains `Cache-Control: no-cache`

#### Scenario: Notification icons and click targets respect the registration scope
- **WHEN** a push notification is displayed or clicked from a Service Worker registered under a non-root prefix
- **THEN** its icon, badge, and logical target path resolve against `self.registration.scope`, so a `/?status=due_soon` payload opens the corresponding view under the active deployment prefix without an embedded build-time prefix

#### Scenario: iOS Safari outside Home Screen shows install guidance
- **WHEN** a user opens Settings in mobile Safari on iOS without launching from the Home Screen
- **THEN** the Notifications card displays instructions to add `itemized` to the Home Screen before enabling push notifications instead of a broken toggle

#### Scenario: Plain HTTP origin shows HTTPS requirement notice
- **WHEN** a user opens Settings over a non-secure origin (neither HTTPS nor `localhost`)
- **THEN** the Notifications card disables device enrollment and explains that HTTPS is required for PWA push notifications

#### Scenario: Already-enrolled device hides Enable on This Device button
- **WHEN** a user opens Settings → Notifications on a device whose active browser PushSubscription matches an enrolled target in `GET /api/notifications/targets`
- **THEN** the Notifications card hides the `Enable on This Device` button while continuing to display `Send Test Notification` and the enrolled devices list

#### Scenario: Removing the current device restores Enable on This Device button
- **WHEN** a user removes the enrolled target corresponding to the current device from the Notifications card
- **THEN** the `Enable on This Device` button is displayed again so the user can re-enroll the device
