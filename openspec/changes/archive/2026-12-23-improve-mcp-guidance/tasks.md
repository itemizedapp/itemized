# Tasks: Improve MCP guidance

## 1. Text

- [x] 1.1 Replace the server instructions in `internal/mcp/mcp.go` with the wording in `design.md`
- [x] 1.2 Update the tool descriptions listed in `design.md`
- [x] 1.3 Update the field descriptions listed in `design.md`
- [x] 1.4 Add a protocol-level test in `internal/mcp/mcp_test.go` for the spec scenarios

## 2. Docs

- [x] 2.1 Update `docs/mcp-tools.md`

## 3. Verification

- [x] 3.1 Run `go test ./...`, `go vet ./...` and `gopls check` on the changed Go files
- [x] 3.2 Run `make docs-build`, `make build` and `make check`

## 4. Changelog

- [x] 4.1 Add `changelog.d/Changed/improve-mcp-guidance.md`
