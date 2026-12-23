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
| `delete_category` | Delete a category; subcategories become top-level and its custom fields and their values are deleted. Fails if products use it |

## Locations (read/write)

| Tool | Description |
|------|-------------|
| `create_location` | Create a location, optionally under a parent, with a freezer flag |
| `get_location` | Get a location together with the items stored there |
| `update_location` | Update a location's name, parent, or freezer flag |
| `delete_location` | Delete a location; items stored there are left without a location and sublocations become top-level. Fails if it is a product's default location |

## Products (read/write)

| Tool | Description |
|------|-------------|
| `create_product` | Create a product with category, default location, due-date and measurement settings |
| `update_product` | Update a product |
| `delete_product` | Delete a product with its variants, barcodes and all items, including consumption and price history. Cannot be undone: confirm with the user first |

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
| `create_items` | Create stock items for an existing product. Supports quantity, location, dates, measurements, price, and custom fields. Does not print labels |
| `update_item` | Update an item (location, dates, notes, measurements, custom fields, ...) |
| `delete_item` | Permanently delete a stock item and its history. Only for mistakes; use consume_item for items that were used or spoiled |
| `open_item` | Mark an item as opened. If the product has default_due_days_on_open, the due date becomes today plus those days, unless it is already earlier. An opened item is left unchanged. Does not print labels |
| `transfer_item` | Move an item to another location. Into a freezer, the due date becomes today plus the product's default_due_days_on_freeze; out of one, today plus default_due_days_on_thaw. This replaces the old date, even an earlier one. Otherwise, or without that limit, the date is unchanged. Does not print labels |
| `consume_item` | Consume one specific item. An already consumed item is left unchanged |
| `consume_next_item` | Consume one item of a product when it doesn't matter which: earliest due date first, undated items last. Opened items get no priority |
| `consume_all_items` | Consume every in-stock item of a product. Fails when none are in stock |
| `purchase_item` | Create stock items for an existing product (simple purchase) |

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

## Server instructions

When a client connects, the server provides instructions covering:

- Use `search_products` before `create_product` to avoid duplicates.
- An item is one unit and is consumed whole: 8 loose lemons are `quantity: 8`, not `count_value: 8`. `count`, `weight`, `volume` and `length` give the size of one unit or pack.
- `purchase_item` takes only quantity, location, notes and custom fields. Use `create_items` for anything else, such as a due date or price.
- Neither `create_items` nor `purchase_item` applies freeze days: when adding to a freezer, use `create_items` with `due_on_date`.
- `create_items` and `purchase_item` clear the product's manual and in-cart shopping list entries, whatever the quantity, so don't call `remove_from_shopping_list` afterwards. A product below its minimum stock stays listed.
- Barcodes belong to a variant. Don't save in-store weighing labels: they encode weight or price.
- Ask the user before creating a category or location; duplicate names are not rejected.

## Partial updates

All `update_*` tools change only the fields you provide; an explicit `null`
clears a nullable field (for measurements, clear the value and unit together).
`custom_fields` is applied only when sent, never copied from the current record.

## Demo mode

In demo mode, read-only tools work normally; all mutating tools return an error
saying the operation is disabled in demo mode. This is deliberately stricter
than the REST API, which still allows catalog writes in demo mode.
