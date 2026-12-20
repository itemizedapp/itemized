# Spec Delta

## ADDED Requirements

### Requirement: Admin-only sidebar update indicator with per-version dismissal
When an authenticated administrator views the app shell, Demo Mode is inactive, and `GET /api/auth/status` includes `update_available`, the sidebar footer SHALL render a subtle update indicator/pill displaying the available version and linking to **Settings → General** (or the release page), alongside a dismiss control for that specific version. Dismissing a version SHALL persist that version string in browser `localStorage` (`itemized_dismissed_update_version`) so the indicator stays hidden for that version on reload and automatically reappears when a newer `latest_version` is published. Non-admin users and Demo Mode sessions SHALL NOT see the indicator.

#### Scenario: Admin dismisses sidebar badge for a specific version
- **WHEN** `update_available.latest_version` is `"1.18.0"` and an admin clicks dismiss on the sidebar update indicator
- **THEN** `itemized_dismissed_update_version` is set to `"1.18.0"`, the sidebar indicator hides immediately and stays hidden on reload, and the indicator reappears if `latest_version` later becomes `"1.19.0"`

#### Scenario: Non-admin member never sees sidebar update indicator
- **WHEN** a `member` user loads the app while a newer stable release is cached
- **THEN** no update indicator is rendered in the sidebar

### Requirement: Updates and Version card in Admin General settings
**Settings → Admin → General** SHALL include an **Updates & Version** card showing the running `app_version`, update status (up-to-date or available version with a release notes link—always visible here even when the sidebar badge was dismissed), last-checked timestamp, a manual **Check now** button (disabled when update checks are disabled or locked), an opt-out toggle for automatic update checks, and a link to `PRIVACY.md`. When `update_check_source` is `"env"` or `"managed"`, the toggle SHALL be disabled/locked with explanatory text (`"Managed by DISABLE_UPDATE_CHECK environment variable"` or `"Managed by operator"`).

#### Scenario: Locked toggle displays env-managed explanation
- **WHEN** `GET /api/settings` returns `update_check_enabled: false` and `update_check_source: "env"`
- **THEN** the toggle and **Check now** button are disabled and the card displays `"Managed by DISABLE_UPDATE_CHECK environment variable"`

#### Scenario: Dismissed sidebar badge remains visible in Settings
- **WHEN** an admin has dismissed `"1.18.0"` in the sidebar and opens **Settings → Admin → General**
- **THEN** the **Updates & Version** card still displays that `"1.18.0"` is available with a link to its release notes
