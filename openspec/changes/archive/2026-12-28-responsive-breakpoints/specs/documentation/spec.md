# Spec Delta

## MODIFIED Requirements

### Requirement: Help inside the app
The web application SHALL include a `/help` view presented in the UI as **User Guide** bundling the user guide for its own version, available offline and searchable, reachable from the sidebar footer (`BookOpen` icon labeled `"User Guide"`), the contextual Help drawer footer (`"Open User Guide"`), the `?` keyboard shortcuts cheat sheet (`"Open User Guide →"`), and the keyboard shortcut `g` then `?` (`"Open User Guide"`), while preserving the `/help` and `/help/*` URL paths. `/help` and `/help/*` SHALL use `"User Guide"` as the page title, `"Search User Guide"` for the search field label, `"Back to User Guide"` for the article back link, and the same consistent, top-anchored, independently scrollable left vertical sub-navigation (`"User Guide navigation"`) and independently scrollable content pane on desktop (`>= lg`, `>= 1024px`, preventing two sidebars from appearing simultaneously alongside the `896px+` main sidebar) and custom styled grouped dropdown menu (`"User Guide"`) on narrower viewports (`< lg`, `< 1024px`) as Settings, organizing **Overview** (`/help`) and all user guide pages under `Get started`, `Use itemized`, and `Configure & connect`. Each in-app guide page SHALL be under 1000 words with a screenshot first. Links between user guide pages SHALL navigate inside the app; links to admin or developer pages SHALL open the corresponding documentation website URL in a new tab. The User Guide bundle SHALL be lazy-loaded only when the `/help` view or contextual Help panel is opened so initial app bundle size is unaffected.

#### Scenario: Offline help
- **WHEN** the installed app is offline and the user opens **User Guide** (`/help`) and searches for `"ZPL"`
- **THEN** matching sections of the label printing guide are found and displayed from the bundled offline data

#### Scenario: Version match
- **WHEN** a self-hosted instance runs an older release than the public docs website
- **THEN** its in-app User Guide shows the user guide for the exact version that instance is running

#### Scenario: Keyboard shortcut opens Help
- **WHEN** a user presses `g` then `?` outside an input field
- **THEN** the application navigates to `/help`

#### Scenario: Navigating guides via Help sub-navigation and mobile grouped dropdown
- **WHEN** a user views `/help` or `/help/*` on desktop (`>= 1024px`) or narrower viewports (`< 1024px`) and selects a guide from the independently scrollable desktop left sub-navigation (`"User Guide navigation"`) or custom grouped mobile dropdown (`"User Guide"` with `Get started`, `Use itemized`, `Configure & connect`)
- **THEN** the application navigates directly to `/help/<slug>`, highlights that guide as active without shifting the left sub-navigation vertically or horizontally, scrolls the left navigation independently of the article pane on desktop, and allows returning to **Overview** (`/help`) from the same selector
