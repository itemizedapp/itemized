---
title: Household accounts and OIDC SSO
summary: Manage household users, Admin and Member roles, passwords, appearance, quick actions, and optional OpenID Connect single sign-on.
audience: user
entry_point: configure
order: 3
capabilities:
  - user-auth
  - subpath-ingress
screens:
  - settings/account
  - settings/oidc
  - settings/users
---

![Settings page showing the left navigation and Account & Preferences panel](../assets/settings.png)

Itemized supports multiple household members with **Admin** and **Member** roles, local password login, and optional OIDC single sign-on.

## Home Assistant managed accounts

When itemized runs from the `itemized-ha-app` add-on with `AUTH_MODE=home_assistant`, Home Assistant supplies the signed-in user on every request. In that mode:

- No separate itemized sign-in, setup, logout, OIDC, user creation, role editing, or password reset is shown or accepted; those endpoints return HTTP 403.
- The signed-in user is identified by Home Assistant's immutable user ID. **Admin** comes from the `system-admin` group and all other users are **Member**; role and display-name changes in Home Assistant apply on the next request.
- **Account & Preferences** shows a read-only “Managed by Home Assistant” identity summary while keeping **Appearance**, **Quick Actions**, and device-local **Scanner Camera** editable.
- **Users & SSO** hides the OIDC card, Add User form, and role dropdowns, but administrators can still delete departed or legacy accounts.
- Personal API tokens (`itm_...`) continue to work for Home Assistant integrations, blueprints, and REST sensors, and can be approved directly in the browser via `/pair/<code>` (`POST /api/auth/pairing`). Other Bearer tokens, including legacy itemized session tokens, are rejected with HTTP 401. Forwarded host/proto headers are honored only from peers in `HA_TRUSTED_PROXIES`.

Switching `AUTH_MODE` back to `local` restores normal itemized accounts. If the database has no local-password users, the first-run admin setup appears again. See [Home Assistant mode](../self-hosting/README.md#home-assistant-mode) for the environment variables and wrapper setup.

## Updating your own account and preferences

Every user can open **Settings → Account & Preferences** to:

- Update their email address or change their password (enter your current password and a new password of at least 8 characters).
- Choose an **Appearance** theme (**System**, **Light**, or **Dark**).
- Switch **Quick Actions** between **Enabled** and **Disabled** (enabled by default, showing one-tap **Open**, **Consume**, and **Add to Cart** buttons; disable if you scan printed labels instead).
- Choose **Scanner Camera** (**Auto**, **On**, or **Off** — saved on this device/browser only): **Auto** starts the camera on mobile and keeps it off on desktop, **On** always starts it (including desktop webcams), and **Off** keeps it hidden and auto-focuses the barcode input for USB/Bluetooth hardware scanners while leaving the manual **Camera** button available.

## Managing household users

Administrators can open **Settings → Users & SSO** and use the **Household Users** card to:

- Add new household members with an email address, temporary password, and role (**Member** or **Admin**).
- Promote or demote existing users between **Member** and **Admin**.
- Delete accounts that no longer need access.

Members can browse, scan, and manage inventory, categories, and locations; only Admins can access the **Admin** settings panels (General, Users & SSO, AI & Classification, and Label Printing).

## Connecting OIDC SSO

Under **Settings → Users & SSO → OIDC Single Sign-On (Optional)**, enter your identity provider's **Issuer URL**, **Client ID**, and **Client Secret** (works with Authentik, Authelia, Pocket ID, Keycloak, and other Authorization Code + PKCE providers). Set your provider's redirect URI to `<BASE_URL>/api/auth/oidc/callback`.

When itemized runs beneath a static subpath, `BASE_URL` must include that subpath (for example `https://home.example.com/itemized`) so the registered redirect URI matches the public URL. OIDC is not available in `AUTH_MODE=home_assistant`, and it is not guaranteed behind Home Assistant's dynamic Ingress prefixes with local authentication because each session receives a different callback URL; use a stable direct subpath for OIDC.

An existing account is linked on first sign-in only under certain conditions. See [Linking accounts to single sign-on](sso-account-linking.md), also if you cannot sign in.

Once Issuer URL and Client ID are set, you can optionally configure:

- **OIDC Scopes** (defaults to `openid profile email`; `openid` is always included) to request extra scopes such as `groups` or `entitlements`.
- **Auto-provision new household members on OIDC login** to create `member` accounts automatically on first sign-in.
- **Force OIDC login** to redirect the login screen directly to your IdP and disable local password sign-in.
- **Assign Admin role from OIDC group** (disabled by default) to set a **Groups claim** (defaults to `groups`; supports nested dot-paths like `realm_access.roles` and falls back to the UserInfo endpoint when absent from the ID token) and an exact **Admin group** value. Matching users become **Admin** and all other OIDC users become **Member** on every sign-in. Access gating stays in your identity provider, and the last remaining Admin is never demoted.

Select **Save OIDC Settings** to apply your changes.
