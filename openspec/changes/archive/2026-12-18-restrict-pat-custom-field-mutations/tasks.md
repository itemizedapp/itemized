# Tasks

## 1. Restrict PAT custom-field definition mutations

- [x] 1.1 Add a route-level guard in `internal/api/server.go` that rejects PAT-authenticated `POST /api/categories/{id}/fields`, `PATCH /api/categories/{id}/fields/{fieldId}`, and `DELETE /api/categories/{id}/fields/{fieldId}` with HTTP 403 JSON while leaving `GET /api/categories/{id}/fields` and interactive sessions unchanged; verify with existing `go test ./internal/api` tests.
- [x] 1.2 Add regression tests in `internal/api/custom_fields_test.go` proving a PAT receives 403 for create, update (including clearing `sensitive`), and delete; that the PAT still cannot read the formerly sensitive value from product/item endpoints; and that interactive cookie and Home Assistant Ingress sessions still manage definitions; verify `go test ./internal/api -run CustomField` passes.

## 2. Changelog and verification

- [x] 2.1 Add `changelog.d/Security/restrict-pat-custom-field-mutations.md` following `.agents/rules/changelog.md` describing that Personal API Tokens can no longer create, edit, or delete category custom-field definitions; verify the fragment exists and matches the required format.
- [x] 2.2 Run `go test ./...`, `go vet ./...`, `gopls check` on changed Go files, `make docs-build`, and `make build`; verify all commands succeed.

## Workflow follow-up

- Merge the fix PR to `main`, then restart release prep for 1.16.0 from the updated `main`.
- Archive this OpenSpec change after implementation and review are complete.
