# Spec Delta

## MODIFIED Requirements

### Requirement: Authentication and settings views
The web application SHALL provide dedicated views for first-run Admin setup, Login (displaying an OIDC sign-in button when OIDC is configured, or automatically redirecting to `/api/auth/oidc/login` without rendering the local email/password form when Force OIDC is active on an initialized instance), and Settings organized into navigable panels synced to the URL query parameter (`/settings?tab=<id>`, defaulting to `account`): a consistent, top-anchored, independently scrollable left vertical sub-navigation and independently scrollable content pane on desktop (`>= md`) collapsing to a custom styled grouped dropdown menu preserving hierarchy (closing on selection, outside click, or `Escape`) on mobile (`< md`), grouped into **Personal** panels accessible to all authenticated users (**Account & Preferences** [`account`]: email, password, appearance theme, and quick-actions preference; **Notifications** [`notifications`]: PWA push device enrollment, test notification, and daily digest preferences; **API Tokens** [`api-tokens`]: personal Bearer token creation and revocation) and **Admin** panels visible only to administrators (**General** [`general`]: `base_url`, `due_date_average_count`, `currency_code`, `timezone`, and `audit_interval_days`; **Users & SSO** [`users-sso`]: household user management and OIDC configuration including Force OIDC, configurable scopes, and opt-in Admin group role mapping; **AI & Classification** [`ai`]: LLM product classification provider settings; **Label Printing** [`printing`]: printers CRUD + test print and ZPL label template editor with variable reference and reset-to-default). General, OIDC, and AI & Classification forms SHALL each save independently via partial `PATCH /api/settings` requests. In the General panel, when `base_url_source` is `"env"`, the Base URL input SHALL be read-only with a `"Managed by BASE_URL environment variable"` notice and omitted from `PATCH /api/settings`; when not env-managed, the input SHALL bind to `base_url_configured` with the effective `base_url` shown as a placeholder and SHALL include `base_url` in `PATCH /api/settings` only when edited (so saving unrelated General fields never persists a request-derived URL, and clearing the input reverts to the derived fallback). When an authenticated user clicks Logout, the web application SHALL revoke the session via `POST /api/auth/logout`, clear cached authenticated application data, reset the browser route to `/`, and immediately transition to the Login view (or trigger the Force OIDC redirect when Force OIDC is active) without requiring a manual page refresh.

When `GET /api/auth/status` reports `auth_mode: "home_assistant"`, the web application SHALL:
- Display `user.display_name || user.username || user.email` as the signed-in user label in navigation and Settings;
- Omit the Logout button from the navigation shell;
- Display a Home Assistant access-required message (without local login or setup forms) if `user` is `null`;
- In **Account & Preferences**, omit the email/password edit form in favor of a read-only Home Assistant identity summary (`"Managed by Home Assistant"`) while keeping **Appearance** (theme) and **Quick Actions** editable;
- In **Users & SSO**, hide the OIDC configuration card, user creation form, and role-editing controls (indicating Home Assistant manages users and roles) while retaining the delete button for non-self user rows so admins can prune departed or legacy accounts.

#### Scenario: Non-admin user opens Settings
- **WHEN** a logged-in `member` opens Settings (including via a direct admin tab URL such as `/settings?tab=printing`)
- **THEN** only the **Personal** navigation group (`Account & Preferences`, `Notifications`, `API Tokens`) is displayed, any admin tab parameter falls back to `Account & Preferences`, the **Admin** navigation group and panels are hidden, and admin API endpoints (`/api/settings`, `/api/users`, `/api/printers`, `/api/label-templates`) are not queried

#### Scenario: Switching Settings panels updates the URL and active panel
- **WHEN** a logged-in `admin` clicks **Label Printing** in the Settings sub-navigation (or opens the custom mobile dropdown and selects **Label Printing** under **Admin**)
- **THEN** the URL updates to `/settings?tab=printing`, **Label Printing** is indicated as the active navigation item, the desktop left sub-navigation remains anchored at the exact same top and left position without shifting and scrolls independently of the content pane, and the Label Printers and ZPL Label Templates cards are rendered in the content area

#### Scenario: Mobile Settings dropdown preserves Personal and Admin grouping
- **WHEN** a logged-in `admin` opens the custom mobile Settings dropdown on a mobile viewport (`< md`)
- **THEN** the popover menu displays **Personal** (`Account & Preferences`, `Notifications`, `API Tokens`) and **Admin** (`General`, `Users & SSO`, `AI & Classification`, `Label Printing`) group headings, closes when selecting an item, clicking outside, or pressing `Escape`, whereas a logged-in `member` sees only the **Personal** group

#### Scenario: Admin changes another user's role in Settings
- **WHEN** `auth_mode` is `local` and a logged-in `admin` opens the **Users & SSO** panel in Settings and changes another user's role dropdown in Household Users from `member` to `admin` (or `admin` to `member`)
- **THEN** the application calls `PATCH /api/users/{id}` with the new role, refreshes the user list, and displays confirmation (while keeping the signed-in admin's own role non-editable)

#### Scenario: Admin configures OIDC options in Settings
- **WHEN** `auth_mode` is `local` and a logged-in `admin` opens **Users & SSO** in Settings
- **THEN** both the "Auto-provision new household members on OIDC login" and "Force OIDC login" checkboxes under OIDC settings are disabled until both Issuer URL and Client ID are populated, and saving persists `oidc_auto_provision` and `oidc_force` (alongside the other OIDC fields) via `PATCH /api/settings` without requiring or overwriting unrelated General or LLM fields

#### Scenario: Admin configures OIDC scopes and Admin group mapping in Settings
- **WHEN** `auth_mode` is `local` and a logged-in `admin` opens **Users & SSO** in Settings with Issuer URL and Client ID populated
- **THEN** the **OIDC Scopes** input is editable (placeholder `openid profile email`), the **Assign Admin role from OIDC group** checkbox is enabled (disabled when Issuer URL/Client ID are empty or in Demo Mode), toggling it on reveals the **Groups claim** (placeholder `groups`) and **Admin group** (placeholder `itemized-admins`) inputs, and saving persists `oidc_scopes`, `oidc_groups_claim`, and `oidc_admin_group` via `PATCH /api/settings` with all labels localized across supported locales

#### Scenario: Unchecking Admin group mapping clears oidc_admin_group on save
- **WHEN** `oidc_admin_group` was previously configured and an admin unchecks **Assign Admin role from OIDC group** and saves OIDC settings
- **THEN** the `PATCH /api/settings` payload sends `oidc_admin_group: ""` so role mapping is disabled without requiring a separate boolean setting

#### Scenario: Admin saves General or AI settings independently
- **WHEN** a logged-in `admin` edits **Base URL** or **Location Audit Interval (days)** in the **General** panel (or **LLM Provider** in **AI & Classification**) and clicks its Save button
- **THEN** the application sends a partial `PATCH /api/settings` payload containing only that panel's fields and displays confirmation

#### Scenario: Env-managed Base URL is read-only in General settings
- **WHEN** `GET /api/settings` returns `base_url_source: "env"` and an admin views **Settings → General** and saves a currency, audit interval, or due-date average change
- **THEN** the Base URL input is disabled/read-only displaying `"Managed by BASE_URL environment variable"` and the `PATCH /api/settings` payload omits `base_url`

#### Scenario: Saving currency without editing Base URL does not persist derived URL
- **WHEN** `GET /api/settings` returns `base_url_source: "request"`, `base_url_configured: ""`, and `base_url: "http://localhost:8080"`, and the admin changes `currency_code` without modifying Base URL
- **THEN** the Base URL input displays `http://localhost:8080` as placeholder text and `PATCH /api/settings` omits `base_url`

#### Scenario: Unauthenticated user lands on login screen with Force OIDC active
- **WHEN** `auth_mode` is `local` and an unauthenticated visitor opens the application on an initialized instance where `GET /api/auth/status` returns `oidc_enabled: true` and `oidc_force: true`
- **THEN** the login view does not render the local email/password form, automatically redirects the browser to `/api/auth/oidc/login`, and displays a redirecting message with a manual "Sign in with OIDC" fallback link

#### Scenario: Logging out returns the user to the login screen immediately
- **WHEN** `auth_mode` is `local` and an authenticated user (signed in via local credentials or optional OIDC) on any route (such as `/` or `/settings`) clicks the Logout button
- **THEN** the application calls `POST /api/auth/logout`, clears cached authenticated data, resets the URL path to `/`, and immediately renders the Login view without requiring a manual page refresh

#### Scenario: Logging out with Force OIDC active initiates OIDC redirect
- **WHEN** `auth_mode` is `local` and an authenticated user on an initialized instance with `oidc_enabled: true` and `oidc_force: true` clicks the Logout button
- **THEN** the application calls `POST /api/auth/logout`, clears cached authenticated data, resets the URL path to `/`, and immediately renders the unauthenticated Force OIDC view which redirects the browser to `/api/auth/oidc/login` without requiring a manual page refresh

#### Scenario: Home Assistant mode adapts navigation, Account, and Users views
- **WHEN** `GET /api/auth/status` returns `auth_mode: "home_assistant"` with a signed-in admin user having `display_name: "Alice"`
- **THEN** the sidebar/drawer displays `"Alice"` without a Logout button, **Account & Preferences** hides email/password inputs while allowing theme and quick-action updates, and **Users & SSO** hides the OIDC card, Add User form, and role dropdowns while allowing deletion of non-self users

#### Scenario: Direct unauthenticated access in Home Assistant mode explains how to open the app
- **WHEN** `GET /api/auth/status` returns `auth_mode: "home_assistant"` and `user: null`
- **THEN** the application displays an informational screen instructing the user to open itemized via Home Assistant rather than rendering a local email/password or first-run setup form
