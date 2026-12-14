---
name: release-prepare
description: Prepares a new itemized release PR by assembling changelog.d fragments, bumping version references, regenerating screenshots and rebuilding docs, running verification checks (including conditional Home Assistant App smoke tests), and executing a pre-release security review. After the PR is merged, tags the release, monitors publishing across itemized and itemized-ha-app, and cleans up the release branch. Use when cutting a release or release candidate (e.g., /release-prepare 1.12.0).
---

# Prepare an itemized Release

Prepare a release pull request for the requested semantic version (`VERSION`, e.g. `1.12.0` or `1.12.0-rc.1`). If the user did not supply a version, ask for it before touching any files.

## Hard Guardrails

- **Tag only after merge.** Never create or push a Git tag before the human merges the preparation PR. Once the user confirms the merge, create and push `v<VERSION>` and monitor the publish workflow (and downstream `itemized-ha-app` release on stable versions) as described in Step 7.
- **Never bypass failing checks or security findings.** If `make check`, `make docs-a11y`, the conditional Home Assistant App smoke test, or `security-reviewer` surfaces a real issue, stop and report it so it can be fixed in its own PR before restarting release prep.
- **Do not manually search-and-replace version numbers** outside `make release-prepare`; if a version reference is missed, flag it so `scripts/release` can be updated instead.
- **HA App release applies to stable versions only.** `-rc.N` pre-releases must not trigger or wait on `itemized-ha-app` (`docker-publish.yml` skips dispatch and `itemized-ha-app` rejects non-`X.Y.Z` versions). Conditional pre-release HA smoke testing in Step 4 still runs for RCs when HA-contract or Docker files changed.

## Steps

### 1. Pre-flight Git Checks
1. Verify the working tree is clean (`git status --porcelain`). Abort if uncommitted changes exist.
2. Fetch and ensure local `main` is up to date with `origin/main`.
3. Determine the previous release tag (`PREV_TAG=$(git describe --tags --abbrev=0)`).
4. Confirm at least one changelog fragment exists under `changelog.d/` (unless preparing a rebuild RC).
5. Create and check out branch `release/v<VERSION>` from `main`.
6. **Home Assistant App pre-flight:**
   - Check `../itemized-ha-app` if present (fetch `origin/main` without modifying a dirty tree) or inspect `itemizedapp/itemized-ha-app` via `gh`:
     - Find unreleased commits on `origin/main` since the last `chore(release): itemized ` commit (`git -C ../itemized-ha-app log origin/main --oneline` or `gh api repos/itemizedapp/itemized-ha-app/commits?per_page=10`).
     - List open PRs via `gh pr list -R itemizedapp/itemized-ha-app --state open`.
   - Flag any open HA App PRs (so they can be merged before tagging if intended for this release) and note any unreleased wrapper changes for the Step 6 walkthrough and Step 7 HA changelog review.

### 2. Run Deterministic Prep, Screenshots & Docs Rebuild
1. For a minor release (`x.y.0`), verify the upgrade fixture under `internal/store/testdata/upgrade/x.y/` exists (or run the fixture generator if configured).
2. Run:
   ```bash
   make release-prepare VERSION=<VERSION>
   make build
   make docs-screenshots
   make docs-build
   make build
   ```
   (`make build` before `make docs-screenshots` ensures `web/dist` embedded into the temporary demo binary reflects all UI changes in the release; `make docs-build` copies the refreshed light/dark screenshots from `docs/assets/` into `dist/docs/assets/` and `web/public/help-assets/` and regenerates in-app help and `README.md`; the trailing `make build` re-embeds the updated help bundle and assets into `web/dist` for `make docs-a11y`.)
3. Inspect `git diff --stat` to confirm only expected files changed (`CHANGELOG.md`, removed `changelog.d/` fragments on final releases, `web/package.json`, `web/package-lock.json` root entries, deployment templates, regenerated `docs/assets/` and `web/public/help-assets/` screenshots, and regenerated docs/help).

### 3. Author Release Summary & Upgrade Notes
Edit the newly generated `## [<VERSION>]` section in `CHANGELOG.md` (note that the summary paragraph and `### Upgrade notes` are pulled automatically into `itemized-ha-app`'s `itemized/CHANGELOG.md`, which Home Assistant displays in its Update dialog):
1. Write a concise 2–4 sentence summary paragraph directly under the version heading highlighting the most impactful changes for household users and self-hosters.
   - If the release fixes a security issue, state that in sentence 1 and recommend upgrading immediately.
   - If the release is a `-rc.N` pre-release, write 1–2 sentences telling testers what to focus on.
2. Add an `### Upgrade notes` subsection immediately below the summary:
   - Put breaking data changes, SQLite schema migrations, new/changed environment variables (`BASE_URL`, `OIDC_*`, `LLM_*`, etc.), or required operator actions first.
   - Check whether `PREV_TAG..HEAD` touches the Home Assistant App contract (`AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `TRUST_PROXY`, `BASE_URL`, `docker-entrypoint.sh`, `/up`, Ingress behavior, or `/data/itemized.db`) and document any Home Assistant App impact here.
   - If none apply, explicitly write: `- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.`
3. Verify entries under `Security`, `Added`, `Changed`, `Removed`, and `Fixed` are in the right sections and ordered most-important first.

### 4. Verification Suite
1. Run the full local verification pipeline:
   ```bash
   make check
   make docs-a11y
   ```
   Fix any doc freshness/link failures via `make docs-build` and re-run `make check`.
2. **Conditional Home Assistant App Smoke Test:**
   - Check whether `git diff --name-only "$PREV_TAG..HEAD"` touches any HA-contract or Docker file:
     - `Dockerfile`
     - `docker-entrypoint.sh`
     - `cmd/itemized/main.go`
     - `internal/api/authconfig.go`
     - `internal/api/ha_auth.go`
     - `internal/api/server.go`
     - `internal/basepath/`
     *or* whether `itemized-ha-app` has unreleased commits on `origin/main` touching `itemized/Dockerfile`, `itemized/rootfs/`, `itemized/config.yaml`, or `tests/smoke.sh`.
   - **If triggered:** verify `../itemized-ha-app/tests/smoke.sh` exists and the Docker daemon is running (if either is unavailable, stop and inform the user rather than silently skipping). Then run:
     ```bash
     docker build -t itemized:release-check .
     BUILD_FROM=itemized:release-check ../itemized-ha-app/tests/smoke.sh
     docker rmi -f itemized:release-check itemized-ha-app:smoke >/dev/null 2>&1 || true
     ```
     If the smoke test fails, stop and report it before committing or opening the PR.
   - **If not triggered:** skip and record `HA App smoke test: skipped (no HA-contract or Docker changes in PREV_TAG..HEAD)`.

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
- HA App readiness: smoke test status (passed or skipped with reason), any unreleased `itemized-ha-app` commits or open PRs, and whether this version will trigger `itemized-ha-app` (`stable X.Y.Z` vs `-rc.N` skip)
- `security-reviewer` verdict (including the reviewed range, e.g., `Security review: no findings (v1.11.0..HEAD)`)

**Wait for explicit user approval** before running:
1. `git add -A && git commit -m "Prepare <VERSION>"`
2. `git push -u origin release/v<VERSION>`
3. `gh pr create --title "Prepare <VERSION>" --body "<walkthrough including Security review verdict>"`

Share the PR URL and stop until the user confirms the PR is merged.

### 7. Post-Merge Release, HA App Cascade & Cleanup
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
   This triggers `.github/workflows/docker-publish.yml`, which publishes the container images, creates/updates the GitHub Release, rebuilds the website, and (for stable versions) dispatches `itemized-ha-app`.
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
6. **Monitor Downstream Home Assistant App Release (stable `X.Y.Z` only):**
   - For `-rc.N` pre-releases, skip this step and note that `itemized-ha-app` only releases stable `X.Y.Z` versions.
   - For stable `X.Y.Z` releases:
     1. Confirm the `Trigger Itemized Home Assistant App release` step in `docker-publish.yml` dispatched cleanly. Watch the triggered `release.yaml` workflow in `itemizedapp/itemized-ha-app`:
        ```bash
        gh run list -R itemizedapp/itemized-ha-app --workflow release.yaml --limit 3
        gh run watch <ha-run-id> -R itemizedapp/itemized-ha-app --exit-status
        ```
     2. If dispatch was skipped or missed (for example, `ITEMIZED_HA_APP_TOKEN` unset or expired), report it and offer or run the manual fallback:
        ```bash
        gh workflow run release.yaml -R itemizedapp/itemized-ha-app -f version=<VERSION>
        ```
     3. If `release.yaml` fails, stop and report the failure (`itemized/config.yaml` remains unchanged so Home Assistant users stay on the previous working version).
     4. Once `release.yaml` succeeds, find the auto-opened PR and wait for its `Lint` check:
        ```bash
        gh pr list -R itemizedapp/itemized-ha-app --head "release/v<VERSION>" --json number,url,title
        gh pr checks <ha-pr-number> -R itemizedapp/itemized-ha-app --watch
        ```
     5. If Step 1 identified unreleased wrapper-only commits on `itemized-ha-app` `main` (changes not covered by upstream `itemized` release notes), inspect the PR's `itemized/CHANGELOG.md` and offer to push an addendum to `release/v<VERSION>` (with explicit user approval) before merging.
     6. Present the `itemized-ha-app` PR URL to the user for review/merge (do not auto-merge without explicit approval).
7. **Final Report & Local Sync:**
   - Report the `itemized` tag, GitHub Release URL, `docker-publish.yml` result, branch cleanup, `itemized-ha-app` `release.yaml` + `Lint` status, and the `itemized-ha-app` PR URL.
   - Once the user confirms the `itemized-ha-app` PR is merged, if `../itemized-ha-app` exists with a clean `main` checkout, fast-forward it:
     ```bash
     git -C ../itemized-ha-app pull --ff-only origin main
     ```
