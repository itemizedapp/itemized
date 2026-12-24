# Proposal

## Why

Itemized currently hardcodes OIDC scopes to `openid profile email`, ignores group/role claims, and leaves every OIDC-authenticated user's role unchanged after initial provisioning. Self-hosted administrators using IdPs such as Authentik, Authelia, Pocket ID, or Keycloak (GitHub issue #80) want to request custom OIDC scopes (for example `groups` or `entitlements`) and optionally grant `admin` role based on a group claim while letting the IdP continue to handle access gating.

## What Changes

- **Configurable OIDC scopes** (`oidc_scopes` setting / `OIDC_SCOPES` env var):
  - Default to `openid profile email` when unset, always ensuring `openid` is included and deduplicating entries.
- **Opt-in OIDC Admin group role mapping** (`oidc_groups_claim` / `OIDC_GROUPS_CLAIM` and `oidc_admin_group` / `OIDC_ADMIN_GROUP`):
  - Disabled by default when `oidc_admin_group` is empty, preserving existing behavior (no role changes on login; auto-provisioned users get `member`, or `admin` on an empty database).
  - When `oidc_admin_group` is configured, read group memberships from the configured claim (defaulting to `groups` when `oidc_groups_claim` is empty) in the verified ID token, falling back to the provider's UserInfo endpoint when absent from the ID token (verifying matching `sub` and failing authentication if UserInfo errors).
  - Support exact top-level claim keys (including keys with dots such as URI-namespaced claims), dot-separated nested paths (such as `realm_access.roles`), JSON string arrays, and single string values. Match `oidc_admin_group` as an exact trimmed string without comma splitting.
  - Access gating remains in the IdP (no separate member/allowlist group in itemized): users matching `oidc_admin_group` receive `admin`, and all other OIDC users receive `member`.
  - Sync the user's role on every OIDC login (existing linked users, newly email-linked users, and newly auto-provisioned users), writing only when the role changes.
  - When `oidc_admin_group` is configured on an empty database, do not auto-promote the first OIDC user unless they belong to `oidc_admin_group`.
  - Preserve last-admin lockout protection: if an OIDC login would demote the last remaining `admin` in SQLite, keep them `admin` and log a warning.
- **Settings API & mode enforcement**:
  - Expose `oidc_scopes`, `oidc_groups_claim`, and `oidc_admin_group` in `GET /api/settings` and accept them in `PATCH /api/settings` (normalized by trimming/collapsing whitespace as appropriate).
  - Reject changes in `AUTH_MODE=home_assistant` with HTTP 403 and ignore/disable in Demo Mode, matching existing `oidc_*` settings.
- **Web UI & localization**:
  - In **Settings → Users & SSO**, add an **OIDC Scopes** input and an opt-in **"Assign Admin role from OIDC group"** checkbox (disabled in Demo Mode or until Issuer URL and Client ID are set) that reveals **Groups claim** and **Admin group** inputs. Unchecking it clears `oidc_admin_group` on save.
  - Add corresponding translations across all five supported locales (`en`, `de`, `es`, `fr`, `nl`).
- **Documentation**:
  - Document `OIDC_SCOPES`, `OIDC_GROUPS_CLAIM`, and `OIDC_ADMIN_GROUP` in `docs/self-hosting/configuration.md`.
  - Document configurable scopes and opt-in Admin group mapping in `docs/configure/accounts-and-sso.md`.

## Capabilities

### New Capabilities
<!-- None: all changes extend existing user-auth, web-ui, and documentation capabilities. -->

### Modified Capabilities
- `user-auth`: Extend `Optional OIDC authentication` with configurable `oidc_scopes` / `OIDC_SCOPES`, and add `Opt-in OIDC admin group role mapping` covering claim extraction, UserInfo fallback, per-login role sync, empty-DB behavior, and last-admin protection.
- `web-ui`: Extend `Authentication and settings views` so **Users & SSO** provides **OIDC Scopes** and opt-in Admin group role mapping controls with Demo Mode and configuration-prerequisite gating.
- `documentation`: Add requirement documenting `OIDC_SCOPES`, `OIDC_GROUPS_CLAIM`, and `OIDC_ADMIN_GROUP` in `docs/self-hosting/configuration.md` and task guidance in `docs/configure/accounts-and-sso.md`.

## Impact

- **Backend**: `internal/auth/oidc.go`, `internal/auth/auth.go`, `internal/api/server.go`, plus unit and API tests in `internal/auth/` and `internal/api/`.
- **Frontend**: `web/src/api.ts`, `web/src/components/settings/UsersSsoPanel.tsx`, `web/src/locales/{en,de,es,fr,nl}.json`, and `web/src/pages/SettingsPage.test.tsx`.
- **Docs**: `docs/self-hosting/configuration.md`, `docs/configure/accounts-and-sso.md`, plus regenerated `README.md` and in-app Help bundle.
- **Database**: No schema migration required; uses the existing `settings` key/value table and `users.role` column.
