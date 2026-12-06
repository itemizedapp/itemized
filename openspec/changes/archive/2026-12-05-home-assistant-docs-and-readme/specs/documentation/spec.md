## ADDED Requirements

### Requirement: Home Assistant App and integration documentation
The documentation SHALL provide a Home Assistant App guide at `docs/self-hosting/home-assistant.md` linked from `docs/self-hosting/README.md` (and generated `README.md`), plus an integration guide at `docs/configure/home-assistant.md` covering `itemized-hass` setup, browser pairing, live updates, entities, actions, and blueprints alongside zero-HACS REST docs.

#### Scenario: Home Assistant App appears in deployment options and README
- **WHEN** an operator reads the install platform table in `docs/self-hosting/README.md` or the generated `README.md`
- **THEN** a **Home Assistant** row links to `docs/self-hosting/home-assistant.md`, which explains one-click App installation for `itemizedapp/itemized-ha-app`, sidebar Ingress, default `auth_mode: home_assistant`, synced theme, `/app/<slug>` QR labels, cold SQLite backups, and pairing with `itemized-hass`, and the Ingress section signposts the App ahead of manual `TRUST_INGRESS_HEADER` local-mode setup

#### Scenario: Home Assistant integration guide covers itemized-hass and fits in-app Help
- **WHEN** a user reads `docs/configure/home-assistant.md` in static docs or offline in-app Help
- **THEN** the page is under 600 words with a leading screenshot and covers installing `itemized-hass` via HACS search, custom repository (`https://github.com/itemizedapp/itemized-hass`), or the My Home Assistant HACS badge, local App auto-detection vs. external server setup, `/pair/<code>` browser pairing, real-time SSE sync (`GET /api/events`), 4 sensors + expiration calendar + two-way `todo` shopping list, 6 native actions and Assist usage, integration-native blueprints, and Reconfigure/Reauth/Diagnostics

#### Scenario: API tokens and REST blueprint guides cross-link the integration as the primary path
- **WHEN** a user reads `docs/configure/api-tokens-and-integrations.md` or `docs/configure/home-assistant-blueprints.md`
- **THEN** both guides link to `home-assistant.md` as the primary Home Assistant option and frame manual `rest:` YAML sensors and `rest_command` blueprints as the zero-HACS alternative
