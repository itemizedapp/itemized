# mcp-server Specification

## Purpose

TBD Purpose. Update Purpose after archive.

## Requirements

### Requirement: MCP server endpoint with streamable HTTP transport
The system SHALL expose an MCP (Model Context Protocol) server at `/mcp` (joined to the resolved deployment prefix) using streamable HTTP transport. The endpoint SHALL be registered behind the existing authentication middleware. The MCP server SHALL call shared business logic functions in-process rather than proxying through HTTP endpoints.

#### Scenario: Authenticated client connects to MCP endpoint
- **WHEN** a client sends a streamable HTTP request to `/mcp` with a valid `Authorization: Bearer itm_...` header
- **THEN** the system establishes an MCP session and responds to JSON-RPC messages (initialize, tools/list, tools/call)

#### Scenario: Unauthenticated request to MCP endpoint is rejected
- **WHEN** a client sends a request to `/mcp` without a valid Bearer token or session cookie
- **THEN** the system rejects the request with HTTP 401

#### Scenario: MCP endpoint respects base path
- **WHEN** itemized is deployed under a subpath (e.g. `BASE_PATH=/itemized`) and a client connects to `/itemized/mcp`
- **THEN** the system serves the MCP endpoint at the subpath-joined route

### Requirement: API key authentication for MCP clients
MCP clients SHALL authenticate using Personal API Tokens (`itm_...`) via `Authorization: Bearer <token>` headers, validated by the existing `ValidateToken()` function. Tokens SHALL be stored as SHA-256 hashes, support optional expiration, track `last_used_at`, and enforce the owning user's role. No new token types or auth code paths SHALL be introduced.

#### Scenario: Valid API token authenticates MCP session
- **WHEN** a client connects to `/mcp` with `Authorization: Bearer itm_...` for a non-expired token
- **THEN** the system authenticates the request as the token's owning user and establishes the MCP session

#### Scenario: Expired or revoked token is rejected
- **WHEN** a client connects to `/mcp` with an expired or revoked `itm_...` token
- **THEN** the system rejects the request with HTTP 401

### Requirement: Role-based tool access enforcement
MCP tools SHALL enforce the same `admin`/`member` role checks as their REST API equivalents. Tools that map to admin-only REST endpoints SHALL return a JSON-RPC error when called by a member user. No per-token scopes SHALL be introduced in this change.

#### Scenario: Member user calls admin-only tool
- **WHEN** a member-role user calls an admin-only MCP tool (e.g. create_user, update_settings)
- **THEN** the system returns a JSON-RPC error (using the error code defined by the MCP SDK for authorization failures) and does not perform the operation

#### Scenario: Admin user calls admin-only tool
- **WHEN** an admin-role user calls an admin-only MCP tool
- **THEN** the system performs the operation and returns the result

#### Scenario: Member user calls member-allowed tool
- **WHEN** a member-role user calls a tool available to all authenticated users (e.g. list_products, consume_item, add_to_shopping_list)
- **THEN** the system performs the operation and returns the result

### Requirement: MCP tool surface (v1: core operations)
The MCP server SHALL expose a focused set of tools covering the most common inventory operations. The v1 tool surface SHALL be limited to approximately 10-15 tools to avoid overwhelming LLM context windows. Additional tools MAY be added in future changes.

The v1 tool set SHALL include:
- **Inventory (read)**: list_products, get_product, list_categories, list_locations, search_products
- **Stock (read/write)**: list_items, consume_item, purchase_item
- **Shopping**: list_shopping_list, add_to_shopping_list, remove_from_shopping_list
- **Summary**: get_summary

Tools SHALL call shared business logic functions extracted from HTTP handlers (see design decision 1). Browser-only authentication flows (login, logout, OIDC, pairing, token management), SSE events, binary image endpoints, label printing, store layouts, UPC/AI classification, settings management, notification management, and user administration SHALL NOT be included in v1.

#### Scenario: List tools returns available tools
- **WHEN** an authenticated client sends `tools/list` to the MCP endpoint
- **THEN** the system returns all tools available to the authenticated user's role, each with a name, description, and input schema

#### Scenario: Tool call executes shared business logic
- **WHEN** an authenticated client sends `tools/call` with a valid tool name and arguments
- **THEN** the system executes the corresponding shared business logic function in-process and returns the result as MCP tool output

#### Scenario: Unknown tool name returns error
- **WHEN** a client sends `tools/call` with an unrecognized tool name
- **THEN** the system returns a JSON-RPC error with code -32602 (invalid params)

#### Scenario: Invalid tool arguments return error
- **WHEN** a client sends `tools/call` with arguments that fail schema validation
- **THEN** the system returns a JSON-RPC error with code -32602 (invalid params) describing the validation failure

### Requirement: Demo mode supports read-only MCP tools
In demo mode, the MCP endpoint SHALL auto-authenticate as the demo user (same as REST endpoints via `requireAuthMiddleware`). Read-only MCP tools (list_products, get_product, list_categories, list_locations, search_products, list_items, list_shopping_list, get_summary) SHALL work normally. Mutating MCP tools (consume_item, purchase_item, add_to_shopping_list, remove_from_shopping_list) SHALL return a JSON-RPC error matching the demo mode behavior of their REST equivalents.

#### Scenario: Read-only MCP tool works in demo mode
- **WHEN** demo mode is active and a client calls `list_products` via MCP
- **THEN** the system returns the demo inventory data

#### Scenario: Mutating MCP tool is rejected in demo mode
- **WHEN** demo mode is active and a client calls `consume_item` via MCP
- **THEN** the system returns a JSON-RPC error indicating the operation is disabled in demo mode

### Requirement: Rate limiting on external-API MCP tools
MCP tools that call external APIs (UPC lookup, LLM classification) SHALL respect the same rate limits as their REST API equivalents. In demo mode, the demo-mode rate limiters SHALL apply.

#### Scenario: MCP UPC lookup respects rate limits
- **WHEN** a client calls a UPC-related MCP tool (if added in a future change) exceeding the rate limit
- **THEN** the system returns a JSON-RPC error indicating rate limiting

### Requirement: No auto-provisioning from MCP connections
The MCP server SHALL NOT create new user accounts from MCP connections. Authentication SHALL require an existing user account that was created via first-run setup, admin user creation, or browser-based OIDC linking.

#### Scenario: Valid token for existing user succeeds
- **WHEN** a client connects with a valid `itm_...` token owned by an existing user
- **THEN** the system authenticates and establishes the session normally

#### Scenario: MCP connection does not create users
- **WHEN** any MCP connection attempt is made
- **THEN** the system never inserts a new row into the `users` table as a side effect of MCP authentication
