// The Changes pane's repositories on This device. A case makes main, then commits or edits on topic. The backend
// reads the ordinary git history, index and working tree, including large and binary files.

import { execFileSync } from "node:child_process";
import { mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { devNull } from "node:os";
import { dirname, join } from "node:path";
import { caseServer, ids } from "@earendil-works/pi-roam/v1/testing";

/** A write by repository path: the text, a line count or a removal. */
export type Files = Readonly<Record<string, string | number | null>>;

/** A command in the case's own repository. */
function git(...args: string[]) {
	return execFileSync("git", args, {
		cwd: join(caseServer().home, "review"),
		encoding: "utf8",
		env: {
			...process.env,
			GIT_AUTHOR_NAME: "Anna",
			GIT_AUTHOR_EMAIL: "anna@example.com",
			GIT_COMMITTER_NAME: "Anna",
			GIT_COMMITTER_EMAIL: "anna@example.com",
			GIT_CONFIG_GLOBAL: devNull,
			GIT_CONFIG_NOSYSTEM: "1",
		},
	}).trim();
}

/** Sets up the branch with no changes yet, over `base`. */
export async function repository(base: Files) {
	const folder = join(caseServer().home, "review");
	await mkdir(folder);
	git("init", "-q", "-b", "main");
	git("config", "core.autocrlf", "false");
	git("config", "commit.gpgsign", "false");
	await commit(base);
	git("checkout", "-qb", "topic");
	return ids.folder(await realpath(folder));
}

/** Writes and stages changes, including adds and removals (so git counts and detects renames). */
export async function change(files: Files) {
	const root = join(caseServer().home, "review");
	for (const [path, value] of Object.entries(files)) {
		const file = join(root, path);
		if (value === null) await rm(file);
		else {
			await mkdir(dirname(file), { recursive: true });
			await writeFile(file, typeof value === "number" ? "x\n".repeat(value) : value);
		}
	}
	const paths = Object.keys(files);
	if (paths.length > 0) git("add", "--", ...paths);
}

/** Commits `files` and answers that commit's id. */
export async function commit(files: Files) {
	await change(files);
	git("commit", "--allow-empty", "-qm", "Change a thing");
	return git("rev-parse", "HEAD");
}

/** A change of mode alone, also on a file system that doesn't keep the executable bit. */
export async function changeMode() {
	git("config", "core.filemode", "false");
	git("update-index", "--chmod=+x", "a.txt");
}
