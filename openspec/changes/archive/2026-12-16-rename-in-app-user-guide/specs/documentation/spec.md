## MODIFIED Requirements

### Requirement: Help inside the app
The web application SHALL include a `/help` view presented in the UI as **User Guide** bundling the user guide for its own version, available offline and searchable, reachable from the sidebar footer (`BookOpen` icon labeled `"User Guide"`), the contextual Help drawer footer (`"Open User Guide"`), the `?` keyboard shortcuts cheat sheet (`"Open User Guide →"`), and the keyboard shortcut `g` then `?` (`"Open User Guide"`), while preserving the `/help` and `/help/*` URL paths. `/help` and `/help/*` SHALL use `"User Guide"` as the page title, `"Search User Guide"` for the search field label, `"Back to User Guide"` for the article back link, and the same consistent, top-anchored, independently scrollable left vertical sub-navigation (`"User Guide navigation"`) and independently scrollable content pane on desktop (`>= md`) and custom styled grouped dropdown menu (`"User Guide"`) on mobile (`< md`) as Settings, organizing **Overview** (`/help`) and all user guide pages under `Get started`, `Use itemized`, and `Configure & connect`. Each in-app guide page SHALL be under 600 words with a screenshot first. Links between user guide pages SHALL navigate inside the app; links to admin or developer pages SHALL open the corresponding documentation website URL in a new tab. The User Guide bundle SHALL be lazy-loaded only when the `/help` view or contextual Help panel is opened so initial app bundle size is unaffected.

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
- **WHEN** a user views `/help` or `/help/*` on desktop or mobile and selects a guide from the independently scrollable desktop left sub-navigation (`"User Guide navigation"`) or custom grouped mobile dropdown (`"User Guide"` with `Get started`, `Use itemized`, `Configure & connect`)
- **THEN** the application navigates directly to `/help/<slug>`, highlights that guide as active without shifting the left sub-navigation vertically or horizontally, scrolls the left navigation independently of the article pane on desktop, and allows returning to **Overview** (`/help`) from the same selector

### Requirement: Contextual help
Every page header outside `/help` and `/help/*`, the Scan / Action drawer, the Merge Products and Reclassify Products dialogs, and each Settings card's "Learn more" link SHALL provide a contextual Help action (`HelpCircle`) that opens the matching guide section beside the current screen on desktop (or as a bottom/slide-over sheet on mobile) without closing the current screen or dialog or discarding any entered form state. When viewing `/help` or `/help/*`, the top-right page header SHALL omit the contextual `Help` button so it does not open a redundant drawer over the User Guide. The contextual Help drawer footer SHALL display `"Offline User Guide (<version>)"` and link to `/help` as `"Open User Guide"`. Nothing about Help usage SHALL be stored on the device or user account. Contextual Help SHALL use the local bundled guide so it works offline. Each Settings card screen ID SHALL be declared by exactly one guide page.

#### Scenario: Help while scanning or purchasing
- **WHEN** a user has the Scan / Action drawer open with form fields filled in and activates its Help action
- **THEN** the barcode scanning guide opens in the contextual Help panel, and closing the panel returns to the Scan / Action drawer with all entered values preserved

#### Scenario: Help from a page header
- **WHEN** a user activates the Help button in the page header on `/locations`
- **THEN** the locations and categories guide opens in the contextual Help panel without leaving `/locations`

#### Scenario: Header Help button omitted on User Guide routes
- **WHEN** a user views `/help` or `/help/*`
- **THEN** the top-right header omits the contextual `Help` button while non-`/help` routes continue to render it

#### Scenario: Learn more from a Settings card
- **WHEN** a user activates "Learn more" on the Label Printers card in Settings
- **THEN** the label printing guide section opens beside Settings without discarding unsaved edits on the Settings page

#### Scenario: Screen ID without a page
- **WHEN** a change adds a Help link for a screen ID (such as `settings/unknown`) that no docs page declares
- **THEN** the docs check fails and names the offending screen ID and file
