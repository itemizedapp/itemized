# Spec Delta

## MODIFIED Requirements

### Requirement: Separate daily digest notifications for expiration and shopping list
The system SHALL evaluate daily digests using the resolved household timezone once the current time in that timezone reaches or passes a user's `digest_time`, sending up to two separate notifications per user when non-empty: an expiration digest (for overdue or due-soon products, deep-linking to `/?status=overdue` or `/?status=due_soon`) and a shopping list digest (for products on the shopping list, deep-linking to `/?status=shopping_list`). Items belonging to products with `disable_due_date = true` SHALL be excluded from overdue and due-soon expiration digests even if a legacy item row retains a stored `due_on_date` (while remaining eligible for shopping list digests).

#### Scenario: Both digests fire as separate notifications when both have items
- **WHEN** a user has at least one enrolled target, `digest_time` is `08:30`, both `expiration_enabled` and `shopping_list_enabled` are `true`, the resolved household clock reaches `08:30`, and there are 2 due-soon items and 3 shopping-list products
- **THEN** the system dispatches two separate notifications (one for expiration and one for shopping list) to all of that user's targets

#### Scenario: Disabled-due-date products are excluded from expiration digests
- **WHEN** a product has `disable_due_date = true` and an unconsumed legacy item with an overdue or due-soon `due_on_date`
- **THEN** the expiration digest omits that product and skips sending an expiration notification if no other products are overdue or due soon
- **AND** if the product is low stock or manually pinned, it continues to appear in the shopping list digest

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
