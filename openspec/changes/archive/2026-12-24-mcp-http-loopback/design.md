# Design: MCP In-Process Handler Invocation

## Context

The fork's MCP server (`internal/mcp/mcp.go`) calls business logic on `*api.Server` that was extracted from upstream's HTTP handlers into `internal/api/shared.go`. See proposal.md for motivation.

Facts from the code:
- `/mcp` and `/api/` are both wrapped in `requireAuthMiddleware`. That middleware reads tokens, cookies and Home Assistant headers from the request and overwrites any user already in the context. Calling `Server.Handler()` from inside a tool would therefore be rejected (401 for token/cookie users, 403 in HA mode).
- The MCP endpoint runs stateless. With sessions, go-sdk 1.9.1 gives tools the context of the request that opened the session, so another user with the session ID acts as the opener.
- REST `PATCH` for products, variants, categories and locations is full-replace, so MCP `update_*` tools read, merge, then write.
- There is no `GET /api/variants/{id}`, and `GET /api/categories/{id}` does not return inherited custom fields.
- The web handlers for create, open and transfer print labels. MCP tools promise not to.
- The fork's diff to upstream handlers also contains behaviour fixes, not only moved code.

## Goals / Non-Goals

**Goals:**
- MCP tools use upstream's REST handlers in-process, without network loopback
- Upstream-owned files carry only the few named exceptions below
- Tool names, schemas, partial update semantics, roles, demo restrictions and "does not print labels" stay as they are

**Non-Goals:**
- Changing the MCP tool surface or authentication
- Network HTTP loopback
- Upstreaming the MCP server (separate effort)

## Decisions

### 1. Invoke the protected route table, after authentication

`server.go` gets one line, `s.authedAPI = authed`. A new fork-owned file, `internal/api/mcp_bridge.go`, exposes `ServeAuthed(w, r)`, which calls it. MCP builds the request with `http.NewRequestWithContext(ctx, ...)` and records the response with `httptest.ResponseRecorder`.

The tool context already holds the user, session and API-token flag set by the `/mcp` middleware, so nothing is injected or re-validated, and role and token checks on the routes keep working. The route table is looked up at call time, so settings applied after `NewHandler` are honoured.

*Rejected:* `Server.Handler().ServeHTTP` (re-authenticates), network loopback (no token to forward in demo, HA and cookie modes), minting internal tokens.

### 2. Keep the endpoint stateless

`StreamableHTTPOptions{Stateless: true}`, already applied. Do not turn sessions back on: decision 1 relies on the context belonging to the current request.

### 3. What the bridge file holds

Only what REST cannot do, built on upstream's private helpers:
- `GetVariant` (no `GET /api/variants/{id}` route exists)
- `ListItems` with the full `Item` projection: `GET /api/items` returns a narrower integration projection (no `price_cents`, `purchased_on_date`, store fields; `due_on_date` nulled for `disable_due_date` products; 400 on invalid filters), which would break MCP clients — kept as a bridge function per the task-3.1 decision
- open and transfer without printing: the former shared `OpenItem`/`TransferItem` moved here verbatim. They never printed (reprinting stayed in the HTTP handlers), and building on `openUnopenedItem` instead would change two behaviors: it skips the due-date recalculation for `disable_due_date` products where today's tool recalculates, and it lacks the consumed-item 409 (decision 4). The REST open/transfer routes call these same functions and add reprinting on top.

Everything else goes through routes. `create_items` and `purchase_item` send `label_print_mode: "none"`; `purchase_item` keeps its location-existence pre-check (via `GET /api/locations/{id}`) because the route does not validate location existence. `get_category` reads the category route plus `GET /api/categories/{id}/fields`, which returns the effective (inherited) field definitions — no bridge function needed. A new file causes no merge conflicts.

### 4. Named exceptions in upstream-owned files

Final set after the task-4.2 restore (verified with `git diff upstream/main`; each has a test that fails without it — `internal/api/fork_exceptions_test.go` and the MCP suite):

| File | Kept change |
|---|---|
| `internal/api/server.go` | `MCPHandler` field, `/mcp` route, `authedAPI`/`authedMu` fields, `s.authedAPI = authed`, and the `authedRoutes()` extraction of the route table out of `Handler()` (needed by the bridge's lazy build) |
| `app/app.go`, `cmd/itemized/main.go` | wiring `MCPHandler` |
| `internal/api/items.go` | consume-next only consumes a still-unconsumed item and retries on a lost race; transferring a consumed item is refused with 409; opening a consumed item is refused with 409; `POST /api/items` rejects a variant from another product and an unparseable `due_on_date` (422); `PATCH /api/items/{id}` re-checks variant ownership when the variant changes and validates only the changed date fields (422); bulk `update_due_date` validates the date; bulk `update_variant` skips items whose new variant belongs to another product |
| `internal/api/catalog.go` | `POST /api/variants/{id}/barcodes` pre-checks variant existence (404 `variant not found` instead of leaking the raw foreign-key error) |
| `web/src/components/ScannerDrawer.tsx`, `Scanner.test.tsx` | report the real transfer count (not MCP-related) |

The `items.go`/`catalog.go` fixes should be offered upstream; drop each exception once upstream has it (upstream branch `fix/shopping-variant-product-validation` already covers part of the variant-ownership fix). Note: the duplicate-name 409 `existing_product` body is upstream behavior, not a fork addition. The MCP input types (`ProductInput`, `VariantInput`, `BarcodeInput`, `CategoryInput`, `LocationInput`) and result types live in the fork-owned `internal/api/mcp_bridge.go`, so no upstream type renames are needed.

### 5. Demo mode stays in the MCP layer

`checkDemoMode` keeps blocking all mutating tools; MCP is deliberately stricter than REST.

### 6. Error mapping

400/409/422 return the body's `error` message (duplicate name: include the existing product's ID and name), 401/403 an authorization error, 404 not found, 5xx a generic message with details logged.

## Risks / Trade-offs

- **Bridge depends on private upstream helpers** → a sync that renames one fails at compile time, in one file.
- **A handler prints or behaves differently from today's tool** → task 1.1 flags this per tool before conversion.

## Migration Plan

Map tools, build invocation and bridge, convert tools, then audit the upstream diff and in one step restore upstream files and delete `shared.go`. Rollback: revert the branch.

## Appendix: Tool map (task 1.1)

Every tool in `internal/mcp/mcp.go`, its route or bridge function, and where the route differs from today's tool. "Envelope" means the route wraps the result (`{"product":…}`) where today's tool returns the bare object; the tool re-shapes after decoding. All mutating tools keep their tool-layer `checkDemoMode` guard (REST routes have none). Creates return 201, which `invoke` treats as success.

### Read tools

| Tool | Route / bridge | Differences from today |
|---|---|---|
| `list_products` | `GET /api/products` (q, status, category_id, location_id, sort) | None: handler delegates to the same shared `ListProducts`; body shape identical. Converted first (task 2.3). |
| `search_products` | `GET /api/products?q=…&status=all` | None, same as `list_products` with `status=all`. |
| `get_product` | `GET /api/products/{id}` | Route returns a superset: adds `price_history`, `recent_consumed`, `category_custom_fields`, and populates detail-level `custom_fields`/`sensitive_fields_set` on product/variants/items (today: variants/items have empty `custom_fields`). Clean 404 `product not found` instead of today's wrapped raw `sql.ErrNoRows`. Tool projects down to `{product, variants, items}`. |
| `list_categories` | `GET /api/categories` | None: body `{"categories":[…]}` identical. |
| `list_locations` | `GET /api/locations?q=…` | Param rename only: tool input `query` → route `q`. Body identical. |
| `get_category` | `GET /api/categories/{id}` **plus** `GET /api/categories/{id}/fields` | Route alone returns only the `Category` (no custom-field definitions); effective/inherited fields come from the `/fields` route (`{"fields":[…]}`, upstream code returning `effectiveCategoryFields`). Tool calls both and merges into `{category, custom_fields}`. |
| `get_location` | `GET /api/locations/{id}` | None: body `{"location","items"}` identical (items in-stock only, as today). |
| `get_summary` | `GET /api/summary` | None: same four keys as `SummaryResult`. |
| `list_shopping_list` | `GET /api/shopping-list` | None: body `{"items":[…]}` identical (handler currently delegates to shared `ListShoppingList`). |
| `list_items` | bridge `ListItems` (decision: keep behavior) | `GET /api/items` returns the narrower `integrationItem` projection upstream too (verified by the task-4.1 audit): no `price_cents`/`purchased_on_date`/store fields, `due_on_date` nulled for `disable_due_date` products, resolved `custom_fields`, 400 on invalid status/ids, different ORDER BY. Per the task-3.1 decision the tool keeps a bridge function replicating today's exact output rather than accepting the breaking shape change. |

### Create tools

| Tool | Route / bridge | Differences from today |
|---|---|---|
| `create_product` | `POST /api/products` | Envelope `{"product"}` + 201 vs bare `*Product`. Route body `ProductInput` is a superset (also accepts `disable_due_date`, `calculated_due_days`; MCP input lacks them). Same validation (shared `CreateProduct`), same duplicate-name 409 with `existing_product` (reformatted identically by `mapRouteError`). |
| `create_category` | `POST /api/categories` | Envelope `{"category"}` + 201. Route also accepts `default_location_id` (MCP input lacks it). Same validation. |
| `create_location` | `POST /api/locations` | Envelope `{"location"}` + 201. Same validation. |
| `create_variant` | `POST /api/products/{id}/variants` | `product_id` moves from body to path. Envelope `{"variant"}` + 201. Same validation. |
| `create_barcode` | `POST /api/variants/{id}/barcodes` | `variant_id` moves from body to path. Envelope `{"barcode"}` + 201. Same validation, same 409 `barcode already exists`. |
| `create_items` | `POST /api/items` with `label_print_mode:"none"` | Route prints unless disabled; `"none"` yields no print jobs and null `pdf_urls`. Response adds `print_warnings`/`pdf_urls` keys (null) and 201; tool keeps returning `{"items":[…]}`. Same validation and side effects (shared `CreateItems`). |
| `purchase_item` | `POST /api/items` with `label_print_mode:"none"` | Today's shared `PurchaseItem` 422s on a non-existent positive `location_id` (`location_id does not exist`) before delegating to `CreateItems`; `POST /api/items` does **not** validate location existence. The tool keeps that pre-check via `GET /api/locations/{id}`, mapped back to today's message. Prints disabled via `"none"`. |

### Update tools (read-merge-write; routes are full-replace)

| Tool | Route / bridge | Differences from today |
|---|---|---|
| `update_product` | `GET /api/products/{id}` → `overlayPatch` → `PATCH /api/products/{id}` | PATCH is full-replace, so the read-merge-write stays. GET returns the superset (project to `product`). Envelope `{"product"}` vs bare `*Product`. Duplicate-name 409 only when the name changed, as today. |
| `update_category` | `GET /api/categories/{id}` → `overlayPatch` → `PATCH /api/categories/{id}` | PATCH full-replace for name/parent; `default_location_id` is tri-state (absent = untouched) and the MCP schema never sends it. Envelope `{"category"}`. |
| `update_location` | `GET /api/locations/{id}` → `overlayPatch` → `PATCH /api/locations/{id}` | PATCH full-replace incl. `is_freezer` (omitted → false), so the merge must send the loaded values. Envelope `{"location"}`. |
| `update_variant` | bridge `GetVariant` (no `GET /api/variants/{id}` route) → `overlayPatch` → `PATCH /api/variants/{id}` | Tool keeps its blank-name rejection (route does not reject). PATCH returns `{"ok":true}`; tool keeps returning `{"updated":true,"id":…}`. Variant `barcodes` in the PATCH body are ignored by the route, as today. |
| `update_item` | `PATCH /api/items/{id}` with the raw patch map | None: handler is a thin wrapper over the same shared `UpdateItem` (deletes the `id` key, explicit null clears). Body `{"item":…}` identical. |

### Delete tools

| Tool | Route / bridge | Differences from today |
|---|---|---|
| `delete_product` | `DELETE /api/products/{id}` | Route returns `{"ok":true}`; tool keeps returning `{"deleted":true,"id":…}`. Same 404/500 mapping. |
| `delete_category` | `DELETE /api/categories/{id}` | None: both return `{"ok":true}`; same 409 `category is in use by products`. |
| `delete_location` | `DELETE /api/locations/{id}` | None: both return `{"ok":true}`; same 409 `location is in use by products`. |
| `delete_variant` | `DELETE /api/variants/{id}` | Route `{"ok":true}`; tool keeps `{"deleted":true,"id":…}`. |
| `delete_barcode` | `DELETE /api/barcodes/{id}` | Route `{"ok":true}`; tool keeps `{"deleted":true,"id":…}`. |
| `delete_item` | `DELETE /api/items/{id}` | Route `{"ok":true}`; tool keeps `{"deleted":true,"id":…}`. |

### Consume tools

| Tool | Route / bridge | Differences from today |
|---|---|---|
| `consume_item` | `POST /api/items/{id}/consume` with `{"reason":…}` | Response identical (`{item, previous, already_consumed}`). Reason validation moves to the route: today an invalid reason surfaces as a hidden internal error (plain error from shared), via the route it is 422 `invalid reason`. |
| `consume_next_item` | `POST /api/products/{id}/consume-next` with `{"reason":…}` | Response identical (`{item, previous}`). Tool keeps `normalizeConsumeReason` for today's error message. The consume-next retry fix lives in shared code today and must be re-applied to `items.go` at task 4.2 (design decision 4). |
| `consume_all_items` | `POST /api/products/{id}/consume-all` with `{"reason":…}` | Response identical (`{items, consumed_count}`). Tool keeps `normalizeConsumeReason`. |

### Stock tools (no-print bridge)

| Tool | Route / bridge | Differences from today |
|---|---|---|
| `open_item` | bridge `OpenItem` (moved from the shared layer, verbatim) | `POST /api/items/{id}/open` prints on `per_item` + due-date change with **no request opt-out**, so the route cannot be used. The former shared `OpenItem` never printed and matches today's tool semantics exactly (404, already-opened early return, 409 on consumed items, due-date recalculation without a `DisableDueDate` check); it moved to the bridge file unchanged. Building on `openUnopenedItem` instead would skip the recalculation for `disable_due_date` products and lack the consumed-item 409. |
| `transfer_item` | bridge `TransferItem` (moved from the shared layer, verbatim) | `POST /api/items/{id}/transfer` prints (no opt-out) and 400s on `location_id ≤ 0` where today returns 404 `item or location not found`. The former shared `TransferItem` (transferSingleItem + 404 mapping + `publishInventoryChanged`) matches today's tool semantics exactly, including the 409 consumed-item fix; it moved to the bridge file unchanged. |

### Shopping list tools

| Tool | Route / bridge | Differences from today |
|---|---|---|
| `list_shopping_list` | `GET /api/shopping-list` | None (see read tools). |
| `add_to_shopping_list` | `POST /api/shopping-list` with `{"product_id","quantity"}` | Route returns `{"item":…,"created":false}` (201 + `created:true` only in name-mode creation, which the tool never triggers); tool ignores `created` and keeps returning `{"item":…}`. Same 404/422 messages for product_id mode. |
| `remove_from_shopping_list` | `DELETE /api/shopping-list/{productId}` | `{id}` is the **product ID**. Route returns `{"ok":true,"still_on_list","reason"}`; tool drops `ok` and keeps returning `{still_on_list, reason}`. Same 404. |
