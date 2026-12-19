# Design

## Context

See `proposal.md` for motivation. Category custom-field routes are registered in `internal/api/server.go` behind `requireAuthMiddleware`, which records whether authentication used a Personal API Token (`itm_...`) through `auth.WithAPITokenAuth` / `auth.IsAPITokenAuth`. This flag is set to `true` for PAT Bearer auth in both local mode and Home Assistant mode, and `false` for interactive cookie, local bearer session, Demo Mode, and trusted Home Assistant header auth. `handleGetProduct` already uses this flag to reject PAT `?include_sensitive=true` requests with HTTP 403.

The category custom-field handlers (`handleCreateCategoryField`, `handleUpdateCategoryField`, `handleDeleteCategoryField`, plus the list handler `handleListCategoryFields`) live in `internal/api/custom_fields.go` and do not currently check the token class.

## Goals / Non-Goals

**Goals:**
- Deny PAT-authenticated create, update, and delete requests for category custom-field definitions with HTTP 403 in every auth mode.
- Keep interactive sessions and PAT read-only listing behavior unchanged.
- Cover the sensitive-toggle bypass path with regression tests.

**Non-Goals:**
- Changing authentication/session semantics or token storage.
- Adding a general PAT read-only mode for the whole API.
- Encrypting sensitive custom-field values at rest.

## Decisions

- **Enforce at the route layer with a small middleware wrapper around the three mutation handlers.** This keeps the guard adjacent to route registration so future field-mutation routes are less likely to miss it, while leaving `GET /api/categories/{id}/fields` accessible to PATs for discovery/integration use. Alternative: add checks inside each handler; rejected because it duplicates the policy and is easier to omit on new handlers.
- **Use `auth.IsAPITokenAuth(r.Context())` as the single classification signal.** It is already centrally set by `requireAuthMiddleware` and tested across local, Home Assistant, and Demo modes. Alternative: inspect the `Authorization` header in handlers; rejected because it duplicates auth parsing and could diverge from middleware precedence rules.
- **Return HTTP 403 with a JSON error via `writeError`.** Matches the existing PAT sensitive-reveal rejection and keeps API error responses consistent.

## Risks / Trade-offs

- External integrations using a PAT to create, edit, or delete category custom-field definitions will now receive HTTP 403 → Intended security restriction; document it in the spec and changelog fragment. Interactive UI flows are unaffected.
- A future custom-field mutation endpoint added without the wrapper could reopen the gap → Keep the three mutation routes grouped under the wrapper and add a regression test asserting all three methods are denied for PATs.

## Migration Plan

No database or configuration changes. Ship as a code-only fix; rollback is reverting the commit.
