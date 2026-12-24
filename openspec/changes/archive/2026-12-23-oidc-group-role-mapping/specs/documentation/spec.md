# Spec Delta

## ADDED Requirements

### Requirement: Document OIDC scopes and admin group role mapping
`docs/self-hosting/configuration.md` SHALL list `OIDC_SCOPES`, `OIDC_GROUPS_CLAIM`, and `OIDC_ADMIN_GROUP` with defaults, examples, UI editability, and links. `docs/configure/accounts-and-sso.md` SHALL document configurable OIDC scopes, opt-in Admin group role mapping (including IdP-side access gating, UserInfo fallback, and last-admin protection), remain under 1,000 words with a leading screenshot, and use lowercase `itemized` outside sentence starts.

#### Scenario: Configuration reference documents new OIDC environment variables
- **WHEN** `OIDC_SCOPES`, `OIDC_GROUPS_CLAIM`, and `OIDC_ADMIN_GROUP` are read by the backend
- **THEN** `docs/self-hosting/configuration.md` lists all three rows with defaults and links, and `go test ./internal/docsverify/...` passes

#### Scenario: Accounts and SSO guide stays concise and passes docs checks
- **WHEN** `make docs-check` runs after updating `docs/configure/accounts-and-sso.md`
- **THEN** the guide covers configurable OIDC scopes and Admin group role mapping, stays under 1,000 words with a leading screenshot, follows lowercase `itemized` brand casing outside sentence starts, and `make docs-check` succeeds
