# Design

## Context

`web/scripts/docs/screenshots.ts` builds `./cmd/itemized`, spawns a demo-seeded server, intercepts `/api/auth/status` (`demo_mode = false`), and captures 14 desktop views (1280x800 @2x) plus 1 mobile view (390x844 @2x) into `docs/assets/`. `ThemeContext.tsx` defaults users to `theme = 'system'` (`internal/db/migrations/003_user_theme.sql`), reacts live to `window.matchMedia('(prefers-color-scheme: dark)')`, and toggles `.dark` on `document.documentElement`. `web/scripts/docs/build.ts` already copies every file in `docs/assets/` into `dist/docs/assets/` (packaged by CI into `itemized-docs.tar.gz`), while `web/public/help-assets/` only copies images referenced by user-audience Markdown files. See `proposal.md` for motivation and scope boundaries.

## Goals / Non-Goals

**Goals:**
- Deterministically capture matching light (`<name>.png`) and dark (`<name>-dark.png`) screenshots for all 15 documented views in a single capture run against identical seeded state.
- Ensure `dist/docs/assets/` contains both light and dark sets while keeping `web/public/help-assets/` (embedded in the Go binary) light-only.
- Configure `openspec/config.yaml` so every OpenSpec apply unconditionally runs `make build` followed by `make docs-screenshots && make docs-build`.

**Non-Goals:**
- Updating static `/docs/` HTML, `README.md`, or in-app `/help` to display dark screenshots.
- Changing any existing `<name>.png` filenames.

## Decisions

### 1. Filename convention: `<name>.png` + `<name>-dark.png`
Keep existing light filenames (`inventory.png`, `mobile-pwa.png`, etc.) and write dark variants alongside them as `<name>-dark.png` (`inventory-dark.png`, `mobile-pwa-dark.png`, etc.) inside `docs/assets/`.
- **Rationale:** Preserves existing links in `docs/`, `README.md`, `build.ts`, and `itemized-website` metadata (`og-card.png`, JSON-LD `screenshot`), and works automatically with `build.ts`'s flat `docs/assets/` copy loop.
- **Alternative considered:** Separate `docs/assets/light/` and `docs/assets/dark/` subdirectories — rejected because it would break existing asset URLs and require updating `build.ts` and `check.ts` path resolution.

### 2. Single-pass dual capture in `web/scripts/docs/screenshots.ts`
Explicitly pass `colorScheme: "light"` when creating both `context` and `mobileContext`. In `snap(url, fileName, setup)` and the mobile PWA capture:
1. Ensure light mode (`await page.emulateMedia({ colorScheme: "light" })` and `await page.waitForFunction(() => !document.documentElement.classList.contains("dark"))`), navigate, run optional `setup()`, wait for settle, and save `docs/assets/<name>.png`.
2. Without re-navigating or mutating database state, switch to dark mode (`await page.emulateMedia({ colorScheme: "dark" })`, `await page.waitForFunction(() => document.documentElement.classList.contains("dark"))`, short settle wait), and save `docs/assets/<name>-dark.png`.
3. Reset `colorScheme` back to `"light"` before the next `snap()` so selectors and interactions run deterministically.

- **Rationale:** Captures identical data/state (including `settings-printers.png`'s scroll offset and loaded label preview `<img>`) across light and dark pairs in a single Playwright session, and avoids host OS dark-mode flakiness.
- **Alternative considered:** Running the entire capture loop twice (once in a light context, once in a dark context) — rejected because it duplicates server/API setup and doubles drift risk between light and dark states.

### 3. Unconditional OpenSpec apply sequence in `openspec/config.yaml`
Update `rules.tasks` and `operations.apply.guidance` to run `make docs-screenshots && make docs-build` unconditionally after `make build`.
- **Rationale:** `screenshots.ts` compiles `./cmd/itemized` (which embeds `web/dist`), so `make build` must run before `make docs-screenshots` so regenerated screenshots reflect any applied UI/frontend changes; `make docs-build` then updates `dist/docs/assets/` and checks/syncs generated help files.

## Risks / Trade-offs

- **Apply duration & repository size** → Capturing 30 PNGs adds ~15–20 seconds per OpenSpec apply and adds 15 dark PNGs to `docs/assets/`. `web/public/help-assets/` only copies images referenced in user-guide Markdown, so the embedded Go binary size is unaffected (verified in tasks).
- **Upstream release coordination** → `itemized-website` relies on `itemized-docs.tar.gz` containing `*-dark.png` once its companion PR is merged; releasing `itemized` after applying this change unblocks `itemized-website` CI.
