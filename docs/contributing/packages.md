---
title: Package map
summary: Complete inventory of every Go package under internal/ plus the public app embedding facade, including what state or external services each package can write to.
audience: developer
entry_point: under-the-hood
order: 6
capabilities:
  - self-hosted-deployment
  - embeddable-app
screens: []
---

This page maps every Go package under `internal/` and documents its write boundaries so contributors and coding agents know which packages mutate state or contact external services. Run `make check` to verify this map stays in sync with the codebase.

## Packages under `internal/`

- **`internal/api`**: HTTP server, route registration, JSON request/response handling, login/demo rate limiting, and SPA static file serving. **Writes**: Mutates all SQLite tables via `*sql.DB` (users, sessions, settings, categories, locations, products, variants, barcodes, items, printers, label templates) and dispatches outbound print, UPC, OIDC, and LLM calls.
- **`internal/auth`**: Password hashing (`bcrypt`), session token generation and cookie handling, `RequireAuth` / `RequireAdmin` middleware, and OIDC Authorization Code + PKCE flows. **Writes**: Inserts/updates/deletes rows in `users` and `sessions` in SQLite, revokes OAuth grants on password changes and resets, sets/clears HTTP session cookies, and makes outbound HTTPS requests to the configured OIDC provider.
- **`internal/basepath`**: Parses, validates, and resolves the external deployment base path for static subpath and Home Assistant Ingress requests, stores it in the request context, and strips preserved prefixes with `RawPath`-safe semantics. **Writes**: None; pure request parsing and middleware.
- **`internal/db`**: Opens the SQLite database in `WAL` mode with foreign keys enabled and runs embedded SQL migrations. **Writes**: Creates and migrates SQLite schema objects and `schema_migrations` records on disk.
- **`internal/db/migrations`**: Numbered embedded `.sql` migration files applied in lexical order by `internal/db`. **Writes**: Read-only embedded assets executed by `internal/db`.
- **`internal/demo`**: Public demo mode seed generator and hourly wall-clock reset manager. **Writes**: Clears and re-seeds household tables in SQLite when `DEMO_MODE=true`.
- **`internal/media`**: Opaque blob storage for custom field images: `BlobStore` interface, sharded atomic local-disk `DiskStore` (with unknown-file sweep), thread-safe `MemoryStore`, random 128-bit ID validation, and human-readable `ParseByteSize` limits. **Writes**: Stores, opens, and deletes blob files under the configured media directory; does not write to SQLite or contact external services.
- **`internal/mcp`**: Model Context Protocol (MCP) server exposing itemized inventory tools over streamable HTTP at `/mcp`. Built on `github.com/modelcontextprotocol/go-sdk`. **Writes**: Calls shared business logic in `internal/api` which mutates SQLite; adds no independent write paths.
- **`internal/docsverify`**: Test-only package verifying documentation parity (environment variables, `docs/api.md` error catalog and live HTTP examples, `internal/` package map, and `Makefile` targets). **Writes**: Test-only temporary SQLite databases under `t.TempDir()`; does not ship in production binaries.
- **`internal/domain`**: Core inventory domain types, rolling-average and open/freeze/thaw due-date calculations, and SQLite FTS5 trigram product search helpers. **Writes**: Queries and updates product/item domain records and FTS5 index tables via `*sql.DB`.
- **`internal/llm`**: Client for Anthropic, OpenAI, Gemini, and OpenAI-compatible (Ollama) product naming and reclassification endpoints. **Writes**: Makes outbound HTTP POST requests to the configured LLM API endpoint; does not write to SQLite.
- **`internal/notify`**: Channel-agnostic notification dispatcher, VAPID Web Push channel (RFC 8291/8292), per-user digest preferences and target store, and daily digest scheduler. **Writes**: Persists VAPID keys in `settings`, manages `notification_preferences` and `notification_targets` in SQLite, and sends outbound HTTPS POST requests to vendor Web Push endpoints.
- **`internal/oauth`**: Optional OAuth 2.1 provider configuration, manual client records, SQLite-backed authorization/PKCE/token storage, token introspection, and revocation for the MCP endpoint. **Writes**: Creates and deletes OAuth clients, authorization codes, PKCE records, token grants, and the provider secret in SQLite; stores only token signatures and bcrypt client-secret hashes, and makes no outbound network calls.
- **`internal/printer`**: Pure-Go structured label layout engine, 1-bit monochrome bitmap and single-page PDF renderer, and pluggable printer drivers (`ipp_zpl`, `raw_tcp_zpl`, `ipp_pdf`, `brother_ql_tcp`, `tspl_tcp`, `browser_pdf`). **Writes**: Sends outbound print jobs to configured LAN printer endpoints; does not write to SQLite.
- **`internal/printer/fonts`**: Embedded open-source sans-serif TrueType font loaders (`Go Regular` and `Go Bold`) for pure-Go label rasterization. **Writes**: Read-only embedded font assets.
- **`internal/printer/templates`**: Embedded default structured JSON label templates (`item.json`, `product.json`, `location.json`). **Writes**: Read-only embedded assets rendered by `internal/printer`.
- **`internal/upc`**: Client for Open Facts retail barcode lookup across OpenFoodFacts, OpenProductsFacts, OpenBeautyFacts, and OpenPetFoodFacts, including bounded, allowlisted redirect handling. **Writes**: Read-only outbound HTTP GET requests to Open Facts domains; does not write to SQLite.
- **`internal/updates`**: Privacy-respecting background update check client with lazy UUIDv4 `instance_id` persistence, stable-only SemVer comparison, and deterministic `install_method` detection (`ha_app`, `docker`, `binary`). **Writes**: Persists `instance_id`, `update_check_enabled`, and cached release metadata in SQLite `settings`, and sends read-only outbound HTTPS GET requests with minimal `X-Itemized-*` headers to the configured update endpoint.

## Public `app` embedding facade

The top-level `app` package is the only public Go entry point for embedding itemized in another program; everything under `internal/` stays private. External callers import `itemized/app`, open an isolated database with `app.OpenDB(path)`, construct an instance with `app.New(app.Config{...})`, and serve `Instance.Handler()`. `Config` supports `BaseURL` / `DisableEnvFallback` for per-instance isolation, injected `HTTPClient` / `LLMHTTPClient` clients, an operator-managed `LLMOverride`, `DisableNetworkPrinters`, optional `MCPOAuthEnabled`, optional `MediaStore` / `MediaPath` / `MediaMaxFileSize` for custom field images, and an optional `Timezone`. Call `Instance.RunNotifications(ctx, now)` on your own schedule, inspect pending work with `NotificationSchedule`, and release the database with `app.CheckpointAndClose(conn)`. **Writes**: Each instance owns its own SQLite database and outbound network paths; the package itself adds no global process state.
