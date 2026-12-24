# Proposal

## Why

CI (`make docs-check` in `.github/workflows/docker-publish.yml`) frequently fails on user-guide word-count violations—often right after normal feature work—for two compounding reasons:

1. `openspec/config.yaml` instructs OpenSpec tasks and apply runs to execute `make docs-build`, which rebuilds docs without validating them, and omits `make docs-check` and user-guide authoring constraints. As a result, documentation violations are only caught after pushing to CI.
2. The original 600-word ceiling (from v0.9) is now too tight for mature multi-capability guides. Three `audience: user` pages currently exceed 600 words (`docs/use/inventory-and-expiration.md` at 694, `docs/use/barcode-scanning.md` at 662, `docs/configure/accounts-and-sso.md` at 646), and five more sit at 539–599 words (`docs/configure/api-tokens-and-integrations.md` at 599, `docs/use/shopping-mode.md` at 589, `docs/use/shopping-list.md` at 588, `docs/use/locations-and-categories.md` at 565, `docs/configure/label-printing.md` at 539). Repeated trimming has squeezed prose into dense, telegraphic bullets without stopping repeat failures, while in-app `/help` is already lazy-loaded (`React.lazy`) so extra text adds negligible bundle overhead.

## What Changes

- **OpenSpec guardrails (`openspec/config.yaml`)**:
  - Update `rules.tasks` and `operations.apply.guidance` to run `make docs-check` alongside `make docs-build` (in addition to existing Go and build checks) so documentation issues fail locally before CI.
  - Add concise user-guide authoring guidance so contributors and agents keep guides under the word limit (trimming or splitting when approaching the soft warning threshold), lead with a screenshot, follow lowercase `itemized` brand casing outside sentence starts, and maintain `capabilities:` and `screens:` front matter coverage.
- **User-guide word limit (`web/scripts/docs/check.ts`, `web/src/docs-check.test.ts`, `openspec/specs/documentation/spec.md`)**:
  - Raise the hard word-count limit for `audience: user` docs from `600` words to `1000` words (`doc.wordCount >= 1000` fails `make docs-check`).
  - Add a non-failing warning starting at `800` words (`doc.wordCount >= 800 && doc.wordCount < 1000`) to nudge contributors and agents to trim or split overgrown guides before hitting the hard cap.
  - Update unit tests in `web/src/docs-check.test.ts` to cover the 1000-word hard failure and 800-word warning behavior.
  - Update the `documentation` capability specification to reflect the 1000-word hard limit and 800-word soft warning instead of the 600-word limit.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `documentation`: Raises the user-guide word-count ceiling from 600 to 1000 words and introduces a non-failing warning at 800 words in `make docs-check`.

## Impact

- `openspec/config.yaml`: Updated workflow rules and apply guidance.
- `web/scripts/docs/check.ts`: Updated word-count threshold and warning output for `audience: user` pages.
- `web/src/docs-check.test.ts`: Updated docs checker unit tests.
- `openspec/specs/documentation/spec.md`: Updated via spec delta on archive.
- No runtime app behavior, HTTP API, database schema, or environment variable changes. Because this is an internal CI/docs-tooling/workflow change with zero external user impact, no `changelog.d/` fragment is required per `.agents/rules/changelog.md`.
