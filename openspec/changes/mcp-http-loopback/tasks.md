# Tasks: MCP In-Process Handler Invocation

## 1. Map Tools

- [x] 1.0 Make the MCP endpoint stateless so each call runs as its caller, with a test that no session ID is issued.
- [x] 1.1 Table every tool in `internal/mcp/mcp.go`: route or bridge function, and where the route differs from today's tool (printing, validation, response shape, side effects). Check `purchase_item` and the shopping list tools in particular.

## 2. Infrastructure

- [x] 2.1 Add `s.authedAPI = authed` in `server.go` and `ServeAuthed` in new file `internal/api/mcp_bridge.go`.
- [x] 2.2 Add `internal/mcp/invoke.go`: build the request with the tool context, call `ServeAuthed`, map status codes (design decision 6). Unit-test each status.
- [x] 2.3 Test through the real `/mcp` endpoint that an in-process call succeeds with a Bearer token, a session cookie, HA headers and demo mode.

## 3. Convert Tools

Existing MCP tests pass unchanged after each step.

- [x] 3.1 Read tools. `get_category` adds inherited fields through the bridge.
- [x] 3.2 Create and delete tools. `create_items` (and `purchase_item` if its route prints) sends `label_print_mode: "none"`; test that no print job is queued.
- [x] 3.3 Update tools. Read via GET route (`update_variant` via bridge `GetVariant`), merge with `overlayPatch`, write via PATCH.
- [x] 3.4 Consume and shopping list tools.
- [x] 3.5 `open_item` and `transfer_item` through the no-print bridge functions; test with a `per_item` product that no print job is queued.

## 4. Remove the Shared Layer

- [x] 4.1 Go through every hunk of `git diff upstream/main -- internal/api app cmd web/src` and list behaviour changes. Add each one worth keeping to design decision 4, with a test that fails without it. Concurrent consume-next and transfer of a consumed item need such tests.
- [x] 4.2 In one commit: restore `catalog.go`, `items.go`, `shopping.go`, `shopping_list.go`, `summary.go`, `workflows.go` to upstream, re-apply the exceptions, and delete `shared.go` and `shared_*_test.go`. Move any still-needed test cases first. `go build ./...` and `go test ./...` pass.

## 5. Verify

- [ ] 5.1 `go test ./...`, `cd web && npm test && npm run build`, `make check`, `make docs-a11y`.
- [ ] 5.2 Update `docs/configure/mcp-server.md`; `make docs-build` succeeds.
- [ ] 5.3 Add `FORK.md` listing the intentionally modified upstream files; compare with `git diff --name-only upstream/main`.
