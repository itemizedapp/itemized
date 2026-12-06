# Tasks

## 1. Fix Home Assistant Panel Route Sync and Pairing State Reset

- [x] 1.1 Update `web/src/hooks/useHomeAssistantPanel.ts` to keep `navigate` in a ref (`[active]` effect dependencies only) and track `lastHostRouteRef` so repeated or cleared-omitted host broadcasts never override in-app navigation while new host deep links still navigate; verify with regression tests in `web/src/hooks/useHomeAssistantPanel.test.tsx` (including `BrowserRouter`-like unstable `navigate` simulation, repeated `route.path`, omitted `route`, and clearing to `""`).
- [x] 1.2 Update `web/src/pages/PairPage.tsx` to reset `decision`, `actionError`, and `submitting` whenever `trimmedCode` changes, and verify with unit tests in `web/src/pages/PairPage.test.tsx` covering sequential code entries (`/pair/CODE1` -> `/pair` -> `/pair/CODE2`) and invalid code feedback.

## 2. Verification and Changelog

- [x] 2.1 Run frontend verification (`cd web && npm test -- --run && npm run build`) and Go verification (`go test ./...`, `go vet ./...`, and `gopls check` on Go files) and confirm all checks pass.
- [x] 2.2 Add a changelog fragment at `changelog.d/Fixed/fix-ha-panel-route-sync.md` following `.agents/rules/changelog.md` and verify formatting with `make release-check`.
