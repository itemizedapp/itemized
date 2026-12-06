# Proposal

## Why

Entering a pairing code at `/app/<slug>/pair` inside Home Assistant (or navigating away from any Home Assistant app-panel deep link such as `/app/<slug>/go/i/42`) snaps the iframe back to the original host route. This occurs because `BrowserRouter`'s `useNavigate()` returns a new function identity on every route change—causing `useHomeAssistantPanel` to unsubscribe and re-subscribe on navigation—and `handleMessage` re-applies an unchanged `data.route.path` whenever it differs from the iframe's current path.

## What Changes

- Store `navigate` in a ref inside `useHomeAssistantPanel` (`web/src/hooks/useHomeAssistantPanel.ts`) so the `home-assistant/subscribe-properties` effect depends only on `[active]` and never tears down or re-subscribes during in-app navigation.
- Track the last host-reported `route.path` (`lastHostRouteRef`) in `useHomeAssistantPanel` and navigate only when Home Assistant's own `route.path` changes (leaving `lastHostRouteRef` untouched when `data.route === undefined`, and resetting it when `route.path` clears to `""` or on cleanup).
- Reset `PairPage` local `decision`, `actionError`, and `submitting` state whenever the `:code` route parameter changes (`web/src/pages/PairPage.tsx`).
- Add regression tests in `web/src/hooks/useHomeAssistantPanel.test.tsx` and `web/src/pages/PairPage.test.tsx`.

## Capabilities

### New Capabilities

_(None — extends `subpath-ingress` behavior.)_

### Modified Capabilities

- `subpath-ingress`: Preserve in-app navigation after landing on a Home Assistant app-panel deep link by keeping a stable subscription and only navigating when the parent host's `route.path` actually changes.

## Impact

- Frontend hooks & pages (`web/src/hooks/useHomeAssistantPanel.ts`, `web/src/pages/PairPage.tsx`).
- Frontend unit tests (`web/src/hooks/useHomeAssistantPanel.test.tsx`, `web/src/pages/PairPage.test.tsx`).
- No backend API or database changes.
