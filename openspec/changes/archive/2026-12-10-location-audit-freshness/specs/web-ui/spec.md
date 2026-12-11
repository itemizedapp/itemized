# Spec Delta

## MODIFIED Requirements

### Requirement: Categories and locations management views
The web application SHALL provide views to create, edit, nest, and delete `Category` and `Location` trees, including renaming categories and locations, changing or clearing their parent via the hierarchical drill-down selector (excluding the edited node and its descendants from valid parent choices), toggling `is_freezer` on locations, and—when at least one printer is configured—triggering a location QR label print from the Locations list or Location detail view. On `/locations` and `/locations/:id`, the UI SHALL also surface location audit freshness without nagging about undated items:
- Locations with `last_audited_at` set SHALL display when they were last audited (`Audited today` or `Audited Xd ago`); locations with `last_audited_at = null` SHALL display `Never audited` only when `item_count > 0` (omitting `Never audited` on empty container locations).
- When `audit_interval_days > 0`, locations with `item_count > 0` whose `last_audited_at` is `null` or older than `audit_interval_days` SHALL display a subtle overdue-audit badge, and `/locations` SHALL show a compact top callout summarizing how many populated locations are due for an audit. When `audit_interval_days === 0` or zero populated locations are overdue, overdue badges and the top callout SHALL be hidden.
- Populated locations (`item_count > 0`, or on `/locations/:id`) SHALL provide a direct **Audit** action that opens the Scanner in `Inventory` mode pre-selected to that location.
- Inventory status tabs (`In Stock`, `Due Soon`, `Overdue`, `All`) SHALL remain unchanged without adding undated/"ghost item" filters or alerts.

#### Scenario: Printing a location label from the UI
- **WHEN** `printers_enabled` is `true` and a user clicks Print Label on a Location detail view (or the print icon on a location row)
- **THEN** the application triggers a `location` label print and displays confirmation or any printer warning

#### Scenario: Omitting location print buttons when no printers are configured
- **WHEN** `printers_enabled` is `false` and a user views `/locations` or `/locations/:id`
- **THEN** the per-location `Print location label` icon buttons on `/locations` and the `Print Location Label` header button on `/locations/:id` are not rendered

#### Scenario: Displaying audit freshness and overdue badges only on populated locations
- **WHEN** `audit_interval_days` is `90`, parent location `Kitchen` has `item_count = 0` and `last_audited_at = null`, child `Pantry` has `item_count = 8` and `last_audited_at` 105 days ago, and child `Fridge` has `item_count = 4` and `last_audited_at` 5 days ago
- **THEN** `Kitchen` shows neither `Never audited` nor an overdue badge, `Pantry` shows `Audited 105d ago` with an overdue badge, `Fridge` shows `Audited 5d ago` without an overdue badge, and `/locations` displays a top callout noting 1 location is due for audit

#### Scenario: Disabling audit reminders hides overdue badges and callout
- **WHEN** `audit_interval_days` is `0`
- **THEN** `/locations` and `/locations/:id` hide overdue-audit badges and the top overdue callout while still showing `Audited Xd ago` for previously audited locations

#### Scenario: Launching Audit mode directly from a location
- **WHEN** a user clicks **Audit** on `Pantry` from `/locations` or `/locations/:id`
- **THEN** the Scanner opens in `Inventory` mode with `Pantry` pre-selected as the audit location

#### Scenario: Editing a category inline on the Categories page
- **WHEN** a user clicks Edit on a category row on `/categories`, updates its name and/or changes its parent (including selecting `Top-level` to clear the parent), and saves
- **THEN** the application sends `PATCH /api/categories/{id}` with the updated `name` and `parent_id`, exits edit mode, and refreshes the category list, sidebar tree, and product views with the updated name and hierarchy

#### Scenario: Editing a location inline on the Locations page
- **WHEN** a user clicks Edit on a location row on `/locations`, updates its name, changes or clears its parent, and/or toggles the `Freezer` checkbox, and saves
- **THEN** the application sends `PATCH /api/locations/{id}` with the updated `name`, `parent_id`, and `is_freezer`, exits edit mode, and refreshes the location list, sidebar tree, and product views (showing or hiding the freezer indicator accordingly)

#### Scenario: Editing a location from the Location detail view
- **WHEN** a user clicks Edit on `/locations/:id`, updates the location's name, parent, or `Freezer` flag, and saves
- **THEN** the application sends `PATCH /api/locations/{id}` and updates the Location detail header (`hierarchy_name` and freezer status) as well as cached location and product queries

#### Scenario: Preventing circular parent selection in the edit parent picker
- **WHEN** a user edits a category or location that has children or grandchildren and opens its parent selector
- **THEN** the edited node itself and all of its descendants are excluded from the selectable parent options (both in drill-down browsing and cross-hierarchy search)

#### Scenario: Canceling an edit or displaying an API validation error
- **WHEN** a user clicks Cancel while editing a category or location
- **THEN** edit mode closes without sending a request and the row remains unchanged
- **AND** if saving fails with an API error, the edit form remains open and displays the error message inline

### Requirement: Authentication and settings views
The web application SHALL provide dedicated views for first-run Admin setup, Login (displaying an OIDC sign-in button when OIDC is configured, or automatically redirecting to `/api/auth/oidc/login` without rendering the local email/password form when Force OIDC is active on an initialized instance), and Settings organized into navigable panels synced to the URL query parameter (`/settings?tab=<id>`, defaulting to `account`): a consistent, top-anchored, independently scrollable left vertical sub-navigation and independently scrollable content pane on desktop (`>= md`) collapsing to a custom styled grouped dropdown menu preserving hierarchy (closing on selection, outside click, or `Escape`) on mobile (`< md`), grouped into **Personal** panels accessible to all authenticated users (**Account & Preferences** [`account`]: email, password, appearance theme, and quick-actions preference; **Notifications** [`notifications`]: PWA push device enrollment, test notification, and daily digest preferences; **API Tokens** [`api-tokens`]: personal Bearer token creation and revocation) and **Admin** panels visible only to administrators (**General** [`general`]: `base_url`, `due_date_average_count`, `currency_code`, `timezone`, and `audit_interval_days`; **Users & SSO** [`users-sso`]: household user management and OIDC configuration including Force OIDC; **AI & Classification** [`ai`]: LLM product classification provider settings; **Label Printing** [`printing`]: printers CRUD + test print and ZPL label template editor with variable reference and reset-to-default). General, OIDC, and AI & Classification forms SHALL each save independently via partial `PATCH /api/settings` requests. In the General panel, when `base_url_source` is `"env"`, the Base URL input SHALL be read-only with a `"Managed by BASE_URL environment variable"` notice and omitted from `PATCH /api/settings`; when not env-managed, the input SHALL bind to `base_url_configured` with the effective `base_url` shown as a placeholder and SHALL include `base_url` in `PATCH /api/settings` only when edited (so saving unrelated General fields never persists a request-derived URL, and clearing the input reverts to the derived fallback). When an authenticated user clicks Logout, the web application SHALL revoke the session via `POST /api/auth/logout`, clear cached authenticated application data, reset the browser route to `/`, and immediately transition to the Login view (or trigger the Force OIDC redirect when Force OIDC is active) without requiring a manual page refresh.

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
