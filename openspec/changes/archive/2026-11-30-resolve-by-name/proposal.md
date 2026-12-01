# Proposal

## Why

The `itemized-hass` Home Assistant integration and iOS Shortcuts need to turn a spoken or typed product name into a product ID before calling action endpoints. Today `POST /api/scan/resolve` handles QR paths, UUIDs, and retail barcodes only, while `GET /api/products?q=...` returns a product-list envelope, treats numeric input as a barcode, and hides ambiguity. Integrations therefore need multiple round-trips and cannot reliably detect an exact-versus-fuzzy match before a destructive action.

## What Changes

- Add authenticated, read-only `GET /api/resolve?q=...` returning a flat ranked `candidates` array plus `query`, `exact_match`, and `ambiguous`.
- Reuse the existing normalized product-name search tiers (`exact`, `prefix`, `whole_word`, `substring`, `fuzzy`) and the same stock/due/shopping-list calculations as `GET /api/summary`.
- Include the fields HACS Assist actions need in one round-trip: `product_id`, `name`, `match_type`, `in_stock_count`, `next_item_id`, `next_due_on_date`, shopping-list flags, low-stock state, category, and default-location names.
- Advertise the new `products.resolve` capability from `GET /api/integrations`.
- Document the endpoint, ranking, ambiguity semantics, and error behavior, with executable examples.
- No database migration, no frontend changes, no HACS Python code, and no changes to `POST /api/scan/resolve`.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `inventory-catalog`: Adds a read-only product-name resolution contract for integrations, including ranking, ambiguity metadata, candidate fields, and invalid-query handling.
- `integration-discovery`: Advertises `products.resolve` in the capability map.

## Impact

- New `GET /api/resolve` route under the authenticated mux in `internal/api/server.go`.
- New handler, response types, and tests in `internal/api/resolve.go` and `internal/api/resolve_test.go`.
- Capability map and expected-map test updates in `internal/api/integrations.go` and `internal/api/integrations_test.go`.
- Documentation updates in `docs/api.md` and `docs/configure/api-tokens-and-integrations.md`, plus a `changelog.d/Added/resolve-by-name.md` fragment.
- No schema change, no new dependency, and no externally visible change to existing endpoints.
