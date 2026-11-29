# Proposal

## Why

The automated documentation screenshot script (`web/scripts/docs/screenshots.ts`) runs against a local `DEMO_MODE=true` server and only hides the top global countdown banner (`[data-testid="demo-banner"]`) via CSS. As a result, Settings screenshots (`docs/assets/settings.png` and `docs/assets/settings-notifications.png`) still display the amber `"Demo mode is active: Account changes, Push Notifications, API Tokens, OIDC, LLM configuration, and outbound printer connections are disabled."` banner, inline `"Disabled in demo mode"` labels, demo-session helper copy, and disabled form controls—making the user guide and in-app Help look like a restricted demo rather than a normal household instance.

## What Changes

- Update `web/scripts/docs/screenshots.ts` so the Playwright browser contexts (desktop and mobile) intercept `/api/auth/status` to present `demo_mode: false` (omitting `demo_reset_at`) to the UI during standard screenshot capture, removing all demo-mode banners, inline `"Disabled in demo mode"` badges, demo-session copy, and disabled control states without modifying production or demo-mode application behavior.
- In `web/scripts/docs/screenshots.ts`, intercept the read-only `/api/notifications/config`, `/api/notifications/preferences`, and `/api/notifications/targets` endpoints (which the `DEMO_MODE=true` backend blocks with HTTP 403) so the Push Notifications Settings panel renders a realistic, enabled household state for `docs/assets/settings-notifications.png`.
- Re-run screenshot capture (`make docs-screenshots`) to refresh the affected screenshots under `docs/assets/` (including `settings.png`, `settings-notifications.png`, and any other views affected by non-demo chrome such as the sidebar sign-out control).
- Rebuild documentation artifacts (`make docs-build`) and run verification checks (`make docs-check`, `make test`) to ensure the in-app Help bundle, static docs site, and `README.md` stay in sync.

## Capabilities

### New Capabilities

### Modified Capabilities
- `documentation`: Clarify the User guide automated screenshot capture requirement so standard user guide screenshots suppress all demo-mode banners and inline demo-mode indicators/disabled states (not only the global top countdown banner), presenting Settings panels as a normal household instance.

## Impact

- `web/scripts/docs/screenshots.ts`: Replace CSS-only demo banner hiding with Playwright API response interception for `/api/auth/status` and read-only `/api/notifications/*` endpoints across desktop and mobile screenshot contexts.
- `docs/assets/*.png`: Regenerated documentation and in-app Help screenshots (notably `settings.png` and `settings-notifications.png` without demo banners or disabled states).
- `web/src/generated/help/` and `README.md`: Rebuilt via `make docs-build` if any bundled asset metadata changes.
- No changes to Go server code or production/demo-mode frontend behavior.
