---
title: MCP tools reference
summary: Every tool the itemized MCP server exposes, with descriptions, partial-update semantics, and demo-mode behavior.
audience: developer
entry_point: reference
order: 2
capabilities:
  - mcp-server
screens: []
---

The MCP server exposes 35 tools. See the [MCP server guide](configure/mcp-server.md) for setup and authentication. Tools call the same shared business logic as the REST API, so validation, role checks, and error messages match their REST equivalents.

## Inventory (read-only)

| Tool | Description |
|------|-------------|
| `list_products` | List products with filters (status, category, location, search query) |
| `get_product` | Get detailed info about a single product including variants and items |
| `list_categories` | List all product categories with hierarchy |
| `list_locations` | List all storage locations with hierarchy |
| `search_products` | Search products by name, barcode, or keywords |

## Categories (read/write)

| Tool | Description |
|------|-------------|
| `create_category` | Create a category, optionally under a parent category |
| `get_category` | Get a category with its effective custom field definitions (including inherited ones) |
| `update_category` | Update a category's name or parent |
| `delete_category` | Delete a category; subcategories become top-level and its custom fields and their values are deleted |

## Locations (read/write)

| Tool | Description |
|------|-------------|
| `create_location` | Create a location, optionally under a parent, with a freezer flag |
| `get_location` | Get a location together with the items stored there |
| `update_location` | Update a location's name, parent, or freezer flag |
| `delete_location` | Delete a location; items stored there are left without a location and sublocations become top-level |

## Products (read/write)

| Tool | Description |
|------|-------------|
| `create_product` | Create a product with category, default location, due-date and measurement settings |
| `update_product` | Update a product |
| `delete_product` | Delete a product; also deletes its variants, barcodes and all items including history |

## Variants and barcodes (read/write)

| Tool | Description |
|------|-------------|
| `create_variant` | Create a variant under a product, with measurements, barcodes, and custom fields |
| `update_variant` | Update a variant's name, measurements, or custom fields |
| `delete_variant` | Delete a variant; its barcodes are deleted and items keep no variant |
| `create_barcode` | Add a barcode to a variant |
| `delete_barcode` | Delete a barcode |

## Stock (read/write)

| Tool | Description |
|------|-------------|
| `list_items` | List individual stock items with filters (status, product, location, due dates) |
| `create_items` | Create stock items for a product (quantity, location, dates, measurements, custom fields) |
| `update_item` | Update an item (location, dates, notes, measurements, custom fields, ...) |
| `delete_item` | Delete a stock item |
| `open_item` | Mark an item as opened and recalculate its due date |
| `transfer_item` | Move an item to another location |
| `consume_item` | Mark an item as consumed (used or spoiled) |
| `consume_next_item` | Consume the next-due unconsumed item for a product |
| `consume_all_items` | Consume all unconsumed items for a product |
| `purchase_item` | Record a purchase: create new in-stock items for a product |

## Shopping list (read/write)

| Tool | Description |
|------|-------------|
| `list_shopping_list` | List items on the shopping list |
| `add_to_shopping_list` | Add a product to the shopping list |
| `remove_from_shopping_list` | Remove a product from the shopping list |

## Summary (read-only)

| Tool | Description |
|------|-------------|
| `get_summary` | Get inventory summary with counts (in-stock, due soon, overdue, low stock, shopping list) |

## Partial updates

All `update_*` tools change only the fields you provide; an explicit `null`
clears a nullable field (for measurements, clear the value and unit together).
`custom_fields` is applied only when sent, never copied from the current record.

## Demo mode

In demo mode, read-only tools work normally; all mutating tools return an error
saying the operation is disabled in demo mode. This is deliberately stricter
than the REST API, which still allows catalog writes in demo mode.
