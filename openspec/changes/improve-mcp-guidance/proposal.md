# Proposal: Improve MCP guidance

## Why

An agent registering groceries from photos recorded 8 lemons as one item with `count_value: 8`, so they could not be consumed one by one. It also removed products from the shopping list after `create_items` had already done so. The server instructions list what the server can do, but not how the data model works.

## What Changes

Text only, in `internal/mcp/mcp.go`. Exact wording is in `design.md`.

- Server instructions gain the rules on searching first, item units, `create_items` versus `purchase_item`, shopping list clearing, barcodes and new categories or locations.
- Descriptions of the delete, consume, open and transfer tools say when to use them and what they change.
- The partial-update sentence is removed from the server instructions. It stays in the `update_*` descriptions, which every client reads.
- Field descriptions are corrected: `count_unit` accepts only `ct` (four fields now suggest `pcs`, which is rejected), and `consumed_reason` also accepts `missing` and is only kept with `consumed_on_date`, and `count_value` is defined as pieces per item.
- The server instructions warn that item creation applies no freeze days, and `update_item` fields warn where a due date is not recalculated.

## Check against `internal/api`

Correct as requested:

- `delete_item` removes the row, so it disappears from history and price history.
- `delete_product` cascades to variants, barcodes and all items.
- `purchase_item` has no due date or price.
- Barcodes belong to a variant.

Incomplete or different from the request:

- Shopping list: creating items removes the manual entry and also every in-cart entry for the product, even when fewer items are created than were wanted. A product below its minimum stock stays listed.
- `purchase_item` also lacks variant, store, name, purchase date and measurements. Its items still get the product's default due date.
- Measurements: there are four (count, weight, volume, length) and an item can have only one.
- Product search: `create_product` rejects only an exact name match, so near-duplicates are accepted. Even that check fails for non-ASCII capitals ("Äpfel" can be created twice), so the guidance does not promise rejection.
- `transfer_item`: the day limits apply only when crossing between freezer and non-freezer. The new date replaces the old one, so it can move later.
- `open_item`: the day limit can only move the due date earlier.
- `consume_next_item` picks by due date and gives opened items no priority.

Cannot be checked against the code:

- Weighing labels: the server has no handling for them and accepts them. That they encode weight or price follows from how shops print them, not from Itemized.
- Asking before creating categories or locations is a confirmation rule. The code reason for it is that duplicate names are not rejected. Kept, as is the confirmation before `delete_product`.

Added beyond the request: `delete_category` and `delete_location` fail when products still use the category or default location.

## Rules to enforce in code (not part of this change)

- `create_items` and `purchase_item` into a freezer ignore `default_due_days_on_freeze`, so frozen items get the fresh due date.
- `update_item` changes `location_id` without the freezer recalculation that `transfer_item` does.
- The duplicate product name check compares SQLite `LOWER()` (ASCII only) with Go `strings.ToLower()`. `create_product` and renames through `update_product` miss duplicates such as "Äpfel". Reproduced with a test.
- Categories and locations accept duplicate names under the same parent.
- `create_barcode` could reject or warn on in-store number ranges (EAN-13 starting with `2`). Some shops use these for fixed codes, so a warning is safer than a rejection.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-server`: add a requirement on the guidance exposed to clients.

## Impact

- Code: strings in `internal/mcp/mcp.go`, one protocol-level test in `internal/mcp/mcp_test.go`.
- Docs: `docs/mcp-tools.md`, generated help, a fragment under `changelog.d/Changed/`.
- No behaviour, API or database changes.
