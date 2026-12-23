# Proposal

## Why

Self-hosters want to interact with their itemized inventory through AI assistants (Claude, Vibe, etc.) — asking "what's expiring soon?", "add milk to my shopping list", or "how many eggs do I have?" — but today the only programmatic access is the REST API, which requires writing custom scripts. The Model Context Protocol (MCP) is the emerging standard for connecting AI assistants to external data sources and tools. Adding an MCP server to itemized lets users connect their AI assistant of choice with zero custom code, using the same Personal API Tokens they already create for Home Assistant and other integrations.

## What Changes

- **Shared Business Logic Extraction**: Extract business logic from HTTP handlers into shared functions that both REST handlers and MCP tools call. Handlers become thin wrappers. This is a prerequisite for the MCP server — without it, MCP tools would duplicate logic trapped inside HTTP handlers.
- **MCP Server (in-process)**: Add an MCP server inside the itemized Go binary, mounted at `/mcp` using streamable HTTP transport. The server calls shared business logic functions directly (in-process, no HTTP hop), built on the official `modelcontextprotocol/go-sdk`.
- **API Key Authentication**: MCP clients authenticate with `Authorization: Bearer itm_...` Personal API Tokens — the same tokens already used for REST API access. The existing `ValidateToken()` function handles validation, expiry, `last_used_at` tracking, and role resolution with zero new auth code.
- **Role-Based Tool Access**: MCP tools enforce the same `admin`/`member` role checks as REST endpoints. No per-token scopes in v1 — tokens inherit the owning user's role.
- **Focused v1 Tool Surface**: ~10-15 core tools covering the most common operations: list/search products, categories, locations, items; consume and purchase items; manage shopping list; get inventory summary. Additional tools (labels, stores, UPC, settings, admin) deferred to future changes to avoid overwhelming LLM context windows.
- **Demo Mode Support**: Read-only MCP tools work in demo mode (auto-authenticated as demo user, same as REST). Mutating tools return JSON-RPC errors, matching REST endpoint behavior.
- **No Auto-Provisioning**: MCP access requires an existing, linked user account. The server will not create new users from MCP connections.

## Capabilities

### New Capabilities

- `mcp-server`: Add an MCP server at `/mcp` with streamable HTTP transport, API key authentication via Personal API Tokens, role-based tool access, and a focused v1 tool surface (~10-15 core tools).

### Modified Capabilities

- `user-auth`: MCP endpoint accepts `itm_...` Bearer tokens via the existing `ValidateToken()` path. No changes to token creation, storage, or validation logic.

## Impact

- **API handlers (`internal/api/`)**: Extract business logic from ~11 handlers into shared functions. Handlers become thin wrappers. Existing tests must continue passing.
- **New package (`internal/mcp/`)**: MCP server implementation using `modelcontextprotocol/go-sdk`, tool definitions calling shared functions, role-based middleware, demo mode guards, and Go tests.
- **API (`internal/api/server.go`)**: Register `/mcp` route on the mux, behind `requireAuthMiddleware`, respecting `BASE_PATH`.
- **Dependencies (`go.mod`)**: Add `github.com/modelcontextprotocol/go-sdk`.
- **Documentation (`docs/`)**: New `docs/configure/mcp-server.md` with Claude Desktop and Vibe configuration examples, updated `docs/api.md`.
- **Changelog**: Fragment under `changelog.d/Added/add-mcp-server.md`.
