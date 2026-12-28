## ADDED Requirements

### Requirement: OIDC email linking is restricted
The system SHALL link an OIDC identity to an existing account by email only when the ID token asserts `email_verified` as true, the account has no linked identity and a member did not set its email address.

#### Scenario: Unverified email matches an account
- **WHEN** an unlinked identity signs in with an existing account's email and `email_verified` is false or absent
- **THEN** sign-in is refused and the account stays unlinked

#### Scenario: Member took someone else's address
- **WHEN** a verified identity signs in with an address a member set on their own account
- **THEN** sign-in is refused

#### Scenario: Account already linked
- **WHEN** another identity signs in with a linked account's email
- **THEN** sign-in is refused and the existing link stays

#### Scenario: Already linked identity
- **WHEN** a linked identity signs in without `email_verified`
- **THEN** sign-in succeeds, matched on issuer and subject

### Requirement: Users can link their own account
The system SHALL let a signed-in user link an identity after entering their current password, and SHALL complete the link only in that user's browser session.

#### Scenario: Link from Settings
- **WHEN** a user enters their password, signs in at the provider and returns with the same session
- **THEN** the identity is linked, replacing any earlier one

#### Scenario: Callback without that session
- **WHEN** the callback arrives without a session of the user who started linking
- **THEN** nothing is linked

#### Scenario: Recovery under forced OIDC
- **WHEN** `OIDC_RECOVERY` is true
- **THEN** password sign-in works even if forced OIDC is saved in settings

### Requirement: Password changes revoke OAuth tokens
The system SHALL revoke a user's OAuth codes and tokens in the same transaction as a password change or an admin password reset. Logout SHALL NOT revoke them.

#### Scenario: Admin resets a password
- **WHEN** an admin resets a user's password
- **THEN** that user's OAuth access and refresh tokens are rejected

#### Scenario: Logout
- **WHEN** a user signs out of the web app
- **THEN** their connected clients keep working
