# Tasks: Extend MCP CRUD Tools

## 1. Shared Business Logic — Categories & Locations

- [x] 1.0 Add the `apiError` type and one handler helper that writes it with today's status codes and bodies; before moving a handler, add REST tests for any status code it returns that is not yet covered
- [x] 1.1 Add `CreateCategory`, `GetCategory` (with effective custom field definitions for MCP; REST response unchanged), `UpdateCategory`, `DeleteCategory` to `shared.go`, refactor the four category HTTP handlers in `catalog.go` to delegate, verify existing category tests pass
- [x] 1.2 Add `CreateLocation`, `GetLocation`, `UpdateLocation`, `DeleteLocation` to `shared.go`, refactor the four location HTTP handlers in `catalog.go` to delegate, verify existing location tests pass

## 2. Shared Business Logic — Products

- [x] 2.1 Add `CreateProduct`, `UpdateProduct`, `DeleteProduct` to `shared.go` (includes duplicate name check, custom fields, transactions, image cleanup), refactor the three product HTTP handlers in `catalog.go` to delegate, verify existing product tests pass
- [x] 2.2 Add `ConsumeNextItem` and `ConsumeAllItems` to `shared.go`, refactor `handleConsumeNextProductItem` and `handleConsumeAllProductItems` in `items.go` to delegate, add `AND consumed_on_date IS NULL` to the consume-next update and select again when no row changed, add a concurrent consume-next test, verify existing tests pass

## 3. Shared Business Logic — Variants & Barcodes

- [x] 3.1 Add `CreateVariant`, `UpdateVariant`, `DeleteVariant` to `shared.go` (includes measurements, barcodes, custom fields, transactions, image cleanup), refactor the three variant HTTP handlers in `catalog.go` to delegate, verify existing variant tests pass
- [x] 3.2 Add `CreateBarcode` and `DeleteBarcode` to `shared.go` (includes duplicate check), refactor the two barcode HTTP handlers in `catalog.go` to delegate, verify existing barcode tests pass

## 4. Shared Business Logic — Items

- [x] 4.1 Add `CreateItems`, `UpdateItem`, `DeleteItem`, `OpenItem`, `TransferItem` to `shared.go` (includes validation, due date computation, custom fields, transactions, image cleanup, partial update semantics), refactor the five item HTTP handlers in `items.go` to delegate (label printing and PDF URLs stay in the handlers), verify existing item tests pass
- [x] 4.2 Make `PurchaseItem` delegate to `CreateItems`, add optional `custom_fields` to `purchase_item`, test that a missing required field creates no items

## 5. MCP Tools — Categories & Locations

- [x] 5.1 Register `create_category`, `get_category`, `update_category`, `delete_category` tools in `mcp.go` (`delete_category` description: subcategories become top-level, its custom fields and their values are deleted) with input types and handlers calling shared methods, add demo mode checks, add test cases in `mcp_test.go` and verify they pass
- [x] 5.2 Register `create_location`, `get_location`, `update_location`, `delete_location` tools in `mcp.go` (`delete_location` description: items there are left without a location, sublocations become top-level) with input types and handlers calling shared methods, add demo mode checks, add test cases in `mcp_test.go` and verify they pass

## 6. MCP Tools — Products

- [x] 6.1 Register `create_product`, `update_product`, `delete_product` tools in `mcp.go` (`delete_product` description: also deletes its variants, barcodes and all items including history) with input types mirroring `productInput` fields, handlers calling shared methods, add demo mode checks, add test cases in `mcp_test.go` and verify they pass
- [x] 6.2 Register `consume_next_item` and `consume_all_items` tools in `mcp.go`, handlers calling shared methods, add demo mode checks, add test cases in `mcp_test.go` and verify they pass

## 7. MCP Tools — Variants & Barcodes

- [x] 7.1 Register `create_variant`, `update_variant`, `delete_variant` tools in `mcp.go` (`delete_variant` description: deletes its barcodes, items keep no variant) with name, measurements, barcodes, custom fields, handlers calling shared methods, add demo mode checks, add test cases in `mcp_test.go` and verify they pass
- [x] 7.2 Register `create_barcode` and `delete_barcode` tools in `mcp.go`, handlers calling shared methods, add demo mode checks, add test cases in `mcp_test.go` and verify they pass

## 8. MCP Tools — Items

- [x] 8.1 Register `create_items`, `update_item`, `delete_item`, `open_item`, `transfer_item` tools in `mcp.go` with product_id, quantity, location, dates, measurements, custom fields, handlers calling shared methods, add demo mode checks, add test cases in `mcp_test.go` and verify they pass

- [x] 8.2 For each `update_*` tool, implement the partial update from design Decision 4 and test that changing only `name` (for items: only `notes`) preserves every other field, and that `null` clears a nullable field

## 9. MCP Server Instructions and Docs

- [x] 9.1 Update the `Instructions` string in `mcp.go` `NewHandler` to describe the full tool surface including create, update, and delete capabilities, verify the updated string is accurate
- [x] 9.2 Update the tool tables and demo mode section in `docs/configure/mcp-server.md`, regenerate the in-app help, and add a `changelog.d/Added/` fragment

## 10. Integration Verification

- [x] 10.1 Run full test suite (`go test ./...`) and verify all tests pass
- [x] 10.2 Run `openspec validate extend-mcp-crud-tools` and verify no errors (the `--strict` length warning on the MODIFIED demo mode requirement is expected — MODIFIED requirements keep their full text per OpenSpec convention)
