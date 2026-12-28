# FORK.md — intentional differences from upstream

This fork tracks `upstream/main` (github.com/itemizedapp/itemized). This file
lists the intentional differences so upstream syncs can be reviewed quickly.
Compare with:

    git diff --name-only upstream/main

## Upstream-owned files with intentional modifications

| File | Modification | Reason |
|---|---|---|
| `app/app.go`, `cmd/itemized/main.go` | Wire `srv.MCPHandler = mcp.NewHandler(srv)` | MCP server endpoint (fork feature) |
| `app/app.go`, `cmd/itemized/main.go`, `internal/api/server.go`, `internal/auth/auth.go`, `go.mod`, `go.sum`, `Dockerfile`, `web/src/App.tsx`, `web/src/api.ts`, `web/src/screens.ts`, `web/src/pages/SettingsPage.tsx`, `web/src/components/settings/UsersSsoPanel.tsx`, `web/src/locales/*.json`, and related web tests | Add opt-in `MCP_OAUTH_ENABLED` wiring, OAuth routes and MCP authentication, password-grant revocation, Go 1.27, OAuth client Settings/admin UI, consent route, translations, and screen registrations | OAuth 2.1 for MCP clients (fork feature); the OIDC-specific `internal/auth/oidc.go`, `docs/configure/accounts-and-sso.md`, and `docs/self-hosting/configuration.md` exceptions are listed separately below |
| `Dockerfile`, `docs/self-hosting/binary.md`, `docs/contributing/first-contribution.md`, `docs/contributing/packages.md`, `docs/architecture.md` | Require Go 1.27 and document the OAuth package, configuration, and architecture | OAuth provider dependency and contributor documentation |
| `internal/api/server.go` | `MCPHandler` field, `/mcp` route behind `requireAuthMiddleware`, `authedAPI`/`authedMu` fields, and the `authedRoutes()` extraction of the route table out of `Handler()` | MCP endpoint + in-process tool invocation (the bridge serves the same table without re-authenticating) |
| `internal/api/catalog.go` | `handleCreateBarcode` pre-checks variant existence (404 `variant not found` instead of leaking the raw foreign-key error) | Fork fix; offer upstream |
| `internal/api/items.go` | Exception hunks: consume-next claims only still-unconsumed items and retries on a lost race; open/transfer of a consumed item refused with 409 (pre-check plus a `consumed_on_date IS NULL` guard on the UPDATE — the race window itself has no deterministic test); `POST /api/items` rejects a foreign variant and an unparseable `due_on_date`; `PATCH /api/items/{id}` drops the client-sent `id` key (lifecycle-only detection), re-checks variant ownership on change and validates changed date fields; bulk `update_due_date` validates the date; bulk `update_variant` skips foreign variants. Variant-ownership DB errors map to 500, not 422. Tests: `fork_exceptions_test.go`, `fork_handlers_test.go`, and the MCP-level `TestUpdateItemLifecycleOnlySkipsRequiredCustomFields` | Fork fixes; offer upstream (upstream branch `fix/shopping-variant-product-validation` covers part of this) |
| `internal/auth/auth.go`, `internal/auth/oidc.go`, `internal/api/server.go` and their tests; `web/src/pages/SettingsPage.tsx`, locales, `docs/configure/accounts-and-sso.md`, `docs/self-hosting/configuration.md` | OIDC email linking needs `email_verified`, an unlinked account and an address a member did not set; signed-in users can link by hand (`POST /api/auth/oidc/link`); `OIDC_RECOVERY` turns off forced OIDC. The same files also document and expose `MCP_OAUTH_ENABLED` and OAuth account revocation | Security fix and optional MCP OAuth; offer upstream |
| `web/src/components/ScannerDrawer.tsx`, `web/src/components/Scanner.test.tsx` | Report the server's real transfer count instead of the requested count | Pre-existing fork fix, not MCP-related; offer upstream |

The full rationale lives in `openspec/changes/mcp-http-loopback/design.md`
(decision 4). Drop each exception once upstream has it.

## Fork-only files (new; no upstream counterpart, so no merge conflicts)

- `internal/mcp/` — the MCP server, tool handlers, in-process invocation
  (`invoke.go`) and tests
- `internal/oauth/` — OAuth 2.1 provider setup, manual clients, SQLite grant
  storage, introspection, revocation, and tests
- `internal/api/mcp_oauth.go`, `internal/api/mcp_oauth_clients.go`, and their
  `mcp_oauth*_test.go` tests — OAuth discovery, authorization, consent, token,
  MCP authentication, and client-management HTTP handlers
- `internal/auth/oauth_revocation_test.go` — password change/reset revocation
  and logout-preservation tests
- `internal/db/migrations/027_mcp_oauth.sql` — OAuth clients, codes, PKCE,
  tokens, assertions, and provider-secret tables
- `web/src/pages/OAuthConsentPage.tsx`,
  `web/src/components/settings/OAuthClientsPanel.tsx`, and their tests — the
  consent screen and reusable user/admin OAuth client cards
- `docs/configure/mcp-oauth.md` — client setup, subpath discovery, and
  revocation documentation
- `internal/api/mcp_bridge.go` — serves the authed route table in-process and
  holds what REST cannot do (GetVariant, full-projection ListItems, no-print
  OpenItem/TransferItem) plus the MCP-facing input/result types
- `internal/api/fork_exceptions_test.go`, `internal/api/fork_handlers_test.go`
  — tests for the exceptions above and handler coverage moved from the
  removed shared layer
- `docs/configure/mcp-server.md`, `docs/mcp-tools.md` — MCP documentation
- `openspec/` — change specs and specs
- `internal/db/migrations/026_email_self_set.sql`,
  `internal/db/migrations/028_legacy_email_self_set.sql`,
  `web/src/components/settings/SsoLinkCard.tsx`,
  `docs/configure/sso-account-linking.md` — OIDC account linking and the legacy provenance backfill
- `changelog.d/` — changelog fragments

## Sync notes (2026-12-28, upstream 1.25.0)

- Migration numbers interleave with upstream's: fork `026_email_self_set`,
  `027_mcp_oauth`, `028_legacy_email_self_set` sort lexically between upstream's
  `026_printer_rotation`…`029_partial_stock_tracking`. Migrations are tracked by
  filename and applied in lexical order; the chains are independent (different
  tables), so this is safe. At the next sync, renumber any *unreleased* fork
  migrations above upstream's latest number.
- `web/scripts/docs/screenshots.ts` — pins `locale: "en-US"` on the
  Playwright contexts. Upstream 1.23.0 added browser-locale UI language
  auto-detection, so on non-English machines the docs screenshots rendered in
  the machine's language and the script's English locators failed. Offer
  upstream.
- The 13 locales upstream added in 1.23.0 (`it`, `pt-BR`, `pl`, `sv`, `nb`,
  `da`, `fi`, `cs`, `ja`, `zh-CN`, `zh-TW`, `ko`, `tr`) carry the fork's OAuth
  and SSO-linking keys with **English placeholder values**.
  shortcut: untranslated strings in those locales, replace with real
  translations when a translator is available. `make i18n-check` only verifies
  key presence and placeholder parity, not translation quality.

## Other intentional diffs vs upstream

- `go.mod` / `go.sum` — add `github.com/modelcontextprotocol/go-sdk` (MCP server) and `authelia.com/provider/oauth2` (OAuth 2.1), and require Go 1.27
- `web/src/generated/help/index.ts` — generated by the docs build; includes the
  MCP docs pages. Regenerate with `make docs-build`, never edit by hand.
- `README.md`, `docs/api.md`, `docs/architecture.md`,
  `.github/workflows/docker-publish.yml`, `.gitignore`, `web/package.json`,
  `web/package-lock.json` — small pre-existing fork additions (MCP docs links,
  packaging), unrelated to the handler architecture.
- `graphify-out/` — local knowledge-graph tooling output.
