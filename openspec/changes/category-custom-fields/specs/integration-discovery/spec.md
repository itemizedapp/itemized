# Spec Delta

## MODIFIED Requirements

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
