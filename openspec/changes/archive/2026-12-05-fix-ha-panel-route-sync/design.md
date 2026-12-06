# Design

## Context

See [proposal.md](./proposal.md) for motivation. In `web/src/App.tsx`, `BrowserRouter` provides a non-data-router `useNavigate()` (`useNavigateUnstable()` in `react-router` v7), which creates a new callback reference on every location change. In `web/src/hooks/useHomeAssistantPanel.ts`:
- The subscription `useEffect` lists `[active, navigate]` as dependencies, so every in-app `navigate(...)` call unmounts and re-mounts the listener, posting `unsubscribe-properties` followed immediately by `subscribe-properties`.
- Home Assistant responds to `subscribe-properties` with the host's current `route.path` (e.g. `"/pair"` when the user opened `/app/<slug>/pair`).
- `handleMessage` currently compares `path` only against `pathnameRef.current` (`"/pair/82XG-ANSQ"`), sees a mismatch, and navigates right back to `"/pair"`.

## Goals / Non-Goals

**Goals:**
- Keep `home-assistant/subscribe-properties` subscribed once for the lifetime of `active === true`.
- Navigate only when Home Assistant's own `route.path` actually transitions, never when HA re-broadcasts its unchanged `route.path` (on re-subscribe, theme toggle, resize, etc.).
- Ensure `PairPage` clears prior decision/error/submitting state if the `:code` route param changes while mounted.

**Non-Goals:**
- Pushing iframe route changes back up to Home Assistant's parent URL bar (not needed for pairing or QR flows and outside the `home-assistant/properties` protocol).
- Switching `App.tsx` from `BrowserRouter` to `RouterProvider` / data router.

## Decisions

### 1. Stabilize `useHomeAssistantPanel` subscription via `navigateRef`
- **Choice**: Store `navigate` in a `useRef` (`navigateRef.current = navigate`) and reduce the subscription `useEffect` dependency array to `[active]`.
- **Rationale**: Prevents spurious unsubscribe/re-subscribe cycles on every in-app navigation without changing `BrowserRouter` in `App.tsx`.
- **Alternatives considered**: Switching `App.tsx` to `createBrowserRouter` (`useNavigateStable`) — larger refactor with wider test impact for no extra benefit.

### 2. Track `lastHostRouteRef` for host-initiated transitions
- **Choice**: Maintain `lastHostRouteRef = useRef<string | null>(null)` inside `useHomeAssistantPanel`, reset to `null` on effect cleanup / when `!active`. In `handleMessage`:
  - Only inspect `data.route` when `data.route !== undefined` (so property messages containing only `darkMode` or `narrow` do not clear `lastHostRouteRef`).
  - Extract `rawPath = data.route.path`. If `rawPath === ""` or `rawPath === null`, reset `lastHostRouteRef.current = null`.
  - Otherwise sanitize `path = sanitizeHomeAssistantPath(rawPath)`. If `path && path !== lastHostRouteRef.current`, set `lastHostRouteRef.current = path` and, if `path !== pathnameRef.current`, call `navigateRef.current(path)`.
- **Rationale**: Distinguishes a genuine new deep link from Home Assistant (including clearing to `""` and later re-opening `"/pair"`) from repeated broadcasts of an unchanged host route while the user navigates freely inside the iframe.

### 3. Reset `PairPage` transient state on `trimmedCode` change
- **Choice**: Add a `useEffect(() => { setDecision(null); setActionError(null); setSubmitting(null); }, [trimmedCode])` in `web/src/pages/PairPage.tsx`.
- **Rationale**: Prevents stale `approved`/`denied` or error state if a user visits `/pair/CODE1`, navigates back to `/pair`, and submits `CODE2`.

## Risks / Trade-offs

- **[User opens `/app/<slug>/pair` -> navigates away in iframe -> clicks the exact same `/app/<slug>/pair` link inside HA without HA first changing `route.path`]** -> In HA's `ha-panel-app`, clicking the sidebar item sets `route.path` to `""` (which resets `lastHostRouteRef` to `null`) before any later deep link, and navigating directly to `/app/<slug>/pair` reloads or transitions the parent route cleanly.
