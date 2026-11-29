# Spec Delta

## MODIFIED Requirements

### Requirement: Per-user push target enrollment and management
Each authenticated user SHALL be able to register (`POST /api/notifications/targets`), list (`GET /api/notifications/targets`), and delete (`DELETE /api/notifications/targets/{id}`) their own notification delivery targets. Re-registering the same Web Push endpoint for the same user SHALL update the existing target idempotently rather than creating duplicates. Target summaries returned by the API SHALL include a non-sensitive endpoint fingerprint (`dedupe_key`) so clients can identify whether the current device is already enrolled without exposing raw encryption keys or endpoint URLs.

#### Scenario: User enrolls a Web Push device
- **WHEN** an authenticated user submits a valid `web_push` target (`endpoint`, `p256dh`, `auth`, and optional `label`) to `POST /api/notifications/targets`
- **THEN** the system persists the target associated with that user and returns the created target summary including its `dedupe_key` (without exposing raw encryption keys in list responses)

#### Scenario: User cannot delete another user's target
- **WHEN** User A sends `DELETE /api/notifications/targets/{id}` for a target owned by User B
- **THEN** the system responds with HTTP `404` and does not delete User B's target

#### Scenario: Stale Web Push endpoint is automatically pruned
- **WHEN** delivering a notification to a `web_push` target receives HTTP `404` or `410` from the push service
- **THEN** the system removes that target from storage so future digests do not retry the dead endpoint

### Requirement: PWA Service Worker push handling and Settings UI
The web application SHALL register a minimal Service Worker (`/sw.js`) that displays incoming push payloads and opens or focuses the payload's deep-link URL on click without caching fetch requests. The Settings page (for all authenticated roles) SHALL provide a **Notifications** card for device enrollment/removal (hiding the **Enable on This Device** button when the current browser/device already has an active push subscription matching one of the user's enrolled targets), test sends, digest toggles, daily `digest_time` selection, and inline guidance for non-HTTPS origins or iOS Safari tabs outside the Home Screen.

#### Scenario: Clicking a push notification opens the matching view
- **WHEN** the user taps a delivered expiration push notification whose payload URL is `/?status=due_soon`
- **THEN** the Service Worker focuses an existing `itemized` window (navigating it to `/?status=due_soon`) or opens a new window at `/?status=due_soon`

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
