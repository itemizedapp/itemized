# Proposal

## Why

Personal API Tokens (`itm_...`) are denied access to sensitive custom-field plaintext, but any PAT can call `PATCH /api/categories/{id}/fields/{fieldId}` with `{"sensitive": false}` and then read the formerly sensitive values through normal product or item endpoints. This bypasses the documented token-class restriction and was identified during the v1.16.0 pre-release security review (Low severity).

## What Changes

- Reject Personal API Token-authenticated requests to all custom-field definition mutations (`POST /api/categories/{id}/fields`, `PATCH /api/categories/{id}/fields/{fieldId}`, `DELETE /api/categories/{id}/fields/{fieldId}`) with HTTP 403 Forbidden.
- Keep custom-field definition listing and management available to interactive sessions (browser cookie, OIDC, local bearer session, Demo Mode, and trusted Home Assistant Ingress header auth).
- Add regression coverage for the `sensitive: false` toggle bypass in both local and Home Assistant authentication modes.
- Add a `changelog.d/Security/` fragment documenting the restriction.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `category-custom-fields`: Custom-field definition mutations require an interactive session; Personal API Tokens receive HTTP 403.
- `user-auth`: Personal API Tokens remain accepted on protected `/api/*` endpoints except endpoint-specific restrictions for sensitive custom-field reveal and custom-field definition mutations.

## Impact

- `internal/api/custom_fields.go` and/or `internal/api/server.go` request handling for category custom-field endpoints.
- `internal/api/custom_fields_test.go` regression tests.
- `openspec/specs/category-custom-fields/spec.md` and `openspec/specs/user-auth/spec.md` via delta specs.
- `changelog.d/Security/` release fragment.
