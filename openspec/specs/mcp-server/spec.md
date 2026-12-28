# mcp-server Specification

## Purpose

TBD Purpose. Update Purpose after archive.

## Requirements

### Requirement: MCP server endpoint with streamable HTTP transport
The system SHALL expose an MCP (Model Context Protocol) server at `/mcp` (joined to the resolved deployment prefix) using streamable HTTP transport. The endpoint SHALL be registered behind the existing authentication middleware. The MCP server SHALL invoke REST API route handlers in-process with the authenticated context of the current request, rather than calling a separate business logic layer. The endpoint SHALL be stateless.

#### Scenario: Authenticated client connects to MCP endpoint
- **WHEN** a client sends a streamable HTTP request to `/mcp` with a valid `Authorization: Bearer itm_...` header
- **THEN** the system establishes an MCP session and responds to JSON-RPC messages (initialize, tools/list, tools/call)

#### Scenario: Each call runs as its caller
- **WHEN** a client sends a tool call
- **THEN** it runs as the user who authenticated that request, and no MCP session ID carries identity between requests

#### Scenario: Unauthenticated request to MCP endpoint is rejected
- **WHEN** a client sends a request to `/mcp` without a valid API token, OAuth access token or session cookie
- **THEN** the system rejects the request with HTTP 401, with a discovery challenge when OAuth is enabled

#### Scenario: MCP endpoint respects base path
- **WHEN** itemized is deployed under a subpath (e.g. `BASE_PATH=/itemized`) and a client connects to `/itemized/mcp`
- **THEN** the system serves the MCP endpoint at the subpath-joined route

### Requirement: API key authentication for MCP clients
MCP clients SHALL authenticate with a Personal API Token (`itm_...`), a web session, or, when OAuth is enabled, an OAuth access token issued by itemized. API tokens SHALL be validated by `ValidateToken()`, stored as SHA-256 hashes, support optional expiration, track `last_used_at` and enforce the owning user's role. OAuth requests SHALL enforce the user's current role and carry the same restrictions as API token requests.

#### Scenario: Valid API token authenticates MCP session
- **WHEN** a client connects to `/mcp` with `Authorization: Bearer itm_...` for a non-expired token
- **THEN** the system authenticates the request as the token's owning user and establishes the MCP session

#### Scenario: Expired or revoked token is rejected
- **WHEN** a client connects to `/mcp` with an expired or revoked `itm_...` token
- **THEN** the system rejects the request with HTTP 401

#### Scenario: Valid OAuth access token
- **WHEN** a client connects to `/mcp` with a valid OAuth access token
- **THEN** the call runs as the user who granted it

#### Scenario: OAuth caller and sensitive fields
- **WHEN** a tool call authenticated by OAuth reads an entity with sensitive custom fields
- **THEN** the values are withheld, as for API tokens

#### Scenario: OAuth token on the REST API
- **WHEN** an OAuth access token is sent to `/api/`
- **THEN** the system rejects it with HTTP 401

### Requirement: Role-based tool access enforcement
MCP tools SHALL enforce the same `admin`/`member` role checks as their REST API equivalents. Tools that map to admin-only REST endpoints SHALL return a JSON-RPC error when called by a member user. No per-token scopes SHALL be introduced in this change.

#### Scenario: Member user calls admin-only tool
- **WHEN** a member-role user calls an admin-only MCP tool (e.g. create_user, update_settings)
- **THEN** the system returns a JSON-RPC error (using the error code defined by the MCP SDK for authorization failures) and does not perform the operation

#### Scenario: Admin user calls admin-only tool
- **WHEN** an admin-role user calls an admin-only MCP tool
- **THEN** the system performs the operation and returns the result

#### Scenario: Member user calls member-allowed tool
- **WHEN** a member-role user calls a tool available to all authenticated users (e.g. list_products, consume_item, add_to_shopping_list)
- **THEN** the system performs the operation and returns the result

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

### Requirement: MCP partial updates
Every MCP `update_*` tool SHALL change only the fields provided. An explicit `null` SHALL clear a nullable field.

#### Scenario: Omitted fields are preserved
- **WHEN** a client calls an `update_*` tool with only a new `name`
- **THEN** all other fields of the record keep their values

#### Scenario: Null clears a field
- **WHEN** a client calls `update_item` with `due_on_date` set to `null`
- **THEN** the item's due date is cleared

#### Scenario: Blank variant name is rejected
- **WHEN** a client calls `update_variant` with a blank `name`
- **THEN** the system returns an error and the variant is unchanged

### Requirement: MCP item creation enforces required custom fields
`create_items` and `purchase_item` SHALL use the same creation logic, including required custom field validation. Neither SHALL print labels.

#### Scenario: Purchase without a required custom field is rejected
- **WHEN** a client calls `purchase_item` for a product whose category requires an item custom field, without providing it
- **THEN** the system returns an error and creates no items

### Requirement: MCP delete tools describe cascading effects
The descriptions of `delete_product`, `delete_variant`, `delete_category` and `delete_location` SHALL state what else is removed or detached.

#### Scenario: Listing delete tools
- **WHEN** a client calls `tools/list`
- **THEN** each of these descriptions names its effect on related records

### Requirement: Demo mode supports read-only MCP tools
In demo mode, the MCP endpoint SHALL auto-authenticate as the demo user (same as REST endpoints via `requireAuthMiddleware`). Read-only MCP tools (list_products, get_product, list_categories, list_locations, search_products, list_items, list_shopping_list, get_summary, get_category, get_location) SHALL work normally. Mutating MCP tools (consume_item, purchase_item, add_to_shopping_list, remove_from_shopping_list, create_product, update_product, delete_product, consume_next_item, consume_all_items, create_variant, update_variant, delete_variant, create_barcode, delete_barcode, create_category, update_category, delete_category, create_location, update_location, delete_location, create_items, update_item, delete_item, open_item, transfer_item) SHALL return a JSON-RPC error saying the operation is disabled in demo mode. This is deliberately stricter than REST, which allows catalog writes in demo mode.

#### Scenario: Read-only MCP tool works in demo mode
- **WHEN** demo mode is active and a client calls `list_products` via MCP
- **THEN** the system returns the demo inventory data

#### Scenario: Mutating MCP tool is rejected in demo mode
- **WHEN** demo mode is active and a client calls `consume_item` via MCP
- **THEN** the system returns a JSON-RPC error indicating the operation is disabled in demo mode

#### Scenario: New mutating MCP tool is rejected in demo mode
- **WHEN** demo mode is active and a client calls `create_product` via MCP
- **THEN** the system returns a JSON-RPC error indicating the operation is disabled in demo mode

### Requirement: Rate limiting on external-API MCP tools
MCP tools that call external APIs (UPC lookup, LLM classification) SHALL respect the same rate limits as their REST API equivalents. In demo mode, the demo-mode rate limiters SHALL apply.

#### Scenario: MCP UPC lookup respects rate limits
- **WHEN** a client calls a UPC-related MCP tool (if added in a future change) exceeding the rate limit
- **THEN** the system returns a JSON-RPC error indicating rate limiting

### Requirement: No auto-provisioning from MCP connections
The MCP server SHALL NOT create new user accounts from MCP connections. Authentication SHALL require an existing user account that was created via first-run setup, admin user creation, or browser-based OIDC linking.

#### Scenario: Valid token for existing user succeeds
- **WHEN** a client connects with a valid `itm_...` token owned by an existing user
- **THEN** the system authenticates and establishes the session normally

#### Scenario: MCP connection does not create users
- **WHEN** any MCP connection attempt is made
- **THEN** the system never inserts a new row into the `users` table as a side effect of MCP authentication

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
