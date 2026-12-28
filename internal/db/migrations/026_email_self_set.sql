-- A member-chosen email address is not trusted for linking OIDC identities.
ALTER TABLE users ADD COLUMN email_self_set INTEGER NOT NULL DEFAULT 0;
