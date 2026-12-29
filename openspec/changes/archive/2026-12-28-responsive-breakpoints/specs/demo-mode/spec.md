# Spec Delta

## MODIFIED Requirements

### Requirement: Demo mode banner and UI adaptations
When `GET /api/auth/status` indicates `demo_mode: true`, the web UI SHALL display a full-width top-of-window banner above the `itemized` logo and header on desktop and mobile (including above the open mobile drawer and absorbing `env(safe-area-inset-top)` on mobile), hide Logout, and keep Settings AI inputs read-only without exposing any API key.

#### Scenario: Demo banner displays reset countdown
- **WHEN** the web UI loads with `demo_mode: true` and a `demo_reset_at` timestamp on either a desktop (`>= 896px`) or mobile (`< 896px`) viewport
- **THEN** a full-width top banner is visible across all pages at the very top of the window above both the `itemized` brand logo and `<header>` (remaining above the `itemized` logo when the mobile navigation drawer is open), displaying demo mode status and a live countdown (and/or reset time) until `demo_reset_at`

#### Scenario: Non-demo mode preserves fixed mobile header layout
- **WHEN** the web UI loads with `demo_mode: false` on a mobile viewport
- **THEN** no demo banner is rendered and the mobile `<header>` retains its fixed top positioning and safe-area inset layout

#### Scenario: Logout control is hidden in demo mode
- **WHEN** the web UI renders the navigation sidebar with `demo_mode: true`
- **THEN** the Logout button is not rendered

#### Scenario: UI refreshes data after reset boundary passes
- **WHEN** the client clock passes `demo_reset_at` while a visitor has the demo open
- **THEN** the frontend invalidates cached queries (including `auth-status`) so the banner updates to the new `demo_reset_at` and displayed inventory reflects the freshly reset dataset
