# Design

## Context

See `proposal.md` for motivation. Under `openspec/specs/documentation/spec.md`:
- `README.md` and `web/src/generated/help/` are generated from `docs/` by `make docs-build` (`web/scripts/docs/readme.ts` extracts the platform table from `docs/self-hosting/README.md` and feature bullets from `docs/use/*.md` + `docs/configure/*.md`).
- `audience: user` pages must stay under 600 words and lead with a screenshot.
- Every Settings card `screens:` ID (`settings/api-tokens`, `pair`, `pair-code`) must remain declared by at most one page.
- Mid-sentence occurrences of the brand name must use lowercase `itemized`; `Itemized` is capitalized only at sentence start (`make docs-check` enforces this).

## Goals / Non-Goals

**Goals:**
- Document the Home Assistant App (`itemized-ha-app`) alongside Docker and Unraid in `docs/self-hosting/`.
- Document the `itemized-hass` custom integration in a concise `docs/configure/home-assistant.md` user guide suitable for offline in-app Help and static docs.
- Reframe `docs/configure/api-tokens-and-integrations.md` and `docs/configure/home-assistant-blueprints.md` so users clearly see both the first-party HACS integration (`itemized-hass`) and the zero-HACS REST path.
- Regenerate `README.md` and in-app Help cleanly without breaking screen ownership, word limits, anchors, or brand-casing checks.

**Non-Goals:**
- Changing runtime application code, API behavior, or Home Assistant App/integration features.
- Rewriting unrelated guides or capturing new screenshots (reuse `../assets/settings.png` or another existing asset).

## Decisions

1. **Split self-hosting vs. integration guides rather than cramming everything into `api-tokens-and-integrations.md`**
   - `docs/self-hosting/home-assistant.md` (`audience: admin`, `entry_point: self-host`, `order: 5`, `capabilities: [self-hosted-deployment, subpath-ingress]`, `screens: []`) parallels `unraid.md`. `docs/self-hosting/README.md`'s install table must link every platform guide under `docs/self-hosting/` so `make docs-check` has no orphan-platform errors and `README.md` gains the Home Assistant row automatically.
   - `docs/configure/home-assistant.md` (`audience: user`, `entry_point: configure`, `order: 6`, `capabilities: [subpath-ingress, integration-discovery, user-auth, inventory-catalog]`, `screens: []`) keeps the page well under the 600-word limit while letting `api-tokens-and-integrations.md` (`order: 7`) retain unique ownership of `screens: [settings/api-tokens, pair, pair-code]` and focus on tokens, iOS Shortcuts, pairing mechanics, and manual REST sensors.
   - `docs/configure/home-assistant-blueprints.md` (`order: 8`) explicitly notes `itemized-hass`'s built-in blueprints first and positions its `rest_command` package blueprints as the zero-HACS alternative.

2. **Signpost the App ahead of local-mode Ingress in `docs/self-hosting/README.md`**
   - Keep the detailed `TRUST_INGRESS_HEADER` local-mode documentation intact under `### Subpath and Home Assistant Ingress` while adding a prominent note pointing HA OS/Supervised users to `[Home Assistant App](home-assistant.md)` and `[Home Assistant mode](#home-assistant-mode)`.

3. **HACS install wording until HACS Default merge**
   - State: search for **Itemized** in HACS, add `https://github.com/itemizedapp/itemized-hass` as a custom integration repository if not yet listed in the default store, or use the My Home Assistant HACS link.

## Risks / Trade-offs

- **600-word limit for `docs/configure/home-assistant.md`** -> Keep the entity/action reference concise with compact bullet/table phrasing, linking to `api-tokens-and-integrations.md` and `https://github.com/itemizedapp/itemized-hass` for exhaustive details; verify with `make docs-check`.
- **Brand capitalization rule (`make docs-check`)** -> Proofread every heading and mid-sentence mention to keep `itemized` lowercase when referring to the app mid-sentence (Home Assistant integration display names at sentence start or proper repo names follow existing doc conventions verified by `make docs-check`).
