# Design: Extend MCP CRUD Tools

## Context

The MCP server (`internal/mcp/mcp.go`) currently registers 12 tools that call shared business logic methods on `api.Server` (defined in `internal/api/shared.go`). The pattern is established: HTTP handlers in `catalog.go` and `items.go` contain the full implementation, and `shared.go` extracts reusable functions that both REST handlers and MCP tools call in-process.

This change extends that pattern to cover full CRUD for products, variants, barcodes, categories, locations, and items — domains where the REST API already has complete endpoints but MCP has no coverage.

## Goals / Non-Goals

**Goals:**
- Extract shared business logic from HTTP handlers into `api.Server` methods following the existing `shared.go` pattern
- Register new MCP tools that call these shared methods
- Ensure all new tools apply the same role checks and validation as REST equivalents, and are blocked in demo mode
- Refactor existing HTTP handlers to delegate to the new shared methods (no behavior change)

**Non-Goals:**
- Shopping mode (`/api/shopping/*`), store layouts, UPC/LLM, workflows, notifications, settings, user admin, printers — these remain REST-only
- Category custom field definition management (interactive-only per existing spec)
- Label printing, binary image endpoints, SSE events
- Any REST API contract changes — routes, bodies and status codes stay identical
- Label printing from MCP

## Decisions

### Decision 1: Extract shared logic into `shared.go`, not a new file

**Chosen:** Add new shared methods to `internal/api/shared.go` alongside existing ones.

**Rationale:** The file already serves as the canonical location for shared business logic. Adding ~20 new methods keeps everything in one place and follows the established convention. Creating a new file (e.g., `shared_catalog.go`) would fragment the pattern.

**Alternative considered:** Separate files per domain (`shared_products.go`, `shared_items.go`, etc.) — rejected as unnecessary fragmentation for ~20 methods.

### Decision 2: HTTP handlers delegate to shared methods

**Chosen:** Refactor existing HTTP handlers (`handleCreateProduct`, `handleUpdateProduct`, etc.) to call the new shared methods, keeping only HTTP-specific concerns (decodeJSON, writeJSON, writeError) in the handler.

**Rationale:** This ensures REST and MCP always behave identically. If logic lives only in the handler and MCP calls a separate copy, they will drift. The existing `ConsumeItem` method in `shared.go` already demonstrates this pattern — `handleConsumeItem` is a thin wrapper.

**Alternative considered:** Leave HTTP handlers as-is and write separate MCP-only implementations — rejected because it duplicates logic and guarantees drift.

### Decision 3: Input names mirror REST request bodies

**Chosen:** MCP tool inputs use the same field names and types as the REST request bodies.

**Rationale:** Keeps validation logic identical and avoids a translation layer.

### Decision 4: Partial update semantics for update tools

**Chosen:** All `update_*` tools change only the fields sent; `null` clears a nullable field. This is an MCP behavior: of the REST handlers, only `PATCH /api/items/{id}` is partial. The product, variant, category and location handlers replace every field.

- The shared `Update*` methods for product, variant, category and location keep full-replace semantics, so REST is unchanged. The MCP handler loads the current record, overlays the sent fields, and passes the full record on. `custom_fields` is passed only as sent, never copied from the current record.
- `UpdateItem` takes the patch map, as `handleUpdateItem` does today. The `id` argument is removed from the map first.
- Update tools take `map[string]any` arguments, because a Go pointer field cannot tell an omitted field from an explicit `null`. Each declares an explicit `InputSchema` (typed properties, nullable where clearable, `additionalProperties: false`).
- `update_variant` rejects a blank `name` in the MCP handler.

### Decision 5: Demo mode check via existing `checkDemoMode` helper

**Chosen:** All new mutating tools call `d.checkDemoMode(toolName)` before executing, same as existing mutating tools.

**Rationale:** The helper already exists and is used by `consume_item`, `purchase_item`, `add_to_shopping_list`, `remove_from_shopping_list`. Consistency is free.

### Decision 6: Event publishing stays in shared methods

**Chosen:** Shared methods call `s.publishInventoryChanged()` (and `s.publishShoppingChanged()` where applicable) before returning, same as current HTTP handlers do.

**Rationale:** MCP tool calls must trigger the same SSE events as REST calls so connected web clients stay in sync. Moving event publishing into the shared method ensures both paths publish.

### Decision 7: Typed errors from shared methods

**Chosen:** Shared methods return an `apiError{Status, Message, ExistingProduct}` for expected failures (400, 404, 409, 422) and a plain error for internal ones. REST handlers map these to today's status codes and bodies, and keep `writeInternalError` for the rest. MCP returns the message (plus the existing product's ID and name on a duplicate) and hides internal error details.

**Rationale:** Without this, moving logic out of the handlers loses the status codes.

### Decision 8: Label printing stays in the HTTP handlers

**Chosen:** `CreateItems`, `OpenItem` and `TransferItem` return the product and items (and previous item); the handlers do the printing and PDF URLs, which need the `*http.Request`. MCP tools do not print.

### Decision 9: One item creation path

**Chosen:** `PurchaseItem` delegates to `CreateItems`, so `purchase_item` enforces required custom fields. It gains an optional `custom_fields` argument so those products can still be purchased.

### Decision 10: Custom field definitions are readable

**Chosen:** `get_category` also returns the category's effective custom field definitions (including inherited ones), so clients know which keys are required. Managing definitions stays interactive-only.

## Risks / Trade-offs

- **[Large diff in catalog.go/items.go]** Refactoring ~15 HTTP handlers to delegate → Mitigation: handlers become thin wrappers; behavior is preserved by calling the same code moved into shared methods. Tests for REST endpoints validate no regression.
- **[MCP tool count grows from 12 to 35]** More tools in LLM context → Mitigation: This is expected and requested. The v1 limit of 10-15 was explicitly described as expandable. Tool descriptions are concise.
- **[Custom fields complexity]** Products, variants, and items support custom fields with validation → Mitigation: Shared methods reuse the existing `prepareCustomFieldOps` and `validateRequiredCustomFields` functions. MCP input types include `custom_fields` as `map[string]any`.
- **[Transaction handling]** Several operations use DB transactions → Mitigation: Shared methods own the transaction lifecycle, same as current handlers do. The `sqlExecer` interface already supports both `*sql.DB` and `*sql.Tx`.

## Migration Plan

No migration needed. This is additive — new MCP tools and internal refactoring. The REST API contract is unchanged. Deploy normally; rollback is a standard revert.
