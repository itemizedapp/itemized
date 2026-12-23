# Tasks

## 1. Foundation: Shared Logic Extraction & MCP Server Setup

- [x] 1.1 Extract business logic from HTTP handlers into shared functions for the v1 tool set. Target handlers: `handleListProducts`, `handleGetProduct`, `handleListCategories`, `handleListLocations`, `handleListItems`, `handleConsumeItem` (or equivalent), `handlePurchaseItem` (or equivalent), `handleListShoppingList`, `handleAddShoppingListProduct`, `handleRemoveShoppingListProduct`, `handleSummary`. Each extracted function takes `(ctx, params)` and returns `(result, error)` — no HTTP types. Handlers become thin wrappers. Verify existing handler tests still pass (`go test ./internal/api/...`).
- [x] 1.2 Add `github.com/modelcontextprotocol/go-sdk` to `go.mod`, create `internal/mcp/` package with server initialization, streamable HTTP transport handler, and tool registration framework. Register `/mcp` route in `internal/api/server.go` behind `requireAuthMiddleware`, respecting `BASE_PATH`. Verify with `go test ./internal/mcp/... ./internal/api/...` covering route registration, auth middleware integration, and subpath behavior.

## 2. Inventory Read Tools

- [x] 2.1 Implement `list_products`, `get_product`, `list_categories`, `list_locations`, `search_products` in `internal/mcp/tools_inventory.go`. Each tool calls the shared functions extracted in task 1.1. Verify with Go tests covering happy path, empty results, and error propagation (`go test ./internal/mcp/...`).

## 3. Stock & Shopping Tools

- [x] 3.1 Implement `list_items`, `consume_item`, `purchase_item` in `internal/mcp/tools_stock.go`. Tools call shared functions from task 1.1. Mutating tools check demo mode and return a JSON-RPC error when active. Verify with Go tests (`go test ./internal/mcp/...`).
- [x] 3.2 Implement `list_shopping_list`, `add_to_shopping_list`, `remove_from_shopping_list` in `internal/mcp/tools_shopping.go`. Tools call shared functions from task 1.1. Mutating tools check demo mode. Verify with Go tests (`go test ./internal/mcp/...`).

## 4. Summary Tool & Role Enforcement

- [x] 4.1 Implement `get_summary` in `internal/mcp/tools_summary.go`, calling the shared summary function from task 1.1. Verify with Go tests (`go test ./internal/mcp/...`).
- [x] 4.2 Add role enforcement middleware for MCP tools. Admin-only tools (none in v1, but framework must support it) check `u.IsAdmin()` and return the SDK-defined JSON-RPC error code for authorization failures. Verify with Go tests covering member-denied and admin-allowed paths (`go test ./internal/mcp/...`).

## 5. Demo Mode Behavior

- [x] 5.1 Verify read-only MCP tools work in demo mode (auto-authenticated as demo user via `requireAuthMiddleware`). Verify mutating MCP tools return JSON-RPC errors in demo mode. Add Go tests covering both paths (`go test ./internal/mcp/...`).

## 6. Documentation & Changelog

- [x] 6.1 Author `docs/configure/mcp-server.md` covering MCP server overview, Personal API Token setup, Claude Desktop configuration (streamable HTTP URL + Bearer token), Vibe configuration, example conversations, and the v1 tool list. Update `docs/api.md` to reference the MCP endpoint. Rebuild docs (`make docs-build`) and verify `make docs-check` passes.
- [x] 6.2 Add changelog fragment `changelog.d/Added/add-mcp-server.md` following `.agents/rules/changelog.md`.

## 7. Verification

- [x] 7.1 Run `go test ./...`, `go vet ./...`, `gopls check` on Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), `make docs-build`, and `make build` (rebuilding `web/dist` and the `itemized` binary). Fix all reported failures or diagnostics.
