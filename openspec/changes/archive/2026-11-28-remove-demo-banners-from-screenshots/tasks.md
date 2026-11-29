# Tasks

## 1. Screenshot Capture Updates

- [x] 1.1 Update `web/scripts/docs/screenshots.ts` to add a Playwright context route-interception helper (applied to both desktop and mobile contexts) that rewrites `/api/auth/status` to `demo_mode: false` (omitting `demo_reset_at`), fulfills read-only `GET /api/notifications/config`, `GET /api/notifications/preferences`, and `GET /api/notifications/targets` requests with realistic household JSON, and removes the `HIDE_DEMO_BANNER_CSS` workaround; verify TypeScript compiles cleanly via `cd web && npx tsc --noEmit`.
- [x] 1.2 Run `make docs-screenshots` to regenerate `docs/assets/*.png` and visually inspect `docs/assets/settings.png`, `docs/assets/settings-notifications.png`, `docs/assets/settings-printers.png`, `docs/assets/inventory.png`, and `docs/assets/mobile-pwa.png` to confirm zero demo-mode banners, `"Disabled in demo mode"` badges, demo-session copy, or demo-disabled controls appear.

## 2. Docs Rebuild & Verification

- [x] 2.1 Run `make docs-build` and `make docs-check` to rebuild the in-app Help bundle and `README.md` and verify all documentation, asset, link, and schema checks pass.
- [x] 2.2 Run `cd web && npm test`, `go test ./...`, `go vet ./...`, and `gopls check` on Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`) and verify all checks pass with zero errors or diagnostics.
