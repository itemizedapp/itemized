# Tasks

## 1. Self-Hosting Home Assistant App Guide

- [x] 1.1 Create `docs/self-hosting/home-assistant.md` (`audience: admin`, `entry_point: self-host`, `order: 5`, covering `itemizedapp/itemized-ha-app` one-click & manual installation, sidebar Ingress, default `auth_mode: home_assistant`, synced dark mode, `/app/<slug>` QR labels, cold SQLite backups, optional published port / `local` mode, and pairing with `itemized-hass`), ensuring lowercase `itemized` mid-sentence.
- [x] 1.2 Update `docs/self-hosting/README.md` to add a **Home Assistant** row to the install platform table linking `home-assistant.md` and add clear signposting to `home-assistant.md` / `#home-assistant-mode` at the top of `### Subpath and Home Assistant Ingress`; confirm the table parses cleanly with zero orphan platform errors when running `make docs-check`.

## 2. Home Assistant Integration Guide & Cross-Links

- [x] 2.1 Create `docs/configure/home-assistant.md` (`audience: user`, `entry_point: configure`, `order: 6`, `capabilities: [subpath-ingress, integration-discovery, user-auth, inventory-catalog]`, `screens: []`) under 600 words with a leading screenshot, covering HACS search or custom repo `https://github.com/itemizedapp/itemized-hass` + My Home Assistant HACS badge, local App auto-detection vs. external server, `/pair/<code>` browser pairing, SSE live updates (`GET /api/events`), 4 sensors + expiration calendar + two-way `todo` shopping list, 6 native actions & Assist usage, integration-native blueprints, and Reconfigure/Reauth/Diagnostics.
- [x] 2.2 Update `docs/configure/api-tokens-and-integrations.md` (`order: 7`) and `docs/configure/home-assistant-blueprints.md` (`order: 8`) to link `home-assistant.md` as the primary Home Assistant integration option and frame `rest:` YAML sensors and `rest_command` blueprints clearly as the zero-HACS alternative; verify with `make docs-build` and `make docs-check` (confirming `README.md` updates with the Home Assistant platform row and integration bullet, <600 word limit, unique screen IDs, valid links/anchors, and lowercase brand casing).

## 3. Verification and Changelog

- [x] 3.1 Run `make docs-build`, `make check` (including docs checks and frontend tests), `go test ./...`, `go vet ./...`, and `gopls check` on Go files, confirming all checks pass cleanly.
- [x] 3.2 Add a changelog fragment at `changelog.d/Added/home-assistant-docs-and-readme.md` (or `Changed`) following `.agents/rules/changelog.md` and confirm `make release-check` exits 0.
