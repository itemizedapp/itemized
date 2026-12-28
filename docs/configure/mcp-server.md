---
title: MCP server
summary: Connect AI assistants (Claude, Vibe, etc.) to your itemized inventory using the Model Context Protocol.
audience: user
entry_point: configure
order: 8
capabilities:
  - mcp-server
  - user-auth
screens: []
---

![Settings page showing the API Tokens panel where Personal API Tokens are created](../assets/settings.png)

itemized includes a built-in **MCP (Model Context Protocol) server** that lets AI assistants—such as **Claude Desktop**, **Vibe**, and other MCP-compatible clients—interact with your inventory using natural language. Ask "what's expiring soon?", "add milk to my shopping list", or "how many eggs do I have?" without writing custom scripts.

For claude.ai, Home Assistant, or Claude Code connections that use OAuth, see [OAuth for MCP clients](mcp-oauth.md). OAuth is optional and disabled by default; the Personal API Token setup below continues to work.

## How it works

The MCP server runs inside the itemized binary and is mounted at `/mcp` using **streamable HTTP** transport. It accepts the same **Personal API Tokens** (`itm_...`) you already create for Home Assistant and other integrations, a valid session cookie, or—when enabled—an OAuth access token issued through the [OAuth setup guide](mcp-oauth.md).

```
AI assistant  ←→  MCP (streamable HTTP)  ←→  itemized /mcp  ←→  SQLite
```

## Setup

### 1. Create a Personal API Token

1. Open **Settings → API Tokens**.
2. Enter a descriptive name (for example, `Claude Desktop`).
3. Select **Create Token** and copy the `itm_...` value immediately.

### 2. Configure your AI assistant

#### Claude Desktop

Add itemized to your Claude Desktop configuration file
(`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "itemized": {
      "url": "https://itemized.example.com/mcp",
      "headers": {
        "Authorization": "Bearer itm_your_token_here"
      }
    }
  }
}
```

If itemized is served under a subpath (e.g. `BASE_PATH=/itemized`), use
`https://itemized.example.com/itemized/mcp` as the URL.

#### Vibe

Add itemized as an MCP server in your Vibe configuration:

```json
{
  "mcpServers": {
    "itemized": {
      "url": "https://itemized.example.com/mcp",
      "headers": {
        "Authorization": "Bearer itm_your_token_here"
      }
    }
  }
}
```

### 3. Start a conversation

Once connected, you can talk to your inventory naturally:

- **"What's in my inventory?"** — lists in-stock products
- **"What's expiring soon?"** — shows items due soon or overdue
- **"Add milk to my shopping list"** — pins milk to the shopping list
- **"I used the last yogurt"** — marks the yogurt item as consumed
- **"How many eggs do I have?"** — counts in-stock egg items
- **"What's on my shopping list?"** — lists shopping list items

## Available tools

The server exposes 35 tools. Read tools cover products, categories, locations,
stock items, the shopping list, and inventory summaries. Write tools create,
update, and delete products, variants, barcodes, categories, locations, and
stock items, and cover consuming and purchasing. Update tools change only the
fields you provide; an explicit `null` clears a nullable field.

See the [MCP tools reference](../mcp-tools.md) for the full list with
descriptions.

## Demo mode

When itemized runs in **demo mode** (`DEMO_MODE=true`), read-only tools work
normally (auto-authenticated as the demo user). All mutating tools return an
error saying the operation is disabled in demo mode—deliberately stricter than
the REST API, which still allows catalog writes in demo mode.

## Role-based access

MCP tools enforce the same **admin**/**member** role checks as the REST API.
Tokens inherit the owning user's role. All available tools are accessible to
both admin and member roles.

## Security

- The MCP endpoint requires authentication via `Authorization: Bearer itm_...`,
  a valid session cookie, or an OAuth access token when `MCP_OAUTH_ENABLED=true`—unauthenticated requests receive HTTP 401. OAuth tokens are accepted only at `/mcp`, not the REST `/api/` routes.
- The endpoint is stateless: every request is authenticated on its own, and no
  MCP session ID carries identity between requests.
- Personal API Tokens are stored as SHA-256 hashes; the plaintext token is
  shown only once at creation.
- Sensitive custom fields are never exposed through MCP tools.
- The MCP server does not create new user accounts—users must already exist.

See the [HTTP API reference](../api.md) for the REST API endpoints.
