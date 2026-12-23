# Tasks

## 1. Backend `DEFAULT_LANGUAGE=auto` and Demo Mode Lock

- [x] 1.1 Update `resolveDefaultLanguage` and `warnInvalidDefaultLanguage` in `internal/api/language.go` to accept `DEFAULT_LANGUAGE=auto` (case-insensitive, resolving to `{ Language: "", Source: "env" }`) and ignore SQLite `default_language` in Demo Mode (resolving to `{ Language: "", Source: "demo", Configured: "" }` when `DEFAULT_LANGUAGE` is unset).
- [x] 1.2 Update `PATCH /api/settings` in `internal/api/server.go` to reject conflicting `default_language` updates in Demo Mode with HTTP `403 Forbidden`, delete matching `""` without writing, gate `allowed["default_language"] = !s.DemoMode`, and add tests in `internal/api/language_test.go` covering `DEFAULT_LANGUAGE=auto`, Demo Mode default lock (`source: "demo"`), `403` rejection, and `DEFAULT_LANGUAGE=de`/`auto` in Demo Mode (`go test ./internal/api -run 'TestDefaultLanguage|TestAccountLanguage'`).

## 2. Frontend Settings UI and Translations

- [x] 2.1 Update `AppSettings.default_language_source` in `web/src/api.ts` to include `"demo"`, add `settings.general.defaultLanguageDemoLocked` across `web/src/locales/{en,de,fr,es,nl}.json`, and update `web/src/components/settings/GeneralSettingsPanel.tsx` to disable the **Household Language** selector, omit `default_language` on save, and display the appropriate env or demo notice; add unit tests in `web/src/pages/SettingsPage.test.tsx` covering `DEFAULT_LANGUAGE=auto` and Demo Mode locking (`cd web && npm run i18n:check && npm test -- src/pages/SettingsPage.test.tsx`).

## 3. Documentation

- [x] 3.1 Update `docs/self-hosting/configuration.md`, `docs/configure/settings.md`, and `docs/api.md` to document `DEFAULT_LANGUAGE=auto` and Demo Mode locking (`default_language_source: "demo"`), keeping `docs/configure/settings.md` under 1,000 words with lowercase `itemized` outside sentence starts, and verify with `make docs-build && make docs-check`.

## 4. Verification

- [x] 4.1 Run full verification: `cd web && npm run i18n:check && npm test`, `go test ./...`, `go vet ./...`, `gopls check` on modified Go files, `make docs-build` (without regenerating screenshots), `make docs-check`, and `make build`, confirming all checks exit 0.

## 5. Changelog Fragment

- [x] 5.1 Add `changelog.d/Changed/lock-demo-and-auto-household-language.md` describing `DEFAULT_LANGUAGE=auto` and Demo Mode household language locking (following `.agents/rules/changelog.md`, including an indented `Upgrade note:` noting the optional `auto` value for `DEFAULT_LANGUAGE`) and verify with `make release-check`.
