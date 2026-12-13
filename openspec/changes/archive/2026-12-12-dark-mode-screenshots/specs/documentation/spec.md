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

User guide pages SHALL be under 600 words each and lead with a screenshot. The keyboard shortcuts guide SHALL be generated from the app's canonical shortcut table so the `?` overlay and the guide cannot drift. An automated screenshot script SHALL capture up-to-date UI screenshots in both light (`docs/assets/<name>.png`) and dark (`docs/assets/<name>-dark.png`) modes against a seeded local Itemized instance (using demo seed data) under `prefers-color-scheme: light` and `prefers-color-scheme: dark`, while suppressing all demo-mode banners, inline demo-mode notices, demo-session copy, and demo-disabled control states on standard user guide screenshots so screenshots reflect a normal household instance and can be refreshed reproducibly.

#### Scenario: First steps
- **WHEN** a new user opens Getting started
- **THEN** it walks them from first-run setup to adding a product, scanning/recording stock, and checking Due Soon and Shopping List, with a screenshot, in a few minutes of reading

#### Scenario: Getting started and AI guides reflect onboarding and free-tier presets
- **WHEN** a user reads `docs/get-started/getting-started.md` or `docs/configure/upc-and-ai.md` (in static docs or offline in-app Help)
- **THEN** Getting started covers starter categories/locations, confirming timezone & currency, and optional AI setup on the Get Started card, and UPC lookup & AI classification covers quick-setup presets (Google Gemini, Groq, Ollama), free-tier key setup, and **Test Connection** while both pages stay under 600 words and follow lowercase `itemized` brand casing

#### Scenario: Keyboard reference matches the app
- **WHEN** a shortcut is added to or changed in the app's canonical shortcut table
- **THEN** the `?` keyboard shortcuts overlay and the keyboard shortcuts guide both reflect the change after the next docs build with no separate manual edit

#### Scenario: Automated screenshot capture
- **WHEN** a contributor runs the screenshot capture target
- **THEN** it launches or connects to a seeded Itemized instance and captures both light (`docs/assets/<name>.png`) and dark (`docs/assets/<name>-dark.png`) variants for every documented view (including `mobile-pwa.png` and `mobile-pwa-dark.png`) under `prefers-color-scheme: light` and `prefers-color-scheme: dark` without any demo-mode banners, inline `"Disabled in demo mode"` indicators, demo-session helper copy, or demo-disabled control states (including Settings panel views such as `settings.png`, `settings-notifications.png`, and `settings-printers.png`), with `settings-printers.png` and `settings-printers-dark.png` scrolled down in the Label Printing Settings content pane to frame the Label Designer with its rendered live preview and 3×3 layout grid visible, and `make docs-build` packages both light and dark assets into `dist/docs/assets/`

#### Scenario: Word count limit enforced
- **WHEN** a user guide page exceeds 600 words
- **THEN** the docs check fails and names the page and its word count

#### Scenario: Push notifications guide and contextual Help
- **WHEN** a user clicks **Learn more** on the Push Notifications card in Settings (or opens the Push Notifications guide in Help)
- **THEN** the Push Notifications user guide opens covering device enrollment, HTTPS/iOS requirements, daily digest toggles and send time, and test notifications, and `docs-check` verifies `push-notifications` capability and `settings/notifications` screen coverage
