# Proposal

## Why

The planned Home Assistant `todo` entity and Assist actions need a safe shopping-list mutation API, but the current list is only a derived product filter with a non-idempotent manual-flag toggle and no checked-off or purchased-but-not-stored state. Add the backend contract now so retries cannot duplicate work and bought products can later become real inventory with explicit storage and due-date choices, without disturbing the summary contract used by the existing blueprints.

## What Changes

- Add migration 009 with a household-shared `shopping_list_pending` table keyed by product. A positive pending quantity represents checked-off, bought products waiting to be put away; it records an optional purchase date and creator without creating inventory items or guessing expiration dates.
- Add authenticated `GET /api/shopping-list`, `PUT /api/shopping-list/{id}`, `POST /api/shopping-list`, `DELETE /api/shopping-list/{id}`, and `POST /api/shopping-list/{id}/put-away` endpoints. Return a shared `ShoppingListItem` projection with derived reason, needed quantity, pending quantity, checked state, and on-list state.
- Make check-off, uncheck, add-by-product-ID, add-by-name find-or-pin, and remove operations safe to retry. Add-by-name creates a product only when the caller supplies a valid category and default location. Put-away is deliberately non-idempotent: it creates real items, supports partial quantities and label printing, and returns HTTP 409 when no pending quantity remains.
- Extend existing item purchase, purchase workflow, and Shopping Mode commit transactions to remove stale pending rows when they clear the manual shopping-list flag.
- Advertise `shopping_list.read`, `shopping_list.check`, `shopping_list.add`, `shopping_list.remove`, and `shopping_list.put_away` through API version 1 integration discovery.
- Add comprehensive API and migration coverage, executable API documentation, and a changelog fragment with the SQLite upgrade note.
- Do not change `GET /api/summary`, `GET /api/items`, the existing product toggle, Shopping Mode layouts or phases, or add web UI, HACS Python, MQTT, webhooks, Ingress, per-user pending rows, bulk operations, or v1 list filters. The put-away web UI remains the required `shopping-list-put-away-ui` follow-up before the HACS integration is announced.

## Capabilities

### New Capabilities

None. Shopping-list calculation and inventory creation remain owned by existing capabilities.

### Modified Capabilities

- `inventory-catalog`: Add the pending read model and authenticated shopping-list resource, including derived state, idempotent check/add/remove behavior, and non-idempotent put-away into real inventory.
- `shopping-list-auto-clear`: Require all existing purchase paths, including Shopping Mode commit, to clear both the manual flag and the product's pending row atomically.
- `integration-discovery`: Advertise the five shopping-list API capabilities at API version 1.

## Impact

- **Database (`internal/db/migrations/009_shopping_list_pending.sql`)**: Add one additive SQLite table with product/user foreign keys and positive-quantity enforcement; existing rows and shopping-list behavior remain unchanged until check-off is used.
- **API (`internal/api/`)**: Add shopping-list handlers and shared derivation in `shopping_list.go`, register authenticated routes in `server.go`, update `items.go`, `workflows.go`, `shopping.go`, and `integrations.go`, and add `shopping_list_test.go` plus discovery test updates. Reuse existing product loading, product insertion, item due-date, and label-printing helpers.
- **Documentation and verification (`docs/api.md`, `internal/docsverify/`)**: Document all five capabilities and endpoint contracts, then execute an ordered pin/check/partial-put-away/uncheck/add-by-name/remove sequence against the in-process server. Leave `docs/use/shopping-list.md` unchanged for the UI follow-up.
- **Release notes (`changelog.d/Added/shopping-list-api.md`)**: Describe check-off and put-away and call out migration 009.
- **Consumers**: The current blueprints retain their product-level summary behavior. Future HACS work can use the new resource for todo state and put-away, while the follow-up web UI must ship before that integration is announced.
