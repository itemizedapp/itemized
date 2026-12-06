# Proposal

## Why

Itemized's documentation and generated `README.md` still document Home Assistant primarily as manual `rest:` YAML sensors and `rest_command` blueprints, omitting the first-party Home Assistant App (`itemizedapp/itemized-ha-app`) from the deployment options table and omitting the `itemizedapp/itemized-hass` HACS custom integration (auto-detection, browser pairing, SSE live updates, sensors/calendar/two-way `todo`, 6 native actions, and integration-native blueprints).

## What Changes

- Add `docs/self-hosting/home-assistant.md` covering `itemized-ha-app` deployment, sidebar Ingress, default `auth_mode: home_assistant`, synced dark mode, `/app/<slug>` QR labels, cold SQLite backups, and pairing with `itemized-hass`.
- Update `docs/self-hosting/README.md` to add a **Home Assistant** row to the install platform table (which feeds `README.md`'s **Other Deployment Options** table via `make docs-build`) and clearly signpost `itemized-ha-app` ahead of manual `TRUST_INGRESS_HEADER` local-mode Ingress notes.
- Add `docs/configure/home-assistant.md` (`audience: user`, `< 600` words, leading screenshot) covering the `itemized-hass` custom integration: HACS search / custom repository / My Home Assistant badge install, local App auto-detection vs. external server, `/pair/<code>` browser pairing, real-time SSE sync (`GET /api/events`), 4 sensors + expiration calendar + two-way `todo` shopping list, 6 native Home Assistant actions & Assist/LLM usage, integration-native blueprints, and Reconfigure/Reauth/Diagnostics.
- Update `docs/configure/api-tokens-and-integrations.md` to center on Personal API Tokens, iOS Shortcuts, REST scripts, and browser pairing while linking to `home-assistant.md` as the primary Home Assistant integration path and keeping `rest:` sensors as the zero-HACS option.
- Update `docs/configure/home-assistant-blueprints.md` to highlight `itemized-hass`'s integration-native blueprints up front (no `rest_command` package or `secrets.yaml` required) and frame this guide clearly as the zero-HACS REST alternative.
- Regenerate `README.md` and offline in-app Help via `make docs-build` and add a changelog fragment.

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `documentation`: Add first-class documentation for deploying the Home Assistant App (`itemized-ha-app`) and configuring the Home Assistant custom integration (`itemized-hass`), reflected across `docs/`, `README.md`, and offline in-app Help.

## Impact

- `docs/self-hosting/home-assistant.md` (new)
- `docs/self-hosting/README.md`
- `docs/configure/home-assistant.md` (new)
- `docs/configure/api-tokens-and-integrations.md`
- `docs/configure/home-assistant-blueprints.md`
- Generated `README.md` and `web/src/generated/help/` (via `make docs-build`)
- `changelog.d/`
