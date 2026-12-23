## ADDED Requirements

### Requirement: MCP client guidance
The MCP server's instructions and tool schemas SHALL describe how to use the inventory data model and SHALL match the server's behaviour. Each rule SHALL appear in one place. The text SHALL NOT contain household or client preferences.

#### Scenario: Client lists tools
- **WHEN** a client calls `tools/list`
- **THEN** no `count_unit` field suggests a unit other than `ct`
- **AND** `count_value` fields are described as pieces per item

### Requirement: MCP server instructions
The server instructions SHALL cover searching before creating a product, item units, the choice between `create_items` and `purchase_item`, freezer due dates, shopping list clearing, barcodes, and new categories or locations.

#### Scenario: Client initializes a session
- **WHEN** a client connects to the MCP endpoint
- **THEN** the server instructions state that an item is one unit and that 8 loose lemons are `quantity: 8`, not `count_value: 8`
- **AND** they state that neither `create_items` nor `purchase_item` applies freeze days

### Requirement: MCP tool guidance on destructive and due date behaviour
Tool and field descriptions SHALL state what `delete_item` and `delete_product` destroy, how the three consume tools differ, how `open_item` and `transfer_item` change the due date, and when `update_item` keeps a consumption reason.

#### Scenario: Client reads the delete and update descriptions
- **WHEN** a client calls `tools/list`
- **THEN** the `delete_item` description directs used or spoiled items to `consume_item`
- **AND** `update_item.consumed_reason` states that it is kept only when `consumed_on_date` is set
