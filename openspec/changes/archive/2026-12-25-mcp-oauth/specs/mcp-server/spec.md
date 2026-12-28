## MODIFIED Requirements

### Requirement: MCP server endpoint with streamable HTTP transport
The system SHALL expose an MCP (Model Context Protocol) server at `/mcp` (joined to the resolved deployment prefix) using streamable HTTP transport. The endpoint SHALL be registered behind the existing authentication middleware. The MCP server SHALL invoke REST API route handlers in-process with the authenticated context of the current request, rather than calling a separate business logic layer. The endpoint SHALL be stateless.

#### Scenario: Authenticated client connects to MCP endpoint
- **WHEN** a client sends a streamable HTTP request to `/mcp` with a valid `Authorization: Bearer itm_...` header
- **THEN** the system establishes an MCP session and responds to JSON-RPC messages (initialize, tools/list, tools/call)

#### Scenario: Each call runs as its caller
- **WHEN** a client sends a tool call
- **THEN** it runs as the user who authenticated that request, and no MCP session ID carries identity between requests

#### Scenario: Unauthenticated request to MCP endpoint is rejected
- **WHEN** a client sends a request to `/mcp` without a valid API token, OAuth access token or session cookie
- **THEN** the system rejects the request with HTTP 401, with a discovery challenge when OAuth is enabled

#### Scenario: MCP endpoint respects base path
- **WHEN** itemized is deployed under a subpath (e.g. `BASE_PATH=/itemized`) and a client connects to `/itemized/mcp`
- **THEN** the system serves the MCP endpoint at the subpath-joined route

### Requirement: API key authentication for MCP clients
MCP clients SHALL authenticate with a Personal API Token (`itm_...`), a web session, or, when OAuth is enabled, an OAuth access token issued by itemized. API tokens SHALL be validated by `ValidateToken()`, stored as SHA-256 hashes, support optional expiration, track `last_used_at` and enforce the owning user's role. OAuth requests SHALL enforce the user's current role and carry the same restrictions as API token requests.

#### Scenario: Valid API token authenticates MCP session
- **WHEN** a client connects to `/mcp` with `Authorization: Bearer itm_...` for a non-expired token
- **THEN** the system authenticates the request as the token's owning user and establishes the MCP session

#### Scenario: Expired or revoked token is rejected
- **WHEN** a client connects to `/mcp` with an expired or revoked `itm_...` token
- **THEN** the system rejects the request with HTTP 401

#### Scenario: Valid OAuth access token
- **WHEN** a client connects to `/mcp` with a valid OAuth access token
- **THEN** the call runs as the user who granted it

#### Scenario: OAuth caller and sensitive fields
- **WHEN** a tool call authenticated by OAuth reads an entity with sensitive custom fields
- **THEN** the values are withheld, as for API tokens

#### Scenario: OAuth token on the REST API
- **WHEN** an OAuth access token is sent to `/api/`
- **THEN** the system rejects it with HTTP 401
