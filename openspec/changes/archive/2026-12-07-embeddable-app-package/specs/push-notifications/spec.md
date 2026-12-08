## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Separate daily digest notifications for expiration and shopping list
The system SHALL evaluate daily digests using the resolved household timezone once the current time in that timezone reaches or passes a user's `digest_time`, sending up to two separate notifications per user when non-empty: an expiration digest (for overdue or due-soon products, deep-linking to `/?status=overdue` or `/?status=due_soon`) and a shopping list digest (for products on the shopping list, deep-linking to `/?status=shopping_list`).

#### Scenario: Both digests fire as separate notifications when both have items
- **WHEN** a user has at least one enrolled target, `digest_time` is `08:30`, both `expiration_enabled` and `shopping_list_enabled` are `true`, the resolved household clock reaches `08:30`, and there are 2 due-soon items and 3 shopping-list products
- **THEN** the system dispatches two separate notifications (one for expiration and one for shopping list) to all of that user's targets

#### Scenario: Digest evaluation honors household timezone over host TZ
- **WHEN** the host process runs in `UTC` while the household timezone is `"America/New_York"` (`UTC-5` in winter) and a user's `digest_time` is `"08:30"`
- **THEN** evaluating digests at `08:30 UTC` (`03:30` local) does not send the digest, and evaluating at `13:30 UTC` (`08:30` local) dispatches the digest

#### Scenario: Empty digest is skipped
- **WHEN** a user's `expiration_enabled` is `true` and `shopping_list_enabled` is `true`, and at `digest_time` there are 0 overdue and 0 due-soon items but 2 shopping-list products
- **THEN** the system skips the expiration notification and sends only the shopping list notification

#### Scenario: Restart-safe deduplication prevents duplicate same-day sends
- **WHEN** a user's expiration digest has already been sent for today's local date in the resolved household timezone and the server restarts later the same day
- **THEN** the system does not send a second expiration digest for that user on the same local date

#### Scenario: User with no enrolled targets is skipped
- **WHEN** a user has `expiration_enabled = true` but zero enrolled targets
- **THEN** the system does not attempt delivery or fail the scheduler loop
