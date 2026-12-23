# Design

## Context

See `proposal.md` for motivation and scope.

Current architecture constraints:
- `internal/auth/auth.go` validates both session cookies and `Authorization: Bearer <token>` via `RequireAuth` → `Service.ValidateToken(ctx, rawToken)`. Personal API Tokens (`itm_...` prefix) are resolved by `validateAPIToken()` — SHA-256 hash lookup, expiry check, throttled `last_used_at` update.
- `internal/api/server.go` registers all routes on a `http.ServeMux`. Authenticated routes sit behind `requireAuthMiddleware(authed)`. Admin routes use `adminOnly()` wrapper.
- **Business logic lives inside HTTP handlers**, not in a separate service layer. Functions like `handleListProducts` (`internal/api/catalog.go:988`) mix URL query parsing, filtering, counting, and response writing. Some helpers are reusable (e.g. `loadProducts` at `catalog.go:667` takes `ctx` and `searchQuery`), but much handler logic is not directly callable without HTTP types.
- Demo mode (`requireAuthMiddleware` at `server.go:336`) auto-authenticates as the demo user, then individual handlers decide whether to allow or reject. Read-only endpoints work; mutating endpoints reject with 403.
- The project uses Go 1.26 with minimal dependencies. `go.mod` currently has 8 direct dependencies.
- `BASE_PATH` support means itemized can be served under a subpath (e.g. `/itemized`). The MCP endpoint must respect this.

## Goals / Non-Goals

**Goals:**
- Expose core itemized inventory operations as MCP tools over streamable HTTP at `/mcp`.
- Authenticate MCP clients using existing Personal API Tokens (`itm_...`) with zero new auth code.
- Enforce admin/member role checks on MCP tools, matching REST API behavior.
- Use the official `modelcontextprotocol/go-sdk` for protocol compliance and future OAuth support.
- Extract shared business logic from HTTP handlers so both REST handlers and MCP tools call the same functions.

**Non-Goals:**
- OAuth/OIDC authentication for MCP clients (deferred to a follow-up change; requires Authentik public client + token introspection).
- Per-token permission scopes (tokens inherit the owning user's role; keeping it simple avoids scope-matrix complexity).
- Auto-provisioning users from MCP connections (users must already exist and be linked).
- MCP resources or prompts (tools only in v1).
- Stdio transport (streamable HTTP only; stdio makes sense for local CLI tools, not self-hosted web apps).
- Full REST API parity in v1 (limited to ~10-15 core tools; additional tools in future changes).
- Label printing, store layouts, UPC/AI classification, settings management, notification management, and user administration via MCP in v1.

## Decisions

### 1. Extract Shared Business Logic First, Then Build MCP Tools On Top
- **Choice**: Before implementing any MCP tools, extract business logic from HTTP handlers into shared functions that both REST handlers and MCP tools call. Handlers become thin wrappers (parse HTTP → call shared function → write HTTP response). MCP tool handlers call the same shared functions.
- **Why**: Business logic currently lives inside HTTP handlers (e.g. `handleListProducts` at `catalog.go:988` mixes query parsing, filtering, and counting). MCP tools cannot call these handlers directly — they need `http.ResponseWriter` and `*http.Request`. Without extraction, every MCP tool would duplicate logic, and the two copies would drift. Some helpers (`loadProducts` at `catalog.go:667`) are already reusable; the extraction task focuses on logic trapped inside handlers.
- **Scope**: Only extract logic needed for the v1 tool set (~10-15 tools). Do not refactor the entire codebase.

### 2. Streamable HTTP Transport at `/mcp`
- **Choice**: Mount the MCP server at `/mcp` using the SDK's streamable HTTP transport. Respects `BASE_PATH` for subpath deployments.
- **Why**: Streamable HTTP is the current MCP standard for remote servers. It works over the same port and TLS termination as the rest of itemized (Traefik in the user's setup). Stdio was considered but rejected — it's designed for local CLI tools, not self-hosted web services.

### 3. API Key Authentication via Existing `ValidateToken()`
- **Choice**: The `/mcp` endpoint sits behind the existing `requireAuthMiddleware`. MCP clients send `Authorization: Bearer itm_...` and `ValidateToken()` handles everything — hash lookup, expiry, `last_used_at`, role resolution.
- **Why**: Zero new auth code. Personal API Tokens already work on all `/api/*` endpoints; extending them to `/mcp` is free. Users already know how to create tokens from the Settings UI.
- **Rate limiting**: MCP tools that call external APIs (UPC lookup, LLM classification — deferred to post-v1) must respect the same rate limiters as their REST equivalents. The existing `DemoLLMLimiter` and `DemoUPCLimiter` patterns apply.
- **OAuth path (deferred)**: A follow-up change will add OIDC JWT validation for MCP clients authenticating via Authentik. This requires: (a) a separate Authentik provider with `client_type="public"` and localhost redirect URIs, (b) token introspection or JWT access tokens, (c) `.well-known/oauth-protected-resource` endpoint. The SDK's `auth` and `oauthex` packages provide primitives for this.

### 4. Official Go SDK: `modelcontextprotocol/go-sdk`
- **Choice**: Use `github.com/modelcontextprotocol/go-sdk`, the official SDK maintained by the Model Context Protocol org in collaboration with Google.
- **Why**: Official = spec-compliant and future-proof. The SDK already includes `auth`/`oauthex` packages for the OAuth path we'll add later. Actively maintained with regular releases and conformance test suite in CI. The main alternative (`mark3labs/mcp-go`) is mature but community-maintained.
- **Error codes**: Use whatever JSON-RPC error codes the SDK defines for authorization failures and invalid params. Do not invent custom codes.

### 5. Role-Based Tool Access (No Per-Token Scopes)
- **Choice**: MCP tools check the authenticated user's role (`admin`/`member`) exactly like REST endpoints do. No per-token scopes in v1.
- **Why**: Feature parity with the REST API out of the box. Zero schema changes to `api_tokens`. Users who need read-only access can be assigned the `member` role. Per-token scopes can be added later if demand emerges.
- **Enforcement**: Tool handlers receive the `*auth.User` from context and check `u.IsAdmin()` for admin-only operations, returning an MCP error using the SDK's defined error code.

### 6. Focused v1 Tool Surface (~10-15 Tools)
- **Choice**: Start with a focused set of core tools rather than full REST API parity. The v1 tool set:
  - **Inventory (read)**: `list_products`, `get_product`, `list_categories`, `list_locations`, `search_products`
  - **Stock (read/write)**: `list_items`, `consume_item`, `purchase_item`
  - **Shopping**: `list_shopping_list`, `add_to_shopping_list`, `remove_from_shopping_list`
  - **Summary**: `get_summary`
- **Why**: Every tool definition (name, description, input schema) is injected into the LLM's context on every conversation. 40+ tool schemas can consume tens of thousands of tokens before the user speaks. Starting with 10-15 core tools keeps context usage reasonable and delivers the most common use cases ("what's in my inventory?", "what's expiring?", "add milk to my list", "I used the last yogurt"). Additional tools (labels, stores, UPC, settings, admin) can be added in future changes based on demand.
- **Excluded from v1**: label printing, store layouts, UPC/AI classification, settings management, notification management, user administration, variants/barcodes management, product create/update/delete, category/location create/update/delete, cart operations, receipt matching, custom fields, onboarding.

### 7. Demo Mode: Read-Only Tools Work, Mutating Tools Rejected
- **Choice**: In demo mode, `requireAuthMiddleware` auto-authenticates as the demo user (same as REST). Read-only MCP tools work normally. Mutating MCP tools return a JSON-RPC error, matching the per-endpoint demo mode guards in REST handlers.
- **Why**: The existing pattern (`server.go:336-348`) auto-authenticates in demo mode and lets individual handlers decide. Read-only REST endpoints work in demo mode — blocking all MCP access would make the demo less useful for evaluation and contradict the established pattern.

### 8. No Auto-Provisioning
- **Choice**: MCP access requires an existing user account. The server will not create users from MCP connections.
- **Why**: Auto-provisioning from an AI assistant connection is a security risk. Users must be deliberately created by an admin or linked via browser OIDC login first.

## Risks / Trade-offs

- **SDK maturity**: The official Go SDK is relatively new compared to the TypeScript SDK. → Pin to a specific version, monitor for breaking changes, and contribute back any issues found.
- **Handler extraction effort**: Extracting business logic from handlers is mechanical but touches many files. → Limit extraction to only the logic needed for v1 tools. Do not refactor the entire codebase.
- **In-process coupling**: Tool handlers call shared functions directly, coupling the MCP layer to internal code structure. → Keep tool handlers thin; business logic stays in shared functions.
- **No OAuth in v1**: Users must manually create and paste API tokens. → Document the token creation flow clearly; OAuth is planned as a follow-up.
- **MCP protocol evolution**: The MCP spec is evolving rapidly (new protocol versions, deprecated features). → The SDK handles version negotiation; pin to a known-good version and update deliberately.
- **Tool surface growth**: Future changes may add more tools, increasing context usage. → Monitor total tool schema size; consider a "lite" profile if it becomes a problem.
