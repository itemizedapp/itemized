## ADDED Requirements

### Requirement: Preserve in-app navigation after Home Assistant deep links
While embedded in Home Assistant, `useHomeAssistantPanel` SHALL keep a single `home-assistant/subscribe-properties` subscription across in-app route changes and SHALL navigate the client router only when the parent host's `route.path` changes to a new non-empty valid path, ignoring repeated broadcasts carrying the same host `route.path`.

#### Scenario: In-app navigation from /pair to /pair/:code is preserved
- **WHEN** the user opens `/app/<slug>/pair` (host `route.path` is `"/pair"`), enters either a valid or invalid pairing code, and submits to navigate to `/pair/<code>`
- **THEN** the web application keeps its existing subscription without unsubscribing/re-subscribing and remains on `/pair/<code>` (showing the approval screen or not-found error)

#### Scenario: Repeated host property broadcasts do not override in-app navigation
- **WHEN** the user has navigated in-app from `/pair` to `/pair/82XG-ANSQ` and Home Assistant subsequently broadcasts `home-assistant/properties` with `darkMode: true` and the unchanged `route: { path: "/pair" }`
- **THEN** the web application updates dark-mode state and stays on `/pair/82XG-ANSQ` without navigating back to `/pair`

#### Scenario: New host deep link still navigates the iframe
- **WHEN** Home Assistant posts a different non-empty valid `route.path` (such as `"/go/i/42"`), or clears `route.path` to `""` and later posts `"/pair"` again
- **THEN** the web application navigates React Router to that new host `route.path`

#### Scenario: Messages omitting route do not reset tracked host route
- **WHEN** Home Assistant posts `home-assistant/properties` without a `route` field after previously sending `route: { path: "/pair" }`, and later repeats `route: { path: "/pair" }` while the iframe is at `/pair/82XG-ANSQ`
- **THEN** the tracked host route remains `"/pair"` and the iframe does not snap back to `/pair`
