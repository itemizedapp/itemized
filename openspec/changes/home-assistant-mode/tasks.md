# Tasks

## 1. Identity Schema and Auth Service

- [ ] 1.1 Add `internal/db/migrations/013_home_assistant_identities.sql` creating `user_identities` (`user_id`, `provider`, `subject`, unique `(provider, subject)`) and adding nullable `display_name` and `username` columns to `users`, and verify migration applies cleanly on both fresh and existing databases.
- [ ] 1.2 Extend `internal/auth/auth.go` with `DisplayName`/`Username` on `User`, `LocalUserCount` (`password_hash NOT LIKE '!%'`), `UpsertHomeAssistantUser` (keyed by immutable subject, write-on-change only, bypassing `ErrLastAdmin` on HA demotion, never auto-promoting a non-admin first user), and `UpdateAccount` restrictions for `!ha-managed` accounts; verify with unit tests in `internal/auth/auth_test.go`.

## 2. Server Configuration, Trust Boundary, and API Enforcement

- [ ] 2.1 Parse and validate `AUTH_MODE` (`local` default, `home_assistant`), `HA_TRUSTED_PROXIES` (default `172.30.32.2/32`), and `HA_APP_SLUG` (`^[A-Za-z0-9_-]+$`) in `cmd/itemized/main.go` and `internal/api/server.go`, failing fast on invalid values and verifying startup validation with unit tests.
- [ ] 2.2 Update `internal/basepath/basepath.go` so `AUTH_MODE=home_assistant` restricts trusted `X-Ingress-Path` acceptance to direct TCP peers matching `HA_TRUSTED_PROXIES` (ignoring `X-Forwarded-For`), and verify with `internal/api/subpath_test.go`.
- [ ] 2.3 Implement stateless HA header authentication in `internal/api/server.go` (`requireAuthMiddleware`, `handleAuthStatus`, `handleUpdateAccount`), keeping `Authorization: Bearer itm_...` precedence from any peer, disabling local setup/login/logout/OIDC and user-create/role-edit/password-reset with HTTP 403, rejecting cross-site mutating header-authenticated requests (`Sec-Fetch-Site: cross-site`) with HTTP 403, and updating `baseURL` to derive `<proto>://<host>/app/<HA_APP_SLUG>` when unmanaged; verify with integration tests in `internal/api/ha_mode_test.go` (including spoofed-peer rejection, non-admin first-user bootstrap, demotion sync, switchback setup check, and QR payload URLs).

## 3. Frontend HA Mode UI and App-Panel Deep-Link Routing

- [ ] 3.1 Update `web/src/api.ts` (`AuthStatus.auth_mode`, `User.display_name`, `User.username`) and create `web/src/hooks/useHomeAssistantPanel.ts` implementing one-way inbound `home-assistant/subscribe-properties` / `home-assistant/properties` deep-link routing (`event.source === window.parent && event.origin === window.location.origin`, path sanitization, React Router navigation, and unmount cleanup); mount inside `BrowserRouter` in `web/src/App.tsx` and verify with `web/src/hooks/useHomeAssistantPanel.test.tsx`.
- [ ] 3.2 Update `web/src/components/Layout.tsx`, `web/src/pages/AuthPage.tsx`, `web/src/components/settings/AccountPreferencesPanel.tsx`, `web/src/components/settings/UsersSsoPanel.tsx`, and `web/src/pages/SettingsPage.tsx` for `auth_mode === "home_assistant"` (render `display_name || username || email`, hide Logout, show HA access notice when unauthenticated, hide email/password inputs while preserving Theme/Quick Actions, hide OIDC & user-create/role controls while preserving stale-user deletion), and verify with `cd web && npm test`.

## 4. Documentation and Final Verification

- [ ] 4.1 Update `docs/self-hosting/configuration.md`, `docs/self-hosting/README.md`, and `docs/configure/accounts-and-sso.md` to document `AUTH_MODE`, `HA_TRUSTED_PROXIES`, `HA_APP_SLUG`, Home Assistant mode behavior, and `itemized-ha-app` wrapper setup, then run `make docs-build` and `make docs-check` to regenerate `README.md` and `web/src/generated/help/index.ts`.
- [ ] 4.2 Run full backend, frontend, and static verification: `go test ./...`, `go vet ./...`, `gopls check` on all modified Go files, `cd web && npm test`, and `make docs-check`, confirming all checks pass with zero diagnostics.
- [ ] 4.3 Add `changelog.d/Added/home-assistant-mode.md` following `.agents/rules/changelog.md` with an indented `Upgrade note:` documenting `AUTH_MODE`, `HA_TRUSTED_PROXIES`, `HA_APP_SLUG`, migration `013_home_assistant_identities.sql`, and `itemized-ha-app` expectations, and validate with `make release-check`.
