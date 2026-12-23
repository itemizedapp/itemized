- **OIDC scopes and Admin group role mapping.** Configure custom OIDC scopes and optionally assign the Admin role from an OIDC group claim (with UserInfo fallback and last-admin protection) under Settings → Users & SSO.
  Upgrade note: Adds optional `OIDC_SCOPES`, `OIDC_GROUPS_CLAIM`, and `OIDC_ADMIN_GROUP` environment variables; disabled by default so existing OIDC setups require no changes.
