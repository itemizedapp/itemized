# home-assistant-blueprints Specification

## Purpose

Defines the importable Home Assistant automation blueprints and the `rest_command` package that let users receive actionable expiration notifications and grocery-trip shopping reminders from itemized's existing REST API without a custom component.

## Requirements

### Requirement: Importable blueprint distribution

The repository SHALL ship two importable Home Assistant automation blueprints at `integrations/home-assistant/blueprints/automation/itemized/expiration_actions.yaml` and `integrations/home-assistant/blueprints/automation/itemized/shopping_reminder.yaml`, each declaring `blueprint.domain` as `automation`, a user-visible name, and an inputs mapping.

#### Scenario: User imports the expiration blueprint
- **WHEN** a user imports `expiration_actions.yaml` through Home Assistant's blueprint import flow
- **THEN** Home Assistant receives an automation blueprint named for itemized expiration actions with declared inputs for the notification action, notification time, snooze days, maximum notifications, and base URL
- **AND** the blueprint contains no literal `itm_` token

#### Scenario: User imports the shopping blueprint
- **WHEN** a user imports `shopping_reminder.yaml` through Home Assistant's blueprint import flow
- **THEN** Home Assistant receives an automation blueprint named for the itemized shopping reminder with declared inputs for the person, zone, notification action, maximum items, and base URL

### Requirement: Shared REST command package

The repository SHALL ship `integrations/home-assistant/packages/itemized_rest_commands.yaml` defining `itemized_get`, `itemized_post`, and `itemized_patch`, each using a templated URL composed from a call-time `base_url` plus `path`, an `Authorization` header sourced from `!secret itemized_auth_header`, and no hardcoded host or token.

#### Scenario: Read command uses the supplied base URL and secret
- **WHEN** a blueprint calls `rest_command.itemized_get` with a `base_url` and a `path`
- **THEN** Home Assistant sends a GET request to the concatenated URL with the `Authorization` header resolved from `itemized_auth_header` and accepts JSON responses

#### Scenario: Write commands send JSON payloads
- **WHEN** a blueprint calls `rest_command.itemized_post` or `rest_command.itemized_patch` with a `base_url`, `path`, and `payload`
- **THEN** Home Assistant sends the corresponding POST or PATCH request with a JSON content type and the supplied payload

### Requirement: Daily expiration notification schedule

The expiration blueprint SHALL run daily at its configured notification time or when manually run, read `GET /api/summary`, and send at most `max_notifications` per-product notifications built from `overdue_products` first and then `due_soon_products`, skipping any product whose `next_item_id` is null. It SHALL read `GET /api/items` with due-date filters so each message reports only the count of qualifying units grouped by location, not the product's total in-stock count.

#### Scenario: Due product notification carries both actions
- **WHEN** the scheduled run receives a 200 summary containing a product with a non-null `next_item_id`
- **THEN** the blueprint sends one notification to `notify_action` for that product with a `Consumed` action and a `Snooze N days` action
- **AND** the notification uses tag `itemized-<product.id>`, group `itemized-expiration`, and a tap-through URL of `<base_url>/products/<product.id>`

#### Scenario: Message counts only qualifying units
- **WHEN** a product has 10 in-stock units and 3 overdue units, with 2 in one location and 1 in another
- **THEN** the overdue notification message reports `2 overdue in <location>` and `1 overdue in <location>`
- **AND** it does not report the total in-stock count of 10

#### Scenario: Due-soon message counts only due-soon units
- **WHEN** a due-soon product has multiple units due within the due-soon window
- **THEN** the message reports the due-soon unit count grouped by location

#### Scenario: Manual run processes notifications
- **WHEN** the user runs the automation manually with Run or Run actions
- **THEN** the blueprint follows the same schedule path and sends eligible notifications without waiting for the time trigger

#### Scenario: Overdue products are prioritized and capped
- **WHEN** the summary contains more eligible overdue and due-soon products than `max_notifications`
- **THEN** the blueprint sends exactly `max_notifications` notifications, taking overdue products before due-soon products

#### Scenario: Product without a target item is skipped
- **WHEN** a summary product has `next_item_id` equal to null
- **THEN** the blueprint sends no notification and no action for that product

#### Scenario: Empty summary sends nothing
- **WHEN** the summary contains no overdue and no due-soon products
- **THEN** the blueprint sends no notification

#### Scenario: itemized is unreachable
- **WHEN** the scheduled REST call fails or returns a non-200 status
- **THEN** the automation stops without sending a notification and without crashing or retrying in a loop

### Requirement: Consumed and Snooze notification actions

The expiration blueprint SHALL handle `mobile_app_notification_action` events whose action begins with `ITEMIZED_`. For an overdue product, Consumed and Snooze SHALL apply to every overdue unit of that product. For a due-soon product, they SHALL apply to the single target item. Both SHALL then clear the matching notification by tag; malformed or unknown action identifiers SHALL be ignored.

#### Scenario: Consumed clears all overdue units
- **WHEN** the user taps `Consumed` on an overdue notification for a product with 3 overdue units
- **THEN** the blueprint calls `POST /api/items/{id}/consume` for each of the 3 overdue units
- **AND** each call is idempotent, so already-consumed units still return successfully
- **AND** it clears the notification for the product

#### Scenario: Consumed on a due-soon notification consumes one unit
- **WHEN** the user taps `Consumed` on a due-soon notification
- **THEN** the blueprint consumes only the single target item and leaves the product's other due-soon units in stock

#### Scenario: Snooze shifts all overdue units
- **WHEN** the user taps `Snooze N days` on an overdue notification for a product with 3 overdue units
- **THEN** the blueprint calls `PATCH /api/items/{id}` with `{"due_on_date": "<today plus N days>"}` for each of the 3 overdue units
- **AND** it clears the notification for the product
- **AND** other in-stock units of the product that were not overdue are unaffected

#### Scenario: Snooze on a due-soon notification shifts one unit
- **WHEN** the user taps `Snooze N days` on a due-soon notification
- **THEN** only the single target item's due date changes

#### Scenario: Notification is cleared after either action
- **WHEN** a Consumed or Snooze action completes, including when an API call fails
- **THEN** the blueprint attempts to clear tag `itemized-<product.id>` with `message: clear_notification` on a best-effort basis

#### Scenario: Unrelated notification action is ignored
- **WHEN** Home Assistant emits a `mobile_app_notification_action` event whose action does not begin with `ITEMIZED_`
- **THEN** the blueprint does nothing

#### Scenario: Malformed action identifier is ignored
- **WHEN** an `ITEMIZED_` action does not contain a recognized verb and numeric product and item identifiers
- **THEN** the blueprint performs no API call and no notification clearing

### Requirement: Grocery geofence reminder

The shopping blueprint SHALL trigger on the classic zone `enter` event for a selected person and zone, read `GET /api/summary`, and send one notification listing at most `max_items` shopping-list product names separated by semicolons, plus an `and N more` suffix when truncated, sending nothing when the shopping list is empty.

#### Scenario: Entering the store zone lists the shopping list
- **WHEN** the selected person enters the selected zone and the summary reports a positive shopping-list count
- **THEN** the blueprint sends one notification through `notify_action` containing the count and the capped product names
- **AND** tapping the notification opens `<base_url>/shopping`

#### Scenario: Empty shopping list sends nothing
- **WHEN** the selected person enters the zone and the summary reports zero shopping-list products
- **THEN** the blueprint sends no notification

#### Scenario: Long shopping list is truncated
- **WHEN** the shopping list contains more products than `max_items`
- **THEN** the notification lists the first `max_items` names separated by semicolons, followed by `and N more`

### Requirement: No server-side surface changes

This change SHALL NOT add server endpoints, database migrations, environment variables, or changes to existing API request and response contracts; all Home Assistant behavior SHALL use existing authenticated endpoints.

#### Scenario: Existing API remains unchanged
- **WHEN** the change is applied and an existing client calls `GET /api/summary`, `POST /api/items/{id}/consume`, or `PATCH /api/items/{id}`
- **THEN** the endpoints behave exactly as before with no new required fields, routes, configuration, or schema
