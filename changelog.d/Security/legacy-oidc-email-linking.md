- **Legacy OIDC email linking fails closed.** Existing member accounts are treated as having unknown email provenance during upgrade, so automatic linking is refused until the user links the identity explicitly under Settings, Account & Preferences.
  Upgrade note: Adds SQLite migration `028_legacy_email_self_set.sql`; existing member accounts may need manual OIDC linking after upgrading.
