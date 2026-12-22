# Spec Delta

## MODIFIED Requirements

### Requirement: User guide
The documentation SHALL include a task-oriented user guide for people using Itemized. It SHALL cover:
- getting started
- inventory and expiration tracking (including due-soon, overdue, and rolling-average due-date rules)
- locations and categories (nested hierarchy and freezer locations)
- barcode and QR scanning workflows (Purchase, Consume, Open, Transfer, and Location Inventory Audit)
- variants and barcodes (including merging and bulk reclassification)
- UPC lookup and optional AI classification
- shopping list and minimum stock levels
- Zebra ZPL label printing and custom templates
- push notifications (PWA device enrollment, HTTPS and iOS Home Screen requirements, daily digests, and test notifications)
- API tokens and external integrations
- search and keyboard shortcuts
- household accounts and OIDC sign-in
- installing Itemized as a mobile PWA
- demo mode
- settings (reflecting every Settings panel and option under Personal and Admin navigation groups)
- troubleshooting

User guide pages SHALL be under 1000 words each and lead with a screenshot. The docs check SHALL emit a non-failing warning when a user guide page reaches 800 words or more and fail when a user guide page reaches 1000 words or more. The keyboard shortcuts guide SHALL be generated from the app's canonical shortcut table so the `?` overlay and the guide cannot drift. An automated screenshot script SHALL capture up-to-date UI screenshots in both light (`docs/assets/<name>.png`) and dark (`docs/assets/<name>-dark.png`) modes against a seeded local Itemized instance (using demo seed data) under `prefers-color-scheme: light` and `prefers-color-scheme: dark`, while suppressing all demo-mode banners, inline demo-mode notices, demo-session copy, and demo-disabled control states on standard user guide screenshots so screenshots reflect a normal household instance and can be refreshed reproducibly.

#### Scenario: First steps
- **WHEN** a new user opens Getting started
- **THEN** it walks them from first-run setup to adding a product, scanning/recording stock, and checking Due Soon and Shopping List, with a screenshot, in a few minutes of reading

#### Scenario: Getting started and AI guides reflect onboarding and free-tier presets
- **WHEN** a user reads `docs/get-started/getting-started.md` or `docs/configure/upc-and-ai.md` (in static docs or offline in-app Help)
- **THEN** Getting started covers starter categories/locations, confirming timezone & currency, and optional AI setup on the Get Started card, and UPC lookup & AI classification covers quick-setup presets (Google Gemini, Groq, Ollama), free-tier key setup, and **Test Connection** while both pages stay under 1000 words and follow lowercase `itemized` brand casing

#### Scenario: Keyboard reference matches the app
- **WHEN** a shortcut is added to or changed in the app's canonical shortcut table
- **THEN** the `?` keyboard shortcuts overlay and the keyboard shortcuts guide both reflect the change after the next docs build with no separate manual edit

#### Scenario: Automated screenshot capture
- **WHEN** a contributor runs the screenshot capture target
- **THEN** it launches or connects to a seeded Itemized instance and captures both light (`docs/assets/<name>.png`) and dark (`docs/assets/<name>-dark.png`) variants for every documented view (including `mobile-pwa.png` and `mobile-pwa-dark.png`) under `prefers-color-scheme: light` and `prefers-color-scheme: dark` without any demo-mode banners, inline `"Disabled in demo mode"` indicators, demo-session helper copy, or demo-disabled control states (including Settings panel views such as `settings.png`, `settings-notifications.png`, and `settings-printers.png`), with `settings-printers.png` and `settings-printers-dark.png` scrolled down in the Label Printing Settings content pane to frame the Label Designer with its rendered live preview and 3×3 layout grid visible, and `make docs-build` packages both light and dark assets into `dist/docs/assets/`

#### Scenario: Word count limit enforced
- **WHEN** a user guide page reaches 1000 words or more
- **THEN** the docs check fails and names the page and its word count

#### Scenario: Word count warning emitted before hard cap
- **WHEN** a user guide page has at least 800 words and fewer than 1000 words
- **THEN** the docs check succeeds and emits a non-failing warning naming the page and its word count

#### Scenario: Push notifications guide and contextual Help
- **WHEN** a user clicks **Learn more** on the Push Notifications card in Settings (or opens the Push Notifications guide in Help)
- **THEN** the Push Notifications user guide opens covering device enrollment, HTTPS/iOS requirements, daily digest toggles and send time, and test notifications, and `docs-check` verifies `push-notifications` capability and `settings/notifications` screen coverage

### Requirement: Help inside the app
The web application SHALL include a `/help` view presented in the UI as **User Guide** bundling the user guide for its own version, available offline and searchable, reachable from the sidebar footer (`BookOpen` icon labeled `"User Guide"`), the contextual Help drawer footer (`"Open User Guide"`), the `?` keyboard shortcuts cheat sheet (`"Open User Guide →"`), and the keyboard shortcut `g` then `?` (`"Open User Guide"`), while preserving the `/help` and `/help/*` URL paths. `/help` and `/help/*` SHALL use `"User Guide"` as the page title, `"Search User Guide"` for the search field label, `"Back to User Guide"` for the article back link, and the same consistent, top-anchored, independently scrollable left vertical sub-navigation (`"User Guide navigation"`) and independently scrollable content pane on desktop (`>= md`) and custom styled grouped dropdown menu (`"User Guide"`) on mobile (`< md`) as Settings, organizing **Overview** (`/help`) and all user guide pages under `Get started`, `Use itemized`, and `Configure & connect`. Each in-app guide page SHALL be under 1000 words with a screenshot first. Links between user guide pages SHALL navigate inside the app; links to admin or developer pages SHALL open the corresponding documentation website URL in a new tab. The User Guide bundle SHALL be lazy-loaded only when the `/help` view or contextual Help panel is opened so initial app bundle size is unaffected.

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

### Requirement: Home Assistant App and integration documentation
The documentation SHALL provide a Home Assistant App guide at `docs/self-hosting/home-assistant.md` linked from `docs/self-hosting/README.md` (and generated `README.md`), plus an integration guide at `docs/configure/home-assistant.md` covering `itemized-hass` setup, browser pairing, live updates, entities, actions, and blueprints alongside zero-HACS REST docs.

#### Scenario: Home Assistant App appears in deployment options and README
- **WHEN** an operator reads the install platform table in `docs/self-hosting/README.md` or the generated `README.md`
- **THEN** a **Home Assistant** row links to `docs/self-hosting/home-assistant.md`, which explains one-click App installation for `itemizedapp/itemized-ha-app`, sidebar Ingress, default `auth_mode: home_assistant`, synced theme, `/app/<slug>` QR labels, cold SQLite backups, and pairing with `itemized-hass`, and the Ingress section signposts the App ahead of manual `TRUST_INGRESS_HEADER` local-mode setup

#### Scenario: Home Assistant integration guide covers itemized-hass and fits in-app Help
- **WHEN** a user reads `docs/configure/home-assistant.md` in static docs or offline in-app Help
- **THEN** the page is under 1000 words with a leading screenshot and covers installing `itemized-hass` via HACS search, custom repository (`https://github.com/itemizedapp/itemized-hass`), or the My Home Assistant HACS badge, local App auto-detection vs. external server setup, `/pair/<code>` browser pairing, real-time SSE sync (`GET /api/events`), 4 sensors + expiration calendar + two-way `todo` shopping list, 6 native actions and Assist usage, integration-native blueprints, and Reconfigure/Reauth/Diagnostics

#### Scenario: API tokens and REST blueprint guides cross-link the integration as the primary path
- **WHEN** a user reads `docs/configure/api-tokens-and-integrations.md` or `docs/configure/home-assistant-blueprints.md`
- **THEN** both guides link to `home-assistant.md` as the primary Home Assistant option and frame manual `rest:` YAML sensors and `rest_command` blueprints as the zero-HACS alternative
