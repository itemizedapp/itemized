# Proposal: Extend MCP CRUD Tools

## Why

The MCP server (v1) exposes only 12 read-mostly tools. Users cannot create or edit products, variants, barcodes, categories, locations, or manage items beyond consume/purchase — forcing them to fall back to the REST API or web UI for any catalog management task. This change adds full CRUD coverage for these six domains to the MCP tool surface.

## What Changes

- Add `create_product`, `update_product`, `delete_product` MCP tools
- Add `create_variant`, `update_variant`, `delete_variant` MCP tools
- Add `create_barcode`, `delete_barcode` MCP tools
- Add `create_category`, `get_category`, `update_category`, `delete_category` MCP tools
- Add `create_location`, `get_location`, `update_location`, `delete_location` MCP tools
- Add `create_items`, `update_item`, `delete_item`, `open_item`, `transfer_item` MCP tools
- Add `consume_next_item`, `consume_all_items` MCP tools (product-level consumption)
- Extract shared business logic from HTTP handlers into `api.Server` methods (following the existing `shared.go` pattern) so both REST handlers and MCP tools call the same code
- All new mutating tools are disabled in demo mode (stricter than REST, which allows catalog writes there) and follow the same role-based access as REST
- `purchase_item` delegates to the new item creation logic, so it enforces required custom fields
- Fix a race where two concurrent "consume next" calls can consume the same item
- `get_category` also returns the category's custom field definitions (read-only)

## Capabilities

### New Capabilities

None — this extends an existing capability.

### Modified Capabilities

- `mcp-server`: Expand the tool surface requirement from "v1: core operations (10-15 tools)" to full CRUD coverage for products, variants, barcodes, categories, locations, and items. Update the demo mode requirement to cover all new mutating tools.

## Impact

- **Code**: `internal/mcp/mcp.go` (new tool registrations and handlers), `internal/api/shared.go` (new shared business logic functions), HTTP handlers in `internal/api/catalog.go` and `internal/api/items.go` (refactored to call shared functions)
- **APIs**: No REST API contract changes (the only behavior change is the consume-next race fix)
- **Docs**: `docs/configure/mcp-server.md`, generated help, `changelog.d` fragment
- **Tests**: `internal/mcp/mcp_test.go` (new test cases for all new tools)
- **Specs**: `openspec/specs/mcp-server/spec.md` (delta update)
