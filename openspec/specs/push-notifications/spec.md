# push-notifications Specification

## Purpose

Delivers per-user daily digest push notifications to iOS, Android, and desktop PWA clients for expiring/overdue items and shopping list / low-stock items using Web Push (VAPID), built on an extensible multi-channel notification model.

## Requirements

### Requirement: Automatic VAPID key initialization and public key exposure
The system SHALL automatically generate and persist a VAPID keypair when none exists so self-hosted deployments require no external push credentials, and SHALL expose only the public VAPID key to authenticated users via `GET /api/notifications/config`.

#### Scenario: First-time VAPID key generation
- **WHEN** an authenticated user requests `GET /api/notifications/config` on a fresh instance with no stored VAPID keys
- **THEN** the system generates and persists a VAPID keypair and returns the URL-safe base64 public key
- **AND** subsequent requests return the same persisted public key without exposing the private key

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

### Requirement: Per-user push target enrollment and management
Each authenticated user SHALL be able to register (`POST /api/notifications/targets`), list (`GET /api/notifications/targets`), and delete (`DELETE /api/notifications/targets/{id}`) their own notification delivery targets. Re-registering the same Web Push endpoint for the same user SHALL update the existing target idempotently rather than creating duplicates. Target summaries returned by the API SHALL include a non-sensitive endpoint fingerprint (`dedupe_key`) so clients can identify whether the current device is already enrolled without exposing raw encryption keys or endpoint URLs.

#### Scenario: User enrolls a Web Push device
- **WHEN** an authenticated user submits a valid `web_push` target (`endpoint`, `p256dh`, `auth`, and optional `label`) to `POST /api/notifications/targets`
- **THEN** the system persists the target associated with that user and returns the created target summary including its `dedupe_key` (without exposing raw encryption keys in list responses)

#### Scenario: User cannot delete another user's target
- **WHEN** User A sends `DELETE /api/notifications/targets/{id}` for a target owned by User B
- **THEN** the system responds with HTTP `404` and does not delete User B's target

#### Scenario: Stale Web Push endpoint is automatically pruned
- **WHEN** delivering a notification to a `web_push` target receives HTTP `404` or `410` from the push service
- **THEN** the system removes that target from storage so future digests do not retry the dead endpoint

### Requirement: Separate daily digest notifications for expiration and shopping list
The system SHALL evaluate expiration and shopping list digests independently using the resolved household timezone, dispatching each enabled digest once the current weekday in that timezone is included in that digest's day-of-week set and the current local time reaches or passes that digest's send time within the catch-up grace window. Up to two separate notifications are sent per user when non-empty: an expiration digest (for overdue or due-soon products, deep-linking to `/?status=overdue` or `/?status=due_soon`) and a shopping list digest (for products on the shopping list—including manual, physically low-stock, and partial-stock depleting products computed via the shared projected-stock rule—deep-linking to `/?status=shopping_list`). Items belonging to products with `disable_due_date = true` SHALL be excluded from overdue and due-soon expiration digests even if a legacy item row retains a stored `due_on_date` (while remaining eligible for shopping list digests).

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
- **AND** if the product is low stock, manually pinned, or depleting within `replenish_lead_days`, it continues to appear in the shopping list digest

#### Scenario: Depleting tracked product is included in shopping list digest
- **WHEN** a tracked product has `minimum_value = 1`, `replenish_lead_days = 7`, `in_stock_count = 1`, and its opened item is forecasted to deplete in `5` days
- **THEN** the shopping list digest includes that product even though `in_stock_count` equals `minimum_value`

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

### Requirement: On-demand test notification
An authenticated user SHALL be able to trigger `POST /api/notifications/test` to send a sample notification immediately to all of their enrolled targets so they can verify end-to-end delivery on their device.

#### Scenario: Test notification succeeds for enrolled user
- **WHEN** an authenticated user with at least one enrolled target calls `POST /api/notifications/test`
- **THEN** the system dispatches a test notification to each of the user's targets and returns delivery results (`sent`, `failed`, `pruned`)

#### Scenario: Test notification with no enrolled targets
- **WHEN** an authenticated user with no enrolled targets calls `POST /api/notifications/test`
- **THEN** the system responds with HTTP `422` explaining that no devices are enrolled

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

### Requirement: Demo mode isolation
When `DEMO_MODE=true`, the background notification scheduler SHALL NOT start, and mutating or outbound notification endpoints (`POST /api/notifications/targets`, `DELETE /api/notifications/targets/{id}`, `POST /api/notifications/test`) SHALL be disabled (returning HTTP `403`), with the Settings UI reflecting that push notifications are disabled in demo mode.

#### Scenario: Outbound push is blocked in demo mode
- **WHEN** `DEMO_MODE=true` and a client calls `POST /api/notifications/test` or `POST /api/notifications/targets`
- **THEN** the system responds with HTTP `403` and performs no outbound network requests

### Requirement: Configurable household notification timezone
The system SHALL support an optional persisted IANA `timezone` setting in `settings`, editable by administrators in Settings -> General and validated with `time.LoadLocation` (rejecting invalid names and `"Local"` with HTTP `422`, clearing on `""`). Effective timezone resolution SHALL follow persisted `settings.timezone`, configured instance default, then container `TZ`, and SHALL be returned in `GET /api/settings` and `/api/notifications/*`.

#### Scenario: Administrator sets a household IANA timezone
- **WHEN** an administrator submits `PATCH /api/settings` with `{"timezone": "America/New_York"}`
- **THEN** the system persists `"America/New_York"` in `settings` and returns `"timezone": "America/New_York"` from `GET /api/settings`, `GET /api/notifications/config`, `GET /api/notifications/preferences`, and `PATCH /api/notifications/preferences`

#### Scenario: Invalid or Local timezone is rejected
- **WHEN** an administrator submits `PATCH /api/settings` with `{"timezone": "Mars/Olympus"}` or `{"timezone": "Local"}`
- **THEN** the system responds with HTTP `422` and does not overwrite the stored timezone

#### Scenario: Clearing timezone restores instance default or container TZ
- **WHEN** an administrator submits `PATCH /api/settings` with `{"timezone": ""}`
- **THEN** the persisted override is cleared and the effective timezone falls back to the configured instance default timezone (or container `TZ` when none is set)

#### Scenario: Settings UI renders aligned Household Timezone selector and resolves host IANA zone
- **WHEN** an administrator opens Settings -> General on a host where `TZ` is unset
- **THEN** `Instance Configuration` renders its four controls (`Base URL`, `Due Date Rolling Average Count`, `Currency`, and `Household Timezone`) in an aligned 2x2 grid with uniform control heights, `Household Timezone` renders as a `<select>` dropdown with `Server default (<resolved timezone>)` for `""` alongside IANA timezone options, and the server resolves the host's `/etc/localtime` `zoneinfo/<IANA>` name when available before falling back to the zone abbreviation

### Requirement: Expiration digest includes expiring item names
When building the daily expiration digest, expiring items with a non-empty `items.name` SHALL be formatted as `<Product Name> (<Item Name>)` inside the notification text only, while unnamed items retain the plain product name and `product_name` remains unchanged across API responses.

#### Scenario: Expiring named item includes dish name in push digest
- **WHEN** `"Leftovers"` has an expiring item named `"Chicken Tortilla Soup"` and the daily expiration digest runs
- **THEN** the expiration notification preview includes `"Leftovers (Chicken Tortilla Soup)"`

#### Scenario: Multiple expiring named items under one product are listed individually
- **WHEN** `"Leftovers"` has expiring items named `"Chicken Tortilla Soup"` and `"Beef Chili"` alongside an unnamed product `"Milk, Whole"`
- **THEN** the expiration digest lists `"Leftovers (Chicken Tortilla Soup)"`, `"Leftovers (Beef Chili)"`, and `"Milk, Whole"`

### Requirement: Web Push endpoint validation and SSRF protection
The system SHALL validate Web Push endpoints using URL parsing requiring `https`, no credentials, no fragments, a non-localhost host, and no non-public IP literals (including `100.64.0.0/10` and IANA special-purpose ranges). Direct delivery SHALL refuse redirects, dial only public unicast IPs, and sanitize non-2xx errors. When `HTTPS_PROXY`/`HTTP_PROXY` applies, requests SHALL route through that proxy while retaining endpoint validation and redirect blocking.

#### Scenario: Spoofed prefix or plain HTTP endpoint is rejected
- **WHEN** an authenticated user calls `POST /api/notifications/targets` with `http://127.0.0.1.evil.com/push`, `http://localhost:8080/push`, or `http://127.0.0.1/push`
- **THEN** the system rejects the request with HTTP `422` and does not store the target

#### Scenario: Private, loopback, or link-local IP endpoint is rejected
- **WHEN** an authenticated user registers or attempts delivery to an `https://` endpoint whose IP literal or resolved DNS address is loopback, private (RFC 1918/ULA), link-local (including `169.254.169.254`), unspecified, multicast, or IPv4-mapped equivalent
- **THEN** registration returns HTTP `422` or outbound dialing is refused without connecting to that address

#### Scenario: Shared address space (CGNAT) and special-purpose IPs are rejected
- **WHEN** an authenticated user registers or attempts direct delivery to an `https://` endpoint whose IP literal or resolved DNS address falls in RFC 6598 shared address space (`100.64.0.0/10`, such as Tailscale addresses), IANA special-purpose non-public ranges (`0.0.0.0/8`, `192.0.0.0/24`, `192.0.2.0/24`, `198.18.0.0/15`, `198.51.100.0/24`, `203.0.113.0/24`, `240.0.0.0/4`, `100::/64`, `2001:db8::/32`, `64:ff9b::/96`, `64:ff9b:1::/48`), or their IPv4-mapped IPv6 equivalents
- **THEN** registration returns HTTP `422` or direct outbound dialing is refused without connecting to that address

#### Scenario: Operator-configured outbound HTTP proxy is honored for Web Push delivery
- **WHEN** an operator configures an outbound proxy (for example `HTTPS_PROXY` pointing to a private-IP proxy) that applies to a valid Web Push endpoint
- **THEN** the Web Push client routes the request through the configured proxy without rejecting the proxy's private IP address
- **AND** endpoint validation and redirect refusal remain enforced

#### Scenario: HTTP redirects from a push endpoint are refused
- **WHEN** a Web Push endpoint responds with a `3xx` redirect to another URL
- **THEN** the outbound Web Push client refuses to follow the redirect and treats delivery as failed

#### Scenario: Non-2xx upstream push errors are sanitized
- **WHEN** a Web Push endpoint returns a non-2xx HTTP status (other than `404` or `410`) with a body containing internal details
- **THEN** the returned error and stored `last_error` report only the HTTP status code without copying upstream response body bytes
