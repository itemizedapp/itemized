# Design: MCP guidance wording

## Placement

Rules that span tools go in the server instructions. Rules about one tool or field go in its description. Each rule appears once.

## Server instructions

```
Itemized home inventory management. Mutating tools are disabled in demo mode. Update tools change only the fields provided; an explicit null clears a nullable field.

- Use search_products before create_product; only an exact name match is rejected.
- An item is one unit and is consumed whole: 8 loose lemons are quantity 8, not count_value 8. count, weight, volume and length give the size of one unit or pack.
- purchase_item takes only quantity, location, notes and custom fields. Use create_items for anything else, such as a due date or price.
- create_items and purchase_item clear the product's manual and in-cart shopping list entries, whatever the quantity, so don't call remove_from_shopping_list afterwards. A product below its minimum stock stays listed.
- Barcodes belong to a variant. Don't save in-store weighing labels: they encode weight or price.
- Ask the user before creating a category or location; duplicate names are not rejected.
```

## Tool descriptions

| Tool | New description |
|------|-----------------|
| `delete_item` | Permanently delete a stock item and its history. Only for mistakes; use consume_item for items that were used or spoiled. |
| `delete_product` | Delete a product with its variants, barcodes and all items, including consumption and price history. Cannot be undone: confirm with the user first. |
| `consume_item` | Consume one specific item. An already consumed item is left unchanged. |
| `consume_next_item` | Consume one item of a product when it doesn't matter which: earliest due date first, undated items last. Opened items get no priority. |
| `consume_all_items` | Consume every in-stock item of a product, only when none are left. |
| `open_item` | Mark an item as opened. If the product has default_due_days_on_open, the due date becomes today plus those days, unless it is already earlier. An opened item is left unchanged. Does not print labels. |
| `transfer_item` | Move an item to another location. Into a freezer, the due date becomes today plus the product's default_due_days_on_freeze; out of one, today plus default_due_days_on_thaw. This replaces the old date, even an earlier one. Otherwise, or without that limit, the date is unchanged. Does not print labels. |
| `create_items` | Create stock items for an existing product. Does not print labels. |
| `purchase_item` | Create stock items for an existing product (simple purchase). |
| `delete_category` | Existing text, plus: Fails if products use it. |
| `delete_location` | Existing text, plus: Fails if it is a product's default location. |
| `update_product` | Update a product. |
| `update_category` | Rename or move a category. |
| `update_location` | Update a location. |
| `update_item` | Update a stock item. |
| `update_variant` | Update a variant. Barcodes are managed with create_barcode and delete_barcode. |

## Field descriptions

| Field | New description |
|-------|-----------------|
| `count_unit` on product and item tools | Count unit: ct (keeping the existing null and pairing notes) |
| `update_item.consumed_reason` | Consumption reason: used, spoiled or missing (null clears) |
| `update_item.location_id` | Location ID (null clears). Does not recalculate the due date; use transfer_item to move |
| `update_item.opened_on_date` | Opened date YYYY-MM-DD (null clears). Does not recalculate the due date; use open_item |
| `create_items.due_on_date` | Due date (YYYY-MM-DD). The default ignores the location, so set it when adding to a freezer |

`create_items` and `purchase_item` quantity fields stay as they are; the unit rule is in the server instructions.
