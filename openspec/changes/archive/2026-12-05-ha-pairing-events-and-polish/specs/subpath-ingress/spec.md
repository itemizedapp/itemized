## ADDED Requirements

### Requirement: Home Assistant panel pairing deep links and dark-mode sync
When embedded inside a parent Home Assistant window and subscribed to `home-assistant/properties` updates, the web application SHALL route `/pair/:code` app-panel deep links cleanly and propagate any optional boolean `darkMode` (or `themes.darkMode`) property from validated same-origin parent messages to the client theme state.

#### Scenario: App-panel deep link navigates to pairing approval inside iframe
- **WHEN** itemized loads inside a Home Assistant `ha-panel-app` iframe for `/app/727c692a_itemized/pair/ABCD-1234` and Home Assistant posts `home-assistant/properties` with `route: { prefix: "/app/727c692a_itemized", path: "/pair/ABCD-1234" }`
- **THEN** the web application navigates React Router to `/pair/ABCD-1234` and renders the pairing approval screen for code `ABCD-1234`

#### Scenario: Home Assistant properties propagate dark-mode state
- **WHEN** Home Assistant posts a validated `home-assistant/properties` message with `darkMode: true` (or `themes: { darkMode: true }`)
- **THEN** the web application updates its external host dark-mode state so a `system` theme preference tracks Home Assistant's theme

#### Scenario: Untrusted origin dark-mode message is ignored
- **WHEN** an embedded instance receives a `home-assistant/properties` message from a different origin or a non-parent source
- **THEN** the web application ignores the message and does not navigate or update theme state
