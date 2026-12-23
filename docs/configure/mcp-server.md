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

## How it works

The MCP server runs inside the itemized binary and is mounted at `/mcp` using **streamable HTTP** transport. It uses the same **Personal API Tokens** (`itm_...`) you already create for Home Assistant and other integrations—no new credentials to manage.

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

## Available tools (v1)

### Inventory (read-only)

| Tool | Description |
|------|-------------|
| `list_products` | List products with filters (status, category, location, search query) |
| `get_product` | Get detailed info about a single product including variants and items |
| `list_categories` | List all product categories with hierarchy |
| `list_locations` | List all storage locations with hierarchy |
| `search_products` | Search products by name, barcode, or keywords |

### Stock (read/write)

| Tool | Description |
|------|-------------|
| `list_items` | List individual stock items with filters (status, product, location, due dates) |
| `consume_item` | Mark an item as consumed (used or spoiled) |
| `purchase_item` | Record a purchase: create new in-stock items for a product |

### Shopping list (read/write)

| Tool | Description |
|------|-------------|
| `list_shopping_list` | List items on the shopping list |
| `add_to_shopping_list` | Add a product to the shopping list |
| `remove_from_shopping_list` | Remove a product from the shopping list |

### Summary (read-only)

| Tool | Description |
|------|-------------|
| `get_summary` | Get inventory summary with counts (in-stock, due soon, overdue, low stock, shopping list) |

## Demo mode

When itemized runs in **demo mode** (`DEMO_MODE=true`), read-only tools work
normally (auto-authenticated as the demo user). Mutating tools (`consume_item`,
`purchase_item`, `add_to_shopping_list`, `remove_from_shopping_list`) return an
error indicating the operation is disabled in demo mode—matching the behavior
of the REST API.

## Role-based access

MCP tools enforce the same **admin**/**member** role checks as the REST API.
Tokens inherit the owning user's role. In v1, all available tools are
accessible to both admin and member roles.

## Security

- The MCP endpoint requires authentication via `Authorization: Bearer itm_...`
  or a valid session cookie—unauthenticated requests receive HTTP 401.
- Personal API Tokens are stored as SHA-256 hashes; the plaintext token is
  shown only once at creation.
- Sensitive custom fields are never exposed through MCP tools.
- The MCP server does not create new user accounts—users must already exist.

See the [HTTP API reference](../api.md) for the REST API endpoints.
