# Spec Delta

## MODIFIED Requirements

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
