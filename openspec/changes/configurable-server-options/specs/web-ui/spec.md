# Spec Delta

## ADDED Requirements

### Requirement: Setup link and unconfigured environment screen
On an uninitialized instance whose setup mode is `token` or `disabled`, the web UI SHALL show only the message "This environment has not yet been configured. Please follow the link you were provided to proceed." unless a `token` setup mode is opened through a setup link (`/setup?token=<token>`). A setup link SHALL show the admin setup form and submit the token with it.

#### Scenario: Visitor without a setup link sees the generic message
- **WHEN** a visitor opens `/` on an uninitialized instance whose setup mode is `token`
- **THEN** the UI displays "This environment has not yet been configured. Please follow the link you were provided to proceed." and renders no setup form, login form, or other navigation

#### Scenario: Setup link opens the admin setup form
- **WHEN** a visitor opens `/setup?token=abc123` on an uninitialized instance whose setup mode is `token`
- **THEN** the UI renders the admin account setup form, removes the token from the address bar without reloading, and includes the token as `setup_token` when submitting `POST /api/auth/setup`

#### Scenario: Rejected setup token shows a generic error
- **WHEN** the setup form is submitted with a token the server rejects
- **THEN** the UI shows an error telling the visitor the setup link is invalid or expired and to request a new one, without revealing any other detail

#### Scenario: Disabled setup mode never shows a setup form
- **WHEN** a visitor opens `/` or `/setup?token=anything` on an uninitialized instance whose setup mode is `disabled`
- **THEN** the UI displays the generic "not yet configured" message and renders no setup form

#### Scenario: Open setup mode is unchanged
- **WHEN** a visitor opens `/` on an uninitialized instance whose setup mode is `open`
- **THEN** the UI shows the existing first-run setup form without requiring a token

#### Scenario: Setup link on an initialized instance goes to login
- **WHEN** a visitor opens `/setup?token=abc123` on an instance that is already initialized
- **THEN** the UI removes the token from the address bar and shows the normal login screen

### Requirement: Printing controls follow the printing capability
The web UI SHALL hide every printing control when the reported printing capability is `disabled`, and SHALL offer only the browser PDF driver when it is `browser_only`. Hidden controls SHALL include the Label Printing settings panel, print and reprint buttons, print prompts in scanning, purchase, shopping, open, and transfer flows, and the product form's label print mode field.

#### Scenario: Printing disabled hides the Label Printing panel
- **WHEN** an admin opens Settings, including through `/settings?tab=printing`, on an instance reporting printing `disabled`
- **THEN** **Label Printing** is absent from both the desktop sub-navigation and the mobile dropdown, the tab parameter falls back to the default panel, and `/api/printers` and `/api/label-templates` are not requested

#### Scenario: Printing disabled hides print actions in flows
- **WHEN** a user scans a barcode, completes a purchase in the Scanner drawer or Shopping Mode, or views product and item actions on an instance reporting printing `disabled`
- **THEN** no print, reprint, or "print labels" control or prompt is displayed

#### Scenario: Browser-only mode limits printer drivers
- **WHEN** an admin opens the printer form on an instance reporting printing `browser_only`
- **THEN** the driver selector offers only the browser PDF driver and no endpoint field is shown

### Requirement: OIDC controls follow the OIDC capability
When the reported OIDC capability is `false`, the web UI SHALL hide all OIDC configuration and sign-in controls: the OIDC section of the Users & SSO panel, the "Sign in with OIDC" control on the login screen, and any Force OIDC behavior. The panel SHALL be labeled **Users** instead of **Users & SSO**.

#### Scenario: OIDC disabled hides SSO settings
- **WHEN** an admin opens Settings on an instance reporting `oidc: false`
- **THEN** the navigation shows **Users** instead of **Users & SSO**, the panel shows household user management only, and no OIDC fields are rendered

#### Scenario: OIDC disabled hides the OIDC sign-in control
- **WHEN** an unauthenticated visitor opens the login screen on an initialized instance reporting `oidc: false`
- **THEN** only the email and password form is shown and no OIDC sign-in link or automatic redirect occurs

### Requirement: Operator-managed settings are shown read-only
For every setting group the instance reports as operator-managed, the web UI SHALL replace that group's editable fields with a read-only summary marked as managed by the provider, SHALL never display secret values or the managed LLM base URL, and SHALL leave the group out of the panel's `PATCH /api/settings` payload.

#### Scenario: Managed AI settings show a read-only summary
- **WHEN** an admin opens **AI & Classification** on an instance reporting `managed_settings` containing `llm`
- **THEN** the panel shows the managed provider and model with a note that AI is provided and configured by the service operator, renders no editable LLM fields or Save button for them, and still lets admins run AI features such as bulk reclassification

#### Scenario: Managed base URL is read-only
- **WHEN** an admin opens **General** on an instance reporting `managed_settings` containing `base_url`
- **THEN** the Base URL is displayed as read-only text, and saving other General fields sends no `base_url` in the request

### Requirement: Household timezone setting
The **General** settings panel SHALL let an admin view and change the household timezone from a searchable list of IANA timezone names. The panel SHALL show the effective timezone even when none has been saved, and saving SHALL send only the timezone field. The server SHALL reject unknown timezone names with HTTP 422.

#### Scenario: Admin changes the household timezone
- **WHEN** an admin selects `America/Denver` in the General panel and saves
- **THEN** the application sends `PATCH /api/settings` with `{"timezone": "America/Denver"}`, shows confirmation, and the Notifications card afterwards reports digest times in `America/Denver`

#### Scenario: Effective default timezone is shown before any change
- **WHEN** an admin opens the General panel on an instance with no saved household timezone and a default timezone of `UTC`
- **THEN** the timezone field shows `UTC` as the current effective value

#### Scenario: Unknown timezone is rejected
- **WHEN** a client sends `PATCH /api/settings` with `{"timezone": "Mars/Olympus"}`
- **THEN** the server responds with HTTP 422 and the stored timezone is unchanged
