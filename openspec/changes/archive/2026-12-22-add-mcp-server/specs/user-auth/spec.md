# Spec Delta

## MODIFIED Requirements

### Requirement: Personal API tokens for Bearer authentication
(Extends the existing requirement from the main `user-auth` spec.)

Personal API Tokens (`itm_...`) SHALL additionally be accepted as `Authorization: Bearer <token>` on the MCP endpoint at `/mcp`, using the same `ValidateToken()` validation path as `/api/*` endpoints. No changes to token creation, storage, hashing, expiration, or revocation logic are introduced by this change.

#### Scenario: API token authenticates MCP endpoint
- **WHEN** a client sends a request to `/mcp` with `Authorization: Bearer <itm_token>` for a non-expired token
- **THEN** the system authenticates the request as the owning user (enforcing that user's `admin`/`member` role) and serves the MCP request
