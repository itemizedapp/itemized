# Spec Delta

## MODIFIED Requirements

### Requirement: PWA Service Worker push handling and Settings UI
The web application SHALL register a minimal Service Worker at the runtime deployment base (`/sw.js` at root) and look it up within that runtime scope. The Service Worker SHALL display incoming push payloads and open or focus the payload's deep-link URL on click without caching fetch requests, resolving notification icons and logical click targets against `self.registration.scope`. The Settings page (for all authenticated roles) SHALL provide a **Notifications** card for device enrollment/removal (hiding the **Enable on This Device** button when the current browser/device already has an active push subscription matching one of the user's enrolled targets), test sends, digest toggles, daily `digest_time` selection, and inline guidance for non-HTTPS origins or iOS Safari tabs outside the Home Screen.

#### Scenario: Clicking a push notification opens the matching view
- **WHEN** the user taps a delivered expiration push notification whose payload URL is `/?status=due_soon`
- **THEN** the Service Worker focuses an existing `itemized` window (navigating it to `/?status=due_soon`) or opens a new window at `/?status=due_soon`

#### Scenario: Service Worker registration uses the runtime deployment scope
- **WHEN** the app runs at `/`, `/itemized`, or a trusted dynamic ingress prefix
- **THEN** registration and lookup use the Service Worker script URL and scope derived from that runtime base, and the script response retains `Cache-Control: no-cache`

#### Scenario: Notification icons and click targets respect the registration scope
- **WHEN** a push notification is displayed or clicked from a Service Worker registered under a non-root prefix
- **THEN** its icon, badge, and logical target path resolve against `self.registration.scope`, so a `/?status=due_soon` payload opens the corresponding view under the active deployment prefix without an embedded build-time prefix

#### Scenario: iOS Safari outside Home Screen shows install guidance
- **WHEN** a user opens Settings in mobile Safari on iOS without launching from the Home Screen
- **THEN** the Notifications card displays instructions to add `itemized` to the Home Screen before enabling push notifications instead of a broken toggle

#### Scenario: Plain HTTP origin shows HTTPS requirement notice
- **WHEN** a user opens Settings over a non-secure origin (neither HTTPS nor `localhost`)
- **THEN** the Notifications card disables device enrollment and explains that HTTPS is required for PWA push notifications

#### Scenario: Already-enrolled device hides Enable on This Device button
- **WHEN** a user opens Settings → Notifications on a device whose active browser PushSubscription matches an enrolled target in `GET /api/notifications/targets`
- **THEN** the Notifications card hides the `Enable on This Device` button while continuing to display `Send Test Notification` and the enrolled devices list

#### Scenario: Removing the current device restores Enable on This Device button
- **WHEN** a user removes the enrolled target corresponding to the current device from the Notifications card
- **THEN** the `Enable on This Device` button is displayed again so the user can re-enroll the device
