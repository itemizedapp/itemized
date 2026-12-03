---
name: release-prepare
description: Prepares a new itemized release PR by assembling changelog.d fragments, bumping version references, rebuilding docs, running verification checks, and executing a pre-release security review. After the PR is merged, tags the release, monitors publishing, and deletes the release branch. Use when cutting a release or release candidate (e.g., /release-prepare 0.16.0).
---

# Prepare an itemized Release

Prepare a release pull request for the requested semantic version (`VERSION`, e.g. `0.16.0` or `0.16.0-rc.1`). If the user did not supply a version, ask for it before touching any files.

## Hard Guardrails

- **Tag only after merge.** Never create or push a Git tag before the human merges the preparation PR. Once the user confirms the merge, create and push `v<VERSION>` and monitor the publish workflow as described in Step 7.
- **Never bypass failing checks or security findings.** If `make check`, `make docs-a11y`, or `security-reviewer` surfaces a real issue, stop and report it so it can be fixed in its own PR before restarting release prep.
- **Do not manually search-and-replace version numbers** outside `make release-prepare`; if a version reference is missed, flag it so `scripts/release` can be updated instead.

## Steps

### 1. Pre-flight Git Checks
1. Verify the working tree is clean (`git status --porcelain`). Abort if uncommitted changes exist.
2. Fetch and ensure local `main` is up to date with `origin/main`.
3. Determine the previous release tag (`PREV_TAG=$(git describe --tags --abbrev=0)`).
4. Confirm at least one changelog fragment exists under `changelog.d/` (unless preparing a rebuild RC).
5. Create and check out branch `release/v<VERSION>` from `main`.

### 2. Run Deterministic Prep & Docs Rebuild
1. For a minor release (`x.y.0`), verify the upgrade fixture under `internal/store/testdata/upgrade/x.y/` exists (or run the fixture generator if configured).
2. Run:
   ```bash
   make release-prepare VERSION=<VERSION>
   make docs-build
   ```
3. Inspect `git diff --stat` to confirm only expected files changed (`CHANGELOG.md`, removed `changelog.d/` fragments on final releases, `web/package.json`, `web/package-lock.json` root entries, deployment templates, and regenerated docs/help).

### 3. Author Release Summary & Upgrade Notes
Edit the newly generated `## [<VERSION>]` section in `CHANGELOG.md`:
1. Write a concise 2–4 sentence summary paragraph directly under the version heading highlighting the most impactful changes for household users and self-hosters.
   - If the release fixes a security issue, state that in sentence 1 and recommend upgrading immediately.
   - If the release is a `-rc.N` pre-release, write 1–2 sentences telling testers what to focus on.
2. Add an `### Upgrade notes` subsection immediately below the summary:
   - Put breaking data changes, SQLite schema migrations, new/changed environment variables (`BASE_URL`, `OIDC_*`, `LLM_*`, etc.), or required operator actions first.
   - If none apply, explicitly write: `- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.`
3. Verify entries under `Security`, `Added`, `Changed`, `Removed`, and `Fixed` are in the right sections and ordered most-important first.

### 4. Verification Suite
Run the full local verification pipeline:
```bash
make check
make docs-a11y
```
Fix any doc freshness/link failures via `make docs-build` and re-run `make check`.

### 5. Pre-Release Security Review
Delegate to the `security-reviewer` subagent via `invoke_subagent`:
- Pass the exact diff range: `PREV_TAG..HEAD`.
- Exclude lockfiles, generated docs/help, screenshots, and testdata fixtures from manual line-by-line review.
- Wait for the subagent's report.
- **If any Critical, High, or Medium finding is confirmed:** stop the workflow, present the findings to the user, and do not commit or open a PR.

### 6. Human Review Gate (Prepare PR)
Produce a concise release walkthrough summarizing:
- Target version and previous tag (`PREV_TAG -> v<VERSION>`)
- Drafted `CHANGELOG.md` summary and upgrade notes
- Files modified (`git diff --stat`)
- Results of `make check` and `make docs-a11y`
- `security-reviewer` verdict (including the reviewed range, e.g., `Security review: no findings (v0.15.1..HEAD)`)

**Wait for explicit user approval** before running:
1. `git add -A && git commit -m "Prepare <VERSION>"`
2. `git push -u origin release/v<VERSION>`
3. `gh pr create --title "Prepare <VERSION>" --body "<walkthrough including Security review verdict>"`

Share the PR URL and stop until the user confirms the PR is merged.

### 7. Post-Merge Release & Cleanup
Once the user confirms the preparation PR is merged:

1. Sync and verify `main`:
   ```bash
   git checkout main
   git pull --ff-only origin main
   make release-check
   ```
   Confirm `CHANGELOG.md` contains `## [<VERSION>]` and `web/package.json` matches `<VERSION>`.
2. Confirm the tag does not already exist locally or on `origin`:
   ```bash
   git tag -l "v<VERSION>"
   git ls-remote --tags origin "v<VERSION>"
   ```
3. Create and push the annotated tag:
   ```bash
   git tag -a v<VERSION> -m "v<VERSION>"
   git push origin v<VERSION>
   ```
   This triggers `.github/workflows/docker-publish.yml`, which publishes the container images and creates/updates the GitHub Release.
4. Monitor the triggered workflow and verify the release is live:
   ```bash
   gh run list --workflow docker-publish.yml --limit 3
   gh run watch <run-id> --exit-status
   gh release view v<VERSION>
   ```
   If the workflow fails, stop and report the failure. Do not delete the release branch until the release is live.
5. After the release is live, delete the release branch locally and remotely:
   ```bash
   git push origin --delete release/v<VERSION>
   git branch -D release/v<VERSION>
   ```
   For a `-rc.N` pre-release, keep the branch if a follow-up RC on the same branch is planned; otherwise delete it.
6. Report the tag, GitHub Release URL, workflow result, and branch cleanup to the user.
