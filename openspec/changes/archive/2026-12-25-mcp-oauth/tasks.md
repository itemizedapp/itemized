# Tasks: OAuth for the MCP Server

## 0. Prerequisite

- [x] 0.1 Require `email_verified` before linking an OIDC identity to an account by email, with tests, docs, `FORK.md` and `changelog.d/Security/oidc-verified-email.md`.
- [x] 0.2 Refuse email linking to linked accounts and member-set addresses, add linking by hand and `OIDC_RECOVERY`.

## 1. Prove the Approach

- [x] 1.0 In-memory spike of the library with a manual client (design decision 11, `spike/`).
- [x] 1.1 Bump Go to 1.27 (`go.mod`, `Dockerfile`) and add `authelia.com/provider/oauth2` v0.4.8. Check CI passes.
- [ ] 1.2 Throwaway server with in-memory storage, a fixed client and a stub login, on a public `https` address: connect claude.ai and Home Assistant. Stop and revisit design decision 2 if this fails.
- [x] 1.3 Re-check the module's security advisories and release notes before pinning.

## 2. Storage and Provider

- [x] 2.1 Add the migration and `internal/oauth/` SQLite storage, including transactions on the single connection. Test code replay, refresh reuse, issuer mismatch and cascade on client and user delete.
- [x] 2.2 Configure the provider (OAuth 2.1 profile, lifetimes, grace period, `ito_` token prefix, resource binding, native type for loopback clients). Test `ValidateOAuth21Profile`, both secret methods and a request without `resource`.

## 3. Endpoints

- [x] 3.1 Add the opt-in check, metadata documents (root and subpath forms through the base path middleware) and the `/oauth/*` routes. Test saving and changing the Base URL at runtime, and token rate limiting.
- [x] 3.2 Accept OAuth tokens on `/mcp` only, with `WithAPITokenAuth(true)` and the discovery challenge. Test that bearer session tokens still work, sensitive fields, `/api/` rejection, expiry and audience.

## 4. Clients and Consent

- [x] 4.1 Add the client routes and the Settings card with redirect presets and a secret shown once. Test redirect URI validation and that tokens cannot manage clients. Add translations for all locales and the screen IDs in `screens.ts`.
- [x] 4.2 Add the consent page and the approve and deny routes. Test the login round trip with the query intact (local and OIDC), origin and token rejection, and another user's client.
- [x] 4.3 Add admin list and delete under Users & SSO. Test that members are refused.
- [x] 4.4 Revoke tokens in `Service.UpdateAccount` (new password) and `Service.ResetPassword`, inside their transactions. Test both, and that logout revokes nothing.

## 5. Docs and Verification

- [x] 5.1 Document setup for claude.ai, Home Assistant and Claude Code in `docs/configure/mcp-server.md` (or a focused guide if it passes 800 words). Cover that the URL the client uses must match the Base URL, and reverse proxy forwarding for subpaths. Add `MCP_OAUTH_ENABLED` to the configuration reference. Update `FORK.md` with every upstream-owned file in the proposal's Impact list.
- [x] 5.2 Run `go test ./...`, `go vet ./...`, `gopls check` on Go files, `cd web && npm test`, `make docs-build`, `make docs-check` and `make build`.
- [x] 5.3 Run `/security-review` on the branch and fix its findings.
- [x] 5.4 Add `changelog.d/Added/mcp-oauth.md` with an `Upgrade note:` covering the migration, `MCP_OAUTH_ENABLED` and Go 1.27.
