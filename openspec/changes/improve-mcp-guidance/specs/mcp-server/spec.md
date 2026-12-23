## ADDED Requirements

### Requirement: MCP client guidance
The MCP server SHALL describe in its instructions and tool schemas how to use the inventory data model, and every statement SHALL match the server's behaviour. Each rule SHALL appear in one place. The text SHALL NOT contain household or client preferences.

The server instructions SHALL cover: searching for a product before creating one; an item being one unit that is consumed whole, as distinct from its measurement; when `create_items` is needed instead of `purchase_item`; item creation clearing shopping list entries; barcodes belonging to variants and not storing in-store weighing labels; and asking before creating categories or locations.

Tool and field descriptions SHALL state: what `delete_item` and `delete_product` destroy; how the three consume tools differ; how `open_item` and `transfer_item` change the due date; and only measurement units and consumption reasons that the server accepts.

#### Scenario: Client initializes a session
- **WHEN** a client connects to the MCP endpoint
- **THEN** the server instructions state that an item is one unit and that 8 loose lemons are `quantity: 8`, not `count_value: 8`

#### Scenario: Client lists tools
- **WHEN** a client calls `tools/list`
- **THEN** the `delete_item` description directs used or spoiled items to `consume_item`
- **AND** no `count_unit` field suggests a unit other than `ct`
