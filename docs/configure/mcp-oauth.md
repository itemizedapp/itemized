---
title: OAuth for MCP clients
summary: Connect claude.ai, Home Assistant, and Claude Code to itemized with OAuth 2.1 and PKCE.
audience: user
entry_point: configure
order: 9
capabilities:
  - mcp-server
  - mcp-oauth
  - user-auth
screens:
  - settings/oauth-clients
  - oauth-consent
---

![Settings page showing where integrations are configured](../assets/settings.png)

itemized can act as an OAuth 2.1 authorization server for its MCP endpoint. This lets clients that cannot accept a Personal API Token header connect with a client ID, secret, and browser authorization. OAuth is **off by default** and is available only in local authentication mode, not in demo mode or `AUTH_MODE=home_assistant`.

## Enable OAuth

Set `MCP_OAUTH_ENABLED=true` and configure a stable **HTTPS Base URL** in **Settings → General** or with `BASE_URL`. The Base URL must include any deployment subpath. The URL you give the MCP client must exactly match that Base URL plus `/mcp`; a different host, scheme, or subpath produces a different issuer and invalidates grants.

For example, with Base URL `https://home.example.com/itemized`, the MCP URL is `https://home.example.com/itemized/mcp`.

## Create a client

1. Open **Settings → OAuth Clients** and enter a name.
2. Enter one or more redirect URIs, one per line, or use a preset:
   - **claude.ai:** `https://claude.ai/api/mcp/auth_callback`
   - **Home Assistant:** `https://my.home-assistant.io/redirect/oauth`
   - **Claude Code:** `http://localhost:<port>/callback` (choose the callback port).
3. Select **Create client**. Copy both the generated client ID and secret immediately. The secret is shown only once; itemized stores only its bcrypt hash.

Redirect URIs must use HTTPS. HTTP is accepted only for loopback addresses such as `localhost` and `127.0.0.1`. There is no dynamic client registration endpoint.

## Connect your client

### claude.ai

Create a custom remote MCP connector with **Your own OAuth client**. Use the exact MCP URL above, the generated client ID and secret, and the claude.ai callback preset. Complete the browser sign-in and consent prompt.

### Home Assistant

Add itemized as an MCP integration using the exact MCP URL and generated credentials. The My Home Assistant redirect preset requires the **My Home Assistant** integration. Without it, use an HTTPS redirect URI reachable by your Home Assistant instance instead. Home Assistant's add-on mode (`AUTH_MODE=home_assistant`) uses its own identity system and does not enable this OAuth server; use a regular local-mode deployment for OAuth.

### Claude Code

Register the remote HTTP server with the generated credentials and a loopback callback port, for example:

```bash
claude mcp add --transport http itemized https://home.example.com/itemized/mcp \
  --client-id ito_client_your_id --client-secret ito_secret_your_secret \
  --callback-port 3000
```

Use `http://localhost:3000/callback` as the registered redirect URI. Approve or deny the request in the browser. itemized requires PKCE with S256 and asks for consent on every authorization. If you are signed out, the existing local or OIDC login returns you to the same consent request. A loopback warning means the client will redirect back to a service on your device; approve only a connection you started.

## Subpath reverse proxies

Alongside the subpath URLs, itemized serves the host-root discovery forms required by OAuth metadata rules. For Base URL `https://home.example.com/itemized`, forward all of these to itemized without dropping the prefix:

- `/itemized/.well-known/oauth-authorization-server`
- `/.well-known/oauth-authorization-server/itemized`
- `/itemized/.well-known/oauth-protected-resource/mcp`
- `/.well-known/oauth-protected-resource/itemized/mcp`

Also forward `/itemized/oauth/*` and `/itemized/mcp`. If the proxy serves another application at the host root, add explicit routes for the two host-root well-known paths rather than forwarding every `/.well-known/` request.

## Revocation and security

Access tokens last one hour. Refresh tokens rotate and expire after 30 days without use. Deleting a client revokes its grants; admins can delete any user's client under **Settings → Users & SSO** without deleting the account. Changing or resetting a password revokes that user's OAuth grants but keeps clients registered. Logging out does not revoke OAuth grants.

OAuth callers receive the same sensitive-custom-field restrictions as Personal API Tokens. Existing session cookies and `itm_...` tokens continue to work. See [MCP server](mcp-server.md) for the available tools and [Configuration reference](../self-hosting/configuration.md) for `MCP_OAUTH_ENABLED`.
