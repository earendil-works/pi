// `npm install` (prepare) and `npm run build` enable the tracked hooks in the main checkout only. Linked worktrees
// share the clone's config. Never replace a configured path or fail a build outside a checkout or on a git error.
import { spawnSync } from "node:child_process";

const git = (...args) => spawnSync("git", args, { encoding: "utf8" });

const repo = git("rev-parse", "--is-inside-work-tree", "--path-format=absolute", "--git-dir", "--git-common-dir");
const [inside, gitDir, commonDir] = repo.stdout?.trimEnd().split(/\r?\n/) ?? [];
// Only exit 1 means the setting is absent. An explicit path (even an empty one) belongs to the user.
if (repo.status === 0 && inside === "true" && git("config", "--get", "core.hooksPath").status === 1) {
	if (gitDir === commonDir) git("config", "core.hooksPath", ".husky");
	else console.log("Linked worktree: to enable hooks for all worktrees, run git config core.hooksPath .husky");
}
