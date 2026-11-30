# Tasks

## 1. Module path rename

- [x] 1.1 Change the module path to `github.com/itemizedapp/itemized` (`go mod edit -module`), rewrite every Go import, and update any docs or scripts that print import paths; verify `go build ./...`, `go test ./...`, and `grep -rn '"itemized/' --include='*.go' .` returns nothing
- [x] 1.2 Add a note to `docs/contributing/packages.md` that `internal/` packages carry no compatibility promise even though sub-path modules can import them; verify `make docs-check` passes

## 2. Server options plumbing (no behavior change)

- [x] 2.1 Introduce `api.Options` (printing mode, OIDC switch, managed settings, setup policy, default timezone, trust proxy, env fallbacks, logger, static FS) with validation, and change `NewServer` to `NewServer(conn, opts) (*Server, error)`; verify zero-value options pass validation and invalid modes or short setup tokens return errors in new unit tests
- [x] 2.2 Add a `newTestServer(t, opts)` helper, migrate existing API tests to it, and verify the full `go test ./internal/api/...` suite passes unchanged
- [x] 2.3 Replace `getSetting`'s `envFallback` parameter with the managed → stored → `Options.EnvFallbacks` → default precedence, and replace the `TRUST_PROXY` read with `Options.TrustProxy`; verify `grep -rn 'os.Getenv\|os.LookupEnv' internal --include='*.go' | grep -v _test` returns nothing and existing settings tests pass
- [x] 2.4 Move all environment reading into `cmd/itemized/main.go` (existing `LLM_*`, `OIDC_*`, `BASE_URL`, `TRUST_PROXY`, `TZ` as fallbacks/defaults) and exit non-zero with a clear log line when `NewServer` rejects options; verify by running the binary with no new env vars and confirming `GET /api/auth/status` and `GET /api/settings` match pre-change output
- [ ] 2.5 Add a test that constructs two servers in one process with different options against separate databases and verifies each honors only its own options (covers the "Two instances in one process" scenario)

## 3. Capabilities report

- [x] 3.1 Add the `capabilities` object (`printing`, `oidc`, `managed_settings`, `setup`) to `GET /api/auth/status` for both normal and demo responses; verify with API tests for default and fully restricted options
- [x] 3.2 Add `capabilities` to the auth-status types in `web/src/api.ts` and expose it through a React context available to all pages and components; verify with a vitest unit test that the context returns defaults when the field is absent
- [x] 3.3 Document the `capabilities` object in `docs/api.md`; verify `go test ./internal/docsverify/...` and `make docs-check` pass

## 4. Printing mode

- [ ] 4.1 Gate `/api/printers*`, `/api/label-templates*`, and every print-label route with 403 when printing is `disabled`, and make `printers_enabled` false in that mode; verify with API tests covering each route family
- [ ] 4.2 Skip print-target collection in Purchase, Quick Add, Open, Transfer, and Shopping commit workflows when printing is `disabled`, so responses carry no print results or warnings; verify with workflow API tests
- [ ] 4.3 In `browser_only` mode, reject non-`browser_pdf` drivers on printer create, update, and test, and exclude stored network printers from print targets (reported unavailable); verify with tests that inject a printer dialer which fails the test if it is ever called
- [ ] 4.4 Hide the Label Printing settings panel (desktop nav, mobile dropdown, `?tab=printing` fallback), all print and reprint controls, print prompts in Scanner drawer, Shopping purchase, Open and Transfer flows, and the product form's label print mode field when printing is `disabled`; limit the driver selector to browser PDF when `browser_only`; verify with vitest component tests for Settings, `ScannerDrawer`, `ShoppingPurchaseModal`, and the product form
- [ ] 4.5 Add a `PRINTING` env mapping in `main.go`, document it in `docs/self-hosting/configuration.md` and `docs/configure/label-printing.md`; verify the env-var drift test passes and `PRINTING=bogus` exits non-zero

## 5. OIDC switch

- [ ] 5.1 Make `oidcConfig()` return an empty config when OIDC is disabled, return 404 from the OIDC login and callback routes, and reject OIDC fields in `PATCH /api/settings` with 403; verify with API tests including "stored forced OIDC is ignored" and "no outbound IdP request"
- [ ] 5.2 Hide the OIDC section, rename the panel to **Users**, and remove OIDC sign-in and Force OIDC behavior from the login screen when `capabilities.oidc` is false; verify with vitest tests for Settings and the login view
- [ ] 5.3 Add a `DISABLE_OIDC` env mapping and document it in `docs/self-hosting/configuration.md` and `docs/configure/accounts-and-sso.md`; verify the env-var drift test passes

## 6. Operator-managed settings

- [ ] 6.1 Implement managed `llm` and `base_url` groups: managed values override stored settings for classification, base URL, and `llm_enabled`; `PATCH /api/settings` rejects any request containing a managed field with 403 naming the group; `GET /api/settings` adds `managed_settings`, omits `llm_base_url` for a managed `llm` group, and never returns secrets; verify with API tests for each scenario in the operator-configuration spec
- [ ] 6.2 Add a `MANAGED_SETTINGS` env mapping that moves the listed groups' env values from fallbacks into managed values, rejects unknown group names at startup, and warns when a managed group has no values; verify with `main` package tests or table tests around the env parsing function
- [ ] 6.3 Render managed groups read-only in General (Base URL) and AI & Classification (provider and model summary with a provider-managed note), exclude them from save payloads, and keep AI actions such as bulk reclassification available; verify with vitest tests, including "save General while `base_url` is managed sends no `base_url`"
- [ ] 6.4 Document `MANAGED_SETTINGS` and the precedence rules in `docs/self-hosting/configuration.md` and `docs/configure/upc-and-ai.md`; verify the env-var drift test and `make docs-check` pass

## 7. Setup policy, setup links, and provisioning hook

- [ ] 7.1 Enforce the setup policy in `POST /api/auth/setup` (`disabled` → 403; `token` → constant-time comparison of `setup_token` with a generic 403 on failure, counted against the login rate limiter); verify with API tests for correct token, wrong token, missing token, rate limit (429), and disabled mode
- [ ] 7.2 Add `(*Server).ProvisionAdmin(ctx, email, password)` that creates the first admin regardless of policy and returns `auth.ErrAlreadyInitialized` once users exist; verify with unit tests under each setup policy
- [ ] 7.3 Add the `/setup` client route that reads `token`, strips it from the address bar with `history.replaceState`, renders the setup form, and submits `setup_token`; add the generic "This environment has not yet been configured. Please follow the link you were provided to proceed." screen for uninitialized `token`/`disabled` instances; send initialized instances to login; verify with vitest tests for every web-ui setup scenario
- [ ] 7.4 Set `Referrer-Policy: same-origin` on SPA responses (or globally, per the design's open question); verify with an API test asserting the header on `GET /setup`
- [ ] 7.5 Add a `SETUP_TOKEN` env mapping (minimum 16 characters, which implies the `token` policy), and document it, including the setup link format and a reverse-proxy access-log caution, in `docs/self-hosting/configuration.md` and `docs/get-started/getting-started.md`; verify the env-var drift test passes and a short token exits non-zero

## 8. Household timezone and notification hooks

- [ ] 8.1 Add the `timezone` setting (IANA name validated with `time.LoadLocation`, 422 on unknown names) to `GET/PATCH /api/settings`, with effective value resolved as stored → `Options.DefaultTimezone` → `time.Local`; verify with API tests
- [ ] 8.2 Make the digest scheduler evaluate `digest_time`, local date, deduplication, and the snapshot date in the household timezone, and report that timezone from the notifications API instead of `LocalTimezoneName()`; verify with scheduler tests where `TZ` is UTC and the household is `America/Los_Angeles`
- [ ] 8.3 Add `(*Server).RunDueNotifications(ctx, now)` with internal panic recovery, have the built-in scheduler tick call it, and keep starting the built-in scheduler only from `main.go`; verify with a test that drives digests through the hook without the built-in scheduler and confirms same-day deduplication
- [ ] 8.4 Add the searchable household timezone field to the General settings panel (using `Intl.supportedValuesOf('timeZone')` with a fallback list) showing the effective value; verify with vitest tests for display, save payload, and server-side 422 handling
- [ ] 8.5 Update `docs/configure/push-notifications.md` and `docs/configure/settings.md` to describe the household timezone and `TZ` as the default only; verify `make docs-check` passes

## 9. Demo mode alignment

- [ ] 9.1 Express demo mode's OIDC, LLM, printing, and setup gating through the new options where that removes duplicate branches, leaving demo-only behavior (auto-login, banner, UPC limiter, silent-ignore of settings) unchanged; verify the existing `internal/api/demo_test.go` and `internal/demo` tests pass without modification

## 10. Integration verification

- [ ] 10.1 Run `go test ./...`, `go vet ./...`, and `gopls check` on all modified Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), and fix every reported diagnostic
- [ ] 10.2 Run `cd web && npm test && npm run build` and `make docs-check`; verify all pass
- [ ] 10.3 Manually smoke-test the binary with `PRINTING=disabled DISABLE_OIDC=true SETUP_TOKEN=<16+ chars> MANAGED_SETTINGS=llm` plus `LLM_*` values: confirm the generic message at `/`, setup through `/setup?token=…`, no printing or OIDC UI, read-only AI settings, and `capabilities` in `GET /api/auth/status`
- [ ] 10.4 Manually smoke-test the binary with no new env vars against a copy of an existing database and confirm behavior is unchanged (open setup on an empty DB, printing, OIDC settings, editable AI settings)
