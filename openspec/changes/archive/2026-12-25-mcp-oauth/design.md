# Design: OAuth for the MCP Server

## Context

- `/mcp` is wrapped in `requireAuthMiddleware`, the same as `/api/`. MCP tools call REST routes in-process with the request context.
- Web login already covers local passwords and OIDC, including forced OIDC, auto-provisioning and admin group sync.
- `auth.IsAPITokenAuth` marks API token requests. Routes use it to withhold sensitive custom field values and to refuse changes to field definitions.
- SQLite runs with one open connection.

See proposal.md for motivation. The protocol reference is the MCP authorization specification, revision 2026-07-28.

The first clients to support:

- claude.ai custom connectors, with "Your own OAuth client" ([help article](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp))
- Home Assistant's `mcp` integration, with application credentials (read from the development branch on 2026-12-24)

Claude Code also takes a client ID and secret (`--client-id`, `--client-secret`, `--callback-port`).

## Goals / Non-Goals

**Goals:**
- A user connects an MCP client with the MCP URL, a client ID and a secret
- Works with any identity provider that works for web login today, and with local accounts
- No configuration needed at the identity provider

**Non-Goals:**
- Dynamic Client Registration and Client ID Metadata Documents
- OAuth for `/api/`
- Accepting tokens issued by an external provider
- Scopes per tool
- Home Assistant add-on mode and demo mode

## Decisions

### 1. itemized issues its own tokens

itemized is both resource server and authorization server. The identity provider only signs people in.

*Rejected:* validating provider tokens with a client registered at the provider (token format, per-application issuers and pairwise `sub` values differ per provider, and local accounts could not use it).

### 2. Library: authelia.com/provider/oauth2 v0.4.8

It covers PKCE, refresh rotation with a grace period, revocation, RFC 8707, RFC 8414, RFC 9207 and RFC 9728, and leaves storage, login and consent to us. Start from its OAuth 2.1 profile and run `ValidateOAuth21Profile` in a test.

Risks: it is v0.x with effectively one maintainer and requires Go 1.27. The Go vulnerability database listed no entry for this module on 2026-12-24. Keep all imports in `internal/oauth/` so a replacement stays local.

*Rejected:* `zitadel/oidc` (a full OpenID provider with signing keys, and its authorization code flow does not carry the resource indicator), `ory/fosite` (no commits since July 2025), `giantswarm/mcp-oauth` (built around an upstream provider, no SQLite store, heavy dependencies).

### 3. Opt-in, with a fixed issuer

`MCP_OAUTH_ENABLED=true` is read at startup and registers the routes. Without it they don't exist and `/mcp` behaves as today.

The Base URL is evaluated on every request, because an admin can change the stored setting while the server runs. Only a configured value counts (`BASE_URL` or the setting), never one derived from request headers. Without an `https` value the OAuth routes answer 404, `/mcp` sends no challenge and rejects OAuth tokens, and the system logs why. No restart is needed once one is saved. The provider instance is cached per Base URL.

Each grant records the issuer it was made for. A grant whose issuer differs from the current one is rejected for access and refresh, so changing the Base URL means authorizing again.

### 4. Endpoints

Relative to the Base URL:

- `/.well-known/oauth-protected-resource/mcp`
- `/.well-known/oauth-authorization-server`
- `/oauth/authorize`, `/oauth/token`, `/oauth/revoke`

The metadata lists `client_secret_post` and `client_secret_basic`, and no registration endpoint. Home Assistant sends the secret in the body.

With a subpath, RFC 8414 and RFC 9728 put the well-known segment before the subpath, at the host root (`/.well-known/oauth-authorization-server/itemized`). itemized serves those forms too, and the docs say the reverse proxy must forward them.

A 401 from `/mcp` carries `WWW-Authenticate: Bearer resource_metadata="...", scope="mcp"`.

### 5. Clients are created by hand

A signed-in user creates a client in Settings with a name and one or more redirect URIs. itemized generates the ID and secret and shows the secret once. Only a hash is stored. Managing clients needs a web session, not an API or OAuth token.

A client belongs to its creator, and only the creator can approve it. Otherwise someone could create a client, have an admin approve it and receive admin tokens. A shared connector on a Claude Team plan therefore only works for the person who created the client.

Settings offers these redirect URIs as presets:

- claude.ai: `https://claude.ai/api/mcp/auth_callback`
- Home Assistant: `https://my.home-assistant.io/redirect/oauth`
- Claude Code: `http://localhost:<port>/callback`

A redirect URI must be `https`, or `http` on a loopback address. So a Home Assistant instance without the My Home Assistant integration needs to be reachable over `https`.

### 6. Consent in the web app

`/oauth/authorize` validates the request and redirects to `/oauth/consent` with the same query. The existing login screen handles signed-out users. The page shows the client name, the redirect host and the signed-in user, with a warning for loopback redirects.

Approval is a `POST` that carries the query, which is validated again. It requires a session cookie and a same-origin request. Consent is asked on every authorization. Nothing is stored before approval.

### 7. Tokens

- One scope, `mcp`. PKCE `S256` is required, also with a secret.
- Tokens are opaque HMAC tokens with the prefix `ito_` (`ito_at_`, `ito_rt_`, `ito_ac_`), which must not start with the API token prefix `itm_`. Only signatures are stored. The HMAC secret is generated once and kept in its own table, not in `settings`.
- Every grant is bound to `<Base URL>/mcp`, whether or not the client sends `resource`. Another resource is refused.
- Access tokens last 1 hour. Refresh tokens rotate and are issued without `offline_access`.
- A refresh token expires after 30 days without use. There is no limit from consent, so Home Assistant keeps working unattended.
- A rotated refresh token stays usable for 30 seconds, for concurrent or retried requests. Using it after that revokes the grant.
- The token endpoint is rate limited per IP.

### 8. Authentication on /mcp

Bearer tokens starting with `ito_at_` are looked up as OAuth access tokens. Everything else, including `itm_` tokens, bearer session tokens and cookies, takes the current path. A valid one loads the user from the database (so role changes apply at once) and sets both `WithAuth` and `WithAPITokenAuth(true)`. The latter keeps sensitive custom fields hidden. `/api/` rejects OAuth tokens.

### 9. Revocation

A user deletes their clients in Settings. An admin can delete any user's under Users & SSO, without deleting the account. Deleting a client removes its tokens. A password change (`Service.UpdateAccount` with a new password) or reset (`Service.ResetPassword`) removes a user's tokens in the same transaction and keeps the clients. Deleting a user removes both. Logout does not revoke.

### 10. Storage

A new migration adds tables for clients, codes, PKCE requests, tokens and the secret. Rows belonging to a user cascade on delete. With one SQLite connection, the store must implement the library's `Transactional` interface and run every query inside an open transaction on that transaction, or it deadlocks.

### 11. What the library needs from us

A spike against v0.4.8 (2026-12-24, `spike/`) ran the flow in memory with a manual confidential client: both secret methods, PKCE, resource binding, refresh, the grace period, reuse after it and redirect checks.

- A loopback redirect matches on any port, including `localhost`.
- A request without `resource` is granted none. We grant the MCP resource ourselves.
- `http` loopback redirects are refused unless the client reports application type `native`. Clients with a loopback redirect need that type.

## Risks

- A flaw here exposes a household's inventory to the internet. The feature is opt-in, and `/security-review` is part of verification.
- Without a limit from consent, a client in use keeps access indefinitely. Removing someone at the identity provider does not reach it. An admin has to delete the client, reset the password or delete the user.

## Open Questions

Checked by task 1.2 against the real clients:

- Do claude.ai and the released Home Assistant version complete the flow over the network?
- Do they accept these metadata documents and refresh as expected?
