# Review of PR #665 (docs(release): rewrite the runbook around release.yml and Changesets)

Reviewer: Claude (Sonnet 5.5 lane), 2 Dec 2026. Read-only on GitHub. PR head `113c557f7`, compared against `origin/main` at `d180521ba`.

## Verdict: merge after fixes

The rewrite is structurally good and most workflow facts are correct. But `main` has moved 17 commits since the PR's last update (2026-11-19 snapshot), and several of those commits fixed the exact problems the "Known gaps" sections and the package-set paragraphs describe. As written, the three docs would tell a reader that `pi-env` is outside the fixed group, that #664 is only a proposal, and that the next release must stop on a Chord problem. None of that is true on `main` now. The PR needs a content refresh, not a rewrite. It merges textually clean (`git merge-tree`), so the staleness is silent.

## Findings

### Blocker 1: package-set, tooling and "Known gaps" text contradicts current `main`

Evidence on `origin/main`:

- `.changeset/config.json` has seven packages in `fixed`, including `@leo-labs-ai/pi-env`, plus `"bumpVersionsWithWorkspaceProtocolOnly": true` (#689, `5b32ab9a6`).
- `package.json` `version-packages` is `changeset version && node scripts/sync-versions.js && npm install --package-lock-only --ignore-scripts && npm run install-lock:coding-agent` (#664, `d199c3b21`). `sync-versions.js` writes `packages/ai/src/utils/version.ts`.
- #676 (private packages) is on `main`; the config has `privatePackages`.
- Version PR #663 was merged (`f36c6711e`, 2026-11-19). Its diff bumped `PI_AI_VERSION` (`packages/ai/src/utils/version.ts`). It left `packages/chord/package.json` at version 1.5.2 and only changed Chord's `@leo-labs-ai/pi-telemetry` pin. The Release run for that merge (id 44583953638) concluded `success`. Tags `@leo-labs-ai/*@1.5.3` exist for all seven packages and `v1.5.3` exists.

Stale text in the PR, by location:

- `docs/RELEASING.md:37-44`: says six packages are fixed, `pi-env` is "outside the group", and #664 "proposes" the `sync-versions.js` step.
- `docs/RELEASING.md:46-51`: says the policy is "not enforced" and that a public vendored package "can still be bumped as a dependent". #689 prevents exactly that, and #663 confirms it.
- `docs/RELEASING.md:72-75`: the reason given for never naming a vendored package ("nothing is in `ignore`") is partly stale. The advice itself is still fine, because naming one directly would still bump it.
- `docs/RELEASING.md:92-94`: "once #664 lands" is already true.
- `docs/RELEASING.md:178-191`: both gaps (#663 `PI_AI_VERSION`, #663 Chord bump) are resolved.
- `.pi/skills/release.md:16-21`: "Six packages ... `pi-env` follows as a dependent".
- `.pi/skills/release.md:46-47`: "once #664 lands".
- `.pi/skills/release.md:98-105`: the Known gaps tell an agent to "stop and ask the maintainer to decide the Chord policy". This is the worst case, because it makes agents halt a release over a closed problem.
- `docs/agents/releases-and-changes.md:18` and `:20`: the same stale package-set and Chord statements. The latter links to the `#known-gaps-2026-11-19-snapshot` anchor.

Suggested fix (rebase the content onto `main`):

1. List the seven fixed packages and say `pi-env` is in the group (enforced by the config, with `sync-versions.js` checking lockstep).
2. Describe `version-packages` as it is on `main`: `changeset version`, then `sync-versions.js` (regenerates `PI_AI_VERSION`, rewrites internal `@leo-labs-ai/*` pins, checks lockstep), then lockfile refresh, then the coding-agent install lock. Drop every "#664 proposes" and "once #664 lands" phrase and make `version.ts` an expected diff file unconditionally.
3. Replace the Chord "not enforced" paragraph with the current mechanism: vendored packages keep upstream versions because `bumpVersionsWithWorkspaceProtocolOnly` stops dependent bumps. Keep the rule "never name a vendored package in a changeset", with the correct reason. Note that Chord's `@leo-labs-ai/pi-telemetry` pin still changes on each release (as in #663), which is expected, not a defect.
4. Delete the two resolved "Known gaps". Keep the `FORK-CHANGELOG.md` gap (verified: the newest version heading on `main` is `[0.82.0]`). Rename the section "Known gaps" without a date, or re-date it, and fix the anchor link in `docs/agents/releases-and-changes.md`.
5. Re-check the PR description. It still says the chord publish failure depends on upstream numbering; that is no longer a live risk.

### Minor 2: contradictory advice on cutting the changelog heading

`docs/RELEASING.md:96-99` suggests adding `## [X.Y.Z] - date` "as a commit on `changeset-release/main` before merging". `:159` says the action force-pushes that branch on every push to `main`, and `:157-159` says not to hand-edit it. Any push to `main` between the commit and the merge would discard the heading, silently. `.pi/skills/release.md:50-52` has only the safe form (propose, commit only if asked).

Fix: delete the "commit on `changeset-release/main`" option. Say to add the heading in a normal PR to `main` (which regenerates the version PR) or as a follow-up commit after the merge.

### Minor 3: `release:local` step order is described inaccurately

`docs/RELEASING.md:145` says the script "runs `npm run check` and `./test.sh` first". In `scripts/local-release.mjs`, `generate:models` and `npm run check` run first (lines 97-98). Then it packs the artifacts, and only then runs `./test.sh` (line 112), before the Bun binary and consumer installs. The `--skip-check` and `--skip-test` flags are correct. `--skip-install` and `--skip-bun-install` also exist but are not mentioned.

Fix: "runs `npm run check`, packs, runs `./test.sh`, then builds the Bun binary and installs".

### Minor 4: "must pass" overstates CI requirements

`docs/RELEASING.md:88-89` says CI's `unit-tests` and `mcp-conformance` "must pass too". The four required checks are `check`, `fork-safety-check`, `gate`, `review` (confirmed in `land-queue.yml` `REQUIRED_CHECKS` and in the branch protection contexts). The other two are expected green by convention but not enforced. Reword to "should".

### Minor 5: legacy script list is incomplete

`docs/RELEASING.md:165-169` omits `release:fix-links` and `scripts/publish-release-announcement.mjs`, which also belong to the upstream flow. Low risk, since nothing in the runbook tells anyone to run them.

## Verified correct (read from `origin/main`)

- `release.yml` flow: push to `main` plus `workflow_dispatch`; build, then gate (`test:system-prompt`, `test:cache-stability`, `test:e2e`), then `npm run check`, then `changesets/action` with `version-packages` and `publish:changesets`, title and commit "chore(release): version fork packages", `createGithubReleases: false`. Then "Create GitHub Releases (bounded body)" and the `binaries` job gated on `published` and a non-empty coding-agent version, with `tag: v<version>` and `source_ref: github.sha`.
- The two secrets (`CLAWSWEEPER_APP_PRIVATE_KEY`, `GITHUB_TOKEN` as `NODE_AUTH_TOKEN`) and the App client id `Iv23lirdjmVqYd1gwY26`.
- `build-binaries.yml`: six binary assets, source archive `pi-<version>-source.tar.gz`, both install-lock files, `SHA256SUMS`, smoke tests on ubuntu, macos and windows, `workflow_dispatch` inputs `tag` and `source_ref`, no `publish-npm` job, and the `push: tags: v*` trigger still present but not the live path.
- `scripts/release-notes.mjs extract` falls back to `Release <version>`.
- Land queue required checks, `ready-to-land` label, merge-commit merging. Agentic review skips `changeset-release/main` and docs-only or changeset-only PRs.
- Version PR author `valkyriweb-clawsweeper[bot]`, branch `changeset-release/main`. Tag format `@leo-labs-ai/<name>@<version>`.
- `.npmrc` scope routing. Legacy scripts (`release.mjs`, `publish.mjs`, `release-packages.mjs`) exist and push `v*` tags and publish to npm.
- All relative links and referenced repo paths in the three docs resolve (script below).
- Fork numbering rule: upstream 1.5.2, then fork 1.5.3.

## What I ran

- `git fetch origin pull/665/head:pr-665-review`; read the full diff (`origin/main...pr-665-review`: 3 docs files, +258/-132) and the three files in full.
- `CHANGELOG_BASE_REF=origin/main node scripts/check-changelog-updated.mjs` in a scratch worktree at the PR head: "Changelog check passed."
- A throwaway link/path checker over the three docs (relative links and backticked `scripts/`, `.github/`, `packages/` paths): no broken links, no missing paths.
- `git merge-tree --write-tree origin/main pr-665-review`: no textual conflicts.
- `gh pr view 665`: all six status checks (`gate`, `unit-tests`, `check`, `review`, `fork-safety-check`, `mcp-conformance`) were SUCCESS. `mergeable` was UNKNOWN.
- `gh run list --workflow release.yml` and `git tag -l`, to confirm the 1.5.3 release outcome.

## Not verified

- `npm run check`, `./test.sh` and `npm run test:build-gate`: not run. `node_modules` is not installed in this worktree and the PR changes no code. The PR body also marks them not applicable.
- The `scripts/version-packages.test.mjs` and `scripts/sync-versions.test.mjs` suites, for the same reason. I relied on the #663 diff and the green Release run as evidence of current behaviour.
- The run logs: I did not open them, so the "`New tag:` line per package" claim is from the action's known behaviour, not from log text.
- Repo-external claims: `my-pi`, `harbor` consumer pinning, and `my-pi/docs/land-queue.md`.
- The "run `npm view ... --registry https://npm.pkg.github.com`" step: it needs a `read:packages` token, so it was not executed.
- 2026-10-22 binaries run cited in the PR body: not checked.

## Fix commit

None. The fix is a content refresh of the PR's own three files, so it belongs on the PR branch, which I may not touch. The replacement points are listed in Blocker 1.
