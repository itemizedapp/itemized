# integration-discovery Specification

## Purpose

Provides authenticated integration clients with stable API version and feature-discovery metadata so they can check compatibility and degrade optional behavior gracefully.

## Requirements

### Requirement: Integration version and capability discovery
The system SHALL provide `GET /api/integrations`, returning `api_version`, `app_version`, and a boolean `capabilities` map. API version `1` SHALL advertise `items.list`, `items.custom_fields`, `items.notes`, `items.consumed_filters`, `summary.read`, `summary.next_item_id`, `shopping_list.read`, `shopping_list.check`, `shopping_list.add`, `shopping_list.remove`, `shopping_list.put_away`, `products.resolve`, and `events.stream` as `true`. `app_version` SHALL omit any leading `v`, or return `"dev"` when unavailable.

#### Scenario: Personal API Token client discovers supported features
- **WHEN** a client with a valid `itm_...` Personal API Token requests `GET /api/integrations`
- **THEN** the system returns HTTP 200 with `api_version` equal to `"1"`, `app_version` equal to the release-managed application package version without a `v` prefix (or `"dev"` when unavailable), and `capabilities.items.list`, `capabilities.items.custom_fields`, `capabilities.items.notes`, `capabilities.items.consumed_filters`, `capabilities.summary.read`, `capabilities.summary.next_item_id`, `capabilities.shopping_list.read`, `capabilities.shopping_list.check`, `capabilities.shopping_list.add`, `capabilities.shopping_list.remove`, `capabilities.shopping_list.put_away`, `capabilities.products.resolve`, and `capabilities.events.stream` equal to `true`

#### Scenario: Browser session uses the same discovery contract
- **WHEN** an authenticated member or administrator requests `GET /api/integrations` with a valid session cookie
- **THEN** the system returns HTTP 200 with the same response schema and capability semantics as Personal API Token authentication

#### Scenario: Unsupported capabilities can be detected without version parsing
- **WHEN** an integration looks up an optional feature key that is absent from `capabilities` or set to `false`
- **THEN** the discovery contract allows the integration to treat that feature as unavailable without inferring support from `app_version`

### Requirement: Integration discovery requires existing authentication
`GET /api/integrations` SHALL use the same authentication behavior as other protected API endpoints and SHALL NOT require an administrator role or introduce a separate credential mechanism.

#### Scenario: Unauthenticated discovery request is rejected
- **WHEN** a client requests `GET /api/integrations` without valid authentication outside demo mode
- **THEN** the system rejects the request with HTTP 401 Unauthorized and the standard JSON error response

### Requirement: Real-time inventory and shopping-list event stream
The system SHALL provide an authenticated Server-Sent Events endpoint at `GET /api/events` that emits `inventory.changed` and `shopping_list.changed` invalidation signals whenever household inventory, taxonomy, or shopping-list state is mutated, along with periodic keepalive comments.

#### Scenario: Unauthenticated event stream request is rejected
- **WHEN** a client requests `GET /api/events` without valid authentication outside demo mode
- **THEN** the system rejects the request with HTTP 401 Unauthorized (or HTTP 403 in Home Assistant mode without a Bearer token or trusted peer)

#### Scenario: Inventory mutation broadcasts an invalidation event
- **WHEN** an authenticated client connects to `GET /api/events` with an `itm_...` Bearer token or browser session and another client creates, updates, consumes, transfers, opens, or deletes an item, product, category, or location
- **THEN** the stream emits an `inventory.changed` SSE event containing a JSON payload with `type` and `timestamp`

#### Scenario: Shopping-list mutation broadcasts a shopping-list event
- **WHEN** an authenticated client is subscribed to `GET /api/events` and a shopping-list membership, check state, cart item, or put-away mutation succeeds
- **THEN** the stream emits a `shopping_list.changed` SSE event so integrations can refresh shopping-list and summary views immediately
