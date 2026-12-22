# Tasks

## 1. Docs checker word-limit update (`web/scripts/docs/check.ts`)

- [x] 1.1 Export `USER_GUIDE_WORD_WARNING = 800`, `USER_GUIDE_WORD_LIMIT = 1000`, `CheckResult` (`{ errors: string[]; warnings: string[] }`), and `checkDocsWithReport(opts?: CheckOptions): CheckResult` in `web/scripts/docs/check.ts`, delegating `checkDocs(opts)` to `checkDocsWithReport(opts).errors` (verify TypeScript compiles cleanly via `cd web && npm run build`).
- [x] 1.2 Enforce hard failure at `doc.wordCount >= 1000` and non-failing warning at `800 <= doc.wordCount < 1000` for `audience: user` docs, and update the CLI entrypoint (`if (isMain)`) to print warnings via `console.warn` under `Docs check warnings:` without failing the exit code when `errors.length === 0` (verify `make docs-check` exits `0`).

## 2. Unit tests (`web/src/docs-check.test.ts`)

- [x] 2.1 Update the existing word-limit fixture and assertion in `web/src/docs-check.test.ts` to test `>= 1000` words failing with a `1000-word` error (verify `cd web && npx vitest run src/docs-check.test.ts` passes).
- [x] 2.2 Add a unit test verifying that an `audience: user` guide between 800 and 999 words produces a warning in `checkDocsWithReport().warnings` and zero word-limit errors, while a guide under 800 words produces neither (verify `cd web && npx vitest run src/docs-check.test.ts` passes).

## 3. OpenSpec workflow guardrails (`openspec/config.yaml`)

- [x] 3.1 Update `rules.tasks` in `openspec/config.yaml` to include `make docs-check` in the required verification task and add user-guide authoring guidance (1,000-word hard cap, 800-word warning trim/split nudge, leading screenshot, lowercase `itemized` brand casing outside sentence starts, and `capabilities:` / `screens:` front matter coverage); verify YAML parses cleanly and matches repository conventions.
- [x] 3.2 Update `operations.apply.guidance` in `openspec/config.yaml` to run `make docs-check` after `make docs-build`, fix all reported docs-check errors, and note any 800+ word warnings before finishing implementation; verify `openspec instructions tasks --change "docs-word-limit-and-openspec-checks" --json` reads the updated rules without error.

## 4. Verification

- [x] 4.1 Run `go test ./...`, `go vet ./...`, `gopls check` on Go files, `cd web && npm test`, `make docs-build` (without regenerating screenshots), `make docs-check`, and `make build`, confirming all checks pass with zero errors (including `docs/use/inventory-and-expiration.md`, `docs/use/barcode-scanning.md`, and `docs/configure/accounts-and-sso.md`).

Note: No `changelog.d/` fragment task is needed because this is an internal CI, docs-tooling, and OpenSpec workflow change with zero user-facing runtime impact per `.agents/rules/changelog.md`.

## Workflow follow-up

- After implementation and verification pass, archive the change with `/openspec-archive-change` so the updated `documentation` requirements merge into `openspec/specs/documentation/spec.md`.
