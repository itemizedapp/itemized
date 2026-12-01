# integration-discovery Specification

## Purpose

Provides authenticated integration clients with stable API version and feature-discovery metadata so they can check compatibility and degrade optional behavior gracefully.

## Requirements

### Requirement: Integration version and capability discovery
The system SHALL provide `GET /api/integrations`, returning string fields `api_version` and `app_version` plus a `capabilities` object that maps stable feature keys to booleans. API version `1` SHALL advertise `items.list`, `summary.read`, `summary.next_item_id`, `shopping_list.read`, `shopping_list.check`, `shopping_list.add`, `shopping_list.remove`, `shopping_list.put_away`, and `products.resolve` as `true`. The application version SHALL use the release version without a `v` prefix, or `"dev"` when unavailable.

#### Scenario: Personal API Token client discovers supported features
- **WHEN** a client with a valid `itm_...` Personal API Token requests `GET /api/integrations`
- **THEN** the system returns HTTP 200 with `api_version` equal to `"1"`, `app_version` equal to the release-managed application package version without a `v` prefix (or `"dev"` when unavailable), and `capabilities.items.list`, `capabilities.summary.read`, `capabilities.summary.next_item_id`, `capabilities.shopping_list.read`, `capabilities.shopping_list.check`, `capabilities.shopping_list.add`, `capabilities.shopping_list.remove`, `capabilities.shopping_list.put_away`, and `capabilities.products.resolve` equal to `true`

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
