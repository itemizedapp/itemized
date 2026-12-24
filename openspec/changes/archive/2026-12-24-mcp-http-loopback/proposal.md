# Proposal: MCP In-Process Handler Invocation

## Why

The fork's MCP implementation extracted business logic from upstream's HTTP handlers into `internal/api/shared.go`, requiring modifications to 12 upstream-owned files. When upstream independently evolves those handlers, every sync produces deep semantic merge conflicts that must be manually resolved. This change decouples MCP from upstream's handler code by having MCP tools invoke the existing REST API handlers in-process, eliminating all modifications to upstream-owned files.

## What Changes

- MCP tools SHALL use upstream's REST route handlers in-process, after authentication (no network loopback)
- A new fork-owned file, `internal/api/mcp_bridge.go`, SHALL provide what REST cannot: reading a variant, inherited category fields, and open/transfer without printing
- `internal/api/shared.go` and its tests SHALL be deleted
- Upstream-owned handler files SHALL be restored, except for the named exceptions in design.md (MCP wiring and behaviour fixes)
- MCP tool behavior (names, schemas, roles, demo restrictions, partial updates, no label printing) SHALL remain unchanged

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-server`: The requirement that MCP tools "SHALL call shared business logic functions in-process rather than proxying through HTTP endpoints" is replaced — tools SHALL invoke REST API route handlers in-process. All other requirements (authentication, role enforcement, tool surface, demo mode, rate limiting, partial update semantics) remain unchanged.

## Impact

- **Code removed:** `internal/api/shared.go` (~1,900 lines) and its tests
- **Code added:** `internal/api/mcp_bridge.go`, `internal/mcp/invoke.go`
- **Future upstream syncs:** far fewer conflicts; a small set of named modifications remains
- **Breaking:** none for tool users
