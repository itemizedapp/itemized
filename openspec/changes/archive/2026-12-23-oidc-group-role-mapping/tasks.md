# Tasks

## 1. Backend OIDC Scopes & Claim Extraction

- [x] 1.1 Extend `OIDCConfig` in `internal/auth/oidc.go` with `Scopes`, `GroupsClaim`, and `AdminGroup` fields plus `AdminGroupEnabled()` and `EffectiveGroupsClaim()` helpers, and add `ParseOIDCScopes` (defaulting to `openid profile email`, always ensuring `openid`, and deduplicating) used by both `BeginAuth` and `CompleteAuth`. Verify with unit tests covering empty, custom, duplicate, and missing-`openid` inputs.
- [x] 1.2 Implement group claim extraction in `internal/auth/oidc.go` inspecting the verified ID token first, checking exact top-level keys (e.g. URI-namespaced claims) before dot-separated nested paths (e.g. `realm_access.roles`), accepting string arrays or single strings, and falling back to `provider.UserInfo` (verifying `sub` match and failing auth on transport or mismatch errors) only when the claim is absent. Expose extracted groups on `OIDCResult`. Verify with an `httptest` mock OIDC/JWKS/UserInfo test suite in `internal/auth/oidc_test.go` covering ID-token-only (UserInfo not called), UserInfo fallback, nested and dotted keys, single string vs array, AD/LDAP DN exact match, UserInfo failure, and `sub` mismatch.

## 2. Backend OIDC Role Sync & Last-Admin Guard

- [x] 2.1 Update `FindOrLinkOIDCUser` in `internal/auth/auth.go` (or add a compatible option/method) to accept optional role synchronization (`syncRole bool, targetRole string`) inside a transaction: sync role on every login for existing linked, newly email-linked, and auto-provisioned users; write only when the role changes; do not auto-promote the first user on an empty DB when role sync is active; and keep the last remaining `admin` (signaling skipped demotion) instead of demoting them. Keep existing behavior unchanged when role sync is disabled.
- [x] 2.2 Add unit tests in `internal/auth/auth_test.go` verifying disabled mode unchanged behavior, member promotion, admin demotion when another admin exists, last-admin protection, email-link role sync, no-op when role is unchanged, and empty-DB first user receiving `member` when role sync is enabled without admin group.

## 3. Backend API Settings & Callback Wiring

- [x] 3.1 Update `oidcConfig`, `handleGetSettings`, `handleUpdateSettings`, and `handleOIDCCallback` in `internal/api/server.go` to load `oidc_scopes`/`OIDC_SCOPES`, `oidc_groups_claim`/`OIDC_GROUPS_CLAIM`, and `oidc_admin_group`/`OIDC_ADMIN_GROUP`, expose them in `GET /api/settings`, normalize values on `PATCH /api/settings` (collapsing scope whitespace, trimming claim/group, preserving empty values so env fallback/defaults work), reject them with HTTP 403 in `AUTH_MODE=home_assistant`, disable/ignore them in Demo Mode, apply role sync on callback, and log a warning when last-admin demotion is skipped.
- [x] 3.2 Add API tests in `internal/api/` (`api_test.go`, `ha_mode_test.go`, `demo_test.go`) verifying `GET`/`PATCH /api/settings` round-trip and whitespace normalization, HA mode HTTP 403 rejection, Demo Mode isolation, and end-to-end callback role sync with warning on last-admin demotion skip.

## 4. Web UI & Localization

- [x] 4.1 Add `oidc_scopes`, `oidc_groups_claim`, and `oidc_admin_group` to `AppSettings` in `web/src/api.ts`, and update `web/src/components/settings/UsersSsoPanel.tsx` with an **OIDC Scopes** input (placeholder `openid profile email`) and an opt-in **Assign Admin role from OIDC group** checkbox (disabled in Demo Mode or until Issuer URL and Client ID are set) revealing **Groups claim** (`groups`) and **Admin group** (`itemized-admins`). Unchecking clears `oidc_admin_group` on save.
- [x] 4.2 Add localized strings for the new OIDC controls across `web/src/locales/{en,de,es,fr,nl}.json` (following `web/src/locales/glossary.md`).
- [x] 4.3 Add Vitest coverage in `web/src/pages/SettingsPage.test.tsx` verifying field rendering, gating on Issuer/Client ID and Demo Mode, toggling on/off revealing and clearing `oidc_admin_group`, and partial `PATCH /api/settings` payload persistence. Verify with `npm test -- --run` in `web/`.

## 5. Documentation

- [x] 5.1 Add `OIDC_SCOPES`, `OIDC_GROUPS_CLAIM`, and `OIDC_ADMIN_GROUP` rows to `docs/self-hosting/configuration.md` with defaults, examples, UI editability, and links, and verify `go test ./internal/docsverify/...` passes.
- [x] 5.2 Update `docs/configure/accounts-and-sso.md` to document configurable OIDC scopes and opt-in Admin group role mapping (including IdP-side access gating, UserInfo fallback, and last-admin protection), keeping the guide under 1,000 words with a leading screenshot, lowercase `itemized` outside sentence starts, and valid `capabilities:`/`screens:` front matter.

## 6. Integration Verification

- [x] 6.1 Run `go test ./...`, `go vet ./...`, `gopls check` on Go files, frontend tests (`npm test -- --run` in `web/`), `make docs-build` (without regenerating screenshots), `make docs-check`, and `make build`, fixing any reported errors and confirming generated docs, in-app help, `README.md`, `web/dist`, and `./itemized` build cleanly.

## 7. Changelog Fragment

- [x] 7.1 Add `changelog.d/Added/oidc-group-role-mapping.md` following `.agents/rules/changelog.md` with a concise user-facing bullet and an indented `Upgrade note:` documenting the optional `OIDC_SCOPES`, `OIDC_GROUPS_CLAIM`, and `OIDC_ADMIN_GROUP` environment variables, and verify with `make release-check`.
