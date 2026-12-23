# Tasks: Improve MCP guidance

## 1. Text

- [ ] 1.1 Replace the server instructions in `internal/mcp/mcp.go` with the wording in `design.md`
- [ ] 1.2 Update the tool descriptions listed in `design.md`
- [ ] 1.3 Update the field descriptions listed in `design.md`
- [ ] 1.4 Add a protocol-level test in `internal/mcp/mcp_test.go` for the spec scenarios

## 2. Docs

- [ ] 2.1 Update `docs/mcp-tools.md`

## 3. Verification

- [ ] 3.1 Run `go test ./...`, `go vet ./...` and `gopls check` on the changed Go files
- [ ] 3.2 Run `make docs-build`, `make build` and `make check`

## 4. Changelog

- [ ] 4.1 Add `changelog.d/Changed/improve-mcp-guidance.md`
