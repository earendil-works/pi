---
name: release
description: Prepare, publish, verify, and recover pi releases. Use for release preparation, local release smoke tests, publishing, and failed release CI or announcements.
---

# Releasing pi

Run repository commands from the repo root (two directories above this skill), unless instructed otherwise.

**Lockstep versioning**: all packages share one version; every release updates all together. `patch` = fixes + additions, `minor` = breaking changes (Pi Roam's in `apps/roam/CHANGELOG.md` count). No major releases.

1. **Update CHANGELOGs**: ask the user whether they ran the `/cl` prompt on the latest commit on `main`. If not, they must run `/cl` first to audit and update each package's and Pi Roam's (`apps/roam/CHANGELOG.md`) `[Unreleased]` section before releasing. These sections become the GitHub release page: the coding agent's first, Pi Roam's second, then the other packages' (`node scripts/release-notes.mjs extract --version X.Y.Z` prints it for a version whose sections exist). A page over GitHub's limit of 125,000 characters is shortened, longest section first, with a link to that package's full changelog.

2. **Local smoke test**: build an unpublished release and smoke test from outside the repo (so it can't resolve workspace files):
   ```bash
   npm run release:local -- --out /tmp/pi-local-release --force
   cd /tmp

   # Node package install smoke tests
   /tmp/pi-local-release/node/pi --help
   /tmp/pi-local-release/node/pi --version
   /tmp/pi-local-release/node/pi --list-models
   /tmp/pi-local-release/node/pi -p "Say exactly: ok"
   /tmp/pi-local-release/node/pi

   # Bun binary smoke tests
   /tmp/pi-local-release/bun/pi --help
   /tmp/pi-local-release/bun/pi --version
   /tmp/pi-local-release/bun/pi --list-models
   /tmp/pi-local-release/bun/pi -p "Say exactly: ok"
   /tmp/pi-local-release/bun/pi
   ```
   Verify both Node and Bun startup, model/account listing, interactive startup, and at least one real prompt with the intended default provider. The bare commands `/tmp/pi-local-release/node/pi` and `/tmp/pi-local-release/bun/pi` start interactive mode; run each in tmux, submit a prompt, and wait for the model reply before considering the interactive smoke test passed. Failures are release blockers unless the user explicitly accepts the risk.

   Load and follow [interactive-testing.md](interactive-testing.md) for the tmux workflow. Start each release binary from `/tmp`, not the repo root.

3. **Run the release script**:
   ```bash
   PI_ALLOW_LOCKFILE_CHANGE=1 npm_config_min_release_age=0 npm run release:patch    # fixes + additions
   PI_ALLOW_LOCKFILE_CHANGE=1 npm_config_min_release_age=0 npm run release:minor    # breaking changes
   ```
   The script releases main's newest commit only, and only once CI passed for it: it waits while CI runs and stops when CI is red. It runs no tests itself. `PI_RELEASE_SKIP_CI=1` skips that wait, for a newest commit CI never ran on (one a workflow pushed); use it only with the user's approval. The tag's own CI run must pass before anything is published either way.

   Use `npm_config_min_release_age=0` only for the release command. The repo's normal npm age gate can otherwise block the release lockfile refresh when the current workspace package version was published recently. Review any lockfile or install lock diffs the release creates before push.

   The release script pins the newest published model catalog for Nix (`nix/model-catalog.json`) and builds the checkout with it as the Nix build does (it fails if that catalog predates main's model changes; publish one first), bumps all package versions, updates changelogs, regenerates release artifacts, runs `npm run check`, writes what Pi Roam's plugins are built against (`apps/roam/test/released-contracts.json`, which later changes are held to), commits `Release vX.Y.Z`, tags `vX.Y.Z`, adds fresh `## [Unreleased]` changelog sections, commits `Add [Unreleased] section for next cycle`, then pushes `main` and the tag. Do not rerun the release script after a tag was pushed.

4. **CI verifies and announces the npm release**: pushing the `vX.Y.Z` tag triggers `.github/workflows/build-binaries.yml`. It publishes nothing before the tests passed: its `ci-passed` job waits for the CI run (`ci.yml`) the same push starts, which is every package's and Pi Roam's whole suite, and `pi-roam-release` tests the packed Pi Roam. When a test failed for a reason that is not the release's, re-run CI's failed jobs, then the release run's failed jobs. The `publish-npm` job uses npm trusted publishing through GitHub Actions OIDC with environment `npm-publish`; no local `npm publish`, `npm whoami`, OTP, or WebAuthn flow is required. After publishing, `announce-pi-dev-release` verifies every public workspace package resolves at the exact release version and that its npm tarball is available, then writes the verified release marker to R2. `pi.dev/api/latest-version` reads that marker; it must never announce a release from npm before this job succeeds. `pi-roam-release` keeps the Pi Roam tarball it tested, and `publish-pi-roam` (after `publish-npm`) publishes that tarball as `@earendil-works/pi-roam@X.Y.Z` (Pi Roam's version follows the packages' through `scripts/sync-versions.js`; the bump also regenerates `apps/roam/examples/hello`, whose pins name it). A failed `publish-pi-roam` leaves pi's release as it is; rerun the job.

   The macOS app and Pi Roam's command-line install do not take pi-env from npm: their workflows build its daemons from the commit they ship (`env-daemons.yml` with `stamp`, version `<version>-build.<build>`), so nothing moves after a release.

5. **CI builds the Nix release**: the tag push also triggers `.github/workflows/nix.yml`, which builds the tagged flake on Linux and macOS and, once CI passed for the release commit, fast-forwards the `stable` branch to it. `nix run github:earendil-works/pi/stable` runs the latest release. If CI failed for a reason that is not the release's, re-run this run's failed jobs too once CI passed. If the Nix build fails, `stable` stays on the previous release; the tag cannot be fixed, so fix `main` and ship the fix in the next release.

6. **Publish the macOS app and the command-line install**: the tag publishes neither. One run of `.github/workflows/pi-roam-mac-release.yml` on `main` builds both from the release commit and publishes them to `stable`:
   ```bash
   gh workflow run pi-roam-mac-release.yml --ref main -f channel=stable -f ref=vX.Y.Z
   ```
   Start it once CI passed for the tag. Give it the tag, not `ref=stable`: that branch moves only after the Nix build (step 5), and until then the run finds nothing newer than the channel's build and publishes nothing. It waits once, after `verify`, for a reviewer of the environment `pi-roam-mac-release`; that one approval publishes the app and the installer's pieces. Then `https://dl.earendil.com/pi-roam/stable` and `https://dl.earendil.com/pi-roam-mac/stable` name the release commit.

7. **If CI publish or announcement fails**: inspect the failed job. The publish helper is idempotent and skips package versions already present on npm; the announcement job rechecks availability before updating the R2 marker. Rerun the failed job or workflow after fixing CI or transient npm issues. The draft GitHub release stays for that rerun; delete it by hand if the release is given up. Do not rerun `npm run release:patch` or `npm run release:minor` for the same version.
