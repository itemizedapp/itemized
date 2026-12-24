# Spec Delta: mcp-server

## MODIFIED Requirements

### Requirement: MCP server endpoint with streamable HTTP transport
The system SHALL expose an MCP (Model Context Protocol) server at `/mcp` (joined to the resolved deployment prefix) using streamable HTTP transport. The endpoint SHALL be registered behind the existing authentication middleware. The MCP server SHALL invoke REST API route handlers in-process with the authenticated context of the current request, rather than calling a separate business logic layer. The endpoint SHALL be stateless.

#### Scenario: Authenticated client connects to MCP endpoint
- **WHEN** a client sends a streamable HTTP request to `/mcp` with a valid `Authorization: Bearer itm_...` header
- **THEN** the system establishes an MCP session and responds to JSON-RPC messages (initialize, tools/list, tools/call)

#### Scenario: Each call runs as its caller
- **WHEN** a client sends a tool call
- **THEN** it runs as the user who authenticated that request, and no MCP session ID carries identity between requests

#### Scenario: Unauthenticated request to MCP endpoint is rejected
- **WHEN** a client sends a request to `/mcp` without a valid Bearer token or session cookie
- **THEN** the system rejects the request with HTTP 401

#### Scenario: MCP endpoint respects base path
- **WHEN** itemized is deployed under a subpath (e.g. `BASE_PATH=/itemized`) and a client connects to `/itemized/mcp`
- **THEN** the system serves the MCP endpoint at the subpath-joined route

### Requirement: MCP tool surface
The MCP server SHALL expose tools for the common inventory operations and for creating, updating and deleting products, variants, barcodes, categories, locations and items. Tools SHALL invoke their corresponding REST API handlers in-process. Browser-only authentication flows, SSE events, binary image endpoints, label printing, store layouts, UPC/AI classification, settings management, notification management, custom field definition management and user administration SHALL NOT be included.

#### Scenario: List tools returns available tools
- **WHEN** an authenticated client sends `tools/list` to the MCP endpoint
- **THEN** the system returns all tools available to the authenticated user's role, each with a name, description, and input schema

#### Scenario: Tool call executes shared business logic
- **WHEN** an authenticated client sends `tools/call` with a valid tool name and arguments
- **THEN** the system invokes the corresponding REST API handler in-process and returns the result as MCP tool output

#### Scenario: Unknown tool name returns error
- **WHEN** a client sends `tools/call` with an unrecognized tool name
- **THEN** the system returns a JSON-RPC error with code -32602 (invalid params)

#### Scenario: Invalid tool arguments return error
- **WHEN** a client sends `tools/call` with arguments that fail schema validation
- **THEN** the system returns a JSON-RPC error with code -32602 (invalid params) describing the validation failure

### Requirement: MCP product tools
The MCP server SHALL expose tools for creating, updating, and deleting products, and for consuming items at the product level. All tools SHALL invoke their REST API equivalent handlers in-process and enforce the same validation and role checks. Deleting a product also deletes its variants, barcodes and items, and the tool description SHALL say so.

Tools: create_product, update_product, delete_product, consume_next_item, consume_all_items.

#### Scenario: Create product via MCP
- **WHEN** an authenticated client calls `create_product` with valid name, category_id, and default_location_id
- **THEN** the system creates the product and returns it with its assigned ID

#### Scenario: Create product with duplicate name returns conflict
- **WHEN** an authenticated client calls `create_product` with a name that already exists
- **THEN** the system returns a JSON-RPC error indicating the duplicate, including the existing product's ID and name

#### Scenario: Update product via MCP
- **WHEN** an authenticated client calls `update_product` with a valid product ID and changed fields
- **THEN** the system updates the product and returns the updated product

#### Scenario: Delete product via MCP
- **WHEN** an authenticated client calls `delete_product` with a valid product ID
- **THEN** the system deletes the product and returns success

#### Scenario: Concurrent consume-next calls consume different items
- **WHEN** two `consume_next_item` calls for the same product run concurrently and at least two items are in stock
- **THEN** each call consumes a different item

#### Scenario: Consume next item for product via MCP
- **WHEN** an authenticated client calls `consume_next_item` with a valid product_id
- **THEN** the system consumes the next-due unconsumed item for that product and returns the result

#### Scenario: Consume all items for product via MCP
- **WHEN** an authenticated client calls `consume_all_items` with a valid product_id
- **THEN** the system consumes all unconsumed items for that product and returns the count

### Requirement: MCP variant tools
The MCP server SHALL expose tools for creating, updating, and deleting product variants. All tools SHALL invoke their REST API equivalent handlers in-process and enforce the same validation and role checks.

Tools: create_variant, update_variant, delete_variant.

#### Scenario: Create variant via MCP
- **WHEN** an authenticated client calls `create_variant` with a valid product_id, name, and optional measurements and barcodes
- **THEN** the system creates the variant under the product and returns it

#### Scenario: Update variant via MCP
- **WHEN** an authenticated client calls `update_variant` with a valid variant ID and changed fields
- **THEN** the system updates the variant and returns success

#### Scenario: Delete variant via MCP
- **WHEN** an authenticated client calls `delete_variant` with a valid variant ID
- **THEN** the system deletes the variant and returns success

### Requirement: MCP barcode tools
The MCP server SHALL expose tools for creating and deleting barcodes on variants. All tools SHALL invoke their REST API equivalent handlers in-process and enforce the same validation and role checks.

Tools: create_barcode, delete_barcode.

#### Scenario: Create barcode via MCP
- **WHEN** an authenticated client calls `create_barcode` with a valid variant_id and barcode value
- **THEN** the system creates the barcode and returns it

#### Scenario: Create barcode with duplicate value returns conflict
- **WHEN** an authenticated client calls `create_barcode` with a barcode that already exists
- **THEN** the system returns a JSON-RPC error indicating the barcode already exists

#### Scenario: Delete barcode via MCP
- **WHEN** an authenticated client calls `delete_barcode` with a valid barcode ID
- **THEN** the system deletes the barcode and returns success

### Requirement: MCP category tools
The MCP server SHALL expose tools for creating, reading, updating, and deleting categories. All tools SHALL invoke their REST API equivalent handlers in-process and enforce the same validation and role checks.

Tools: create_category, get_category, update_category, delete_category.

#### Scenario: Create category via MCP
- **WHEN** an authenticated client calls `create_category` with a valid name and optional parent_id
- **THEN** the system creates the category and returns it

#### Scenario: Get category via MCP
- **WHEN** an authenticated client calls `get_category` with a valid category ID
- **THEN** the system returns the category details and its effective custom field definitions, including inherited ones

#### Scenario: Update category via MCP
- **WHEN** an authenticated client calls `update_category` with a valid category ID and changed fields
- **THEN** the system updates the category and returns success

#### Scenario: Delete category via MCP
- **WHEN** an authenticated client calls `delete_category` with a valid category ID
- **THEN** the system deletes the category and returns success

### Requirement: MCP location tools
The MCP server SHALL expose tools for creating, reading, updating, and deleting locations. All tools SHALL invoke their REST API equivalent handlers in-process and enforce the same validation and role checks.

Tools: create_location, get_location, update_location, delete_location.

#### Scenario: Create location via MCP
- **WHEN** an authenticated client calls `create_location` with a valid name, optional parent_id, and is_freezer flag
- **THEN** the system creates the location and returns it

#### Scenario: Get location with items via MCP
- **WHEN** an authenticated client calls `get_location` with a valid location ID
- **THEN** the system returns the location details along with items stored at that location

#### Scenario: Update location via MCP
- **WHEN** an authenticated client calls `update_location` with a valid location ID and changed fields
- **THEN** the system updates the location and returns success

#### Scenario: Delete location via MCP
- **WHEN** an authenticated client calls `delete_location` with a valid location ID
- **THEN** the system deletes the location and returns success

### Requirement: MCP item tools
The MCP server SHALL expose tools for creating, updating, deleting, opening, and transferring stock items. All tools SHALL invoke their REST API equivalent handlers in-process and enforce the same validation and role checks.

Tools: create_items, update_item, delete_item, open_item, transfer_item.

No MCP tool SHALL print labels. Where a REST handler prints, the tool SHALL disable printing or use a non-printing function.

#### Scenario: Stock tools do not print
- **WHEN** a client creates, opens or transfers items of a product with per-item labels
- **THEN** no print job is queued

#### Scenario: Create items via MCP
- **WHEN** an authenticated client calls `create_items` with a valid product_id, quantity, and optional location, dates, and measurements
- **THEN** the system creates the stock items and returns them

#### Scenario: Update item via MCP
- **WHEN** an authenticated client calls `update_item` with a valid item ID and changed fields
- **THEN** the system updates the item and returns the updated item

#### Scenario: Delete item via MCP
- **WHEN** an authenticated client calls `delete_item` with a valid item ID
- **THEN** the system deletes the item and returns success

#### Scenario: Open item via MCP
- **WHEN** an authenticated client calls `open_item` with a valid item ID
- **THEN** the system marks the item as opened, recalculates its due date, and returns the updated item

#### Scenario: Transfer item via MCP
- **WHEN** an authenticated client calls `transfer_item` with a valid item ID and target location_id
- **THEN** the system moves the item to the new location and returns the updated item
