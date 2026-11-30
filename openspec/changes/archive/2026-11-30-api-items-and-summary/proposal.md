# Proposal

## Why

Home Assistant blueprints and the planned HACS integration need unit-level inventory reads and a deterministic item target for actions, but the current summary exposes only product-level data and there is no filterable item list or API capability discovery. Providing these read-side primitives now avoids N+1 lookups and lets integrations detect supported behavior without changing any existing client contracts.

## What Changes

- Add authenticated `GET /api/items`, returning a deterministic `items` array with unit, product, location, lifecycle, due-date, opened-date, and creation-time fields. Support combinable `status`, `due_after`, `due_before`, `product_id`, and `location_id` filters, with inclusive ISO `YYYY-MM-DD` due-date bounds and explicit date/timezone semantics.
- Extend every `SummaryProduct` returned by `GET /api/summary` with additive, nullable `next_item_id`, selected with the same next-due/FEFO semantics as the existing summary fields. Preserve all existing summary keys, value types, counts, and array behavior.
- Add authenticated `GET /api/integrations`, returning the API version, application version, and stable structured capability metadata so clients can enable or degrade features deliberately. Use the existing `RequireAuth` path, including `itm_...` Personal API Tokens.
- Add handler/integration coverage for filtering, validation, authentication, empty results, deterministic next-item selection, and backward compatibility; update verified HTTP API documentation and add the required changelog fragment.
- Do not add shopping-list mutations, name-resolution behavior, Home Assistant blueprints, HACS implementation, Ingress changes, write endpoints, database migrations, or changes to existing endpoint contracts.

## Capabilities

### New Capabilities

- `integration-discovery`: Authenticated discovery of API/application versions and stable integration capabilities for compatibility checks and graceful feature degradation.

### Modified Capabilities

- `inventory-catalog`: Add filterable unit-level item reads and expose the next-due item ID in the existing sensor-friendly inventory summary without changing its established fields.

## Impact

- **API (`internal/api/`)**: Read-only item listing, additive summary projection, integration discovery, authenticated route registration, and handler/integration tests.
- **Version metadata (`web/embed.go`, `cmd/itemized/main.go`, `Dockerfile`)**: Expose the existing release-managed `web/package.json` version to the API server through embedded build metadata, including it in the Go container build stage. Introduce no new runtime configuration or dependencies.
- **Documentation and verification (`docs/`, `internal/docsverify/`)**: Developer-audience HTTP API contracts and executable examples, capability frontmatter coverage, regenerated documentation artifacts, and documentation checks.
- **Release notes (`changelog.d/Added/`)**: One user-facing `api-items-and-summary.md` fragment; no upgrade note is needed because there are no migrations, environment changes, or operator steps.
