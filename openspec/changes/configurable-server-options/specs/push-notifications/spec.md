# Spec Delta

## MODIFIED Requirements

### Requirement: Separate daily digest notifications for expiration and shopping list
The system SHALL evaluate daily digests using the household timezone once the current time in that timezone reaches or passes a user's `digest_time`, sending up to two separate notifications per user when non-empty: an expiration digest (for overdue or due-soon products, deep-linking to `/?status=overdue` or `/?status=due_soon`) and a shopping list digest (for products on the shopping list, deep-linking to `/?status=shopping_list`).

#### Scenario: Both digests fire as separate notifications when both have items
- **WHEN** a user has at least one enrolled target, `digest_time` is `08:30`, both `expiration_enabled` and `shopping_list_enabled` are `true`, the local clock reaches `08:30`, and there are 2 due-soon items and 3 shopping-list products
- **THEN** the system dispatches two separate notifications (one for expiration and one for shopping list) to all of that user's targets

#### Scenario: Empty digest is skipped
- **WHEN** a user's `expiration_enabled` is `true` and `shopping_list_enabled` is `true`, and at `digest_time` there are 0 overdue and 0 due-soon items but 2 shopping-list products
- **THEN** the system skips the expiration notification and sends only the shopping list notification

#### Scenario: Restart-safe deduplication prevents duplicate same-day sends
- **WHEN** a user's expiration digest has already been sent for today's local date and the server restarts later the same day
- **THEN** the system does not send a second expiration digest for that user on the same local date

#### Scenario: User with no enrolled targets is skipped
- **WHEN** a user has `expiration_enabled = true` but zero enrolled targets
- **THEN** the system does not attempt delivery or fail the scheduler loop

#### Scenario: Household timezone overrides the container timezone
- **WHEN** the container `TZ` is `UTC`, the household timezone setting is `America/Los_Angeles`, and a user's `digest_time` is `08:00`
- **THEN** the digest is sent at 08:00 Los Angeles time (16:00 UTC during standard time), not at 08:00 UTC, and the local date used for deduplication is the Los Angeles date

#### Scenario: Notification settings report the household timezone
- **WHEN** a user requests their notification preferences on an instance whose household timezone is `America/Chicago`
- **THEN** the reported `timezone` is `America/Chicago`

## ADDED Requirements

### Requirement: Household timezone resolution
The household timezone used for notifications SHALL be the admin-configured household timezone setting when one is saved, otherwise the operator's configured default timezone, otherwise the server's local timezone (`TZ`).

#### Scenario: Saved household timezone wins
- **WHEN** the household timezone setting is `Europe/Berlin`, the operator default is `America/New_York`, and `TZ` is `UTC`
- **THEN** digests are evaluated in `Europe/Berlin`

#### Scenario: Operator default applies when nothing is saved
- **WHEN** no household timezone is saved, the operator default is `America/New_York`, and `TZ` is `UTC`
- **THEN** digests are evaluated in `America/New_York`

#### Scenario: Container timezone is the last fallback
- **WHEN** no household timezone is saved and no operator default is configured, and `TZ` is `Asia/Tokyo`
- **THEN** digests are evaluated in `Asia/Tokyo`
