# Design

## Context

See [proposal.md](proposal.md) for motivation and scope.

Today, OIDC lives across three files on the backend and one panel on the frontend:
- `internal/auth/oidc.go`: `OIDCConfig` holds `Issuer`, `ClientID`, `ClientSecret`, `RedirectURL`, `AutoProvision`, and `Force`. Both `BeginAuth` and `CompleteAuth` hardcode `[]string{oidc.ScopeOpenID, "profile", "email"}`. `CompleteAuth` verifies the ID token and decodes only the `email` claim without calling UserInfo.
- `internal/auth/auth.go`: `FindOrLinkOIDCUser` matches `(oidc_issuer, oidc_subject)` or `email` and returns the user without updating `role`. Auto-provisioned users receive `member`, or `admin` if the `users` table has zero rows. Nearby `UpsertHomeAssistantUser` sets an existing precedent for IdP-driven role updates.
- `internal/api/server.go`: `oidcConfig` resolves OIDC settings from SQLite `settings` with `OIDC_*` env fallbacks (returning empty `OIDCConfig{}` in Demo Mode). `handleGetSettings` and `handleUpdateSettings` expose/update `oidc_*` keys and reject them with HTTP 403 when `AUTH_MODE=home_assistant`.
- `web/src/components/settings/UsersSsoPanel.tsx`: renders the OIDC configuration card with `oidc_auto_provision` and `oidc_force` gated on `oidcConfigured` and `!demoMode`.

## Goals / Non-Goals

**Goals:**
- Support configurable OIDC scopes (`oidc_scopes` / `OIDC_SCOPES`) with safe defaults and `openid` enforcement.
- Support opt-in Admin group role assignment (`oidc_groups_claim` / `OIDC_GROUPS_CLAIM`, `oidc_admin_group` / `OIDC_ADMIN_GROUP`) that works across common self-hosted IdPs (Authentik, Authelia, Pocket ID, Keycloak, AD/LDAP DNs, URI-namespaced claims).
- Sync roles on every OIDC login while preserving last-admin lockout protection.
- Require zero SQLite schema migrations.

**Non-Goals:**
- Access gating / allowlist enforcement via a separate member group (the IdP controls who can log in).
- Mid-session role revocation or polling the IdP for group changes outside OIDC login.
- Supporting OIDC in `AUTH_MODE=home_assistant` or Demo Mode.
- Comma-splitting or regex/glob matching on `oidc_admin_group`.

## Decisions

### 1. Three settings with implicit enablement
- **Choice**: Add `oidc_scopes` (`OIDC_SCOPES`), `oidc_groups_claim` (`OIDC_GROUPS_CLAIM`), and `oidc_admin_group` (`OIDC_ADMIN_GROUP`). Treat empty `oidc_admin_group` as feature disabled. When `oidc_admin_group` is non-empty and `oidc_groups_claim` is empty, default the claim name to `"groups"`.
- **Rationale**: Avoids a redundant `oidc_role_sync_enabled` boolean that could drift out of sync with `OIDC_ADMIN_GROUP` env configuration or partial `PATCH /api/settings` calls. Matches how `oidc_issuer`/`oidc_client_id` implicitly define `Enabled()`.
- **Alternative considered**: Adding a separate `oidc_member_group` allowlist and boolean toggle. Rejected because the IdP already gates app access and a single admin group keeps itemized's model minimal.

### 2. Scope normalization (`ParseOIDCScopes` / `NormalizeOIDCScopes`)
- **Choice**: Add a helper in `internal/auth/oidc.go`:
  - Split on whitespace (`strings.Fields`).
  - If empty, return `[]string{oidc.ScopeOpenID, "profile", "email"}`.
  - Otherwise deduplicate preserving order, and prepend `oidc.ScopeOpenID` if not already present.
  - Reuse the same helper in `BeginAuth`, `CompleteAuth`, and `PATCH /api/settings` normalization (note: empty `oidc_scopes` saved in DB or left blank keeps the default display/behavior cleanly—in `GET /api/settings`, return the resolved normalized string `"openid profile email"` when unset, or return stored normalized value if set).
- **Rationale**: Prevents accidental misconfiguration that drops `openid` (breaking OIDC) and keeps stored whitespace clean.

### 3. Claim extraction: ID token first, UserInfo fallback, exact key before dot-path
- **Choice**: When `cfg.AdminGroupEnabled()` (`strings.TrimSpace(cfg.AdminGroup) != ""`):
  1. Unmarshal the verified ID token into `map[string]any`.
  2. Look up `claimName` (`strings.TrimSpace(cfg.GroupsClaim)`, defaulting to `"groups"`):
     - First check exact key match `raw[claimName]` (handles URI-namespaced claims like `https://example.com/roles` that contain literal dots).
     - If not found, split on `.` and walk nested `map[string]any` objects (handles Keycloak's `realm_access.roles`).
  3. If the claim key is absent from the ID token, call `provider.UserInfo(ctx, oauth2.StaticTokenSource(token))`:
     - Verify `userInfo.Subject == idToken.Subject` (reject with error on mismatch).
     - If `provider.UserInfo` returns an error, fail `CompleteAuth` (HTTP 401 on callback) so a transient IdP error cannot silently demote an admin.
     - Unmarshal UserInfo claims into `map[string]any` and run the same lookup.
  4. Value normalization: accept `[]any` (extracting string elements) or a single `string`. Compare each trimmed element for exact equality with `strings.TrimSpace(cfg.AdminGroup)`.
  5. If the claim is absent from both ID token and a valid UserInfo response (or empty), treat groups as empty (`member`, subject to last-admin guard).
- **Rationale**: Covers Authentik/Pocket ID/Keycloak (ID token) and Authelia (UserInfo by default) with zero extra HTTP calls when the claim is already in the ID token. Exact-match-first avoids breaking URI-namespaced claims while supporting nested claims.
- **Note**: Populate `OIDCResult.Groups` (or `OIDCResult.HasGroupsClaim` + `Groups`) and pass the desired role (`*string` or `roleSyncEnabled bool, targetRole string`) to `FindOrLinkOIDCUser` so `internal/auth/oidc.go` stays decoupled from SQLite.

### 4. Exact trimmed group match without comma splitting
- **Choice**: Match `oidc_admin_group` as a single exact trimmed string (no comma splitting).
- **Rationale**: LDAP/Active Directory DN group values (for example `CN=Itemized Admins,OU=Groups,DC=example,DC=com`) legitimately contain commas; splitting on commas would corrupt them.

### 5. Per-login role sync with empty-DB guard and last-admin protection
- **Choice**: Extend `FindOrLinkOIDCUser` (or add a companion method / option parameter keeping callers clear) so when `syncRole` is enabled with `desiredRole` (`"admin"` or `"member"`):
  - Execute lookup/link/create and role update inside a SQLite transaction.
  - **Existing linked user** (`oidc_issuer`, `oidc_subject` match) or **email-linked user**: if `currentRole != desiredRole`:
    - If `currentRole == RoleAdmin && desiredRole == RoleMember`, count rows with `role = 'admin'`; if `adminCount <= 1`, keep `RoleAdmin` and signal `roleDemotionSkipped = true` so the API handler logs a warning (do not fail login).
    - Otherwise update `role` and `updated_at` (skipping DB write when unchanged).
  - **Auto-provisioned user**: assign `desiredRole` directly instead of auto-promoting the first user when `users` is empty.
  - When `syncRole` is disabled (`oidc_admin_group` empty), preserve the exact existing behavior unchanged.
- **Rationale**: Reuses the exact `adminCount <= 1` invariant from `UpdateUserRole`, protects admins from locking themselves out via a typo in `oidc_groups_claim` or `oidc_admin_group`, and prevents a non-admin from accidentally gaining admin on a fresh env-configured instance.
- **Alternative considered**: Bypassing `ErrLastAdmin` as `UpsertHomeAssistantUser` does. Rejected because HA's `system-admin` group is fixed by Supervisor, whereas OIDC claim/group names are free-form admin configuration.

### 6. API settings & Web UI design
- **Backend (`internal/api/server.go`)**:
  - `OIDCConfig` gets `Scopes`, `GroupsClaim`, `AdminGroup` plus `EffectiveGroupsClaim()` and `AdminGroupEnabled()` helpers.
  - `oidcConfig()` populates them via `s.getSetting` with env vars `OIDC_SCOPES`, `OIDC_GROUPS_CLAIM`, `OIDC_ADMIN_GROUP`.
  - `handleGetSettings` returns `oidc_scopes`, `oidc_groups_claim`, `oidc_admin_group`.
  - `handleUpdateSettings` adds all three to the HA-mode 403 list and the `allowed` map (`!s.DemoMode`). When saving `oidc_scopes`, normalize whitespace via `strings.Join(strings.Fields(v), " ")` (preserving `""` if cleared so env fallback or default applies cleanly — wait: let's confirm `strings.Join(auth.ParseOIDCScopes(raw), " ")` vs storing `""` when blank: storing `""` when cleared or deleting the setting prevents locking out env fallback, while `ParseOIDCScopes` ensures `openid` whenever non-empty). For `oidc_groups_claim` and `oidc_admin_group`, trim surrounding whitespace.
  - In `handleOIDCCallback`, if `cfg.AdminGroupEnabled()`, compute `desiredRole` from `res.Groups` and pass it into role sync; log a warning if demotion of the last admin was skipped.
- **Frontend (`web/src/components/settings/UsersSsoPanel.tsx`, `web/src/api.ts`, `web/src/locales/*.json`)**:
  - Add `oidc_scopes`, `oidc_groups_claim`, and `oidc_admin_group` to `AppSettings` in `web/src/api.ts`.
  - Add an **OIDC Scopes** input (`placeholder={t("settings.oidc.scopesPlaceholder")}`, disabled in Demo Mode).
  - Add an opt-in checkbox **Assign Admin role from OIDC group** (`roleMappingEnabled`, initialized to `settings.oidc_admin_group !== ""`, disabled when `demoMode || !oidcConfigured`).
  - When checked (and `oidcConfigured` and `!demoMode`), reveal **Groups claim** (placeholder `groups`) and **Admin group** (placeholder `itemized-admins`).
  - On submit, send `oidc_scopes`, `oidc_groups_claim`, and `oidc_admin_group: oidcConfigured && roleMappingEnabled ? oidcAdminGroup : ""` (so unchecking clears `oidc_admin_group` cleanly).
  - Localize all new labels/placeholders/helper copy in `web/src/locales/{en,de,es,fr,nl}.json` following `web/src/locales/glossary.md`.

### 7. Documentation
- Add `OIDC_SCOPES`, `OIDC_GROUPS_CLAIM`, and `OIDC_ADMIN_GROUP` rows to `docs/self-hosting/configuration.md` so `internal/docsverify/envvars_test.go` passes.
- Update `docs/configure/accounts-and-sso.md` with a concise subsection explaining custom scopes, opt-in Admin group role mapping, UserInfo fallback, IdP-side access gating, and last-admin protection (keeping the page well under 1,000 words with lowercase `itemized` outside sentence starts).

## Risks / Trade-offs

- **Session TTL lag** → Existing sessions remain valid for up to 30 days (`DefaultSessionTTL`); role changes take effect on the user's next OIDC login rather than mid-session. Acceptable for household self-hosted deployments and documented clearly.
- **Extra HTTP roundtrip on UserInfo fallback** → Only triggered when `oidc_admin_group` is set AND the configured claim is missing from the ID token. IdPs including the claim in the ID token incur zero extra latency.
- **Last-admin protection blocks demoting the sole admin** → Deliberate trade-off to prevent accidental lockout from a claim/group typo. Operators can promote a second admin first before demoting the original one, and a warning log makes the skipped demotion visible.
- **Mixed local + OIDC accounts** → Admins can still manually adjust roles in Household Users; for OIDC-mapped users, the next OIDC login re-syncs the role to match the IdP.
- **No `oidc_scopes` / `OIDC_SCOPES` env override surprise when UI clears input** → Clearing `oidc_scopes` in `PATCH /api/settings` stores `""` or deletes the setting key so it cleanly falls back to `OIDC_SCOPES` (if set) or `"openid profile email"`.

## Migration Plan

No database migration is required. Existing installations upgrade with `oidc_groups_claim` and `oidc_admin_group` empty (role mapping disabled) and `oidc_scopes` defaulting to `openid profile email`, preserving identical behavior until an administrator opts in.
