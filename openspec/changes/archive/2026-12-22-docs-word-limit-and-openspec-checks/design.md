# Design

## Context

See `proposal.md` for motivation and scope. Currently:

- `web/scripts/docs/check.ts` exports `checkDocs(opts?: CheckOptions): string[]`, which is invoked by `web/src/docs-check.test.ts` and by the CLI entrypoint (`make docs-check`). For `audience: user` pages it enforces a hardcoded `doc.wordCount >= 600` error check.
- `openspec/config.yaml` instructs `rules.tasks` and `operations.apply.guidance` to run `make docs-build`, but omits `make docs-check` and user-guide authoring rules.

## Goals / Non-Goals

**Goals:**
- Raise the `audience: user` hard word-count limit to `1000` words and emit a non-failing warning starting at `800` words.
- Keep the existing `checkDocs()` signature backwards-compatible for existing callers.
- Update `openspec/config.yaml` so `make docs-check` and user-guide constraints are applied locally during OpenSpec planning and implementation.

**Non-Goals:**
- Do not split or rewrite existing `docs/` pages in this change.
- Do not change `countWords()` parsing semantics or rules for `admin`/`developer` pages.
- Do not add a `changelog.d/` fragment (internal tooling, CI, and workflow change only).

## Decisions

### 1. Named threshold constants and warning-aware API in `web/scripts/docs/check.ts`
Export:
- `USER_GUIDE_WORD_WARNING = 800`
- `USER_GUIDE_WORD_LIMIT = 1000`
- `interface CheckResult { errors: string[]; warnings: string[]; }`
- `function checkDocsWithReport(opts: CheckOptions = {}): CheckResult`

Keep `checkDocs(opts: CheckOptions = {}): string[]` delegating to `checkDocsWithReport(opts).errors`.

**Rationale:** Returning `{ errors, warnings }` is pure (no mutated option arrays), avoids breaking existing callers of `checkDocs()`, and lets unit tests directly assert warning and error output.

**Alternatives considered:**
- Changing `checkDocs()`'s return type directly — breaks existing callers and tests unnecessarily.
- Passing a mutable `warnings` array on `CheckOptions` — less idiomatic than returning a structured result.

### 2. Threshold boundary and CLI output behavior
For `fm.audience === "user"`:
- `doc.wordCount >= USER_GUIDE_WORD_LIMIT` (1000+ words) pushes an error:
  `` `${doc.relPath}: user guide exceeds ${USER_GUIDE_WORD_LIMIT}-word limit (${doc.wordCount} words)` ``
- `doc.wordCount >= USER_GUIDE_WORD_WARNING` (800–999 words) pushes a warning:
  `` `${doc.relPath}: user guide is approaching the ${USER_GUIDE_WORD_LIMIT}-word limit (${doc.wordCount} words; consider trimming or splitting)` ``

In the CLI entrypoint (`if (isMain)`):
- Call `checkDocsWithReport()`.
- If `warnings.length > 0`, print them to stderr via `console.warn` under a `Docs check warnings:` header.
- Exit `1` only when `errors.length > 0`; exit `0` when only warnings are present.

### 3. OpenSpec workflow guardrails in `openspec/config.yaml`
- Update `rules.tasks` so the required verification task runs `make docs-check` right after `make docs-build`, and add a rule for changes touching `docs/` reminding authors to keep `audience: user` guides under 1,000 words (trimming or splitting when warned at 800+), lead with a screenshot, use lowercase `itemized` outside sentence starts, and maintain `capabilities:` and `screens:` front matter coverage.
- Update `operations.apply.guidance` to run `make docs-check` after `make docs-build`, fix all reported errors, and note any 800+ word warnings before completing implementation.

## Risks / Trade-offs

- [Higher ceiling could reduce scannability over time] → Mitigated by the 800-word soft warning and OpenSpec guidance nudging authors to split multi-topic pages before hitting 1,000 words.
- [Running `make docs-check` during `apply` adds ~1–2s to verification] → Negligible compared to CI failure round-trips; `make docs-check` also validates static site generation (`buildAllDocs`) when `errors.length === 0`.
