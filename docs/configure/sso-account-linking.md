---
title: Linking accounts to single sign-on
summary: How an existing itemized account gets linked to an OIDC identity, and how to recover when you cannot sign in.
audience: user
entry_point: configure
order: 4
capabilities:
  - user-auth
screens: []
---

![Settings page with the Account & Preferences panel](../assets/settings.png)

## Automatic linking by email

On a first OIDC sign-in, itemized links the identity to an existing account with the same email address only if all of these are true:

- The ID token contains `email_verified: true`.
- The account is not linked to another identity.
- A member did not set the email address themselves.

During an upgrade, existing member accounts are treated as having unknown email provenance. Automatic linking is refused for those accounts until the user links by hand; newly created accounts keep the normal provenance tracking.

authentik sends `email_verified: false` by default. Replace its `email` scope mapping with one that returns `true`, and only do so if users cannot set their own unverified address. Some other providers do not send the claim at all. Linking by hand works with any provider.

## Linking by hand

1. Sign in with your email and password.
2. Open **Settings → Account & Preferences**.
3. In the **Single sign-on** card, enter your current password and select **Link single sign-on**.
4. Sign in at your provider.

This also replaces an existing link, for example after you move to another provider. If you only ever signed in through SSO, an Admin must first reset your password.

## When you cannot sign in

With **Force OIDC login** on, password sign-in is off. If your account cannot be linked automatically:

1. Set `OIDC_RECOVERY=true` in the environment and restart itemized.
2. Sign in with your password and link your account as described above.
3. Remove `OIDC_RECOVERY` and restart.

`OIDC_RECOVERY` turns off forced OIDC even when you enabled it in Settings.
