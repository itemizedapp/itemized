# Tasks

## 1. README Generator

- [x] 1.1 Update `web/scripts/docs/readme.ts` to import `SUPPORTED_LANGUAGES` from `../../src/i18n/languages` and emit a concise `## Languages` section between `## What itemized does` and `## Screenshots` listing the count and all native names, summarizing embedded lazy-loaded UI translations (no external CDN), per-user language preference with browser auto-detection, and Household Language behavior for OpenFoodFacts, optional AI naming, and receipt matching (omitting currency details), with repo-root relative links to `docs/configure/settings.md` and `docs/configure/upc-and-ai.md#household-language-behavior` and lowercase `itemized` outside sentence starts; verify `generateReadmeContent` compiles cleanly.

## 2. Settings Guide Summary

- [x] 2.1 Update the `summary` front matter in `docs/configure/settings.md` to mention language preferences concisely alongside Settings panels, keeping `audience: user` guide well under 1,000 words (avoiding the 800+ word warning), preserving the leading screenshot, `capabilities:` / `screens:` front matter, and lowercase `itemized` outside sentence starts; verify by inspecting the generated "What itemized does" bullet in `README.md` after building docs.

## 3. Verification

- [x] 3.1 Run `make docs-build` (rebuilding `README.md`, static docs under `dist/docs/`, and the in-app Help bundle without running `make docs-screenshots`), `make docs-check`, `go test ./...`, `go vet ./...`, `gopls check` on Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), and `make build` (rebuilding `web/dist` and the `itemized` binary), fixing any reported issues. Verify `README.md` lists all 18 native language names from `SUPPORTED_LANGUAGES` with valid links and zero stale warnings.

## Notes

- No `changelog.d/` fragment is required because this is a documentation/README-only update for already-shipped `v1.23.0` functionality (no runtime, API, or environment variable changes).
