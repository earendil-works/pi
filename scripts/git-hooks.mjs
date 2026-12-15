// Points git at the repository's hooks (`.husky/`, tracked), so every checkout and worktree runs the pre-commit hook.
// Run by `npm install` (`prepare`) and by `npm run build`, which agents run after `npm ci --ignore-scripts` (that skips
// `prepare`). Writes nothing when the setting is already right (worktrees share their clone's config, and concurrent
// writes contend for its lock); outside a git checkout (a source tarball, a Nix build) or on any git failure it does
// nothing: it never fails the command it runs in.
// Usage: node scripts/git-hooks.mjs
import { spawnSync } from "node:child_process";

const HOOKS = ".husky";

const git = (...args) => spawnSync("git", args, { encoding: "utf8" });

if (git("rev-parse", "--is-inside-work-tree").stdout?.trim() === "true") {
	if (git("config", "--get", "core.hooksPath").stdout?.trim() !== HOOKS) git("config", "core.hooksPath", HOOKS);
}
