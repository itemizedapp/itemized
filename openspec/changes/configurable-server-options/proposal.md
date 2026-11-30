# Proposal

## Why

Itemized reads parts of its configuration straight from process environment variables deep inside `internal/` packages. It can only be configured as "one process = one household = one environment". Operators who embed the server (for example, a separate program that serves several households from one process) cannot give each household different settings. They also cannot lock down instance-level configuration, turn off features that make outbound LAN connections, or provision the first administrator without a race. Self-hosters run into smaller versions of the same problems: they cannot pin config in compose files, the setup screen is left open on a fresh install, and digests depend on the container's `TZ`. This change moves configuration behind explicit server options. Itemized still runs as a single household by default, and an outside program can drive it safely.

## What Changes

- **Server options instead of scattered env reads**: `api.NewServer` takes an explicit options value covering feature switches, operator-managed settings, the setup policy, the household default timezone, the trusted-proxy flag, and a logger. Internal packages stop calling `os.Getenv`; `cmd/itemized/main.go` becomes the only place environment variables are read and translated into options. Default options keep today's behavior.
- **Printing mode**: the operator can set printing to `enabled` (default), `browser_only` (only the client-side `browser_pdf` driver; no server-originated printer connections), or `disabled` (printer management, templates, and every print action hidden in the UI and rejected by the API).
- **OIDC switch**: the operator can disable OIDC entirely. The OIDC settings, login button, and endpoints disappear, and stored OIDC settings are ignored.
- **Operator-managed settings**: the operator can supply authoritative values for the LLM configuration and base URL. Managed values override stored settings, `PATCH /api/settings` rejects them, the Settings UI shows them as managed by the operator (secrets never shown), and they apply to classification as if the admin had configured them.
- **Capabilities in auth status**: `GET /api/auth/status` reports a `capabilities` object (printing mode, OIDC availability, managed setting groups, setup mode). The web UI uses it to decide what to show.
- **Setup policy and setup links**: first-run setup can be `open` (today's behavior), `token` (requires a one-time setup token), or `disabled` (an embedding program provisions the first admin through a Go function). In `token` mode, opening the app without a token shows: *"This environment has not yet been configured. Please follow the link you were provided to proceed."* Opening a setup link (`/setup?token=…`) shows the normal admin setup form.
- **Household timezone**: an admin-editable household timezone setting (defaulting to the operator's configured default, then `TZ`) drives daily digest timing and the timezone shown in notification settings. It replaces the reliance on the container's `TZ`.
- **Embedding hooks**: an exported way to run due notifications for one server instance on demand (the built-in scheduler uses it), and an exported way to create the initial administrator from Go.
- **Environment mappings for self-hosters**: `PRINTING`, `DISABLE_OIDC`, `SETUP_TOKEN`, and `MANAGED_SETTINGS` (with existing `LLM_*`/`BASE_URL` values becoming authoritative for managed groups). Each is documented in the configuration reference.
- **Module path rename**: the Go module path changes from `itemized` to `github.com/itemizedapp/itemized` so other modules can depend on a pinned version. **BREAKING** for anyone importing the module by its old path (internal-only today; no runtime impact).

## Capabilities

### New Capabilities
- `operator-configuration`: How an operator configures and constrains a server instance: the server options model, environment variable mappings, feature switches, operator-managed settings, the capabilities report, and the Go-level hooks for running notifications and provisioning the first administrator.

### Modified Capabilities
- `user-auth`: First-run administrator setup gains setup policies (`open`, `token`, `disabled`), setup links, and the generic "not yet configured" message. Optional OIDC can be turned off by the operator.
- `push-notifications`: Daily digests are evaluated in the household timezone instead of the container's `TZ`.
- `label-printing`: Printer management and printing honor the operator's printing mode (`enabled`, `browser_only`, `disabled`).
- `web-ui`: Settings and printing entry points adapt to reported capabilities (hidden printing, hidden OIDC, operator-managed fields). The General panel gains a household timezone field. The unauthenticated app shows the setup-link message or setup form based on the setup mode.

## Impact

- **Go code**: `cmd/itemized/main.go`, `internal/api` (server construction, settings helpers, auth status, settings handlers, printer and label routes, setup handler), `internal/auth` (setup), `internal/notify` (scheduler timezone and run hook), `internal/demo` (demo mode expressed through options where practical). Every import path changes with the module rename.
- **Web UI**: auth status types in `web/src/api.ts`; setup and login screens; Settings panels (General, Users & SSO, AI & Classification, Label Printing); printing entry points such as `ScannerDrawer`, `ShoppingPurchaseModal`, product and item actions.
- **APIs**: `GET /api/auth/status` gains `capabilities`. `POST /api/auth/setup` accepts a `setup_token`. `GET/PATCH /api/settings` gain `timezone` and report managed fields. Printer, label-template, and OIDC routes may return a "feature disabled" error when the operator turns them off.
- **Docs**: configuration reference, self-hosting guides, account setup guide, and package map. The `internal/docsverify` env-var drift checks must pass with the new variables.
- **Out of scope**: the private multi-household router, provisioning, reverse proxy, backups, LLM gateway, signup, billing, and subdomain rules. These live in a separate repository that consumes these hooks.
